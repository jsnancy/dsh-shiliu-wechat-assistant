// 十六公众号助手 · Host 半边
//
// 对用户：粘贴一段内容 →（可选）给一篇你觉得排得好看的历史文章 → 生成草稿。
// 对模型：几个工具，能排版、能存草稿、能学版式、能看登录状态。
//
// 这里不碰浏览器细节（那是 browser.js 的事），只负责把内容、版式、账号设置串起来。

import { promises as fs } from 'node:fs'
import { createHash } from 'node:crypto'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { readSettings, writeSettings, DEFAULT_SETTINGS } from './config.js'
import { ensureDirs, listTemplates, readTemplate, saveTemplate, deleteTemplate, saveRender, summarize as summarizeTemplate } from './store.js'
import { readHistory, addHistory, summarize as summarizeHistory, getHistory, deleteHistory } from './history.js'
import { beginProgress, reportProgress, finishProgress, failProgress, readProgress, progressBusy } from './progress.js'
import { renderArticle, themeList, splitEntries } from './render.js'
import { buildTemplate, saveDraft, loginStatus, ensureLogin, listCovers, readAlbums } from './browser.js'
import { uploadsDir } from './paths.js'

export const inject = ['webServer', 'tools']

const BASE = '/shiliu'
const PANEL = 'dsh-shiliu-wechat-assistant'
const PKG_ROOT = fileURLToPath(new URL('..', import.meta.url))
const MAX_BODY = 16 * 1024 * 1024

const textBlock = (text) => [{ type: 'text', text: String(text || '') }]

// ---------------------------------------------------------------- 小工具
function json(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  res.end(body)
}

function fail(res, status, code, message) {
  return json(res, status, { ok: false, error: { code, message } })
}

async function readJsonBody(req, max = MAX_BODY) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > max) {
      const err = new Error('内容太大，先精简一下再试。')
      err.statusCode = 413
      throw err
    }
    chunks.push(chunk)
  }
  if (!chunks.length) return {}
  const text = Buffer.concat(chunks).toString('utf8')
  if (!text.trim()) return {}
  try {
    return JSON.parse(text)
  } catch {
    const err = new Error('请求格式不对。')
    err.statusCode = 400
    throw err
  }
}

function sendAsset(res, file, type) {
  return fs
    .readFile(file)
    .then((buffer) => {
      res.writeHead(200, {
        'content-type': type,
        'cache-control': 'public, max-age=86400',
        'content-length': buffer.length,
      })
      res.end(buffer)
    })
    .catch(() => fail(res, 404, 'not-found', '文件不存在'))
}

const MIME = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  woff2: 'font/woff2',
  ico: 'image/x-icon',
}

// ---------------------------------------------------------------- 图片暂存
const UPLOAD_URL = new RegExp(`^/uploads/([A-Za-z0-9_-]+\\.[a-z0-9]+)$`, 'i')

async function saveUploadedImage({ name, data }) {
  if (!data || typeof data !== 'string') throw new Error('图片数据是空的。')
  const m = data.match(/^data:image\/([a-z0-9.+-]+);base64,(.+)$/i)
  const payload = m ? m[2] : data
  const mime = m ? m[1].toLowerCase() : 'png'
  const buffer = Buffer.from(payload, 'base64')
  if (!buffer.length) throw new Error('图片解码失败。')
  if (buffer.length > 8 * 1024 * 1024) throw new Error('单张图片不要超过 8MB。')
  const ext = mime === 'jpeg' ? 'jpg' : mime === 'svg+xml' ? 'svg' : mime
  const hash = createHash('sha1').update(buffer).digest('hex').slice(0, 16)
  const id = `${hash}.${ext}`
  await fs.mkdir(uploadsDir(), { recursive: true })
  await fs.writeFile(join(uploadsDir(), id), buffer)
  return { id, url: `${BASE}/uploads/${id}`, bytes: buffer.length }
}

/** 从 HTML 里找出指向本插件暂存目录的图片，换成 { url, file } 交给 browser.js 上传。 */
async function collectLocalImages(html) {
  const out = []
  const re = new RegExp(`<img\\b[^>]*src="${BASE}/uploads/([^"]+)"`, 'gi')
  let m
  while ((m = re.exec(String(html || '')))) {
    const id = m[1]
    const file = join(uploadsDir(), id)
    try {
      await fs.access(file)
      out.push({ url: `${BASE}/uploads/${id}`, file, id })
    } catch {
      // 文件已经不在了，交给 browser.js 当作失败处理
    }
  }
  return out
}

