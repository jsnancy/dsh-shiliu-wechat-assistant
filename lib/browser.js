// 浏览器能力：抓历史文章建模板、登录态检查、把排版灌进公众号编辑器存草稿。
// 只用 Playwright（profile 里已装），不引入任何 HTML 解析库——建档靠页面里的原生 DOM。
import { promises as fs } from 'node:fs'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { browserProfileDir, dshHome, dataDir } from './paths.js'
import { pageAnalyze } from './extract.js'

const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const CHROME_CANDIDATES = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
]

let playwrightMod = null
let queue = Promise.resolve()

/** 串行化浏览器操作：同一个 profile 目录不能被两个上下文同时占用。 */
function serial(fn) {
  const run = queue.then(fn, fn)
  queue = run.catch(() => {})
  return run
}

async function loadPlaywright() {
  if (playwrightMod) return playwrightMod
  const profileDir = process.env.DSH_PROFILE_DIR
  const candidates = [
    profileDir && join(profileDir, 'node_modules', 'playwright', 'index.mjs'),
    join(dshHome(), 'profiles', 'desktop', 'node_modules', 'playwright', 'index.mjs'),
  ].filter(Boolean)
  for (const p of candidates) {
    if (!existsSync(p)) continue
    try {
      playwrightMod = await import(pathToFileURL(p).href)
      return playwrightMod
    } catch {
      /* 继续试下一个 */
    }
  }
  try {
    playwrightMod = await import('playwright')
    return playwrightMod
  } catch {
    /* 落到报错 */
  }
  throw new Error(
    '找不到 Playwright。这个功能需要本机有 playwright（DeepSeek Harness 的 profile 里通常自带）。',
  )
}

function chromePath() {
  const override = process.env.SHILIU_CHROME || process.env.QYC_CHROME
  if (override && existsSync(override)) return override
  for (const p of CHROME_CANDIDATES) if (existsSync(p)) return p
  return null
}

async function launch({ headless = true, slowMo = 0 } = {}) {
  const { chromium } = await loadPlaywright()
  const userDataDir = browserProfileDir()
  await fs.mkdir(userDataDir, { recursive: true })
  const executablePath = chromePath()
  const options = {
    headless,
    userAgent: UA,
    viewport: { width: 1280, height: 900 },
    locale: 'zh-CN',
    ...(slowMo ? { slowMo } : {}),
    ...(executablePath ? { executablePath } : {}),
  }
  return chromium.launchPersistentContext(userDataDir, options)
}

// ---------------------------------------------------------------- 抓文章
async function fetchArticleHtml(url) {
  const resp = await fetch(url, {
    headers: {
      'user-agent': UA,
      accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'accept-language': 'zh-CN,zh;q=0.9',
    },
    redirect: 'follow',
  })
  if (!resp.ok) throw new Error(`抓取失败：HTTP ${resp.status}`)
  const html = await resp.text()
  if (!html.includes('js_content')) {
    throw new Error('抓到的页面里没有正文（链接可能失效、被限制，或不是公众号文章）')
  }
  return html
}

/** 从一篇历史文章提取排版模板。 */
export async function buildTemplate(url) {
  const html = await fetchArticleHtml(url)
  return serial(async () => {
    const ctx = await launch({ headless: true })
    try {
      const page = await ctx.newPage()
      // 公众号的排版样式在 res.wx.qq.com 的外链 CSS 里，正文的 class 靠这些样式
      // 才生效。setContent 注入时没有站点地址，`//res.wx.qq.com/...` 这种协议
      // 相对链接无法解析，排版会退回浏览器默认值（Times/16px）。补一个 <base>
      // 让外链样式表正常加载，抽到的字号、颜色、间距才是原文的。
      const origin = new URL(url).origin
      const based = /<base\s/i.test(html)
        ? html
        : html.replace(/<head([^>]*)>/i, `<head$1><base href="${origin}/">`)
      await page.setContent(based, { waitUntil: 'load', timeout: 45_000 }).catch((err) => {
        if (err?.name !== 'TimeoutError') throw err
      })
      const meta = await page.evaluate(() => {
        const pick = (sel) => {
          const el = document.querySelector(sel)
          return el ? (el.textContent || '').trim() : ''
        }
        return {
          title: pick('#activity-name') || pick('h1.rich_media_title') || pick('.rich_media_title'),
          author: pick('#js_name') || pick('.rich_media_meta_nickname'),
          account: pick('#js_name'),
        }
      })
      const result = await page.evaluate(pageAnalyze)
      if (!result.ok) throw new Error(result.error || '解析失败')
      const sample = result.sample || {}
      return {
        ok: true,
        version: 2,
        kind: result.kind || (result.card ? 'card' : 'style'),
        source: { url, title: meta.title, account: meta.account },
        tokens: result.tokens || null,
        units: result.units || null,
        head: result.head || [],
        card: result.card || null,
        separators: result.separators || [],
        tail: result.tail || [],
        stats: result.stats,
        sample: { ...sample, title: sample.title || meta.title },
        createdAt: new Date().toISOString(),
      }
    } finally {
      await ctx.close()
    }
  })
}

// ---------------------------------------------------------------- 登录态
// 注意：没扫码时微信也会写 slave_sid/bizuin/data_ticket 这类游客 cookie，
// 所以 cookie 不能当登录判据。唯一可靠信号是后台地址上的 token。
async function hasToken(page) {
  try {
    if (/[?&]token=\d+/.test(page.url())) return true
    // page.content() 在网络半死不活时可能一直挂着，等登录的循环就会出不来。
    // 给它套一层超时：这一次算「还没登录」，下一轮再看。
    const html = await Promise.race([
      page.content(),
      new Promise((resolve) => setTimeout(() => resolve(''), 5000)),
    ])
    return /[?&]token=\d+/.test(String(html || ''))
  } catch {
    return false
  }
}

