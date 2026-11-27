// 页面内解析：把「历史文章正文」变成「可以套用的版式」。
// 这个函数会被 Playwright 的 page.evaluate 拿去在浏览器里跑，所以必须自包含（不能引用模块作用域）。
//
// 一次解析做两件事：
//   1. 学「长文版式」——字体、颜色、段落/标题/引用/图片的样式外壳，任何文章都能学；
//   2. 顺手看看有没有重复卡片结构——有的话额外存一份卡片模板（老用户的行为不变）。
//
// 公众号的外链 CSS 在 page.setContent 下不一定会生效，所以样式不能只信 computed：
// 行内 style 优先，computed 补字号/行高/颜色，字体给一套中文兜底栈。

export function pageAnalyze() {
  const ROOT_SELECTOR = '#js_content, .rich_media_content'
  const root = document.querySelector(ROOT_SELECTOR)
  if (!root) return { ok: false, error: '页面里没找到正文容器（#js_content）' }

  const DEFAULT_FONT =
    '-apple-system, BlinkMacSystemFont, "Helvetica Neue", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei UI", "Microsoft YaHei", Arial, sans-serif'
  const GENERIC_FONTS = new Set(['times', 'serif', 'sans-serif', 'system-ui', '-webkit-body', 'ui-serif', 'ui-sans-serif', 'inherit', 'initial'])
  const BLOCK_TAGS = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'BLOCKQUOTE', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'FIGURE', 'FIGCAPTION', 'PRE', 'TD', 'TH'])
  const DECOR_RE = /(?:^|;)\s*(?:background|border|padding|box-shadow|border-radius)\s*:/

  const styleOf = (el) => (el && el.getAttribute && el.getAttribute('style')) || ''
  const normText = (value) =>
    String(value || '')
      .replace(/\u00a0/g, ' ')
      .replace(/[\u200b\u200c\u200d\ufeff]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
  const textOf = (el) => normText(el && el.textContent)
  const comp = (el) => getComputedStyle(el)
  const num = (value) => {
    const n = parseFloat(value)
    return Number.isFinite(n) ? n : 0
  }
  // 只排除 display:none。公众号正文的入场动画会把 #js_content 设成
  // visibility:hidden / opacity:0，等脚本跑起来才淡入；用 setContent 打开时
  // 这个脚本不会跑，按 visibility 判断会把整篇文章都当成不可见。
  const visible = (el) => {
    if (!el || !el.isConnected) return false
    let node = el
    for (let i = 0; i < 32 && node && node !== document.documentElement; i += 1) {
      if (comp(node).display === 'none') return false
      node = node.parentElement
    }
    return el.getClientRects().length > 0
  }

  function shape(el) {
    let s = el.tagName + '|' + styleOf(el) + '|' + el.children.length
    for (const c of el.children) s += '(' + shape(c) + ')'
    return '[' + s + ']'
  }
  function hash(s) {
    let h = 5381
    for (let i = 0; i < s.length; i += 1) h = (((h << 5) + h) ^ s.charCodeAt(i)) >>> 0
    return h.toString(16)
  }

  // ------------------------------------------------------------ 颜色 / 字体小工具
  function colorParts(value) {
    const text = String(value || '').trim()
    if (!text || text === 'transparent') return null
    let m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)$/i.exec(text)
    if (m) {
      return { r: Math.round(Number(m[1])), g: Math.round(Number(m[2])), b: Math.round(Number(m[3])), a: m[4] == null ? 1 : Number(m[4]) }
    }
    m = /^#([0-9a-f]{3,8})$/i.exec(text)
    if (m) {
      let hex = m[1]
      if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('')
      if (hex.length === 6) {
        return { r: parseInt(hex.slice(0, 2), 16), g: parseInt(hex.slice(2, 4), 16), b: parseInt(hex.slice(4, 6), 16), a: 1 }
      }
      if (hex.length === 8) {
        return {
          r: parseInt(hex.slice(0, 2), 16),
          g: parseInt(hex.slice(2, 4), 16),
          b: parseInt(hex.slice(4, 6), 16),
          a: parseInt(hex.slice(6, 8), 16) / 255,
        }
      }
    }
    const named = { white: [255, 255, 255], black: [0, 0, 0], red: [255, 0, 0], blue: [0, 0, 255], gray: [128, 128, 128], grey: [128, 128, 128] }
    if (named[text.toLowerCase()]) {
      const [r, g, b] = named[text.toLowerCase()]
      return { r, g, b, a: 1 }
    }
    return null
  }
  function colorCss(parts) {
    if (!parts) return ''
    if (parts.a >= 0.999) return '#' + [parts.r, parts.g, parts.b].map((n) => n.toString(16).padStart(2, '0')).join('')
    return `rgba(${parts.r}, ${parts.g}, ${parts.b}, ${Math.round(parts.a * 100) / 100})`
  }
  function alphaOf(value) {
    const p = colorParts(value)
    return p ? p.a : 0
  }
  function sameColor(a, b) {
    const x = colorParts(a)
    const y = colorParts(b)
    if (!x || !y) return false
    return Math.abs(x.r - y.r) < 6 && Math.abs(x.g - y.g) < 6 && Math.abs(x.b - y.b) < 6 && Math.abs(x.a - y.a) < 0.08
  }
  function mixColor(a, b, ratio) {
    const x = colorParts(a) || { r: 0, g: 0, b: 0, a: 1 }
    const y = colorParts(b) || { r: 255, g: 255, b: 255, a: 1 }
    const t = Math.min(1, Math.max(0, ratio))
    return colorCss({
      r: Math.round(x.r * (1 - t) + y.r * t),
      g: Math.round(x.g * (1 - t) + y.g * t),
      b: Math.round(x.b * (1 - t) + y.b * t),
      a: Math.round((x.a * (1 - t) + y.a * t) * 100) / 100,
    })
  }
  function chroma(value) {
    const p = colorParts(value)
    if (!p || p.a < 0.4) return 0
    return Math.max(p.r, p.g, p.b) - Math.min(p.r, p.g, p.b)
  }
  function fontUsable(family) {
    const first = String(family || '')
      .split(',')[0]
      .trim()
      .replace(/^["']|["']$/g, '')
      .toLowerCase()
    if (!first) return false
    return !GENERIC_FONTS.has(first)
  }
  function fontOf(el) {
    const family = comp(el).fontFamily
    if (fontUsable(family)) return family
    // 祖先里显式写过的字体（computed 变成 Times 多半是外链 CSS 没生效）
    let node = el
    for (let i = 0; i < 8 && node && node !== root; i += 1) {
      const st = styleOf(node)
      const m = /font-family\s*:\s*([^;]+)/i.exec(st)
      if (m && fontUsable(m[1])) return m[1].trim()
      node = node.parentElement
    }
    return DEFAULT_FONT
  }

  function weightedMode(items, key) {
    const map = new Map()
    for (const item of items) {
      const value = item[key]
      if (value == null || value === '') continue
      map.set(value, (map.get(value) || 0) + Math.max(1, item.weight || 1))
    }
    let best = null
    let bestWeight = -1
    for (const [value, weight] of map) {
      if (weight > bestWeight) {
        best = value
        bestWeight = weight
      }
    }
    return best
  }
  function median(values) {
    const list = values.filter((n) => Number.isFinite(n)).sort((a, b) => a - b)
    if (!list.length) return 0
    return list[Math.floor(list.length / 2)]
  }

  // ------------------------------------------------------------ 找文字块
  const tops = Array.from(root.children).filter((el) => el && el.tagName)
  const blockSet = new Set()
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let node
  while ((node = walker.nextNode())) {
    const value = normText(node.nodeValue)
    if (!value) continue
    if (!/[A-Za-z0-9\u4e00-\u9fa5]/.test(value)) continue
    const parent = node.parentElement
    if (!parent || !visible(parent)) continue

    let el = parent
    while (el && el !== root && !BLOCK_TAGS.has(el.tagName) && !/^(block|flex|grid|list-item|table|flow-root)$/.test(comp(el).display)) {
      el = el.parentElement
    }
    if (!el || el === root) el = parent
    blockSet.add(el)
  }

  const blocks = []
  for (const el of blockSet) {
    const text = textOf(el)
    if (!text) continue
    if (!visible(el)) continue
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) continue
    blocks.push({ el, text, rect })
  }
  if (!blocks.length) {
    return { ok: false, error: '这篇正文里没有可读的文字，学不到版式。换一篇试试。' }
  }
  blocks.sort((a, b) => (a.rect.top - b.rect.top) || (a.rect.left - b.rect.left))

  // 每个块里“最多字”的那层行内样式，代表这段文字真正的字号/颜色。
  function textStyleOf(block) {
    const items = []
    const tw = document.createTreeWalker(block.el, NodeFilter.SHOW_TEXT)
    let t
    while ((t = tw.nextNode())) {
      const value = normText(t.nodeValue)
      if (!value) continue
      const holder = t.parentElement
      if (!holder || !visible(holder)) continue
      const s = comp(holder)
      items.push({
        weight: value.length,
        fontSize: Math.round(num(s.fontSize) * 2) / 2,
        fontWeight: Number(s.fontWeight) || 400,
        fontStyle: s.fontStyle,
        color: s.color,
        bg: s.backgroundColor,
        letterSpacing: s.letterSpacing === 'normal' ? 0 : Math.round(num(s.letterSpacing) * 100) / 100,
        lineHeight: num(s.lineHeight),
        family: fontOf(holder),
        align: s.textAlign,
      })
    }
    const base = items.length ? weightedMode(items, 'fontSize') : 0
    const baseItems = items.filter((x) => x.fontSize === base)
    return {
      fontSize: base || Math.round(num(comp(block.el).fontSize) * 2) / 2 || 16,
      fontWeight: weightedMode(baseItems, 'fontWeight') || Number(comp(block.el).fontWeight) || 400,
      fontStyle: weightedMode(baseItems, 'fontStyle') || comp(block.el).fontStyle || 'normal',
      color: weightedMode(baseItems, 'color') || comp(block.el).color || 'rgb(0, 0, 0)',
      bg: weightedMode(baseItems, 'bg') || 'rgba(0, 0, 0, 0)',
      letterSpacing: weightedMode(baseItems, 'letterSpacing') || 0,
      lineHeight: weightedMode(baseItems, 'lineHeight') || num(comp(block.el).lineHeight) || 0,
      family: weightedMode(items, 'family') || DEFAULT_FONT,
      align: weightedMode(baseItems, 'align') || comp(block.el).textAlign || 'start',
      weight: Math.max(1, block.text.length),
    }
  }

  // 相邻块的实际间距（line-height/margin 算不准时用它补）。
  function measureGap(block) {
    const i = blocks.indexOf(block)
    let best = 0
    for (let j = i + 1; j < blocks.length; j += 1) {
      const next = blocks[j]
      if (next.rect.top < block.rect.top + block.rect.height - 1) continue
      const gap = next.rect.top - (block.rect.top + block.rect.height)
      if (gap >= -1 && gap <= 64) best = gap
      break
    }
    return Math.max(0, Math.round(best))
  }

  const paperBase = (() => {
    for (const el of [document.body, document.documentElement]) {
      if (!el) continue
      const bg = comp(el).backgroundColor
      if (alphaOf(bg) > 0.4) return colorCss(colorParts(bg))
    }
    return '#ffffff'
  })()
  const paper = paperBase === 'rgba(0, 0, 0, 0)' ? '#ffffff' : paperBase

  // ------------------------------------------------------------ 分类
  const bodyCandidates = blocks.filter((b) => b.text.length >= 20)
  const textStyles = new Map()
  for (const b of blocks) textStyles.set(b.el, textStyleOf(b))
  const bodySize =
    Math.round(
      (weightedMode(
        (bodyCandidates.length ? bodyCandidates : blocks).map((b) => ({ weight: b.text.length, value: textStyles.get(b.el).fontSize })),
        'value',
      ) || 16) * 2,
    ) / 2
  const bodyClamp = Math.min(20, Math.max(13, bodySize || 16))

  function nearestDeco(block) {
    let el = block.el
    let node = block.el.parentElement
    for (let i = 0; i < 5 && node && node !== root; i += 1) {
      if (normText(node.textContent) !== block.text) break
      const s = comp(node)
      if (alphaOf(s.backgroundColor) > 0.05 && !sameColor(s.backgroundColor, paper)) el = node
      else if (num(s.borderLeftWidth) + num(s.borderTopWidth) + num(s.borderBottomWidth) + num(s.borderRightWidth) > 0) el = node
      else if (styleOf(node)) el = node
      node = node.parentElement
    }
    return el
  }

  const BYLINE_RE = /^(?:文|作者|撰文|编辑|来源|排版|校对|审核|摄影|设计|图片|视觉|责编|主编|监制|出品)\s*[:：/｜|]/
  const BULLET_RE = /^([•·●○◦▪▫■□◆◇※→»›✓✔★☆✳✽❖])\s*/
  const NUM_RE = /^(\d{1,2}|[一二三四五六七八九十]{1,3})\s*([.、)）:：])\s*/
  const PAREN_RE = /^[（(](\d{1,2}|[一二三四五六七八九十]{1,3})[)）]\s*/
  const CIRCLE_RE = /^([①-⑳])\s*/
  const DASH_RE = /^[-–—*+]\s+/

  function listInfo(text, el) {
    let m = text.match(BULLET_RE)
    if (m) return { marker: m[1], ordered: false, rest: text.slice(m[0].length) }
    m = text.match(CIRCLE_RE)
    if (m) return { marker: m[1], ordered: false, rest: text.slice(m[0].length) }
    m = text.match(PAREN_RE)
    if (m) return { marker: '（' + m[1] + '）', ordered: true, sep: '', rest: text.slice(m[0].length) }
    m = text.match(NUM_RE)
    if (m) return { marker: m[1] + m[2], ordered: true, sep: m[2], rest: text.slice(m[0].length) }
    if (DASH_RE.test(text)) return { marker: '•', ordered: false, rest: text.replace(DASH_RE, '') }
    if (el && el.tagName === 'LI') return { marker: '•', ordered: !!(el.parentElement && el.parentElement.tagName === 'OL'), rest: text }
    return null
  }

  function classify(block) {
    const ts = textStyles.get(block.el)
    const tag = block.el.tagName
    const text = block.text
    if (BYLINE_RE.test(text) && text.length <= 50) return { type: 'byline', ts }
    if (tag === 'LI') {
      const list = listInfo(text, block.el)
      if (list) return { type: 'list', ts, list }
    }

    const isHeadingTag = /^H[1-6]$/.test(tag)
    const endsSentence = /[。！？!?.，,；;：:]$/.test(text)
    const big = ts.fontSize >= bodyClamp * 1.16
    const bold = ts.fontWeight >= 600
    const short = text.length <= 34
    // 公众号常拿 h3 做图注（14px 灰字居中），这种小号 h3 不能当标题学，
    // 否则用户的三级标题会被套成图注样式。
    const tagHeading = isHeadingTag && (ts.fontSize >= bodyClamp * 1.05 || bold)
    const isHeading = tagHeading || (short && big && (bold || ts.fontSize >= bodyClamp * 1.3)) || (short && bold && ts.fontSize >= bodyClamp * 1.05 && !endsSentence)
    if (isHeading) {
      let level = 3
      if (isHeadingTag) {
        const n = Number(tag.slice(1))
        level = n <= 1 ? 1 : n === 2 ? 2 : 3
      } else if (ts.fontSize >= bodyClamp * 1.6) level = 1
      else if (ts.fontSize >= bodyClamp * 1.3) level = 2
      return { type: 'heading', level, ts }
    }

    // 「一、」「1.」既可能是列表，也可能是章节序号。标题判断放在前面，
    // 避免把「一、章节标题」这种小标题吃成列表项。
    const list = listInfo(text, block.el)
    if (list) return { type: 'list', ts, list }

    const deco = nearestDeco(block)
    const ds = comp(deco)
    const hasBg = alphaOf(ds.backgroundColor) > 0.05 && !sameColor(ds.backgroundColor, paper)
    const hasBorder = num(ds.borderLeftWidth) + num(ds.borderTopWidth) + num(ds.borderBottomWidth) + num(ds.borderRightWidth) > 0
    const decorated = deco !== block.el && (hasBg || hasBorder)
    const quoteLike = tag === 'BLOCKQUOTE' || (decorated && text.length > 12) || ts.fontStyle === 'italic'
    if (quoteLike) return { type: 'quote', ts, deco }
    return { type: 'paragraph', ts }
  }

  const classified = blocks.map((b) => ({ block: b, ...classify(b) }))

  // ------------------------------------------------------------ 单元模板
  function unitRootOf(block) {
    let best = block.el
    let cur = block.el
    for (let i = 0; i < 4; i += 1) {
      const parent = cur.parentElement
      if (!parent || parent === root) break
      if (normText(parent.textContent) !== block.text) break
      const tag = parent.tagName
      const decorated = DECOR_RE.test(styleOf(parent))
      const structural = /^(P|BLOCKQUOTE|LI|H[1-6]|FIGURE|FIGCAPTION)$/.test(tag)
      if (decorated || structural) best = parent
      cur = parent
    }
    return best
  }

  // 公众号排版常用 grid / flex / 百分比宽度做栅格。克隆单元时这些布局属性
  // 会把正文挤成半栏、把图片撑成整屏高，必须只保留字体、间距和装饰。
  const LAYOUT_PROPS = [
    'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height',
    'position', 'top', 'right', 'bottom', 'left', 'inset', 'float', 'clear',
    'transform', '-webkit-transform', '-moz-transform', '-o-transform',
    'grid', 'grid-area', 'grid-column', 'grid-column-start', 'grid-column-end',
    'grid-row', 'grid-row-start', 'grid-row-end', 'grid-template', 'grid-template-columns',
    'grid-template-rows', 'flex', 'flex-basis', 'flex-grow', 'flex-shrink', 'order',
    'align-self', 'justify-self', 'place-self', 'aspect-ratio', 'clip-path', 'zoom',
  ]
  function stripLayout(scope) {
    const els = [scope, ...scope.querySelectorAll('*')]
    for (const el of els) {
      if (!el.style) continue
      for (const prop of LAYOUT_PROPS) el.style.removeProperty(prop)
      if (/grid|flex/.test(el.style.display || '')) el.style.setProperty('display', 'block')
      if (el.tagName === 'IMG') {
        el.removeAttribute('width')
        el.removeAttribute('height')
        el.style.setProperty('max-width', '100%')
        el.style.setProperty('width', 'auto')
        el.style.setProperty('height', 'auto')
        el.style.setProperty('display', 'block')
      }
    }
  }

  function cloneWithSlot(block, { ts, keepTag = true } = {}) {
    const origin = unitRootOf(block)
    let clone = origin.cloneNode(true)
    stripLayout(clone)
    // 文字单元只学排版：原文章里的图（图标、二维码、示例图）不跟着复制。
    for (const media of clone.querySelectorAll('img, video, svg, iframe, canvas')) media.remove()
    const path = []
    let cur = block.el
    while (cur && cur !== origin) {
      const parent = cur.parentElement
      if (!parent) break
      path.unshift(Array.prototype.indexOf.call(parent.children, cur))
      cur = parent
    }
    let bodyClone = clone
    for (const index of path) {
      const next = bodyClone.children[index]
      if (!next) break
      bodyClone = next
    }

    // 清空原来的文字，只留一个槽位
    const texts = []
    const tw = document.createTreeWalker(clone, NodeFilter.SHOW_TEXT)
    let t
    while ((t = tw.nextNode())) if (normText(t.nodeValue)) texts.push(t)
    let main = null
    for (const n of texts) if (!main || normText(n.nodeValue).length > normText(main.nodeValue).length) main = n
    for (const n of texts) n.nodeValue = n === main ? '{{TEXT}}' : ''
    if (!main) {
      clone.textContent = '{{TEXT}}'
      bodyClone = clone
    }
    const slot = main ? main.parentElement : clone

    applyTextStyle(slot, ts || block.ts || {})
    applyBoxStyle(clone, origin, block)
    // 内层段落/卡片的 margin 全部清零，段距只由最外层单元控制一次。
    // 否则“外层 section 的 margin + 内层 p 的 62px”叠在一起，排出来会散架。
    for (const el of clone.querySelectorAll('p, section, div, h1, h2, h3, h4, h5, h6, li, blockquote, figure')) {
      if (el === clone) continue
      el.style.marginTop = '0'
      el.style.marginBottom = '0'
    }
    if (clone.style) {
      // ts.lineHeight 是 computed 像素值（27px），不是倍数。
      const lh = Number(ts?.lineHeight) > 5 ? Number(ts.lineHeight) : (ts?.fontSize || 16) * (ts?.lineHeight || 1.7)
      const line = Math.round(lh || 28)
      const raw = Math.max(num(comp(block.el).marginBottom), measureGap(block))
      clone.style.setProperty('margin-bottom', Math.min(raw, line) + 'px')
    }
    if (clone.textContent.indexOf('{{TEXT}}') < 0) clone.appendChild(document.createTextNode('{{TEXT}}'))

    if (!keepTag && clone.tagName === 'LI') {
      const p = document.createElement('p')
      for (const attr of Array.from(clone.attributes)) p.setAttribute(attr.name, attr.value)
      p.innerHTML = clone.innerHTML
      clone = p
    }
    return { html: clone.outerHTML, sample: block.text }
  }

  function applyTextStyle(el, ts) {
    if (!el || !el.style) return
    const st = el.style
    st.setProperty('font-family', ts.family || DEFAULT_FONT)
    if (ts.fontSize) st.setProperty('font-size', ts.fontSize + 'px')
    if (ts.fontWeight) st.setProperty('font-weight', String(ts.fontWeight))
    if (ts.fontStyle && ts.fontStyle !== 'normal') st.setProperty('font-style', ts.fontStyle)
    if (ts.lineHeight) st.setProperty('line-height', Math.round(ts.lineHeight) + 'px')
    if (ts.letterSpacing != null) st.setProperty('letter-spacing', Number(ts.letterSpacing) + 'px')
    const color = ts.color
    if (color && alphaOf(color) > 0.2) {
      // 浅色文字又没学到深色底，就用正文色兜底，避免白字白底
      if (chroma(color) < 20 && alphaOf(ts.bg) < 0.1 && colorParts(color) && colorParts(color).r > 235 && colorParts(paper).r > 200) {
        st.setProperty('color', '#333333')
      } else {
        st.setProperty('color', colorCss(colorParts(color)) || color)
      }
    }
    if (alphaOf(ts.bg) > 0.08 && !sameColor(ts.bg, paper)) st.setProperty('background-color', colorCss(colorParts(ts.bg)))
    st.setProperty('word-break', 'break-word')
  }

  function applyBoxStyle(el, source, block, opts = {}) {
    if (!el || !source) return
    const s = comp(source)
    const st = el.style
    st.setProperty('max-width', '100%')
    st.setProperty('box-sizing', 'border-box')
    const align = s.textAlign === 'start' ? 'left' : s.textAlign === 'end' ? 'right' : s.textAlign
    if (align) st.setProperty('text-align', align)
    if (opts.margins !== false) {
      const mt = Math.round(num(s.marginTop))
      let mb = Math.round(num(s.marginBottom))
      if (source === block.el) {
        // 量到的间距常常是「一段文字 + 一个空行」甚至一大段留白，原样套到
        // 每一段上会稀得没法读。最多按一行行高留白，正常的段距就该是一行。
        const gap = measureGap(block)
        const line = Math.round((opts.ts?.fontSize || 16) * (opts.ts?.lineHeight || 1.7))
        const raw = Math.max(mb, gap)
        mb = Math.min(raw, line)
      }
      st.setProperty('margin-top', mt + 'px')
      st.setProperty('margin-bottom', mb + 'px')
      st.setProperty('margin-left', Math.round(num(s.marginLeft)) + 'px')
      st.setProperty('margin-right', Math.round(num(s.marginRight)) + 'px')
    }
    const pad = [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].map(num)
    if (pad.some((n) => n > 0)) st.setProperty('padding', pad.map((n) => Math.round(n) + 'px').join(' '))
    if (alphaOf(s.backgroundColor) > 0.02) st.setProperty('background-color', colorCss(colorParts(s.backgroundColor)))
    const sides = [
      ['top', s.borderTopWidth, s.borderTopStyle, s.borderTopColor],
      ['right', s.borderRightWidth, s.borderRightStyle, s.borderRightColor],
      ['bottom', s.borderBottomWidth, s.borderBottomStyle, s.borderBottomColor],
      ['left', s.borderLeftWidth, s.borderLeftStyle, s.borderLeftColor],
    ]
    for (const [side, width, style, color] of sides) {
      if (num(width) > 0) st.setProperty('border-' + side, `${Math.round(num(width))}px ${style || 'solid'} ${colorCss(colorParts(color)) || color}`)
    }
    const radius = num(s.borderTopLeftRadius)
    if (radius > 0) st.setProperty('border-radius', s.borderTopLeftRadius)
    if (s.boxShadow && s.boxShadow !== 'none') st.setProperty('box-shadow', s.boxShadow)
    if (/gradient|url\(/i.test(s.backgroundImage || '')) st.setProperty('background-image', s.backgroundImage)
    if (el.tagName === 'IMG') {
      st.setProperty('max-width', '100%')
      st.setProperty('height', 'auto')
    }
  }

  function pickUnit(list, { preferLong = false, minChars = 0 } = {}) {
    if (!list || !list.length) return null
    const groups = new Map()
    for (const item of list) {
      const key = hash(item.html.replace(/\{\{TEXT\}\}/g, '@@'))
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(item)
    }
    let best = null
    let bestScore = -1
    for (const group of groups.values()) {
      if (minChars && group.every((x) => String(x.sample || '').length < minChars)) continue
      const total = group.reduce((n, x) => n + String(x.sample || '').length, 0)
      // 正文段落看总字数：图注（短、居中、灰字）数量可能更多，但撑不起一段正文。
      // 标题看重复次数：同一个标题样式出现得越多，越像这篇文章的章节样式。
      const score = preferLong ? total * 10 + group.length * 50 : group.length * 1000 + Math.min(400, total / group.length)
      if (score > bestScore) {
        bestScore = score
        best = group[0]
      }
    }
    return best
  }

  function alignOf(value) {
    const v = String(value || '').toLowerCase()
    return v === 'start' ? 'left' : v === 'end' ? 'right' : v
  }

  // 正文段落不能只看“哪组最长”：公众号常把一段话包进绿底/边框的卡片里，
  // 那种单元复制出来会把每段正文都变成卡片。优先选和正文同字号、同颜色、
  // 同样对齐、外层没有底色和内边距的段落。
  function pickParagraphUnit(list) {
    if (!list || !list.length) return null
    const styles = list.map((x) => x.ts).filter(Boolean)
    const inkGuess = weightedMode(styles.map((p) => ({ value: p.color, weight: p.weight })), 'value') || ''
    const alignGuess = weightedMode(styles.map((p) => ({ value: alignOf(p.textAlign), weight: p.weight })), 'value') || 'left'
    const groups = new Map()
    for (const item of list) {
      const key = hash(item.html.replace(/\{\{TEXT\}\}/g, '@@'))
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key).push(item)
    }
    let best = null
    let bestScore = -Infinity
    for (const group of groups.values()) {
      const item = group[0]
      const ts = item.ts || {}
      const total = group.reduce((n, x) => n + String(x.sample || '').length, 0)
      const styleFit =
        (sameColor(ts.color, inkGuess) ? 600 : 0) +
        (Math.abs((ts.fontSize || 0) - bodySize) < 1.2 ? 300 : 0) +
        (alignOf(ts.textAlign) === alignGuess ? 150 : 0)
      const html = String(item.html || '').trim()
      const boxed = /^<section/i.test(html) ? 700 : 0
      const hasBg = /background-color\s*:\s*(?!transparent|rgba\(0,\s*0,\s*0,\s*0\))/i.test(html) ? 300 : 0
      const hasPad = /padding\s*:\s*(?!0(?:px)?[;\s"])[1-9]\d*/i.test(html) ? 150 : 0
      const score = total + group.length * 40 + styleFit * 10 - boxed - hasBg - hasPad
      if (score > bestScore) {
        bestScore = score
        best = item
      }
    }
    return best
  }

  const paragraphs = []
  const quotes = []
  const bylines = []
  const listItems = []
  const headingMap = { 1: [], 2: [], 3: [] }
  for (const item of classified) {
    if (item.type === 'byline') {
      const u = cloneWithSlot(item.block, { ts: item.ts })
      bylines.push({ ...u, ts: item.ts })
    } else if (item.type === 'heading') {
      const u = cloneWithSlot(item.block, { ts: item.ts })
      const level = Math.min(3, Math.max(1, item.level || 3))
      headingMap[level].push({ ...u, ts: item.ts })
    } else if (item.type === 'quote') {
      const u = cloneWithSlot(item.block, { ts: item.ts })
      quotes.push({ ...u, ts: item.ts })
    } else if (item.type === 'list') {
      const u = cloneWithSlot(item.block, { ts: item.ts, keepTag: false })
      listItems.push({ ...u, ts: item.ts, list: item.list })
    } else {
      const u = cloneWithSlot(item.block, { ts: item.ts })
      paragraphs.push({ ...u, ts: item.ts })
    }
  }

  const units = {}
  const paragraphUnit = pickParagraphUnit(paragraphs) || pickUnit(paragraphs, { preferLong: true, minChars: 12 })
  if (paragraphUnit) units.paragraph = { html: paragraphUnit.html }
  const quoteUnit = pickUnit(quotes)
  if (quoteUnit) units.quote = { html: quoteUnit.html }
  const bylineUnit = pickUnit(bylines)
  if (bylineUnit) units.byline = { html: bylineUnit.html }
  const listUnit = pickUnit(listItems)
  if (listUnit) units.listItem = { html: listUnit.html, marker: listUnit.list.marker, ordered: !!listUnit.list.ordered }
  const headings = []
  for (const level of [1, 2, 3]) {
    // 序号徽章（「1」「01」）也是短、大、粗的文字，不能当标题样式学。
    const picked = pickUnit(headingMap[level], { minChars: 4 })
    if (picked && !/^[\d\s.、)）(（]+$/.test(String(picked.sample || '').trim())) headings.push({ level, html: picked.html })
  }
  if (headings.length) units.heading = headings

  // 段落样式样本（不含标题/署名/列表）
  const paragraphStyles = paragraphs.map((p) => p.ts)
  if (!paragraphStyles.length) paragraphStyles.push(...classified.filter((x) => x.ts).map((x) => x.ts))

  const bodyStyle = paragraphStyles.length ? paragraphStyles[0] : null
  const inkColor =
    weightedMode(paragraphStyles.map((p) => ({ value: p.color, weight: p.weight })), 'value') ||
    (bodyStyle && bodyStyle.color) ||
    'rgb(0, 0, 0)'
  const ink = colorCss(colorParts(inkColor)) || '#333333'
  const bylineStyle = bylines[0] ? bylines[0].ts : null
  const muted = bylineStyle ? colorCss(colorParts(bylineStyle.color)) || mixColor(ink, paper, 0.42) : mixColor(ink, paper, 0.42)

  function accentColor() {
    const counts = new Map()
    const add = (value, weight) => {
      const parts = colorParts(value)
      if (!parts || parts.a < 0.4) return
      if (chroma(value) < 26) return
      const key = colorCss(parts)
      counts.set(key, (counts.get(key) || 0) + (weight || 1))
    }
    for (const item of classified) {
      if (item.ts) add(item.ts.color, item.block.text.length)
      const el = item.type === 'quote' && item.deco ? item.deco : null
      if (el) {
        const s = comp(el)
        if (alphaOf(s.backgroundColor) > 0.1) add(s.backgroundColor, 4)
        if (num(s.borderLeftWidth) > 0) add(s.borderLeftColor, 3)
      }
    }
    for (const item of [...paragraphs, ...quotes, ...bylines]) {
      const html = item.html
      const m = /(?:^|;)\s*background-color\s*:\s*([^;"]+)/gi
      let hit
      while ((hit = m.exec(html))) add(hit[1], 2)
    }
    let best = ''
    let bestWeight = 0
    for (const [key, weight] of counts) {
      if (weight > bestWeight) {
        best = key
        bestWeight = weight
      }
    }
    return best || ink
  }
  const accent = accentColor()

  // 分隔线 / 图片单元
  const dividerCandidates = []
  for (const el of root.querySelectorAll('hr, section, div, p')) {
    if (textOf(el)) continue
    if (el.querySelector('img, video, svg')) continue
    if (!visible(el)) continue
    const rect = el.getBoundingClientRect()
    if (rect.height > 24) continue
    const s = comp(el)
    const border =
      num(s.borderTopWidth) + num(s.borderRightWidth) + num(s.borderBottomWidth) + num(s.borderLeftWidth)
    const hasBg = alphaOf(s.backgroundColor) > 0.15
    const isHr = el.tagName === 'HR'
    const visibleBg = alphaOf(s.backgroundColor) > 0.15 && !sameColor(s.backgroundColor, paper)
    if (!isHr && !border && !(visibleBg && rect.height >= 1)) continue
    if (rect.height === 0 && !border) continue
    dividerCandidates.push({ el, html: el.outerHTML, weight: isHr ? 2 : 1 })
  }
  if (dividerCandidates.length) {
    const picked = pickUnit(dividerCandidates.map((d) => ({ html: d.html, sample: 'divider' })))
    if (picked) units.divider = { html: picked.html }
  }

  const imageCandidates = []
  for (const img of root.querySelectorAll('img')) {
    if (!visible(img)) continue
    const src = img.getAttribute('data-src') || img.getAttribute('src') || ''
    if (!src) continue
    const holder = img.parentElement
    // 只认「这一段里只有图」的图片，正文行内的小图标不算图片版式
    if (!holder || textOf(holder)) continue
    const size = img.getBoundingClientRect()
    if (size.width < 80) continue
    let wrap = holder
    let best = holder
    for (let i = 0; i < 3 && wrap && wrap !== root; i += 1) {
      if (textOf(wrap)) break
      if (wrap.querySelectorAll('img').length > 1) break
      best = wrap
      wrap = wrap.parentElement
    }
    if (!best || best === root) continue
    const clone = best.cloneNode(true)
    stripLayout(clone)
    const pic = clone.tagName === 'IMG' ? clone : clone.querySelector('img')
    if (!pic) continue
    pic.setAttribute('src', '{{SRC}}')
    pic.removeAttribute('data-src')
    pic.removeAttribute('srcset')
    pic.setAttribute('alt', '')
    clone.style.setProperty('width', '100%')
    clone.style.setProperty('text-align', 'center')
    try {
      const rect = best.getBoundingClientRect()
      imageCandidates.push({ html: clone.outerHTML, sample: 'image', weight: rect.width * rect.height })
    } catch {
      imageCandidates.push({ html: clone.outerHTML, sample: 'image', weight: 1 })
    }
  }
  if (imageCandidates.length) {
    imageCandidates.sort((a, b) => b.weight - a.weight)
    units.image = { html: imageCandidates[0].html }
  }

  if (!units.paragraph && !headings.length && !units.quote && !units.listItem && !units.image) {
    return { ok: false, error: '这篇的正文版式太零碎，没提取到可用的段落样式。换一篇试试。' }
  }

  // ------------------------------------------------------------ 卡片（可选，兼容老用法）
  let cardResult = null
  const sigs = new Map()
  tops.forEach((el, i) => {
    const key = hash(shape(el))
    if (!sigs.has(key)) sigs.set(key, [])
    sigs.get(key).push(i)
  })
  let cardIdx = null
  let bestCount = 1
  // 只有「像卡片的东西」才参与卡片识别。正文里几段一模一样的 <p> 是最常见的
  // 重复结构，但它们不是卡片；必须是有装饰、或多个子块的容器。
  function cardLike(el) {
    if (!/^(SECTION|DIV|ARTICLE|ASIDE|FIGURE|LI|BLOCKQUOTE)$/.test(el.tagName)) return false
    const s = comp(el)
    const decorated =
      (alphaOf(s.backgroundColor) > 0.02 && !sameColor(s.backgroundColor, paper)) ||
      num(s.borderTopWidth) + num(s.borderRightWidth) + num(s.borderBottomWidth) + num(s.borderLeftWidth) > 0 ||
      num(s.borderTopLeftRadius) > 0 ||
      (s.boxShadow && s.boxShadow !== 'none')
    return decorated || el.children.length >= 2
  }
  for (const idx of sigs.values()) {
    if (idx.length < 2) continue
    if (!textOf(tops[idx[0]])) continue
    if (!cardLike(tops[idx[0]])) continue
    if (idx.length > bestCount) {
      bestCount = idx.length
      cardIdx = idx
    }
  }
  let head = []
  let tail = []
  let separators = []
  if (cardIdx) {
    const first = Math.min(...cardIdx)
    const last = Math.max(...cardIdx)
    const cardSet = new Set(cardIdx)
    head = tops.slice(0, first).map((el) => el.outerHTML)
    for (let i = first + 1; i < last; i += 1) if (!cardSet.has(i)) separators.push(tops[i].outerHTML)
    tail = tops.slice(last + 1).map((el) => el.outerHTML)

    const clone = tops[first].cloneNode(true)
    const textNodeIn = (scope) => {
      const tw = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT)
      let t
      while ((t = tw.nextNode())) if (normText(t.nodeValue)) return t
      return null
    }
    let titleContainer = null
    for (const el of clone.querySelectorAll('*')) {
      if (/font-size:\s*16px/.test(styleOf(el))) {
        titleContainer = el
        break
      }
    }
    const titleNode = textNodeIn(titleContainer || clone)
    const titleText = titleNode ? normText(titleNode.nodeValue) : ''
    const titleP = titleNode ? titleNode.parentElement.closest('p') : null
    let bylineP = null
    for (const p of clone.querySelectorAll('p')) {
      if (/^(文|作者)[:：]/.test(textOf(p))) {
        bylineP = p
        break
      }
    }
    const bylineText = bylineP ? textOf(bylineP) : ''
    const linePs = []
    for (const p of clone.querySelectorAll('p')) {
      const t = textOf(p)
      if (!t) continue
      if (p === bylineP) continue
      if (titleP && (p === titleP || p.contains(titleP))) continue
      linePs.push(p)
    }
    if (linePs.length) {
      const lineUnitNode = linePs[0].cloneNode(true)
      const setText = (target, text) => {
        const tw = document.createTreeWalker(target, NodeFilter.SHOW_TEXT)
        const firstText = tw.nextNode()
        if (firstText) firstText.nodeValue = text
        else target.textContent = text
      }
      setText(lineUnitNode, '{{LINE}}')
      if (titleNode) titleNode.nodeValue = '{{TITLE}}'
      if (bylineP) setText(bylineP, '{{BYLINE}}')
      linePs[0].replaceWith(document.createComment('__LINES__'))
      for (const p of linePs.slice(1)) p.remove()
      cardResult = {
        card: { html: clone.outerHTML, lineUnit: lineUnitNode.outerHTML },
        title: titleText,
        byline: bylineText,
        lines: linePs.map((p) => textOf(p)),
      }
    }
  }

  // ------------------------------------------------------------ 版式变量
  const paragraphGaps = blocks
    .filter((b) => classified.find((c) => c.block === b && c.type === 'paragraph'))
    .map((b) => measureGap(b))
  const gapFallback = median(blocks.map((b) => num(comp(b.el).marginBottom)))
  const gap = Math.min(40, Math.max(0, median(paragraphGaps.filter((n) => n > 0)) || gapFallback || 16))
  const ratios = paragraphStyles.map((p) => (p.fontSize ? p.lineHeight / p.fontSize : 0)).filter((r) => r > 0.8 && r < 3)
  const lineHeight = Math.min(2.4, Math.max(1.2, Math.round((median(ratios) || 1.75) * 100) / 100))
  const fontBody = weightedMode(paragraphStyles.map((p) => ({ value: p.family, weight: p.weight })), 'value') || DEFAULT_FONT
  const headingStyles = []
  for (const level of [1, 2, 3]) for (const item of headingMap[level]) headingStyles.push(item.ts)
  const fontTitle = weightedMode(headingStyles.map((p) => ({ value: p.family, weight: p.weight })), 'value') || fontBody
  const titleSize = Math.min(30, Math.max(20, Math.round((bodyClamp + 6) * 2) / 2))
  const letterSpacing = Math.round((weightedMode(paragraphStyles.map((p) => ({ value: p.letterSpacing, weight: p.weight })), 'value') || 0) * 100) / 100
  const alignRaw = weightedMode(paragraphStyles.map((p) => ({ value: p.align, weight: p.weight })), 'value') || 'start'
  const textAlign = alignRaw === 'start' ? 'left' : alignRaw === 'end' ? 'right' : alignRaw
  let radius = 0
  for (const item of [...paragraphs, ...quotes, ...bylines]) {
    const m = /border-radius\s*:\s*([\d.]+)px/i.exec(item.html)
    if (m) radius = Math.max(radius, Number(m[1]))
  }

  function ruleColorFrom(html) {
    const m = /(?:background(?:-color)?|border(?:-top|-bottom)?(?:-color)?)\s*:\s*([^;"]+)/i.exec(html || '')
    if (!m) return ''
    const value = m[1]
    const hit = /(#[0-9a-f]{3,8}|rgba?\([^)]+\))/i.exec(value)
    if (!hit) return ''
    const parts = colorParts(hit[1])
    if (!parts || parts.a < 0.3) return ''
    const css = colorCss(parts)
    return sameColor(css, paper) ? '' : css
  }
  const rule = (units.divider && ruleColorFrom(units.divider.html)) || mixColor(ink, paper, 0.82)

  const tokens = {
    paper,
    ink,
    muted,
    accent,
    accentSoft: mixColor(accent, paper, 0.86),
    rule,
    fontBody,
    fontTitle,
    bodySize: bodyClamp,
    lineHeight,
    letterSpacing,
    textAlign,
    titleSize,
    titleAlign: 'center',
    radius,
    gap,
  }

  const stats = {
    sections: tops.length,
    blocks: blocks.length,
    paragraphs: paragraphs.length,
    headings: headings.length,
    units: Object.keys(units).length,
    cards: cardResult && cardIdx ? cardIdx.length : 0,
    separators: cardResult ? separators.length : 0,
    head: cardResult ? head.length : 0,
    tail: cardResult ? tail.length : 0,
  }

  const firstLines = classified
    .filter((x) => x.type === 'paragraph' && x.block.text.length > 0)
    .slice(0, 12)
    .map((x) => x.block.text)

  return {
    ok: true,
    kind: cardResult ? 'card' : 'style',
    card: cardResult ? cardResult.card : null,
    tokens,
    units,
    head: cardResult ? head : [],
    separators: cardResult ? separators : [],
    tail: cardResult ? tail : [],
    stats,
    sample: {
      title: cardResult ? cardResult.title : '',
      byline: cardResult ? cardResult.byline : bylines.length ? bylines[0].sample : '',
      lines: cardResult && cardResult.lines.length ? cardResult.lines : firstLines,
    },
    meta: {
      title: cardResult ? cardResult.title : '',
      byline: cardResult ? cardResult.byline : bylines.length ? bylines[0].sample : '',
    },
  }
}