// ---------------------------------------------------------------- 参考版式
async function learnTemplate(url, name) {
  let result
  try {
    result = await buildTemplate(url)
  } catch (err) {
    return {
      ok: false,
      reason: 'extract-failed',
      message: (err && err.message) || '这篇没读成：链接打不开，或者正文被限制访问。换一篇试试。',
    }
  }
  if (!result || !result.ok) {
    return { ok: false, reason: (result && result.reason) || 'extract-failed', message: (result && result.message) || '这篇没提取出可用的版式。' }
  }
  const { ok: _ok, ...record } = result
  const saved = await saveTemplate({
    ...record,
    name: name || (result.source && result.source.title) || '我的版式',
    source: {
      ...(result.source || {}),
      url,
      title: (result.source && result.source.title) || '',
      account: (result.source && result.source.account) || '',
    },
  })
  return { ok: true, template: saved, id: saved.id, name: saved.name }
}

async function loadTemplate(id) {
  if (!id) return null
  try {
    return await readTemplate(id)
  } catch {
    return null
  }
}

// ---------------------------------------------------------------- 排版
async function layout(args = {}) {
  const content = String(args.content || args.text || '')
  if (!content.trim()) {
    return { ok: false, reason: 'empty', message: '粘贴框还是空的，先把要发的内容放进来吧。' }
  }

  let template = null
  let reference = null
  if (args.referenceUrl) {
    const learned = await learnTemplate(String(args.referenceUrl).trim(), args.referenceName)
    if (learned.ok) {
      template = learned.template
      reference = { id: learned.id, name: learned.name, kind: 'learned', layoutKind: learned.template.kind || 'style' }
    } else {
      reference = { kind: 'failed', message: learned.message }
    }
  } else if (args.templateId) {
    template = await loadTemplate(String(args.templateId))
  }

  const settings = await readSettings()
  const rendered = renderArticle({
    content,
    format: args.format || 'auto',
    themeId: args.themeId || settings.defaultTheme,
    template,
    options: {
      title: args.title,
      showTitle: args.showTitle !== false,
      showByline: args.showByline !== false,
      byline: args.byline || settings.byline,
      footerNote: args.footerNote || undefined,
      digest: args.digest,
    },
  })

  if (!rendered.ok) return rendered

  const saved = await saveRender(rendered.html, {
    title: rendered.title,
    themeId: rendered.themeId,
    mode: rendered.mode,
    reference: reference || null,
  }).catch(() => null)

  return {
    ok: true,
    mode: rendered.mode,
    fallback: rendered.fallback || null,
    reference,
    themeId: rendered.themeId || null,
    themeName: rendered.themeName || null,
    templateId: template ? template.id : null,
    templateKind: template ? template.kind || (template.card ? 'card' : 'style') : null,
    html: rendered.html,
    title: args.title || rendered.title,
    digest: args.digest || rendered.digest,
    warnings: rendered.warnings || [],
    cover: args.coverUrl ? String(args.coverUrl) : rendered.cover || '',
    shape: rendered.shape || null,
    stats: rendered.stats || null,
    file: saved ? saved.path : '',
    doc: rendered.doc,
  }
}