/** 等登录（waitMs=0 只查一次）。登录成功后微信号才会把 token 带进后台地址。 */
async function waitForLogin(page, waitMs = 0) {
  const deadline = Date.now() + waitMs
  for (;;) {
    if (await hasToken(page)) return { loggedIn: true, token: await extractToken(page) }
    if (Date.now() >= deadline) return { loggedIn: false, token: '' }
    await page.waitForTimeout(1500)
  }
}

/** 只读检查登录态（不弹窗）。 */
export async function loginStatus() {
  return serial(async () => {
    const ctx = await launch({ headless: true })
    try {
      const page = ctx.pages()[0] || (await ctx.newPage())
      await page.goto('https://mp.weixin.qq.com/', { waitUntil: 'domcontentloaded', timeout: 30000 })
      await page.waitForTimeout(1200)
      const { loggedIn, token } = await waitForLogin(page, 0)
      return { loggedIn, token, profileDir: browserProfileDir() }
    } finally {
      await ctx.close()
    }
  })
}

/**
 * 打开一个可见浏览器等用户扫码。返回 { loggedIn, token }。
 * 已登录时立即返回。
 */
export async function ensureLogin({ waitMs = 180000 } = {}) {
  return serial(async () => {
    const ctx = await launch({ headless: false })
    try {
      const page = ctx.pages()[0] || (await ctx.newPage())
      await page.goto('https://mp.weixin.qq.com/', { waitUntil: 'domcontentloaded', timeout: 45000 })
      await page.waitForTimeout(1500)
      const { loggedIn, token } = await waitForLogin(page, waitMs)
      return { loggedIn, token }
    } finally {
      await ctx.close()
    }
  })
}

async function extractToken(page) {
  const direct = /[?&]token=(\d+)/.exec(page.url())
  if (direct) return direct[1]
  try {
    const html = await page.content()
    const m = /[?&]token=(\d+)/.exec(html)
    return m ? m[1] : ''
  } catch {
    return ''
  }
}

// ---------------------------------------------------------------- 素材库
/**
 * 素材库图片列表（封面从这里挑）。需登录。
 * 返回 { ok, token, items:[{fileId,name,url,updateTime,groupName}], groups:[{id,name,count}], raw }
 */
export async function listMaterials({ waitMs = 0, headed = false } = {}) {
  return serial(async () => {
    const ctx = await launch({ headless: !headed })
    const page = ctx.pages()[0] || (await ctx.newPage())
    try {
      await page.goto('https://mp.weixin.qq.com/', { waitUntil: 'domcontentloaded', timeout: 45000 })
      await page.waitForTimeout(1500)
      const { loggedIn, token } = await waitForLogin(page, waitMs)
      if (!loggedIn) return { ok: false, reason: 'not-logged-in', message: '公众号还没登录（扫码后重试）' }

      const raw = await page.evaluate(async (tk) => {
        const urls = [
          `https://mp.weixin.qq.com/cgi-bin/filepage?type=2&begin=0&count=60&token=${tk}&lang=zh_CN`,
          `https://mp.weixin.qq.com/cgi-bin/filepage?type=2&begin=0&count=60&action=list_group&token=${tk}&lang=zh_CN`,
        ]
        const out = []
        for (const url of urls) {
          try {
            const resp = await fetch(url, { credentials: 'include' })
            const text = await resp.text()
            let json = null
            try {
              json = JSON.parse(text)
            } catch {
              /* not json */
            }
            out.push({ url, status: resp.status, json, head: text.slice(0, 300) })
            if (json && (json.file_item || json.file_page || json.app_msg_list)) break
          } catch (err) {
            out.push({ url, error: String((err && err.message) || err) })
          }
        }
        return out
      }, token)

      const hit = raw.find((r) => r.json) || null
      const payload = hit && hit.json ? hit.json : null
      const list = (payload && (payload.file_item || payload.file_page || payload.app_msg_list)) || []
      const items = []
      for (const it of list) {
        const fileId = it.file_id || it.fileid || it.app_id || it.id || ''
        const name = it.name || it.title || it.file_name || ''
        const url = it.cdn_url || it.file_url || it.url || it.cover || ''
        if (!url) continue
        items.push({
          fileId: String(fileId),
          name: String(name),
          url: String(url),
          updateTime: Number(it.update_time || it.create_time || 0) || 0,
        })
      }
      return { ok: true, token, items, count: items.length, raw }
    } finally {
      await ctx.close()
    }
  })
}

/**
 * 素材库里的分组（你的「冬-首图」「春-首图」这种）。
 * 微信这一步是页面渲染的，用 DOM 抓比猜接口稳。
 */
export async function listMaterialGroups({ waitMs = 0 } = {}) {
  return serial(async () => {
    const ctx = await launch({ headless: true })
    const page = ctx.pages()[0] || (await ctx.newPage())
    try {
      await page.goto('https://mp.weixin.qq.com/', { waitUntil: 'domcontentloaded', timeout: 45000 })
      await page.waitForTimeout(1500)
      const { loggedIn, token } = await waitForLogin(page, waitMs)
      if (!loggedIn) return { ok: false, reason: 'not-logged-in', message: '公众号还没登录（扫码后重试）' }
      await page.goto(
        `https://mp.weixin.qq.com/cgi-bin/filepage?t=media/appmsg_edit&type=2&token=${token}&lang=zh_CN`,
        { waitUntil: 'domcontentloaded', timeout: 60000 },
      )
      await page.waitForTimeout(3500)
      const groups = await page.evaluate(() => {
        const out = []
        const seen = new Set()
        for (const el of document.querySelectorAll('a,li,span,div')) {
          const text = (el.textContent || '').trim()
          const m = /^(.{1,12})\s*[（(](\d+)[）)]$/.exec(text)
          if (!m) continue
          const name = m[1].trim()
          if (!name || seen.has(name)) continue
          if (el.querySelector('a,li,div,span')) continue
          seen.add(name)
          out.push({ name, count: Number(m[2]) })
        }
        return out.slice(0, 40)
      })
      return { ok: true, token, groups }
    } finally {
      await ctx.close()
    }
  })
}

