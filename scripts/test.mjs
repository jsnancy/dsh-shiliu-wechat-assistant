#!/usr/bin/env node
// 十六公众号助手 · 最小测试
//
// 只测 lib 里的纯函数（解析、排版、清洗），不启动浏览器、不连公众号、
// 不依赖 playwright。用法：
//
//   node scripts/test.mjs
//
// 任何一条不通过就以 1 退出，方便挂到 CI 或 pre-commit。

import assert from 'node:assert/strict'

import { parseContent } from '../lib/parse.js'
import { splitEntries, renderArticle } from '../lib/render.js'
import { sanitize, fillDataSrc, validate } from '../lib/wechat-html.js'

const THEMES = ['hand', 'letter', 'clean', 'ink']
const results = []

async function test(name, fn) {
  try {
    await fn()
    results.push({ name, ok: true })
    console.log(`  ✓ ${name}`)
  } catch (err) {
    results.push({ name, ok: false, err })
    console.error(`  ✗ ${name}`)
    console.error(`    ${String((err && err.message) || err).split('\n')[0]}`)
  }
}

const paragraphsOf = (doc) => (doc.blocks || []).filter((b) => b.type === 'paragraph')

console.log('十六公众号助手 · lib 纯函数测试\n')

// ---------------------------------------------------------------- 解析
await test('空内容返回 ok:false，并给一句人话提示', () => {
  const parsed = parseContent('')
  assert.equal(parsed.ok, false)
  assert.equal(parsed.error, 'empty')
  assert.ok(parsed.message, '应该有给用户看的提示')
})

await test('纯文本：首行当标题，空行分出两段', () => {
  const parsed = parseContent('标题\n\n第一段\n\n第二段')
  assert.equal(parsed.ok, true)
  assert.equal(parsed.doc.title, '标题')
  const paragraphs = paragraphsOf(parsed.doc)
  assert.equal(paragraphs.length, 2)
  assert.equal(paragraphs[0].text, '第一段')
  assert.equal(paragraphs[1].text, '第二段')
})

await test('带 --- 的内容能拆成 2 条', () => {
  const parsed = parseContent('标题\n\n第一条\n\n---\n\n第二条')
  assert.equal(parsed.ok, true)
  const entries = splitEntries(parsed.doc)
  assert.equal(entries.length, 2)
  assert.equal(entries[0].title, '第一条')
  assert.equal(entries[1].title, '第二条')
})

await test('Markdown 图片解析成 image block', () => {
  const parsed = parseContent('![图](https://x.com/a.png)')
  assert.equal(parsed.ok, true)
  const image = (parsed.doc.blocks || []).find((b) => b.type === 'image')
  assert.ok(image, '应该有一个 image block')
  assert.equal(image.src, 'https://x.com/a.png')
  assert.equal(image.alt, '图')
})

await test('本地路径图片识别成 image，并带 local:true', () => {
  const parsed = parseContent('/Users/x/a.png')
  assert.equal(parsed.ok, true)
  const image = (parsed.doc.blocks || []).find((b) => b.type === 'image')
  assert.ok(image, '应该有一个 image block')
  assert.equal(image.src, '/Users/x/a.png')
  assert.equal(image.local, true)
})

// ---------------------------------------------------------------- 排版
await test('renderArticle 能排出 <section>，且不夹带 <script>', () => {
  const out = renderArticle({ content: '标题\n\n正文', themeId: 'hand' })
  assert.equal(out.ok, true)
  assert.ok(out.html.includes('<section'), '应该以 section 包住正文')
  assert.ok(!out.html.includes('<script'), '不应该有 script')
})

await test('四套主题都能渲染', () => {
  for (const themeId of THEMES) {
    const out = renderArticle({ content: '标题\n\n正文', themeId })
    assert.equal(out.ok, true, `${themeId} 应该能渲染`)
    assert.equal(out.themeId, themeId, `${themeId} 应该用指定主题`)
    assert.ok(out.html.includes('<section'), `${themeId} 应该输出 section`)
  }
})

await test('无效的参考版式回落到自动设计，仍返回 ok:true', () => {
  const out = renderArticle({ content: '标题\n\n正文', template: {} })
  assert.equal(out.ok, true)
  assert.equal(out.mode, 'auto')
  assert.ok(out.fallback, '应该告诉调用方发生了回落')
  assert.equal(out.fallback.reason, 'template-invalid')
})

// ---------------------------------------------------------------- 公众号清洗
await test('sanitize 去掉 script、onclick 与 class', () => {
  const dirty = '<script>alert(1)</script><p class="x" onclick="y">hi</p>'
  const clean = sanitize(dirty)
  assert.ok(!/script/i.test(clean), '不应该留下 script')
  assert.ok(!/onclick/i.test(clean), '不应该留下 onclick')
  assert.ok(!/\bclass=/i.test(clean), '不应该留下 class')
  assert.ok(clean.includes('hi'), '正文文字要保留')
})

await test('fillDataSrc 把懒加载的 data-src 回填成 src', () => {
  const out = fillDataSrc('<img data-src="https://x.com/a.png">')
  assert.ok(out.includes('src="https://x.com/a.png"'), '应该出现真正的 src')
})

