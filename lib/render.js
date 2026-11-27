// 渲染：把解析结果 + 版式选择，拼成最终要灌进公众号的 HTML。
//
// 三条路：
//   1. 自动设计 —— 用 design.js 的主题，从零排一份
//   2. 长文版式 —— 用历史文章里学到的字体/段落/标题/引用/图片样式，整篇连续排
//   3. 卡片版式 —— 老模板：重复卡片 + 分隔块，一条内容套一张卡
//
// 参考版式失败时自动回落到自动设计，不把错误丢给用户。

import { parseContent, makeDigest, docToText } from './parse.js'
import { renderDocument, resolveTheme, pickCoverFromDoc, docShape, THEMES } from './design.js'
import { sanitize, validate, summarize, fillDataSrc, stripBase64 } from './wechat-html.js'

/** 把文档按「---」拆成若干条；没有分隔线就整体算一条。 */
export function splitEntries(doc) {
  const entries = []
  let current = { blocks: [] }
  const push = () => {
    if (current.blocks.length) {
      const text = current.blocks
        .filter((b) => b.type !== 'image')
        .map((b) => b.text || '')
        .filter(Boolean)
      const images = current.blocks.filter((b) => b.type === 'image')
      if (text.length || images.length) {
        entries.push({
          blocks: current.blocks,
          title: text[0] || '',
          lines: text.slice(1),
          images,
        })
      }
    }
    current = { blocks: [] }
  }
  for (const block of doc.blocks || []) {
    if (block.type === 'divider') {
      push()
      continue
    }
    current.blocks.push(block)
  }
  push()
  return entries
}