// ---------------------------------------------------------------- 存草稿
const EDITOR_URL = (token) =>
  `https://mp.weixin.qq.com/cgi-bin/appmsg?t=media/appmsg_edit&action=edit&type=10&isNew=1&token=${token}&lang=zh_CN`

/** 素材库图片 URL 里的 KEY 段（缩略图用它匹配，不用整条 URL）。 */
function coverKey(url) {
  try {
    // 两种形态都见过：
    //   /mmbiz_png/<HASH>/<KEY>/0      → 取 KEY
    //   /mmbiz_png/<HASH+KEY>/640      → 取最长的那段（同一批上传的图前 35 字符会重复，截短会选错图）
    const segs = new URL(url).pathname.split('/').filter(Boolean)
    const id = segs.find((s) => s.length > 40) || segs[segs.length - 2] || segs[0] || ''
    return id.slice(0, 64)
  } catch {
    return ''
  }
}

/**
 * 把本地暂存图片传到公众号（编辑器页有 token 和登录态，直接调后台的上传接口）。
 * 上传成功返回的 cdnUrl 是 mmbiz.qpic.cn 地址，可以写进正文，也可以拿去当封面。
 */
async function uploadImages(page, token, images) {
  const payload = []
  for (const img of images) {
    try {
      const buffer = await fs.readFile(img.file)
      if (buffer.length > 8 * 1024 * 1024) {
        payload.push({ id: img.id, url: img.url, ok: false, reason: 'too-large' })
        continue
      }
      const ext = String(img.id.split('.').pop() || 'png').toLowerCase()
      const mime =
        ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'gif' ? 'image/gif' : ext === 'webp' ? 'image/webp' : 'image/png'
      payload.push({ id: img.id, url: img.url, ok: true, name: img.id, mime, base64: buffer.toString('base64') })
    } catch {
      payload.push({ id: img.id, url: img.url, ok: false, reason: 'read-failed' })
    }
  }
  if (!payload.some((x) => x.ok)) return { ok: false, images: payload }

  const results = await page.evaluate(async ({ token, items }) => {
    const normalize = (value) => {
      const text = String(value || '').trim()
      if (!text) return ''
      if (/^https?:\/\//i.test(text)) return text
      if (text.startsWith('//')) return `https:${text}`
      if (text.startsWith('/')) return `https://mmbiz.qpic.cn${text}`
      return text
    }
    const out = []
    for (const item of items) {
      if (!item.ok) {
        out.push(item)
        continue
      }
      try {
        const bin = atob(item.base64)
        const bytes = new Uint8Array(bin.length)
        for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i)

        const endpoints = [
          `https://mp.weixin.qq.com/cgi-bin/filetransfer?action=upload_material&f=json&ajax=1&token=${token}&lang=zh_CN&t=${Date.now()}`,
          `https://mp.weixin.qq.com/cgi-bin/uploadimg2cdn?lang=zh_CN&token=${token}&action=uploadimage&f=json`,
        ]

        let cdnUrl = ''
        let lastText = ''
        for (const endpoint of endpoints) {
          try {
            const fd = new FormData()
            fd.append('file', new Blob([bytes], { type: item.mime }), item.name)
            const resp = await fetch(endpoint, { method: 'POST', body: fd, credentials: 'include' })
            const text = await resp.text()
            lastText = text
            let data = null
            try {
              data = JSON.parse(text)
            } catch {
              data = null
            }
            const cdn = data && (data.cdn_url || (typeof data.url === 'string' ? data.url : ''))
            if (cdn) {
              cdnUrl = normalize(cdn)
              break
            }
          } catch (err) {
            lastText = String(err)
          }
        }
        out.push({ id: item.id, url: item.url, ok: !!cdnUrl, cdnUrl, text: cdnUrl ? '' : lastText.slice(0, 160) })
      } catch (err) {
        out.push({ id: item.id, url: item.url, ok: false, reason: String(err) })
      }
    }
    return out
  }, { token, items: payload })

  return { ok: results.some((x) => x.ok), images: results }
}

/**
 * 把正文灌进公众号编辑器并存成草稿。
 * 标题、正文、摘要、封面（可选）都自动填好，最后点「保存为草稿」。
 * localImages 里的本地图片会先上传到公众号，再把正文里的本地地址替换成 mmbiz 地址。
 */
