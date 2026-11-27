// 版式引擎：把文档模型排成适合公众号阅读的 HTML。
//
// 设计原则：
//   - 只用 section / p / span / strong / em / img / hr / ul / ol / li / blockquote 这些公众号放行的标签
//   - 所有视觉都写成行内样式（公众号会保留行内样式，去掉 class）
//   - 图片一律 max-width:100%，避免在手机上撑破版面
//   - 一套「手绘稿纸」主视觉，另外几套换配色与字体，满足不同账号调性
//
// 这个模块只负责「好看」；能不能发到公众号、要不要清洗，由 wechat-html.js 负责。

import { inlineHtml, docToText } from './parse.js'

const KAI = "'Kaiti SC','STKaiti','KaiTi','楷体','Songti SC',serif"
const SANS = "-apple-system,'PingFang SC','Hiragino Sans GB','Microsoft YaHei',sans-serif"
const SONG = "'Songti SC','STSong','SimSun',serif"

/** 四套主题。每套改配色、字体与装饰，排版骨架一致，保证怎么换都不难看。 */
export const THEMES = {
  hand: {
    id: 'hand',
    name: { zh: '手绘稿纸', en: 'Handdrawn paper' },
    desc: { zh: '米白稿纸、暖棕字、橙红点缀，适合日常随笔与生活号。', en: 'Warm paper, brown ink, coral accents. For everyday writing.' },
    paper: '#fffdf7',
    ink: '#3b332a',
    muted: '#8a7a68',
    title: '#2f2820',
    accent: '#e07a5f',
    accentSoft: '#fbe7df',
    rule: '#e9ddc8',
    quoteBg: '#faf4e6',
    quoteBar: '#e0a96d',
    fontTitle: KAI,
    fontBody: KAI,
    titleSize: 23,
    bodySize: 16,
    lineHeight: 1.95,
    radius: 10,
    handdrawn: true,
    decoration: 'tape',
  },
  letter: {
    id: 'letter',
    name: { zh: '信笺', en: 'Letter' },
    desc: { zh: '浅奶黄纸面、暗红标题，像一封慢慢写的信。', en: 'Cream paper and oxblood headings, like a letter.' },
    paper: '#fffcf3',
    ink: '#3f3a33',
    muted: '#94897a',
    title: '#7d2e2e',
    accent: '#a8433c',
    accentSoft: '#f6e7e2',
    rule: '#eadfcb',
    quoteBg: '#f9f1e3',
    quoteBar: '#b8624f',
    fontTitle: SONG,
    fontBody: SONG,
    titleSize: 22,
    bodySize: 16,
    lineHeight: 2,
    radius: 6,
    handdrawn: false,
    decoration: 'line',
  },
  clean: {
    id: 'clean',
    name: { zh: '清爽简洁', en: 'Clean' },
    desc: { zh: '白底黑字、蓝灰点缀，适合资讯、产品与知识类内容。', en: 'White, ink-black and slate accents. For news and knowledge.' },
    paper: '#ffffff',
    ink: '#2b2b2b',
    muted: '#8c8c8c',
    title: '#1f242b',
    accent: '#3f6f8f',
    accentSoft: '#e8f0f5',
    rule: '#e6e6e6',
    quoteBg: '#f6f8fa',
    quoteBar: '#9db4c4',
    fontTitle: SANS,
    fontBody: SANS,
    titleSize: 21,
    bodySize: 15.5,
    lineHeight: 1.85,
    radius: 8,
    handdrawn: false,
    decoration: 'bar',
  },
  ink: {
    id: 'ink',
    name: { zh: '水墨', en: 'Ink wash' },
    desc: { zh: '宣纸白、墨色字、留白多，适合书画、传统文化与深度长文。', en: 'Rice paper, ink, generous white space.' },
    paper: '#fbfaf6',
    ink: '#2c2c2c',
    muted: '#8f8a80',
    title: '#1e1e1e',
    accent: '#5c5c5c',
    accentSoft: '#efeee8',
    rule: '#dcd8cd',
    quoteBg: '#f4f2ea',
    quoteBar: '#9a968a',
    fontTitle: KAI,
    fontBody: KAI,
    titleSize: 24,
    bodySize: 16.5,
    lineHeight: 2.1,
    radius: 4,
    handdrawn: false,
    decoration: 'dot',
  },
}