function esc(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** 样式模板（新）：整篇连续排版，不再要求重复卡片结构。 */
export function isStyleTemplate(template) {
  return !!(template && template.kind === 'style' && template.units && typeof template.units === 'object')
}

/** 字体栈里可能有双引号，写进 style="..." 之前统一改成单引号。 */
function cssFont(family) {
  return String(family || '').replace(/"/g, "'")
}

function styleTokens(template) {
  const raw = (template && template.tokens) || {}
  const bodySize = Number(raw.bodySize) > 0 ? Number(raw.bodySize) : 16
  return {
    paper: raw.paper || '#ffffff',
    ink: raw.ink || '#333333',
    muted: raw.muted || '#8a8a8a',
    accent: raw.accent || raw.ink || '#333333',
    accentSoft: raw.accentSoft || '#f3f3f3',
    rule: raw.rule || '#e5e5e5',
    fontBody: raw.fontBody || 'inherit',
    fontTitle: raw.fontTitle || raw.fontBody || 'inherit',
    bodySize,
    lineHeight: Number(raw.lineHeight) || 1.75,
    letterSpacing: Number(raw.letterSpacing) || 0,
    textAlign: raw.textAlign || 'left',
    titleSize: Number(raw.titleSize) || Math.min(30, Math.max(20, bodySize + 6)),
    titleAlign: raw.titleAlign || 'center',
    radius: Number(raw.radius) || 0,
    gap: Number(raw.gap) || 16,
  }
}

function chooseHeadingUnit(units, level) {
  const list = Array.isArray(units.heading) ? units.heading.filter((h) => h && h.html) : []
  if (!list.length) return null
  // 只用同级标题的样式：拿一级标题的 27px 绿字去套三级小标题，结构会乱。
  return list.find((h) => Number(h.level) === Number(level)) || null
}

function orderedMarker(marker, index) {
  const m = String(marker || '').match(/^(\D*)(\d+|\u4e00|\u4e8c|\u4e09|\u56db|\u4e94|\u516d|\u4e03|\u516b|\u4e5d|\u5341)(.*)$/)
  if (!m) return `${index}.`
  return `${m[1]}${index}${m[3]}`.trim()
}

function renderStyleTemplate(doc, template, options = {}) {
  const units = template.units || {}
  const t = styleTokens(template)
  const blocks = Array.isArray(doc.blocks) ? doc.blocks : []
  const hasSomething =
    (options.showTitle !== false && doc.title) || blocks.some((b) => b.type !== 'byline' && (b.text || b.type === 'image' || b.type === 'divider'))
  if (!hasSomething) {
    return { ok: false, reason: 'empty', message: '正文是空的，没有可以排的内容。' }
  }

  const fill = (html, text) => String(html).split('{{TEXT}}').join(esc(text)).trim()

  const fallbackParagraph = (text) =>
    `<p style="margin:0 0 ${t.gap}px;font-size:${t.bodySize}px;line-height:${t.lineHeight};letter-spacing:${t.letterSpacing}px;">${esc(text)}</p>`

  const renderHeading = (block) => {
    const level = Math.min(3, Math.max(1, Number(block.level) || 2))
    const unit = chooseHeadingUnit(units, level)
    if (unit) return fill(unit.html, block.text)
    const sizes = { 1: t.bodySize + 8, 2: t.bodySize + 5, 3: t.bodySize + 3 }
    return `<p style="margin:28px 0 12px;font-family:${cssFont(t.fontTitle)};font-size:${Math.round(sizes[level] * 2) / 2}px;font-weight:700;line-height:1.5;color:${t.ink};">${esc(block.text)}</p>`
  }

  const renderQuote = (block) => {
    if (units.quote && units.quote.html) return fill(units.quote.html, block.text)
    return `<blockquote style="margin:18px 0;padding:12px 16px;border-left:3px solid ${t.accent};background:${t.accentSoft};color:${t.ink};font-size:${Math.max(13, t.bodySize - 1)}px;line-height:1.85;">${esc(block.text)}</blockquote>`
  }

  const renderList = (block) => {
    const items = Array.isArray(block.items) ? block.items : []
    const unit = units.listItem && units.listItem.html ? units.listItem : null
    const marker = (unit && unit.marker) || '•'
    const ordered = !!(unit && unit.ordered)
    return items
      .map((item, i) => {
        const prefix = ordered ? orderedMarker(marker, i + 1) : marker
        const text = `${prefix} ${String(item || '').trim()}`
        if (unit) return fill(unit.html, text)
        return `<p style="margin:0 0 ${Math.max(6, t.gap / 2)}px;padding-left:1.3em;text-indent:-1.3em;font-size:${t.bodySize}px;line-height:${t.lineHeight};">${esc(text)}</p>`
      })
      .join('')
  }

  const renderImage = (block) => {
    const src = block.src || ''
    if (!src) return ''
    if (units.image && units.image.html) {
      return String(units.image.html).split('{{SRC}}').join(esc(src))
    }
    return `<section style="margin:${t.gap}px 0;text-align:center;"><img src="${esc(src)}" style="max-width:100%;height:auto;display:block;margin:0 auto;" /></section>`
  }

  const renderDivider = () => {
    if (units.divider && units.divider.html) return units.divider.html
    return `<section style="height:1px;background:${t.rule};margin:${Math.max(18, t.gap + 8)}px 0;"></section>`
  }

  const titleHtml =
    options.showTitle !== false && doc.title
      ? [
          `<section style="margin:6px 0 26px;text-align:${t.titleAlign};">`,
          `<p style="margin:0;font-family:${cssFont(t.fontTitle)};font-size:${t.titleSize}px;font-weight:700;line-height:1.45;letter-spacing:${Math.round((t.letterSpacing + 0.5) * 100) / 100}px;color:${t.ink};">${esc(doc.title)}</p>`,
          `</section>`,
        ].join('')
      : ''

  const bylineText = options.showByline !== false ? String(doc.byline || options.byline || '').trim() : ''
  const bylineHtml = bylineText
    ? units.byline && units.byline.html
      ? fill(units.byline.html, bylineText)
      : `<p style="margin:-12px 0 28px;text-align:center;font-size:${Math.max(12, t.bodySize - 1)}px;color:${t.muted};letter-spacing:1px;">${esc(bylineText)}</p>`
    : ''

  const body = blocks
    .map((block) => {
      switch (block.type) {
        case 'heading':
          return renderHeading(block)
        case 'quote':
          return renderQuote(block)
        case 'list':
          return renderList(block)
        case 'image':
          return renderImage(block)
        case 'divider':
          return renderDivider()
        case 'byline':
          return ''
        default:
          return units.paragraph && units.paragraph.html ? fill(units.paragraph.html, block.text) : fallbackParagraph(block.text)
      }
    })
    .filter(Boolean)
    .join('')

  const frameStyle = [
    'max-width:100%',
    'box-sizing:border-box',
    `background-color:${t.paper}`,
    `font-family:${cssFont(t.fontBody)}`,
    `font-size:${t.bodySize}px`,
    `line-height:${t.lineHeight}`,
    `letter-spacing:${t.letterSpacing}px`,
    `color:${t.ink}`,
    `text-align:${t.textAlign}`,
    'overflow-wrap:break-word',
    'word-break:break-word',
  ].join(';')

  const html = sanitize(fillDataSrc(stripBase64(`<section style="${frameStyle};">${titleHtml}${bylineHtml}${body}</section>`)))
  return {
    ok: true,
    mode: 'template',
    templateKind: 'style',
    html,
    title: doc.title,
    digest: makeDigest(doc),
    blocks: blocks.length,
    warnings: validate(html),
  }
}

/** 卡片模板套用（老路径）：把内容拆成条目，逐条替换卡片里的槽位。 */
export function renderWithTemplate(doc, template, options = {}) {
  if (!template || !template.card || !template.card.html) {
    return { ok: false, reason: 'template-invalid', message: '参考版式不完整，已改用自动排版。' }
  }
  const entries = splitEntries(doc)
  if (!entries.length) {
    return { ok: false, reason: 'empty', message: '正文是空的，没有可以排的内容。' }
  }

  // 解析时被提成文章标题的那一行不在 blocks 里，套卡片模板时要把它补回第一条：
  // 卡片标题用文章标题，原来当标题的正文段退回去做第一行。
  if (doc.title) {
    const first = entries[0]
    first.lines = [first.title, ...(first.lines || [])].filter(Boolean)
    first.title = doc.title
  }

  const cardTpl = template.card.html
  const lineTpl = template.card.lineUnit || ''
  const separators = template.separators || []
  const head = template.head || []
  const tail = template.tail || []
  const byline = options.byline || doc.byline || (template.sample && template.sample.byline) || ''

  const renderCard = (entry) => {
    const title = (entry.title || '').trim()
    const lines = (entry.lines || []).map((l) => l.trim()).filter(Boolean)
    const lineHtml = lineTpl
      ? lines.map((line) => lineTpl.replace(/\{\{LINE\}\}/g, esc(line))).join('')
      : lines.map((line) => `<p style="margin:0 0 8px;font-size:16px;line-height:1.9;">${esc(line)}</p>`).join('')
    const images = (entry.images || [])
      .map((img) => `<section style="text-align:center;margin:12px 0;"><img src="${esc(img.src)}" style="max-width:100%;height:auto;display:block;margin:0 auto;" /></section>`)
      .join('')
    return cardTpl
      .replace(/\{\{TITLE\}\}/g, esc(title))
      .replace(/\{\{BYLINE\}\}/g, esc(byline))
      .replace(/<!--\s*__LINES__\s*-->|\{\{LINES\}\}/g, lineHtml + images)
  }

  const parts = [...head]
  entries.forEach((entry, i) => {
    parts.push(renderCard(entry))
    if (i < entries.length - 1 && separators.length) parts.push(separators[i % separators.length])
  })
  parts.push(...tail)

  const html = sanitize(fillDataSrc(stripBase64(parts.join(''))))
  return {
    ok: true,
    mode: 'template',
    templateKind: 'card',
    html,
    title: doc.title,
    digest: makeDigest(doc),
    entries: entries.length,
    warnings: validate(html),
  }
}

/** 自动设计：主题排版。 */
export function renderAuto(doc, options = {}) {
  const theme = resolveTheme(options.themeId)
  const designed = renderDocument(doc, { ...options, themeId: theme.id })
  const html = sanitize(designed.html)
  return {
    ok: true,
    mode: 'auto',
    themeId: theme.id,
    themeName: theme.name,
    html,
    title: doc.title,
    digest: options.digest || makeDigest(doc),
    warnings: validate(html),
    shape: docShape(doc),
  }
}

/**
 * 统一入口。
 * @param {object} input
 * @param {string} input.content 粘贴的文本 / HTML
 * @param {'auto'|'text'|'html'} [input.format]
 * @param {string} [input.themeId]
 * @param {object} [input.template] 参考版式（来自 lib/store.js 读取的模板对象）
 * @param {object} [input.options] 透传给设计器（showTitle / showByline / footerNote）
 */
export function renderArticle(input = {}) {
  const parsed = parseContent(input.content || '', { format: input.format || 'auto' })
  if (!parsed.ok) {
    return {
      ok: false,
      reason: parsed.error || 'empty',
      message: parsed.message || '没有可以排版的内容。',
    }
  }
  const doc = parsed.doc
  const options = { ...(input.options || {}) }
  if (input.themeId) options.themeId = input.themeId
  // 用户手改了标题就按他的来，正文里的大标题也跟着换
  if (typeof options.title === 'string' && options.title.trim()) {
    doc.title = options.title.trim()
  }

  // 有参考版式先试参考版式：新模板按长文样式排，老模板按卡片排
  if (input.template) {
    const withTpl = isStyleTemplate(input.template)
      ? renderStyleTemplate(doc, input.template, options)
      : renderWithTemplate(doc, input.template, options)
    if (withTpl.ok) {
      return {
        ...withTpl,
        doc,
        themeList: undefined,
        cover: pickCoverFromDoc(doc),
        digest: options.digest || withTpl.digest,
        shape: docShape(doc),
        stats: summarize(withTpl.html),
      }
    }
    // 模板不可用 → 自动设计
    const auto = renderAuto(doc, options)
    return {
      ...auto,
      doc,
      fallback: { reason: withTpl.reason, message: withTpl.message || '参考版式用不了，已经按主题重新排了一遍。' },
      cover: pickCoverFromDoc(doc),
      stats: summarize(auto.html),
    }
  }

  const auto = renderAuto(doc, options)
  return {
    ...auto,
    doc,
    cover: pickCoverFromDoc(doc),
    stats: summarize(auto.html),
  }
}

/** 主题列表（面板与工具共用）。 */
export function themeList() {
  return Object.values(THEMES).map((t) => ({ id: t.id, name: t.name, desc: t.desc }))
}

export { docToText }