export async function saveDraft({
  html,
  title,
  digest = '',
  cover = null,
  author = '',
  album = '',
  original = false,
  localImages = [],
  waitMs = 180000,
  headed = false,
  onProgress = () => {},
}) {
  return serial(async () => {
    const step = (key, label, percent) => {
      try {
        onProgress({ key, label, percent })
      } catch {
        /* 进度上报失败不影响干活 */
      }
    }

    step('launch', '打开公众号后台', 4)
    const ctx = await launch({ headless: !headed })
    const page = ctx.pages()[0] || (await ctx.newPage())
    try {
      await page.goto('https://mp.weixin.qq.com/', { waitUntil: 'domcontentloaded', timeout: 45000 })
      await page.waitForTimeout(1500)
      step('login', '确认登录状态', 10)
      const { loggedIn, token } = await waitForLogin(page, waitMs)
      if (!loggedIn) {
        return { ok: false, reason: 'not-logged-in', message: '没有登录：请在打开的窗口里扫码，然后再试一次。' }
      }

      step('editor', '打开图文编辑器', 18)
      await page.goto(EDITOR_URL(token), { waitUntil: 'domcontentloaded', timeout: 60000 })
      await page.waitForTimeout(9000)

      step('title', '填文章标题', 30)
      const titleFilled = await fillTitle(page, title)

      let uploadResult = null
      let workingHtml = html
      if (localImages && localImages.length) {
        step('upload', '把正文图片传到公众号', 34)
        uploadResult = await uploadImages(page, token, localImages)
        if (uploadResult && uploadResult.ok) {
          for (const item of uploadResult.images) {
            if (item.ok && item.cdnUrl && item.url) workingHtml = workingHtml.split(item.url).join(item.cdnUrl)
          }
          if (cover && cover.url) {
            const hit = uploadResult.images.find((x) => x.ok && x.url === cover.url)
            if (hit) cover = { ...cover, url: hit.cdnUrl }
          }
        }
      }

      step('body', '把排好的正文灌进编辑器', 38)
      const injected = await injectHtml(page, workingHtml)
      if (!injected.ok) {
        return { ok: false, reason: injected.reason, message: injected.message, token, titleFilled }
      }
      await page.waitForTimeout(1500)

      step('digest', '填摘要', 50)
      const digestFilled = digest ? await fillDigest(page, digest) : false
      step('author', '填作者', 56)
      const authorFilled = author ? await fillAuthor(page, author) : false
      let originalResult = { ok: false, skipped: true }
      if (original) {
        step('original', '声明原创', 62)
        originalResult = await applyOriginal(page, { author })
        await page.waitForTimeout(1200)
      }
      let albumResult = { ok: false, skipped: true }
      if (album) {
        step('album', '归入合集', 68)
        albumResult = await applyAlbum(page, album)
        await page.waitForTimeout(1200)
      }
      let coverResult = { ok: false, skipped: true }
      if (cover) {
        step('cover', '挑封面', 76)
        coverResult = await applyCover(page, cover, { onProgress: step })
        // 点完「确认」后封面图还在裁剪/上传，立刻点保存会被吞掉
        await page.waitForTimeout(3000)
      }
      step('save', '保存草稿并等回执', 92)
      const saved = await clickSave(page)

      return {
        ok: saved.ok,
        reason: saved.ok ? '' : 'save-failed',
        message: saved.message,
        appmsgid: saved.appmsgid || '',
        token,
        titleFilled,
        digestFilled,
        authorFilled,
        original: originalResult,
        album: albumResult,
        cover: coverResult,
        images: uploadResult,
        editor: injected.mode,
        url: page.url(),
      }
    } finally {
      await ctx.close()
    }
  })
}

/** 标题在可编辑的 ProseMirror 里（#title 是隐藏的同步字段，赋值无效）。 */
async function fillTitle(page, title) {
  const box = page.locator('.ProseMirror[data-placeholder="请在这里输入标题"]').first()
  if ((await box.count()) > 0) {
    try {
      await box.click({ timeout: 5000 })
      await page.keyboard.press('Meta+A')
      await page.keyboard.press('Backspace')
      await page.keyboard.type(title, { delay: 14 })
      return true
    } catch {
      /* 落到下面的退路 */
    }
  }
  for (const sel of ['#title', 'textarea#title', 'input#title']) {
    const el = await page.$(sel).catch(() => null)
    if (!el) continue
    try {
      await el.click({ timeout: 2000 })
      await el.fill('')
      await el.type(title, { delay: 15 })
      return true
    } catch {
      /* 试下一个 */
    }
  }
  return false
}

/** 把正文灌进编辑器：优先公众号自己的 JSAPI，其次退路。 */
async function injectHtml(page, html) {
  return page.evaluate((content) => {
    return new Promise((resolve) => {
      const diag = { hasJsapi: false, hasProseMirror: false, mode: '' }
      let settled = false
      const done = (payload) => {
        if (settled) return
        settled = true
        resolve({ ...diag, ...payload })
      }

      const api = window.__MP_Editor_JSAPI__
      if (api && typeof api.invoke === 'function') {
        diag.hasJsapi = true
        try {
          api.invoke({
            apiName: 'mp_editor_get_isready',
            apiParam: {},
            sucCb: (res) => {
              let info = res
              try {
                info = typeof res === 'string' ? JSON.parse(res) : res
              } catch {
                /* 保持原样 */
              }
              if (!info || !info.isNew) {
                done({ ok: false, reason: 'old-editor', message: '公众号编辑器不是新版，没法整篇灌入。' })
                return
              }
              api.invoke({
                apiName: 'mp_editor_set_content',
                apiParam: { content },
                sucCb: () => done({ ok: true, mode: 'jsapi' }),
                errCb: () => done({ ok: false, reason: 'set-failed', message: '编辑器拒绝了这次内容。' }),
              })
            },
            errCb: () => {
              /* 交给退路 */
            },
          })
        } catch {
          /* 交给退路 */
        }
        setTimeout(() => done({ ok: true, mode: 'jsapi-slow' }), 15000)
        return
      }

      const iframe = document.querySelector('#ueditor_0')
      if (iframe && iframe.contentDocument && iframe.contentDocument.body) {
        iframe.contentDocument.body.innerHTML = content
        done({ ok: true, mode: 'ueditor' })
        return
      }

      const box =
        document.querySelector('.ProseMirror[contenteditable="true"]:not([data-placeholder])') ||
        document.querySelector('#js_editor [contenteditable="true"]') ||
        document.querySelector('[contenteditable="true"]')
      if (box) {
        diag.hasProseMirror = box.classList.contains('ProseMirror')
        box.innerHTML = content
        box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste' }))
        done({ ok: true, mode: 'contenteditable' })
        return
      }

      done({ ok: false, reason: 'no-editor', message: '没找到编辑器节点（公众号后台可能改版了）。' })
    })
  }, html)
}