export const THEME_LIST = Object.values(THEMES).map((t) => ({
  id: t.id,
  name: t.name,
  desc: t.desc,
}))

/** 主题不存在时回落到手绘稿纸。 */
export function resolveTheme(themeId) {
  return THEMES[themeId] || THEMES.hand
}

function px(n) {
  return `${n}px`
}

function esc(text) {
  return inlineHtml(text)
}

function imageBlock(block, theme, options) {
  const alt = block.alt ? esc(block.alt) : ''
  const caption = block.caption ? esc(block.caption) : ''
  const radius = theme.handdrawn ? '14px 6px 14px 6px' : px(theme.radius)
  return [
    `<section style="margin:26px 0;text-align:center;">`,
    `<img src="${esc(block.src)}" alt="${alt}" style="max-width:100%;height:auto;display:block;margin:0 auto;border-radius:${radius};${theme.handdrawn ? 'box-shadow:3px 3px 0 ' + theme.rule + ';' : ''}" />`,
    caption ? `<span style="display:block;margin-top:8px;font-size:12px;color:${theme.muted};text-align:center;letter-spacing:.5px;">${caption}</span>` : '',
    `</section>`,
  ].join('')
}

function headingBlock(block, theme) {
  const level = block.level || 2
  const size = level <= 2 ? theme.bodySize + 2 : theme.bodySize + 1
  const bar =
    theme.decoration === 'bar'
      ? `<span style="display:inline-block;width:4px;height:1em;background:${theme.accent};border-radius:2px;margin-right:10px;vertical-align:-2px;"></span>`
      : ''
  return [
    `<section style="margin:30px 0 14px;">`,
    `<p style="margin:0;font-family:${theme.fontTitle};font-size:${px(size)};font-weight:700;color:${theme.title};line-height:1.6;letter-spacing:.5px;">${bar}${esc(block.text)}</p>`,
    theme.handdrawn
      ? `<section style="margin-top:6px;width:46px;height:5px;background:${theme.accent};opacity:.55;border-radius:5px;transform:rotate(-1.2deg);"></section>`
      : `<section style="margin-top:8px;height:1px;background:${theme.rule};"></section>`,
    `</section>`,
  ].join('')
}

function paragraphBlock(block, theme) {
  return `<p style="margin:0 0 20px;font-family:${theme.fontBody};font-size:${px(theme.bodySize)};line-height:${theme.lineHeight};color:${theme.ink};letter-spacing:.4px;text-align:justify;">${esc(block.text)}</p>`
}

function quoteBlock(block, theme) {
  const radius = theme.handdrawn ? '10px 3px 10px 3px' : px(theme.radius)
  return [
    `<section style="margin:22px 0;padding:16px 18px;background:${theme.quoteBg};border-left:3px solid ${theme.quoteBar};border-radius:${radius};">`,
    `<p style="margin:0;font-family:${theme.fontBody};font-size:${px(theme.bodySize - 1)};line-height:1.85;color:${theme.muted};letter-spacing:.4px;">${esc(block.text)}</p>`,
    `</section>`,
  ].join('')
}

function listBlock(block, theme) {
  const marker = theme.handdrawn ? '✎' : '•'
  const items = (block.items || [])
    .map(
      (item) =>
        `<section style="display:flex;align-items:flex-start;margin:0 0 10px;"><span style="flex:0 0 1.5em;color:${theme.accent};font-size:${px(theme.bodySize)};line-height:${theme.lineHeight};">${marker}</span><p style="margin:0;flex:1;font-family:${theme.fontBody};font-size:${px(theme.bodySize)};line-height:${theme.lineHeight};color:${theme.ink};letter-spacing:.4px;">${esc(item)}</p></section>`,
    )
    .join('')
  return `<section style="margin:18px 0 22px;">${items}</section>`
}

function dividerBlock(theme) {
  if (theme.handdrawn) {
    return `<section style="margin:30px 0;text-align:center;color:${theme.accent};font-size:14px;letter-spacing:8px;opacity:.6;">· · ·</section>`
  }
  if (theme.decoration === 'dot') {
    return `<section style="margin:32px 0;text-align:center;color:${theme.muted};font-size:12px;letter-spacing:6px;">• • •</section>`
  }
  return `<section style="margin:30px 0;height:1px;background:${theme.rule};"></section>`
}