await test('validate 对本地图片给出 local-images 提醒', () => {
  const warnings = validate('<section><p>图</p><img src="/Users/x/a.png"></section>')
  const hit = warnings.find((w) => w.code === 'local-images')
  assert.ok(hit, '应该提醒本地图片还没上传')
  assert.ok(hit.message, '提醒要有人能看懂的话')
})

// ---------------------------------------------------------------- 长文版式
const STYLE_TPL = {
  version: 2,
  kind: 'style',
  tokens: {
    paper: '#ffffff',
    ink: '#222222',
    muted: '#888888',
    accent: '#aa3333',
    accentSoft: '#f6eeee',
    rule: '#dddddd',
    fontBody: 'PingFang SC, sans-serif',
    bodySize: 16,
    lineHeight: 1.8,
    letterSpacing: 0.5,
    textAlign: 'left',
    titleSize: 22,
    gap: 20,
  },
  units: {
    paragraph: { html: '<p style="margin:0 0 20px;color:#222222;">{{TEXT}}</p>' },
    heading: [{ level: 2, html: '<h2 style="color:#aa3333;font-size:22px;">{{TEXT}}</h2>' }],
  },
}

await test('HTML 输入：标题层级、列表、分隔线、落款都能按原结构解析', () => {
  const parsed = parseContent(
    '<h2>小标题</h2><p>文：十六</p><p>第一段</p><ul><li>甲</li><li>乙</li></ul><hr><h3>三级标题</h3><p>第二段</p>',
    { format: 'html' },
  )
  assert.equal(parsed.ok, true)
  assert.equal(parsed.doc.title, '小标题')
  assert.equal(parsed.doc.byline, '文：十六')
  const types = parsed.doc.blocks.map((b) => b.type)
  assert.deepEqual(types, ['paragraph', 'list', 'divider', 'heading', 'paragraph'])
  const list = parsed.doc.blocks.find((b) => b.type === 'list')
  assert.deepEqual(list.items, ['甲', '乙'])
  const heading = parsed.doc.blocks.find((b) => b.type === 'heading')
  assert.equal(heading.level, 3)
})

await test('样式模板：整篇连续渲染，标题/列表/图片都套学到的样式', () => {
  const out = renderArticle({
    format: 'html',
    content:
      '<h1>秋天的茶</h1><p>文：十六</p><h2>小标题</h2><p>第一段</p><ul><li>甲</li><li>乙</li></ul>' +
      '<blockquote>引用一句</blockquote><hr><p><img src="https://x.com/a.png" alt="图"></p>',
    template: STYLE_TPL,
    options: { byline: '文：十六' },
  })
  assert.equal(out.ok, true)
  assert.equal(out.mode, 'template')
  assert.equal(out.templateKind, 'style')
  assert.equal(out.title, '秋天的茶')
  assert.ok(out.html.includes('小标题'), '应该有小标题')
  assert.ok(out.html.includes('color:#aa3333'), '标题应该用学到的绿色/强调色')
  assert.ok(out.html.includes('甲') && out.html.includes('乙'), '列表项要保留')
  assert.ok(out.html.includes('https://x.com/a.png'), '图片地址要保留')
  assert.ok(!out.html.includes('{{TEXT}}'), '槽位必须全部替换')
  assert.ok(!out.html.includes('{{SRC}}'), '图片槽位也必须替换')
})

await test('样式模板：署名优先用正文落款，showTitle/showByline 能关掉', () => {
  const content = '<h1>文章标题</h1><p>文：某人</p><p>正文一段。</p>'
  const shown = renderArticle({ format: 'html', content, template: STYLE_TPL, options: { byline: '文：十六' } })
  assert.equal(shown.ok, true)
  assert.ok(shown.html.includes('某人'), '正文里的落款应该优先')
  assert.ok(!shown.html.includes('文：十六'), '不应该覆盖成设置里的默认署名')
  const hidden = renderArticle({
    format: 'html',
    content,
    template: STYLE_TPL,
    options: { byline: '文：十六', showTitle: false, showByline: false },
  })
  assert.ok(!hidden.html.includes('文章标题'), 'showTitle:false 时正文里不出现标题')
  assert.ok(!hidden.html.includes('某人'), 'showByline:false 时不出现署名')
})

await test('老卡片模板仍走卡片渲染，不受长文模板影响', () => {
  const cardTpl = {
    version: 1,
    card: {
      html: '<section><h2>{{TITLE}}</h2><p>{{BYLINE}}</p><!-- __LINES__ --></section>',
      lineUnit: '<p style="margin:0 0 8px;">{{LINE}}</p>',
    },
    head: [],
    separators: [],
    tail: [],
  }
  const out = renderArticle({ content: '标题\n\n第一段\n\n第二段', template: cardTpl })
  assert.equal(out.ok, true)
  assert.equal(out.templateKind, 'card')
  assert.ok(out.html.includes('标题'))
  assert.ok(out.html.includes('第一段'))
})

// ---------------------------------------------------------------- 汇总
const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} 通过`)
if (failed.length) {
  console.error(`\n失败 ${failed.length} 条：`)
  for (const item of failed) console.error(`  - ${item.name}`)
  process.exit(1)
}