async function fillDigest(page, digest) {
  return page.evaluate((text) => {
    const el = document.querySelector('#js_description')
    if (!el) return false
    el.focus()
    el.value = text
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
    return el.value === text
  }, digest)
}

/**
 * 设封面：hover 封面区 → 从图片库选择 → 点分组 → 按 KEY 点缩略图 → 下一步
 * → 把 1:1 小封面的裁切框挪到画面中间 → 确认。
 * cover = { group: '冬-首图', url: 'https://mmbiz.qpic.cn/...' }
 */
async function applyCover(page, cover, { onProgress = () => {}, center = 0.5 } = {}) {
  const group = String(cover.group || '')
  const key = coverKey(String(cover.url || ''))
  if (!key) return { ok: false, reason: 'no-cover-url' }

  // 通用文章封面居中裁 1:1 最稳；要偏左/偏右时由调用方传 center（0~1）。
  const textCenter = typeof center === 'number' ? center : 0.5
  const measured = null

  const area = page.locator('#js_cover_area').first()
  if ((await area.count()) === 0) return { ok: false, reason: 'no-cover-area' }
  await area.scrollIntoViewIfNeeded().catch(() => {})
  await area.hover({ timeout: 8000 }).catch(() => {})
  await page.waitForTimeout(700)

  const opened = await page.evaluate(() => {
    const btn = document.querySelector('#js_cover_null .js_imagedialog')
    if (!btn) return false
    btn.click()
    return true
  })
  if (!opened) return { ok: false, reason: 'no-library-button' }
  await page.waitForTimeout(3500)

  let groupClicked = false
  if (group) {
    groupClicked = await page.evaluate((name) => {
      const el = [...document.querySelectorAll('.weui-desktop-dialog *')].find(
        (e) => e.children.length === 0 && (e.textContent || '').trim().startsWith(name),
      )
      if (!el) return false
      el.click()
      return true
    }, group)
    await page.waitForTimeout(groupClicked ? 5000 : 800)
  }

  const picked = await page.evaluate((k) => {
    const thumbs = [...document.querySelectorAll('.weui-desktop-img-picker__img-thumb')]
    const idx = thumbs.findIndex((t) => (getComputedStyle(t).backgroundImage || '').includes(k))
    if (idx < 0) return { ok: false, count: thumbs.length }
    thumbs[idx].scrollIntoView({ block: 'center' })
    thumbs[idx].click()
    return { ok: true, idx, count: thumbs.length }
  }, key)

  if (!picked.ok) {
    await page.keyboard.press('Escape').catch(() => {})
    return { ok: false, reason: 'cover-not-in-library', picked, group, groupClicked, measured }
  }
  await page.waitForTimeout(1200)

  const next = await page
    .locator('.weui-desktop-dialog button:visible')
    .filter({ hasText: '下一步' })
    .first()
    .click({ timeout: 8000 })
    .then(() => true)
    .catch(() => false)
  await page.waitForTimeout(3500)

  onProgress('cover-crop', '把 1:1 小封面挪到合适的位置', 84)
  const crop = next ? await cropSquare(page, textCenter) : { ok: false, reason: 'no-crop-dialog' }
  await page.waitForTimeout(800)

  const confirmed = await page.evaluate(() => {
    const btns = [...document.querySelectorAll('.weui-desktop-dialog button')].filter(
      (b) => b.getBoundingClientRect().width > 0,
    )
    const btn = btns.find((x) => /^(确认|完成|确定)$/.test((x.textContent || '').trim()))
    if (!btn) return { ok: false, seen: btns.map((x) => (x.textContent || '').trim()) }
    btn.click()
    return { ok: true, text: (btn.textContent || '').trim() }
  })
  await page.waitForTimeout(2500)

  const hasPreview = await page.evaluate(() => !!document.querySelector('#js_cover_area .js_cover_preview_new'))
  return {
    ok: !!confirmed.ok && hasPreview,
    picked,
    group,
    groupClicked,
    next,
    crop,
    textCenter,
    measured,
    confirmed,
    hasPreview,
  }
}

/**
 * 1:1 小封面归位：选中右下那张 1:1 卡片，左侧裁剪框会变成正方形（宽度 = 图高），
 * 再把它横向拖到画面中线。拖完之后微信自己会把 transform 同步过去。
 */