function titleArea(doc, theme, options) {
  const showTitle = options.showTitle !== false && doc.title
  const showByline = options.showByline !== false && doc.byline
  if (!showTitle && !showByline) return ''

  const parts = []
  if (showTitle) {
    const decoTop =
      theme.decoration === 'tape'
        ? `<span style="display:inline-block;padding:3px 12px;margin-bottom:14px;background:${theme.accentSoft};color:${theme.accent};font-size:12px;letter-spacing:2px;border-radius:3px;transform:rotate(-2deg);">${esc('· 十 六 ·')}</span>`
        : ''
    const decoBottom =
      theme.decoration === 'tape'
        ? `<section style="margin:14px auto 0;width:72px;height:6px;background:${theme.accent};opacity:.5;border-radius:6px;transform:rotate(-1deg);"></section>`
        : `<section style="margin:14px auto 0;width:40px;height:2px;background:${theme.accent};opacity:.6;"></section>`
    parts.push(
      [
        `<section style="text-align:center;margin:8px 0 30px;">`,
        decoTop,
        `<p style="margin:0;font-family:${theme.fontTitle};font-size:${px(theme.titleSize)};font-weight:700;color:${theme.title};line-height:1.5;letter-spacing:1px;">${esc(doc.title)}</p>`,
        decoBottom,
        `</section>`,
      ].join(''),
    )
  }
  if (showByline) {
    parts.push(
      `<p style="margin:-16px 0 28px;text-align:center;font-family:${theme.fontBody};font-size:13px;color:${theme.muted};letter-spacing:1px;">${esc(doc.byline)}</p>`,
    )
  }
  return parts.join('')
}

function footerArea(doc, theme, options) {
  if (options.showFooter === false || !doc.byline) return ''
  if (options.showByline !== false) return '' // 署名已经放在标题下面了，文末不再重复
  return ''
}

/** 按主题渲染一份文档。返回公众号可直接粘进去的 HTML（外层包 section）。 */
export function renderDocument(doc, options = {}) {
  const theme = resolveTheme(options.themeId)
  const ctx = { theme, options }
  const blocks = doc.blocks || []

  const body = blocks
    .map((block) => {
      switch (block.type) {
        case 'heading':
          return headingBlock(block, theme)
        case 'quote':
          return quoteBlock(block, theme)
        case 'list':
          return listBlock(block, theme)
        case 'image':
          return imageBlock(block, theme, options)
        case 'divider':
          return dividerBlock(theme)
        case 'byline':
          return ''
        default:
          return paragraphBlock(block, theme)
      }
    })
    .filter(Boolean)
    .join('')

  const html = [
    `<section style="padding:26px 4px 10px;background:${theme.paper};">`,
    titleArea(doc, theme, options),
    body,
    footerArea(doc, theme, options),
    `<section style="margin-top:36px;padding-top:18px;border-top:1px dashed ${theme.rule};text-align:center;">`,
    `<p style="margin:0;font-family:${theme.fontBody};font-size:12px;color:${theme.muted};letter-spacing:1px;">${esc(options.footerNote || '— 完 —')}</p>`,
    `</section>`,
    `</section>`,
  ].join('')

  return {
    html,
    themeId: theme.id,
    themeName: theme.name,
    title: doc.title,
  }
}

/** 从正文里挑一张适合做封面的图（第一张外链图）。 */
export function pickCoverFromDoc(doc) {
  for (const block of doc.blocks || []) {
    if (block.type !== 'image' || !block.src) continue
    if (/^https?:\/\//i.test(block.src) && !/\.svg(\?|$)/i.test(block.src)) return block.src
  }
  return ''
}

/** 估算这篇文章的「阅读节奏」：给面板显示用。 */
export function docShape(doc) {
  const blocks = doc.blocks || []
  const stats = doc.stats || {}
  const images = blocks.filter((b) => b.type === 'image').length
  const paragraphs = blocks.filter((b) => b.type === 'paragraph').length
  const quotes = blocks.filter((b) => b.type === 'quote').length
  const lists = blocks.filter((b) => b.type === 'list').length
  return {
    blocks: blocks.length,
    paragraphs,
    images,
    quotes,
    lists,
    chars: stats.chars || docToText(doc).replace(/\s/g, '').length,
    readingMinutes: stats.readingMinutes || Math.max(1, Math.round((stats.chars || 0) / 400)),
  }
}