// ---------------------------------------------------------------- 存草稿
async function composeDraft(args = {}) {
  const settings = await readSettings()
  const plan = await layout(args)
  if (!plan.ok) return plan

  const title = String(args.title || plan.title || '').trim().slice(0, 64)
  const author = String(args.author || settings.author || '').trim().slice(0, 8)
  const albumTitle = String(args.albumTitle || settings.album || '').trim()
  const original = args.original !== undefined ? !!args.original : settings.original
  const digest = String(args.digest || plan.digest || '').slice(0, 120)
  const byline = String(args.byline || settings.byline || '')
  const coverMode = String(args.coverMode || settings.coverMode || 'auto')
  const coverUrl = String(args.coverUrl || plan.cover || '')
  const coverRequested = coverMode !== 'none' && !!coverUrl

  const localImages = await collectLocalImages(plan.html)

  beginProgress({ title, kind: 'draft' })
  reportProgress({ key: 'plan', label: '排版完成', percent: 8 })

  let result
  try {
    result = await saveDraft({
      html: plan.html,
      title,
      digest,
      cover: coverMode === 'none' ? null : { url: coverUrl, mode: coverMode },
      author,
      album: albumTitle,
      original,
      localImages,
      waitMs: Math.max(20000, Number(args.waitSeconds) || 180) * 1000,
      headed: !!args.headed,
      onProgress: (p) => reportProgress(p),
    })
  } catch (err) {
    failProgress(err)
    const message = (err && err.message) || '存草稿时出错了'
    await addHistory({
      kind: 'draft',
      ok: false,
      title,
      category: plan.themeName || plan.templateId || '',
      author,
      album: albumTitle,
      itemCount: (plan.doc && plan.doc.blocks ? plan.doc.blocks.length : 0),
      text: String(args.content || '').slice(0, 4000),
      html: plan.html,
      reason: 'exception',
      message,
    }).catch(() => {})
    return { ok: false, reason: 'exception', message }
  }

  const ok = !!(result && result.ok)
  if (ok) {
    finishProgress({ ok: true, title, appmsgid: result.appmsgid || '' })
    await writeSettings({ lastAuth: { loggedIn: true, at: new Date().toISOString() }, onboarded: true }).catch(() => {})
  } else {
    finishProgress({ ok: false, title, reason: result && result.reason })
  }

  await addHistory({
    kind: 'draft',
    ok,
    title,
    category: plan.themeName || plan.templateId || '',
    author,
    album: albumTitle,
    itemCount: (plan.doc && plan.doc.blocks ? plan.doc.blocks.length : 0),
    text: String(args.content || '').slice(0, 4000),
    cover: coverUrl ? { url: coverUrl } : null,
    templateId: plan.templateId || '',
    templateName: plan.themeName || '',
    html: plan.html,
    reason: (result && result.reason) || '',
    message: (result && result.message) || '',
    appmsgid: (result && result.appmsgid) || '',
  }).catch(() => {})

  if (!ok) {
    return {
      ok: false,
      reason: (result && result.reason) || 'save-failed',
      message: (result && result.message) || '草稿没存成，再试一次。',
      result,
    }
  }

  // 有些问题不影响「草稿存下来了」，但用户打开后台会看到，得明说。
  const warnings = [...(plan.warnings || [])]
  const images = (result && result.images) || null
  if (localImages.length && images && !images.ok) {
    warnings.push({
      code: 'images-upload-failed',
      message: '正文里的图片没能传进公众号，草稿里会显示不出来：可以到后台重新上传这几张图。',
    })
  }
  const coverResult = (result && result.cover) || null
  if (coverRequested && !(coverResult && coverResult.ok)) {
    warnings.push({
      code: 'cover-not-set',
      message: '封面没自动设上：到公众号后台点「封面」挑一张就行。',
    })
  }

  return {
    ok: true,
    title,
    author,
    album: albumTitle,
    original,
    appmsgid: result.appmsgid || '',
    url: result.url || 'https://mp.weixin.qq.com/',
    cover: coverResult,
    images,
    html: plan.html,
    warnings,
    stats: plan.stats || null,
  }
}

// ---------------------------------------------------------------- 工具
const THEMES = () => themeList()

