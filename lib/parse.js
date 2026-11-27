// 通用内容解析：把用户粘贴的东西变成一份「文档模型」。
//
// 支持：
//   - 纯文本：首行当标题；空行分段；`# 标题`、`## 小标题`、`> 引用`、`- 列表`、`---` 分隔线
//   - 图片：`![说明](地址)`、独占一行的图片地址、data:image/... base64、本地绝对路径
//   - 署名：文：xxx / 作者：xxx / By xxx（识别后从正文里拿出来，作为落款）
//   - Markdown 子集：**加粗**、*斜体*、[文字](链接)
//   - HTML：从富文本里提取段落、标题、图片
//
// 不做的事：不猜体裁、不按句数字数断行、不要求内容是诗。任何一段文字都能排。

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|svg)(\?.*)?$/i
const URL_LINE = /^(https?:\/\/\S+|\/\/\S+)$/i
const DATA_IMAGE = /^data:image\/[a-z0-9.+-]+;base64,/i
const LOCAL_IMAGE = /^(\/Users\/|\/home\/|\/tmp\/|[A-Za-z]:\\|\.{1,2}\/)\S+\.(png|jpe?g|gif|webp|bmp)$/i

const BYLINE_LINE = /^(?:文|作者|撰文|摄影|编辑|By|BY|by)\s*[:：]\s*(\S.*)$/
const HEADING_LINE = /^(#{1,4})\s+(.+)$/
const QUOTE_LINE = /^>\s?(.*)$/
const LIST_LINE = /^([-*+]\s+|\d{1,2}[.)、]\s*)(.*)$/
const DIVIDER_LINE = /^(?:-{3,}|\*{3,}|_{3,}|={3,})$/
const IMAGE_MD = /^!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)$/
const LINK_MD = /\[([^\]]+)\]\(([^)\s]+)\)/g
const BOLD_MD = /\*\*([^*]+)\*\*/g
const ITALIC_MD = /(^|[^*])\*([^*]+)\*(?!\*)/g

function squash(text) {
  return String(text || '').replace(/\u00a0/g, ' ').replace(/\r\n?/g, '\n')
}