async function cropSquare(page, centerRatio) {
  const switched = await page.evaluate(() => {
    const card = [...document.querySelectorAll('.card-content')].find((c) => /(^|\s)style-5(\s|$)/.test(c.className || ''))
    if (!card) return { ok: false, reason: 'no-square-card' }
    const target = card.querySelector('.card-cover-img-con') || card.querySelector('img') || card
    target.click()
    return { ok: true }
  })
  if (!switched.ok) return switched
  await page.waitForTimeout(1400)

  const geo = await page.evaluate(() => {
    const holder = document.querySelector('.cover-crop-con .jcrop-holder')
    if (!holder) return null
    const hb = holder.getBoundingClientRect()
    const trackers = [...holder.querySelectorAll('.jcrop-tracker')]
    const t = trackers.find((e) => getComputedStyle(e).cursor === 'move') || trackers[0]
    if (!t) return null
    const tb = t.getBoundingClientRect()
    return {
      holder: { x: hb.x, y: hb.y, w: hb.width, h: hb.height },
      box: { x: tb.x, y: tb.y, w: tb.width, h: tb.height },
      square: Math.abs(tb.width - tb.height) < 4,
    }
  })
  if (!geo) return { ok: false, reason: 'no-crop-box' }
  if (!geo.square) return { ok: false, reason: 'not-square-mode', geo }

  const target = geo.holder.x + centerRatio * geo.holder.w
  const cx = geo.box.x + geo.box.w / 2
  const cy = geo.box.y + geo.box.h / 2
  const dx = target - cx
  if (Math.abs(dx) < 2) {
    return { ok: true, moved: 0, target: Math.round(target), geo }
  }

  await page.mouse.move(cx, cy)
  await page.mouse.down()
  for (let i = 1; i <= 20; i++) {
    await page.mouse.move(cx + (dx * i) / 20, cy)
  }
  await page.mouse.up()
  await page.waitForTimeout(900)

  const after = await page.evaluate(() => {
    const holder = document.querySelector('.cover-crop-con .jcrop-holder')
    const t = holder && [...holder.querySelectorAll('.jcrop-tracker')].find((e) => getComputedStyle(e).cursor === 'move')
    const img = document.querySelector('.style-5 .card-cover-img')
    const tb = t ? t.getBoundingClientRect() : null
    return {
      centerX: tb ? Math.round(tb.x + tb.width / 2) : null,
      transform: img ? img.style.transform : '',
    }
  })
  return { ok: true, moved: Math.round(dx), target: Math.round(target), after }
}

/** 关掉最上面那层弹窗：点它的 X，不按 Esc（按 Esc 会把编辑器弄进异常态）。 */
async function closeDialogs(page) {
  await page.evaluate(() => {
    const btns = [...document.querySelectorAll('.weui-desktop-dialog__close-btn')].filter((b) => b.offsetParent !== null)
    if (btns.length) btns[btns.length - 1].click()
  })
  await page.waitForTimeout(700)
}

/** 文章级作者字段：标题下面那个 0/8 的输入框（#author）。 */
async function fillAuthor(page, author) {
  if (!author) return false
  const box = page.locator('input#author').first()
  if ((await box.count()) === 0) return false
  try {
    await box.click({ timeout: 3000 })
    await box.fill('')
    await box.type(author, { delay: 18 })
    return (await box.inputValue()) === author
  } catch {
    return false
  }
}

/**
 * 声明原创：打开原创面板 → 填作者 → 勾选协议 → 确定。
 * 面板里的作者是另一套字段（0/8），跟文章级作者不共享。
 */
async function applyOriginal(page, { author = '' } = {}) {
  // 已经声明过就别重复点
  const already = await page.evaluate(() => {
    const o = document.querySelector('#js_original_open')
    return !!(o && o.offsetParent !== null)
  })
  if (already) return { ok: true, already: true, declared: true }

  const opened = await page.evaluate(() => {
    const sw = document.querySelector('#js_original .js_original_apply')
    if (!sw) return false
    sw.click()
    return true
  })
  if (!opened) return { ok: false, reason: 'no-original-switch' }
  await page.waitForTimeout(2200)

  // 弹窗里有三个 input.frm_input：赞赏账户 / 作者 / 白名单；协议是个原生 checkbox。
  // 「我已阅读并同意…」那段文字被 <a> 拆开了，按文本找叶子节点会落空，所以直接勾 checkbox。
  const prep = await page.evaluate((name) => {
    const dlg = [...document.querySelectorAll('.weui-desktop-dialog')].find(
      (d) => d.offsetParent !== null && /声明类型/.test(d.textContent || ''),
    )
    if (!dlg) return { ok: false, reason: 'no-dialog' }
    let filled = false
    if (name) {
      const input = [...dlg.querySelectorAll('input.frm_input')].find((i) => /^请输入作者/.test(i.placeholder || ''))
      if (input) {
        input.focus()
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
        setter.call(input, name)
        input.dispatchEvent(new Event('input', { bubbles: true }))
        input.dispatchEvent(new Event('change', { bubbles: true }))
        filled = input.value === name
      }
    }
    const boxes = [...dlg.querySelectorAll('input[type=checkbox]')]
    const agree = boxes.find((b) => /weui-desktop-form__checkbox/.test(b.className) && !/switch/.test(b.className))
    if (agree && !agree.checked) agree.click()
    return { ok: true, filled, agreeFound: !!agree, agreeChecked: agree ? agree.checked : null }
  }, author)

  if (!prep.ok) {
    await closeDialogs(page)
    return { ok: false, reason: prep.reason || 'no-dialog' }
  }
  await page.waitForTimeout(800)

  const confirmed = await page.evaluate(() => {
    const dlg = [...document.querySelectorAll('.weui-desktop-dialog')].find(
      (d) => d.offsetParent !== null && /声明类型/.test(d.textContent || ''),
    )
    if (!dlg) return { ok: false, reason: 'dialog-gone' }
    const btn = [...dlg.querySelectorAll('button')].find((b) => /^(确定|确认)$/.test((b.textContent || '').trim()))
    if (!btn) return { ok: false, reason: 'no-confirm' }
    btn.click()
    return { ok: true }
  })
  await page.waitForTimeout(2600)

  const state = await page.evaluate(() => {
    const o = document.querySelector('#js_original_open')
    const t = document.querySelector('.js_original_title')
    const dlg = [...document.querySelectorAll('.weui-desktop-dialog')].find(
      (d) => d.offsetParent !== null && /声明类型/.test(d.textContent || ''),
    )
    return { open: !!(o && o.offsetParent !== null), title: ((t && t.textContent) || '').trim(), dialogStillOpen: !!dlg }
  })
  const ok = state.open || /原创/.test(state.title)
  return { ok, filled: prep.filled, agreed: prep.agreeChecked, confirmed: !!confirmed.ok, dialogStillOpen: state.dialogStillOpen, declared: ok }
}