const TOOLS = [
  {
    name: 'shiliu_layout',
    description:
      '把一段内容排成公众号版式，只预览不存草稿。content 是用户粘贴的原文（纯文本或 HTML），可以给 referenceUrl（任何一篇排得好看的历史文章）让它照着排；不给就自动设计版式。返回可直接用的 HTML、标题、摘要和提醒。',
    parameters: {
      type: 'object',
      properties: {
        content: { type: 'string', description: '要排版的内容原文。' },
        format: { type: 'string', enum: ['auto', 'text', 'html'], description: '内容格式，默认自动判断。' },
        referenceUrl: { type: 'string', description: '可选：参考文章链接（mp.weixin.qq.com）。' },
        templateId: { type: 'string', description: '可选：用已保存的参考版式 id。' },
        themeId: { type: 'string', enum: ['hand', 'letter', 'clean', 'ink'], description: '可选：自动排版时用的主题。' },
        title: { type: 'string', description: '可选：指定文章标题；不给会自动从内容里取。' },
        digest: { type: 'string', description: '可选：指定摘要。' },
        byline: { type: 'string', description: '可选：覆盖默认落款；传空字符串表示不落款。' },
        showTitle: { type: 'boolean', description: '可选：正文里要不要再出现一次大标题，默认要。' },
        showByline: { type: 'boolean', description: '可选：要不要署名，默认要。' },
        coverUrl: { type: 'string', description: '可选：指定封面图地址。' },
      },
      required: ['content'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          mode: { type: 'string' },
          title: { type: 'string' },
          digest: { type: 'string' },
          html: { type: 'string' },
          warnings: { type: 'array' },
        },
        required: ['ok'],
      },
      render(args, value) {
        const v = value || {}
        if (!v.ok) return textBlock(`没排出来：${v.message || v.reason || '未知原因'}`)
        const warn = (v.warnings || []).length ? `\n提醒：${v.warnings.map((w) => w.message).join('；')}` : ''
        const themeName = v.themeName && typeof v.themeName === 'object' ? v.themeName.zh || v.themeName.en || '' : v.themeName || ''
        const modeLabel = v.mode === 'template' ? (v.templateKind === 'card' ? '卡片版式' : '长文版式') : '自动设计 · ' + themeName
        return textBlock(
          `已排好《${v.title}》（${modeLabel}）\n标题：${v.title}\n摘要：${v.digest || '（空）'}${warn}\nHTML 共 ${(v.html || '').length} 字，可以直接存草稿。`,
        )
      },
    },
    async execute(args) {
      return layout(args || {})
    },
  },
  {
    name: 'shiliu_save_draft',
    description:
      '把内容排好版并直接存进公众号草稿箱（只存草稿，不发布）。参数和 shiliu_layout 相同，另外可以指定作者、合集、是否原创、封面。用户最后只需要去公众号后台点发布。',
    parameters: {
      type: 'object',
      properties: {
        content: { type: 'string', description: '要发布的内容原文。' },
        format: { type: 'string', enum: ['auto', 'text', 'html'] },
        referenceUrl: { type: 'string', description: '可选：参考文章链接。' },
        templateId: { type: 'string', description: '可选：已保存的版式 id。' },
        themeId: { type: 'string', enum: ['hand', 'letter', 'clean', 'ink'] },
        title: { type: 'string' },
        digest: { type: 'string' },
        author: { type: 'string', description: '公众号后台的作者名，最多 8 个字。' },
        albumTitle: { type: 'string', description: '要归入的合集名，留空就不归类。' },
        original: { type: 'boolean', description: '是否声明原创，默认按账号设置。' },
        coverMode: { type: 'string', enum: ['auto', 'none'], description: '封面：auto 用正文首图，none 不设。' },
        coverUrl: { type: 'string', description: '可选：指定一张素材库封面图的地址。' },
        byline: { type: 'string', description: '可选：覆盖默认落款；传空字符串表示不落款。' },
        showTitle: { type: 'boolean', description: '可选：正文里要不要再出现一次大标题，默认要。' },
        showByline: { type: 'boolean', description: '可选：要不要署名，默认要。' },
        waitSeconds: { type: 'number', description: '等待扫码登录的秒数，默认 180。' },
      },
      required: ['content'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: { ok: { type: 'boolean' }, title: { type: 'string' }, appmsgid: { type: 'string' }, url: { type: 'string' } },
        required: ['ok'],
      },
      render(args, value) {
        const v = value || {}
        if (!v.ok) return textBlock(`没存成：${v.message || v.reason || '未知原因'}`)
        return textBlock(`已经存进公众号草稿箱了：\n标题：${v.title}\n作者：${v.author || '（未填）'}${v.album ? `\n合集：${v.album}` : ''}\n去公众号后台点「发布」就行。`)
      },
    },
    async execute(args) {
      return composeDraft(args || {})
    },
  },
  {
    name: 'shiliu_reference',
    description:
      '从一篇已发布的公众号文章里学版式：字体、段落、标题、引用、图片的样式和装饰都会学，重复卡片结构也能识别。存成可复用的参考版式，之后排版时传 referenceUrl 或 templateId 就能照着排。',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: '文章链接（mp.weixin.qq.com）。' },
        name: { type: 'string', description: '可选：给这个版式起个名字。' },
      },
      required: ['url'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', properties: { ok: { type: 'boolean' }, id: { type: 'string' }, name: { type: 'string' } }, required: ['ok'] },
      render(args, value) {
        const v = value || {}
        if (!v.ok) return textBlock(`没学到：${v.message || v.reason || '这篇没读出可用的版式'}`)
        const kind = v.template && v.template.kind === 'card' ? '卡片版式' : '长文版式'
        return textBlock(`已存成参考版式：${v.name}（${v.id}）· ${kind}`)
      },
    },
    async execute(args) {
      const url = String((args && args.url) || '').trim()
      if (!/^https?:\/\//.test(url)) throw new Error('url 必填，而且要是 http(s) 链接')
      return learnTemplate(url, args && args.name)
    },
  },
  {
    name: 'shiliu_list_templates',
    description: '列出已经保存的参考版式。',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: {
      schema: { type: 'object', properties: { templates: { type: 'array' } }, required: ['templates'] },
      render(args, value) {
        const list = (value && value.templates) || []
        if (!list.length) return textBlock('还没有参考版式。给一篇你觉得排得好看的历史文章，我就能学。')
        return textBlock(list.map((t, i) => `${i + 1}. ${t.name}（${t.id}）`).join('\n'))
      },
    },
    async execute() {
      return { templates: await listTemplates() }
    },
  },
  {
    name: 'shiliu_settings',
    description:
      '读或改账号设置：署名、作者名、默认合集、是否默认原创、默认版式、封面策略、界面语言与明暗。action 为 get 或 set，set 时在 patch 里给要改的字段。',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['get', 'set'] },
        patch: {
          type: 'object',
          properties: {
            byline: { type: 'string' },
            author: { type: 'string' },
            album: { type: 'string' },
            original: { type: 'boolean' },
            defaultTheme: { type: 'string', enum: ['hand', 'letter', 'clean', 'ink'] },
            coverMode: { type: 'string', enum: ['auto', 'none'] },
            lang: { type: 'string', enum: ['zh', 'en'] },
            themeMode: { type: 'string', enum: ['system', 'light', 'dark'] },
          },
        },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', properties: { settings: { type: 'object' } }, required: ['settings'] },
      render(args, value) {
        const s = (value && value.settings) || {}
        return textBlock(`当前设置：\n署名：${s.byline || '（空）'}\n作者：${s.author || '（空）'}\n默认合集：${s.album || '（不归类）'}\n默认原创：${s.original ? '是' : '否'}\n默认版式：${s.defaultTheme}\n封面：${s.coverMode === 'none' ? '不设' : '正文首图'}`)
      },
    },
    async execute(args) {
      const action = args && args.action
      if (action === 'set') {
        const patch = (args && args.patch) || {}
        const settings = await writeSettings(patch)
        return { settings }
      }
      return { settings: await readSettings() }
    },
  },
  {
    name: 'shiliu_login_status',
    description: '检查公众号后台是否还处于登录状态（不会打开浏览器），需要登录时可传入 login=true 发起扫码。',
    parameters: {
      type: 'object',
      properties: { login: { type: 'boolean' }, waitSeconds: { type: 'number' } },
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object', properties: { loggedIn: { type: 'boolean' } }, required: ['loggedIn'] },
      render(args, value) {
        const v = value || {}
        return textBlock(v.loggedIn ? '公众号后台是登录着的，可以直接存草稿。' : '还没登录公众号后台。第一次存草稿时会弹出浏览器让你扫码。')
      },
    },
    async execute(args) {
      if (args && args.login) {
        const result = await ensureLogin({ waitMs: Math.max(30000, Number(args.waitSeconds) || 180) * 1000 })
        await writeSettings({ lastAuth: { loggedIn: !!result.loggedIn, at: new Date().toISOString() } }).catch(() => {})
        return { loggedIn: !!result.loggedIn }
      }
      const settings = await readSettings()
      const cached = settings.lastAuth
      const result = await loginStatus().catch(() => null)
      return { loggedIn: result ? !!result.loggedIn : !!(cached && cached.loggedIn), cached: !!cached }
    },
  },
  {
    name: 'shiliu_themes',
    description: '列出可选的自动排版主题。',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output: {
      schema: { type: 'object', properties: { themes: { type: 'array' } }, required: ['themes'] },
      render(args, value) {
        const list = (value && value.themes) || []
        return textBlock(list.map((t, i) => `${i + 1}. ${t.name.zh}（${t.id}）— ${t.desc.zh}`).join('\n'))
      },
    },
    async execute() {
      return { themes: THEMES() }
    },
  },
]