function plainText(text) {
  return squash(text)
    .replace(/<[^>]+>/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(LINK_MD, '$1')
    .replace(BOLD_MD, '$1')
    .replace(/[*_`~]/g, '')
    .trim()
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** 把一段 Markdown 子集转成安全的行内 HTML（链接留文字，因为公众号外链会被过滤）。 */
export function inlineHtml(text) {
  let out = escapeHtml(text)
  // 链接 → 只保留文字（公众号正文里点外链会被拦截，留文字更稳）
  out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '$1')
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  out = out.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, '$1<em>$2</em>')
  out = out.replace(/`([^`]+)`/g, '$1')
  return out
}

function isImageLine(line) {
  const text = line.trim()
  if (!text) return false
  if (IMAGE_MD.test(text)) return true
  if (DATA_IMAGE.test(text)) return true
  if (LOCAL_IMAGE.test(text)) return true
  if (URL_LINE.test(text)) {
    const url = text.replace(/^\/\//, 'https://')
    return IMAGE_EXT.test(url) || /mmbiz\.qpic\.cn|qpic\.cn\/mmbiz/i.test(url)
  }
  return false
}

function imageOf(line) {
  const text = line.trim()
  const md = text.match(IMAGE_MD)
  if (md) return { src: md[2], alt: md[1] || '' }
  if (DATA_IMAGE.test(text)) return { src: text, alt: '' }
  if (LOCAL_IMAGE.test(text)) return { src: text, alt: '', local: true }
  if (URL_LINE.test(text)) {
    const src = text.replace(/^\/\//, 'https://')
    return { src, alt: '' }
  }
  return null
}

function splitLines(text) {
  return squash(text).split('\n')
}

function isBlank(line) {
  return !line || !line.trim()
}

/** 从 HTML 里尽量温和地提取：标题(h1/h2)、段落、图片、引用。 */
function parseHtml(html) {
  const source = squash(html)
  const blocks = []
  let title = ''
  let byline = ''

  const titleMatch = source.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)
  if (titleMatch) title = plainText(titleMatch[1])
  if (!title) {
    const t = source.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
    if (t) title = plainText(t[1])
  }

  // 先抽图片，保留占位符顺序
  const tokens = []
  const imgRe = /<img\b[^>]*>/gi
  let m
  while ((m = imgRe.exec(source))) {
    const tag = m[0]
    const src = (tag.match(/\bsrc\s*=\s*["']([^"']+)["']/i) || [])[1] || ''
    const alt = (tag.match(/\balt\s*=\s*["']([^"']*)["']/i) || [])[1] || ''
    if (src) tokens.push({ at: m.index, img: { src, alt } })
  }
  tokens.sort((a, b) => a.at - b.at)

  // 把 HTML 切成文本块
  const cleaned = source
    .replace(/<(script|style|iframe|noscript)[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|h[1-6]|li|blockquote)>/gi, '\n')
    .replace(/<h([1-6])[^>]*>/gi, '\n@@H$1@@ ')
    .replace(/<blockquote[^>]*>/gi, '\n> ')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<hr\b[^>]*>/gi, '\n@@DIV@@\n')
    .replace(/<img\b[^>]*>/gi, '\n\n@@IMG@@\n\n')
    .replace(/<[^>]+>/g, '')

  const lines = splitLines(cleaned)
  const paragraph = []
  let imgQueue = tokens.map((t) => t.img)
  let listItems = null

  const flush = () => {
    const text = paragraph.join(' ').trim()
    paragraph.length = 0
    if (text) blocks.push({ type: 'paragraph', text: text })
  }

  const flushList = () => {
    if (listItems && listItems.length) blocks.push({ type: 'list', items: listItems })
    listItems = null
  }

  for (const line of lines) {
    const text = line.trim()
    if (!text) {
      flush()
      continue
    }
    if (text === '@@IMG@@') {
      flush()
      flushList()
      const img = imgQueue.shift()
      if (img) blocks.push({ type: 'image', src: img.src, alt: img.alt || '' })
      continue
    }
    if (text === '@@DIV@@') {
      flush()
      flushList()
      blocks.push({ type: 'divider' })
      continue
    }
    const by = text.match(BYLINE_LINE)
    if (by) {
      flush()
      flushList()
      byline = by[0].trim()
      blocks.push({ type: 'byline', text: byline })
      continue
    }
    // HTML 的 h1–h6 原样带着层级过来；h1 多数是整篇标题，已经在上面抽走，不再重复成段。
    const hm = text.match(/^@@H([1-6])@@\s*(.*)$/)
    if (hm) {
      flush()
      flushList()
      const level = Math.min(Number(hm[1]), 4)
      const body = plainText(hm[2])
      if (body && !(level === 1 && body === title)) blocks.push({ type: 'heading', level, text: body })
      continue
    }
    if (HEADING_LINE.test(text)) {
      flush()
      flushList()
      const mm = text.match(HEADING_LINE)
      blocks.push({ type: 'heading', level: Math.min(mm[1].length + 1, 4), text: plainText(mm[2]) })
      continue
    }
    if (QUOTE_LINE.test(text)) {
      flush()
      flushList()
      blocks.push({ type: 'quote', text: plainText(text.replace(QUOTE_LINE, '$1')) })
      continue
    }
    const list = text.match(LIST_LINE)
    if (list) {
      flush()
      if (!listItems) listItems = []
      listItems.push(plainText(list[2]))
      continue
    }
    flushList()
    paragraph.push(text)
  }
  flush()
  flushList()
  return { title, byline, blocks }
}

/**
 * 解析用户粘贴的内容。
 * @param {string} content 粘贴的文本或 HTML
 * @param {{format?: 'auto'|'text'|'html'}} options
 */
export function parseContent(content, options = {}) {
  const raw = squash(content)
  if (!raw.trim()) {
    return {
      ok: false,
      error: 'empty',
      message: '粘贴框还是空的，先把要发的内容放进来吧。',
      doc: { title: '', blocks: [], stats: { chars: 0, words: 0, images: 0, paragraphs: 0 } },
    }
  }

  const format = options.format || 'auto'
  const looksHtml = /<(p|div|section|h[1-6]|img|br)\b[^>]*>/i.test(raw)
  const useHtml = format === 'html' || (format === 'auto' && looksHtml)

  let title = ''
  let byline = ''
  let blocks = []

  if (useHtml) {
    const parsed = parseHtml(raw)
    title = parsed.title
    blocks = parsed.blocks
  } else {
    const parsed = parseText(raw)
    title = parsed.title
    byline = parsed.byline
    blocks = parsed.blocks
  }

  // 归并落款：文：xxx 出现在正文里时拿出去；必须先拿掉，否则它会挡住标题去重。
  const bylineBlockIndex = blocks.findIndex((b) => b.type === 'byline')
  if (bylineBlockIndex >= 0) {
    byline = byline || blocks[bylineBlockIndex].text
    blocks.splice(bylineBlockIndex, 1)
  }

  // 没有标题：从正文里找一个能当标题的句子
  if (!title) {
    const firstText = blocks.find((b) => (b.type === 'paragraph' || b.type === 'heading') && b.text)
    const first = firstText ? firstText.text : '未命名文章'
    title = first.length > 24 ? first.slice(0, 24).trim() + '…' : first
  }

  // 去掉正文开头与标题重复的那一行（HTML 里没 h1 时标题常取自第一段/第一级小标题）
  if (blocks.length && (blocks[0].type === 'paragraph' || blocks[0].type === 'heading') && blocks[0].text) {
    const head = blocks[0].text.replace(/[。！？!?.，,、\s]/g, '')
    const t = title.replace(/[。！？!?.，,、\s…]/g, '')
    if (head === t || head.startsWith(t) || t.startsWith(head)) {
      blocks.shift()
    }
  }

  const textOfBlocks = blocks
    .filter((b) => b.type !== 'image')
    .map((b) => b.text || '')
    .join('\n')
  const chars = textOfBlocks.replace(/\s/g, '').length
  const images = blocks.filter((b) => b.type === 'image').length
  const paragraphs = blocks.filter((b) => b.type === 'paragraph').length

  return {
    ok: true,
    doc: {
      title: title.trim(),
      byline: byline.trim(),
      blocks,
      stats: {
        chars,
        words: chars,
        images,
        paragraphs,
        readingMinutes: Math.max(1, Math.round(chars / 400)),
      },
    },
  }
}

function parseText(raw) {
  const lines = splitLines(raw)
  let title = ''
  let byline = ''
  const blocks = []
  let paragraph = []
  let listItems = null

  const flush = () => {
    const text = paragraph.join('').trim()
    paragraph = []
    if (text) blocks.push({ type: 'paragraph', text: text })
  }
  const flushList = () => {
    if (listItems && listItems.length) blocks.push({ type: 'list', items: listItems.slice() })
    listItems = null
  }

  // 先吃掉开头的空行；
  // 首行若像是标题（不以图片/引用/列表/标题符开头、不超过 40 字），当成标题。
  let cursor = 0
  while (cursor < lines.length && isBlank(lines[cursor])) cursor += 1
  if (cursor < lines.length) {
    const first = lines[cursor].trim()
    const notSpecial =
      !IMAGE_MD.test(first) &&
      !isImageLine(first) &&
      !HEADING_LINE.test(first) &&
      !QUOTE_LINE.test(first) &&
      !LIST_LINE.test(first) &&
      !DIVIDER_LINE.test(first) &&
      !BYLINE_LINE.test(first)
    if (notSpecial && first.length <= 40) {
      title = plainText(first)
      cursor += 1
    }
  }

  for (let i = cursor; i < lines.length; i += 1) {
    const rawLine = lines[i]
    const line = rawLine.trim()

    if (!line) {
      flush()
      flushList()
      continue
    }

    if (DIVIDER_LINE.test(line)) {
      flush()
      flushList()
      blocks.push({ type: 'divider' })
      continue
    }

    if (isImageLine(line)) {
      flush()
      flushList()
      const img = imageOf(line)
      if (img) blocks.push({ type: 'image', src: img.src, alt: img.alt || '', local: !!img.local })
      continue
    }

    const heading = line.match(HEADING_LINE)
    if (heading) {
      flush()
      flushList()
      blocks.push({ type: 'heading', level: Math.min(heading[1].length + 1, 4), text: plainText(heading[2]) })
      continue
    }

    const quote = line.match(QUOTE_LINE)
    if (quote) {
      flush()
      flushList()
      blocks.push({ type: 'quote', text: plainText(quote[1]) })
      continue
    }

    const list = line.match(LIST_LINE)
    if (list) {
      flush()
      if (!listItems) listItems = []
      listItems.push(plainText(list[2]))
      continue
    }

    // 单独一行的「文：xxx」：落款
    const by = line.match(BYLINE_LINE)
    if (by) {
      flush()
      flushList()
      const original = by[0].trim()
      // 出现在文末的多半是落款；出现在开头的也先记着，末尾再决定。
      // 保留「文：」「作者：」前缀原样，排版时照用户写的显示。
      byline = original
      blocks.push({ type: 'byline', text: original })
      continue
    }

    // 普通行：续写当前段落；如果上一行以「：」结尾或当前行像小标题，换段
    flushList()
    if (paragraph.length) {
      const prev = paragraph[paragraph.length - 1]
      if (/[:：]$/.test(prev) && line.length >= 2) {
        // 冒号后换行再接内容，保持同一段更自然，这里直接续
      }
    }
    paragraph.push(line)
  }
  flush()
  flushList()
  return { title, byline, blocks }
}

/** 把文档模型压成纯文本，用于摘要、检索与预览。 */
export function docToText(doc) {
  const lines = []
  for (const block of doc.blocks || []) {
    if (block.type === 'image') continue
    if (block.type === 'list') {
      for (const item of block.items || []) lines.push(item)
      continue
    }
    if (block.type === 'divider') continue
    if (block.text) lines.push(block.text)
  }
  return lines.join('\n')
}

/** 默认摘要：取正文前 100 字左右。 */
export function makeDigest(doc, max = 100) {
  const text = docToText(doc)
    .replace(/\s+/g, ' ')
    // 中文段落之间不留空格：摘要里「。 水声」读起来别扭
    .replace(/([\u3000-\u303f\u4e00-\u9fa5\uff00-\uffef])\s+(?=[\u3000-\u303f\u4e00-\u9fa5\uff00-\uffef])/g, '$1')
    .trim()
  if (!text) return ''
  return text.length > max ? text.slice(0, max) + '…' : text
}

export const PARSER_VERSION = 1