/** 加合集：点「未添加」→ 选下拉里的合集 → 确认。 */
async function applyAlbum(page, albumTitle) {
  if (!albumTitle) return { ok: false, skipped: true }
  const opened = await page.evaluate(() => {
    const el = document.querySelector('#js_article_tags_area .js_article_tags_label')
    if (!el) return false
    el.click()
    return true
  })
  if (!opened) return { ok: false, reason: 'no-album-entry' }
  await page.waitForTimeout(2000)

  const picked = await page.evaluate((name) => {
    const dlg = [...document.querySelectorAll('.weui-desktop-dialog')].find(
      (d) => d.offsetParent !== null && /合集/.test(d.textContent || ''),
    )
    if (!dlg) return { ok: false, reason: 'no-dialog' }
    const input = dlg.querySelector('input')
    if (!input) return { ok: false, reason: 'no-input' }
    input.click()
    input.focus()
    return { ok: true }
  }, albumTitle)
  if (!picked.ok) {
    await closeDialogs(page)
    return { ok: false, reason: picked.reason }
  }
  await page.waitForTimeout(1800)

  const chosen = await page.evaluate((name) => {
    const dlg = [...document.querySelectorAll('.weui-desktop-dialog')].find(
      (d) => d.offsetParent !== null && /合集/.test(d.textContent || ''),
    )
    if (!dlg) return { ok: false, reason: 'no-dialog' }
    const options = [...dlg.querySelectorAll('li, .weui-desktop-dropdown-menu__item, [class*=option], [class*=item]')]
      .filter((e) => e.offsetParent !== null)
      .map((e) => ({ el: e, text: (e.textContent || '').trim() }))
      .filter((o) => o.text && o.text.length < 30)
    const hit = options.find((o) => o.text === name) || options.find((o) => o.text.startsWith(name))
    if (!hit) return { ok: false, reason: 'album-not-found', seen: options.map((o) => o.text).slice(0, 20) }
    hit.el.click()
    return { ok: true, text: hit.text }
  }, albumTitle)
  await page.waitForTimeout(1200)

  const confirmed = await page.evaluate(() => {
    const dlg = [...document.querySelectorAll('.weui-desktop-dialog')].find(
      (d) => d.offsetParent !== null && /合集/.test(d.textContent || ''),
    )
    if (!dlg) return { ok: false, reason: 'dialog-gone' }
    const btn = [...dlg.querySelectorAll('button')].find((b) => /^(确认|确定)$/.test((b.textContent || '').trim()))
    if (!btn) return { ok: false, reason: 'no-confirm' }
    btn.click()
    return { ok: true }
  })
  await page.waitForTimeout(1500)

  const applied = await page.evaluate(() => {
    const t = document.querySelector('#js_article_tags_area .js_article_tags_content')
    return { text: (t && t.textContent || '').trim() }
  })
  return { ok: !!confirmed.ok, chosen, confirmed, applied }
}

async function clickSave(page) {
  // 注意：不要再按 Esc 去「关弹窗」——封面流程结束后页面会残留一个 opacity:1 但内容已隐藏的
  // .weui-desktop-dialog__wrp，按 Esc 会把编辑器弄进异常态，之后点保存根本不发请求。
  const wait = () =>
    page
      .waitForResponse(
        (r) => r.url().includes('/cgi-bin/operate_appmsg') && /sub=(create|update)/.test(r.url()),
        { timeout: 25000 },
      )
      .catch(() => null)

  let respP = wait()
  let clicked = await page.evaluate(() => {
    const el = document.querySelector('#js_submit')
    if (!el) return false
    el.scrollIntoView({ block: 'center' })
    el.click()
    return true
  })
  if (!clicked) {
    return { ok: false, message: '没找到「保存为草稿」按钮（公众号后台可能改版了）。' }
  }

  let resp = await respP
  if (!resp) {
    // 换 Playwright 的真实点击再试一次
    respP = wait()
    const el = page.locator('#js_submit').first()
    if ((await el.count()) > 0) {
      await el.click({ timeout: 5000 }).catch(() => {})
      resp = await respP
    }
  }

  let payload = null
  try {
    payload = resp ? await resp.json() : null
  } catch {
    /* 忽略 */
  }
  if (payload && payload.base_resp && payload.base_resp.ret === 0) {
    return {
      ok: true,
      message: `已存为草稿（appmsgid ${payload.appMsgId}）`,
      appmsgid: String(payload.appMsgId || ''),
    }
  }

  await page.waitForTimeout(2500)
  const ui = await page.evaluate(() => ({
    appmsgid: (/appmsgid=(\d+)/.exec(location.href) || [])[1] || '',
  }))
  if (ui.appmsgid) {
    return { ok: true, message: `已存为草稿（appmsgid ${ui.appmsgid}）`, appmsgid: ui.appmsgid }
  }
  return {
    ok: false,
    message: payload && payload.base_resp
      ? `保存被拒绝：${payload.base_resp.err_msg || payload.base_resp.ret}`
      : '没能确认保存成功（没看到保存请求的回执）。',
  }
}

/** 确保数据目录存在。 */
export async function ensureDirs() {
  await fs.mkdir(join(dataDir(), 'templates'), { recursive: true })
  await fs.mkdir(join(dataDir(), 'renders'), { recursive: true })
}