// ---------------------------------------------------------------- 访问校验
//
// 本插件的 HTTP 路由独立于 DSH 的 /api 通道。这里复用 DSH 的浏览器信任检查：
// Host/Origin 校验 + 签名 Cookie 认证。浏览器里打开的任意网页直接请求时，
// 要么因跨站被 403 拒绝，要么因带不上 DSH 的 HttpOnly/SameSite=Strict Cookie 而 401。
function guardRequest(ctx, req, res) {
  const connection = ctx.get('connection')
  if (connection) {
    const rejection = connection.requestRejection({ headers: req.headers })
    if (rejection === 401) {
      fail(res, 401, 'unauthorized', '没有登录凭证，刷新 DSH 页面后再试。')
      return false
    }
    if (rejection === 403) {
      fail(res, 403, 'forbidden', '拒绝跨站访问。')
      return false
    }
    return true
  }

  // 没有 connection 服务时退化为同源检查：只接受本机主机，拒绝外部 Origin。
  const origin = req.headers.origin
  const host = req.headers.host
  if (origin && origin !== `http://${host}` && origin !== `https://${host}`) {
    fail(res, 403, 'forbidden', '拒绝跨站访问。')
    return false
  }
  if (host && !/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host)) {
    fail(res, 403, 'forbidden', '只接受本机请求。')
    return false
  }
  return true
}

