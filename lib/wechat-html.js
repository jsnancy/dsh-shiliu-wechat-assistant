// 公众号 HTML 合规化：把排版好的 HTML 清洗成「粘进公众号编辑器不会被吞、不会报错」的形态。
//
// 规则来自这几年的踩坑：
//   - script / style / iframe / svg / form 一律不要
//   - class / id 会被编辑器过滤，留着只会让样式错乱
//   - 图片一律 max-width:100%，否则手机上横向溢出
//   - base64 背景图会让「保存」按钮失效，必须删掉
//   - 微信编辑器只认 src，懒加载留下的 data-src 要回填

const ALLOWED_TAGS = new Set([
  'section', 'p', 'span', 'strong', 'b', 'em', 'i', 'br', 'img', 'hr',
  'blockquote', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'table', 'thead', 'tbody', 'tr', 'th', 'td', 'a', 'figure', 'figcaption',
  'sub', 'sup', 'code', 'pre', 'small',
])

const DROP_WITH_CONTENT = /<(script|style|iframe|noscript|svg|canvas|video|audio|form|input|button|select|textarea|object|embed)\b[\s\S]*?<\/\1>/gi

const DANGEROUS_URL = /^(?:javascript|vbscript|data:text\/html)/i

/** 删掉带内容的危险标签（先整体删，避免残留脚本正文）。 */
function dropDangerous(html) {
  return String(html).replace(DROP_WITH_CONTENT, '')
}

/** 去掉 class / id / data-* / on* 事件与危险 href。 */
function cleanAttributes(html) {
  return String(html).replace(/<([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^<>]*?)?)\s*\/?>/g, (tag, name, attrs) => {
    const lower = name.toLowerCase()
    if (!ALLOWED_TAGS.has(lower)) return ''
    const kept = []
    const attrRe = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g
    let m
    while ((m = attrRe.exec(attrs || ''))) {
      const attr = m[1].toLowerCase()
      const value = m[2] != null ? m[2] : m[3] != null ? m[3] : m[4] || ''
      if (/^on/i.test(attr)) continue
      if (attr === 'class' || attr === 'id') continue
      if (attr.startsWith('data-')) continue
      if ((attr === 'href' || attr === 'src') && DANGEROUS_URL.test(value.trim())) continue
      if (attr === 'style') {
        const style = value
          .replace(/expression\s*\([^)]*\)/gi, '')
          .replace(/javascript\s*:/gi, '')
          .replace(/position\s*:\s*fixed/gi, '')
        if (!style.trim()) continue
        kept.push(`style="${style.replace(/"/g, '&quot;')}"`)
        continue
      }
      if (attr === 'src' || attr === 'href' || attr === 'alt' || attr === 'width' || attr === 'height') {
        kept.push(`${attr}="${value.replace(/"/g, '&quot;')}"`)
      }
    }
    return `<${name}${kept.length ? ' ' + kept.join(' ') : ''}>`
  })
}

/** 懒加载留下的 data-src 回填成 src（公众号编辑器只认 src）。 */
export function fillDataSrc(html) {
  return String(html).replace(/<img\b[^>]*>/gi, (tag) => {
    if (/\ssrc\s*=/.test(tag)) return tag
    const m = /\sdata-src\s*=\s*(?:"([^"]+)"|'([^']+)')/i.exec(tag)
    if (!m) return tag
    return tag.replace(/<img\b/i, `<img src="${m[1] || m[2]}"`)
  })
}

/** 删掉 base64 背景图（会让公众号保存按钮失效）。 */
export function stripBase64(html) {
  return String(html).replace(
    /background-image\s*:\s*url\(\s*(?:&quot;|&#34;|"|')?data:image\/[^)]*\)\s*;?/gi,
    '',
  )
}

/** 图片统一限制宽度，并补上 display:block 避免行内缝隙。 */
export function fitImages(html) {
  return String(html).replace(/<img\b[^>]*>/gi, (tag) => {
    if (!/\ssrc\s*=/.test(tag)) return ''
    const styleMatch = tag.match(/\sstyle\s*=\s*"([^"]*)"/i)
    let style = styleMatch ? styleMatch[1] : ''
    style = style
      .replace(/max-width\s*:[^;]+;?/gi, '')
      .replace(/width\s*:[^;]+;?/gi, '')
      .replace(/height\s*:[^;]+;?/gi, '')
    const extra = 'max-width:100%;width:auto;height:auto;display:block;margin:0 auto;'
    if (styleMatch) {
      return tag.replace(/\sstyle\s*=\s*"[^"]*"/i, ` style="${style}${extra}"`)
    }
    return tag.replace(/\s*\/?>$/, ` style="${extra}">`)
  })
}

/**
 * 完整清洗流程。返回可直接灌进公众号编辑器的 HTML。
 */
export function sanitize(html) {
  let out = String(html || '')
  out = dropDangerous(out)
  out = stripBase64(out)
  out = fillDataSrc(out)
  out = cleanAttributes(out)
  out = fitImages(out)
  out = out.replace(/&nbsp;/g, ' ').replace(/\u00a0/g, ' ')
  return out.trim()
}

/** 校验：返回给用户看的提醒（不阻断保存）。 */
export function validate(html) {
  const text = String(html || '')
  const warnings = []

  const tags = new Set()
  text.replace(/<([a-zA-Z][a-zA-Z0-9-]*)/g, (_, tag) => {
    tags.add(tag.toLowerCase())
    return ''
  })
  const unexpected = [...tags].filter((tag) => !ALLOWED_TAGS.has(tag))
  if (unexpected.length) {
    warnings.push({
      code: 'tags',
      message: `有 ${unexpected.slice(0, 5).join('、')} 这类标签会被公众号过滤，已自动去掉。`,
    })
  }

  // 面板里贴进来的图会暂存在 /shiliu/uploads/，存草稿时自动传到公众号，不算「本地图」
  const localImages = text.match(/<img\b[^>]*src="(?!https?:|data:|\/shiliu\/uploads\/)[^"]*"/gi) || []
  if (localImages.length) {
    warnings.push({
      code: 'local-images',
      message: `有 ${localImages.length} 张图片还是本地路径，需要先上传到公众号素材库才能显示。`,
    })
  }

  const base64Images = (text.match(/<img\b[^>]*src="data:image\/[^"]*"/gi) || []).length
  if (base64Images) {
    warnings.push({
      code: 'base64-images',
      message: `有 ${base64Images} 张图片是 base64 内嵌的，公众号存草稿时可能失败，建议改成上传后的图片。`,
    })
  }

  const externalLinks = (text.match(/<a\b[^>]*href="https?:\/\/[^"]*"/gi) || []).length
  if (externalLinks) {
    warnings.push({
      code: 'links',
      message: `正文里有 ${externalLinks} 个外部链接，公众号里点不开，已保留文字。`,
    })
  }

  if (/position\s*:\s*fixed/i.test(text)) {
    warnings.push({ code: 'fixed', message: '有固定定位的元素，手机上会挡住正文，已去掉定位。' })
  }

  return warnings
}

/** 统计：字数、图片数、标签数，给面板与工具结果用。 */
export function summarize(html) {
  const text = String(html || '')
  const images = (text.match(/<img\b/gi) || []).length
  const paragraphs = (text.match(/<p\b/gi) || []).length
  const chars = text.replace(/<[^>]+>/g, '').replace(/\s/g, '').length
  return { images, paragraphs, chars }
}