// ---------------------------------------------------------------- 素材库图片
const LIBRARY_URL = (token) =>
  `https://mp.weixin.qq.com/cgi-bin/filepage?t=media/appmsg_edit&type=2&token=${token}&lang=zh_CN`

/** 素材库左侧的分组标签（「冬-首图 (6)」这种）。 */
async function readGroupLabels(page) {
  return page.evaluate(() => {
    const out = []
    const seen = new Set()
    for (const el of document.querySelectorAll('a,li,span,dt,dd,p')) {
      const text = (el.textContent || '').trim()
      const m = /^(.{1,12})\s*[（(](\d+)[）)]$/.exec(text)
      if (!m) continue
      if (el.querySelector('a,li,span,div,p')) continue // 只取叶子
      const name = m[1].trim()
      if (!name || seen.has(name)) continue
      seen.add(name)
      out.push({ name, count: Number(m[2]) })
    }
    return out
  })
}

/**
 * 读素材库里「封面类」分组的图片。
 * 微信这个列表只走 XHR（且必须带页面自己算出来的 fingerprint），
 * 所以做法是点一下分组、把它自己的响应截下来——比自己伪造请求稳。
 *
 * only 默认只看「首图 / 封面」这两类分组。
 */
export async function listCovers({ headed = false, only = /首图|封面/ } = {}) {
  return serial(async () => {
    const ctx = await launch({ headless: !headed })
    const page = ctx.pages()[0] || (await ctx.newPage())
    try {
      await page.goto('https://mp.weixin.qq.com/', { waitUntil: 'domcontentloaded', timeout: 45000 })
      const { loggedIn, token } = await waitForLogin(page, 15000)
      if (!loggedIn) return { ok: false, reason: 'not-logged-in', message: '公众号还没登录（扫码后重试）' }

      await page.goto(LIBRARY_URL(token), { waitUntil: 'domcontentloaded', timeout: 60000 })
      await page.waitForTimeout(2800)
      const labels = await readGroupLabels(page)
      const targets = labels.filter((g) => only.test(g.name))
      const groups = []
      for (const g of targets) {
        const respP = page
          .waitForResponse((r) => r.url().includes('/cgi-bin/filepage?') && r.url().includes('f=json'), { timeout: 20000 })
          .catch(() => null)
        const clicked = await page
          .locator(`text=${g.name}`)
          .first()
          .click({ timeout: 8000 })
          .then(() => true)
          .catch(() => false)
        if (!clicked) continue
        const resp = await respP
        if (!resp) continue
        const json = await resp.json().catch(() => null)
        const list = (json && json.page_info && json.page_info.file_item) || []
        const items = list.map((it) => ({
          fileId: String(it.file_id || ''),
          name: String(it.name || ''),
          url: String(it.cdn_url || ''),
          groupId: Number(it.group_id || 0),
        }))
        groups.push({
          name: g.name,
          count: g.count,
          groupId: items[0] ? items[0].groupId : Number((/group_id=(\d+)/.exec(resp.url()) || [])[1] || 0),
          items,
        })
        await page.waitForTimeout(600)
      }
      return {
        ok: true,
        groups,
        groupsSeen: labels,
        total: groups.reduce((n, g) => n + g.items.length, 0),
        at: new Date().toISOString(),
      }
    } finally {
      await ctx.close()
    }
  })
}

/**
 * 读公众号的合集列表（就是文章分类）。
 * 合集列表由编辑器里点开「合集」时后台自己发出的 appmsgalbummgr 请求带出来，
 * 这里截它的响应，不自己伪造请求（那个接口要页面算的 fingerprint）。
 */
export async function readAlbums({ headed = false } = {}) {
  return serial(async () => {
    const ctx = await launch({ headless: !headed })
    const page = ctx.pages()[0] || (await ctx.newPage())
    try {
      await page.goto('https://mp.weixin.qq.com/', { waitUntil: 'domcontentloaded', timeout: 45000 })
      const { loggedIn, token } = await waitForLogin(page, 15000)
      if (!loggedIn) return { ok: false, reason: 'not-logged-in', message: '公众号还没登录：先在面板里扫码。' }

      await page.goto(EDITOR_URL(token), { waitUntil: 'domcontentloaded', timeout: 60000 })
      // 编辑器是异步渲染的，固定 sleep 不可靠；等「合集」这一行出现再动手
      await page.waitForSelector('#js_article_tags_area', { timeout: 40000 }).catch(() => null)
      await page.waitForTimeout(1200)

      const opened = await page.evaluate(() => {
        const el = document.querySelector('#js_article_tags_area .js_article_tags_label')
        if (!el) return false
        el.click()
        return true
      })
      if (!opened) return { ok: false, reason: 'no-tag-area', message: '编辑器里没找到「合集」设置项。' }
      await page.waitForTimeout(1200)

      const respP = page
        .waitForResponse((r) => r.url().includes('appmsgalbummgr?action=list'), { timeout: 25000 })
        .catch(() => null)
      await page.evaluate(() => {
        const dlg = [...document.querySelectorAll('.weui-desktop-dialog')].find(
          (d) => d.offsetParent !== null && d.querySelector('input'),
        )
        const input = dlg && dlg.querySelector('input')
        if (input) {
          input.click()
          input.focus()
        }
      })
      const resp = await respP
      if (!resp) return { ok: false, reason: 'no-response', message: '合集列表没回来（页面可能还没准备好）。' }
      const payload = await resp.json().catch(() => null)
      const items = (payload && payload.list_resp && payload.list_resp.items) || []
      return {
        ok: items.length > 0,
        reason: items.length ? '' : 'empty',
        albums: items.map((it) => ({ id: it.id, title: it.title, total: it.total || 0 })),
        at: Date.now(),
      }
    } finally {
      await ctx.close()
    }
  })
}