// ---------------------------------------------------------------- HTTP API
function createHandler(ctx) {
  return async function handler(req, res) {
    if (!guardRequest(ctx, req, res)) return
    const url = new URL(req.url || '/', 'http://localhost')
    const path = url.pathname.slice(BASE.length) || '/'
    const method = (req.method || 'GET').toUpperCase()

    try {
      // 静态资源
      if (method === 'GET' && path === '/icon.svg') return sendAsset(res, join(PKG_ROOT, 'icon.svg'), 'image/svg+xml')
      if (method === 'GET' && path === '/icon') return sendAsset(res, join(PKG_ROOT, 'icon.svg'), 'image/svg+xml')
      // 侧栏用的小图标：从主 logo 里那一枚图形导出来的位图（和「十六校审台」同一套尺寸规则）
      if (method === 'GET' && /^\/icon-\d+\.png$/.test(path)) {
        return sendAsset(res, join(PKG_ROOT, path.slice(1)), 'image/png')
      }
      if (method === 'GET' && path === '/logo.svg') return sendAsset(res, join(PKG_ROOT, 'logo.svg'), 'image/svg+xml')
      if (method === 'GET' && path === '/logo-dark.svg') return sendAsset(res, join(PKG_ROOT, 'logo-dark.svg'), 'image/svg+xml')
      if (method === 'GET' && /^\/fonts\/[A-Za-z0-9_.-]+\.woff2$/.test(path)) {
        return sendAsset(res, join(PKG_ROOT, 'fonts', path.slice('/fonts/'.length)), 'font/woff2')
      }

      // 暂存图片
      if (method === 'GET' && UPLOAD_URL.test(path)) {
        const id = path.match(UPLOAD_URL)[1]
        return sendAsset(res, join(uploadsDir(), id), MIME[extname(id).slice(1).toLowerCase()] || 'application/octet-stream')
      }

      if (method === 'GET' && path === '/api/status') {
        const settings = await readSettings()
        return json(res, 200, {
          ok: true,
          settings,
          themes: THEMES(),
          templates: await listTemplates(),
          loggedIn: !!(settings.lastAuth && settings.lastAuth.loggedIn),
          progress: readProgress(),
          busy: progressBusy(),
        })
      }

      if (method === 'GET' && path === '/api/themes') {
        return json(res, 200, { ok: true, themes: THEMES() })
      }

      if (method === 'POST' && path === '/api/layout') {
        const body = await readJsonBody(req)
        const result = await layout(body)
        return json(res, 200, result)
      }

      if (method === 'POST' && path === '/api/save') {
        if (progressBusy()) {
          return json(res, 200, { ok: false, reason: 'busy', message: '上一篇还在存，等它跑完再试。' })
        }
        const body = await readJsonBody(req)
        const result = await composeDraft(body)
        return json(res, 200, result)
      }

      if (method === 'POST' && path === '/api/reference') {
        const body = await readJsonBody(req)
        const result = await learnTemplate(String(body.url || '').trim(), body.name)
        return json(res, 200, result)
      }

      if (method === 'GET' && path === '/api/templates') {
        return json(res, 200, { ok: true, templates: await listTemplates() })
      }

      if (method === 'POST' && path === '/api/templates/delete') {
        const body = await readJsonBody(req)
        await deleteTemplate(String(body.id || ''))
        return json(res, 200, { ok: true })
      }

      if (method === 'GET' && path === '/api/settings') {
        return json(res, 200, { ok: true, settings: await readSettings() })
      }

      if (method === 'POST' && path === '/api/settings') {
        const body = await readJsonBody(req)
        const settings = await writeSettings(body.patch || body || {})
        return json(res, 200, { ok: true, settings })
      }

      if (method === 'POST' && path === '/api/login') {
        const body = await readJsonBody(req)
        const result = await ensureLogin({ waitMs: Math.max(30000, Number(body.waitSeconds) || 180) * 1000 })
        await writeSettings({ lastAuth: { loggedIn: !!result.loggedIn, at: new Date().toISOString() } }).catch(() => {})
        return json(res, 200, { ok: true, loggedIn: !!result.loggedIn })
      }

      if (method === 'GET' && path === '/api/login') {
        const settings = await readSettings()
        return json(res, 200, { ok: true, loggedIn: !!(settings.lastAuth && settings.lastAuth.loggedIn), cached: true })
      }

      if (method === 'POST' && path === '/api/upload') {
        const body = await readJsonBody(req)
        const items = Array.isArray(body.images) ? body.images : [{ name: body.name, data: body.data }]
        const saved = []
        for (const item of items.slice(0, 20)) {
          try {
            saved.push(await saveUploadedImage(item || {}))
          } catch (err) {
            saved.push({ error: (err && err.message) || '图片保存失败' })
          }
        }
        return json(res, 200, { ok: true, images: saved })
      }

      if (method === 'GET' && path === '/api/progress') {
        return json(res, 200, { ok: true, progress: readProgress() })
      }

      if (method === 'GET' && path === '/api/history') {
        const list = await readHistory()
        return json(res, 200, { ok: true, history: summarizeHistory(list) })
      }

      if (method === 'GET' && path === '/api/history/item') {
        const id = url.searchParams.get('id') || ''
        const item = await getHistory(id)
        if (!item) return fail(res, 404, 'not-found', '这条记录找不着了')
        return json(res, 200, { ok: true, item })
      }

      if (method === 'POST' && path === '/api/history/delete') {
        const body = await readJsonBody(req)
        return json(res, 200, { ok: true, deleted: await deleteHistory(String(body.id || '')) })
      }

      if (method === 'GET' && path === '/api/covers') {
        const result = await listCovers().catch((err) => ({ ok: false, message: (err && err.message) || '读封面失败' }))
        return json(res, 200, result)
      }

      if (method === 'GET' && path === '/api/albums') {
        const result = await readAlbums().catch((err) => ({ ok: false, message: (err && err.message) || '读合集失败' }))
        return json(res, 200, result)
      }

      return fail(res, 404, 'not-found', `没有这个接口：${path}`)
    } catch (err) {
      const status = (err && err.statusCode) || 500
      const message = (err && err.message) || String(err)
      if (status >= 500) console.warn('[shiliu] API 出错：', message)
      return fail(res, status, 'error', message)
    }
  }
}

export function apply(ctx) {
  // 把 ctx 传给 handler：每个请求都要用 ctx.get('connection') 做访问校验
  const handler = createHandler(ctx)
  ctx.effect(() => ctx.webServer.register({ kind: 'prefix', path: BASE, handler }), 'shiliu: http api')
  for (const tool of TOOLS) {
    ctx.effect(() => {
      try {
        return ctx.tools.register(tool)
      } catch (err) {
        console.warn(`[shiliu] 工具 ${tool.name} 注册失败：${(err && err.message) || err}`)
        return () => {}
      }
    }, `shiliu: tool ${tool.name}`)
  }
}

export { PANEL, BASE, DEFAULT_SETTINGS }
