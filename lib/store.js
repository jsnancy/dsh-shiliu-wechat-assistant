// 模板与渲染产物的读写。模板是纯 JSON，可手工编辑、可备份。
import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { dataDir, templatesDir, rendersDir } from './paths.js'
import { readSettings, writeSettings } from './config.js'

function slugify(text, fallback = 'template') {
  const base = String(text || '')
    .replace(/[《》【】\s]+/g, '')
    .slice(0, 16)
    .replace(/[^\w\u4e00-\u9fa5-]/g, '')
  return base || fallback
}

function newId(name) {
  const stamp = Date.now().toString(36)
  return `${slugify(name)}-${stamp}`
}

export async function ensureDirs() {
  await fs.mkdir(templatesDir(), { recursive: true })
  await fs.mkdir(rendersDir(), { recursive: true })
}

export async function listTemplates() {
  await ensureDirs()
  const names = await fs.readdir(templatesDir()).catch(() => [])
  const out = []
  for (const name of names) {
    if (!name.endsWith('.json')) continue
    const tpl = await readTemplate(name.replace(/\.json$/, '')).catch(() => null)
    if (!tpl) continue
    out.push(summarize(tpl))
  }
  out.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
  return out
}

export function summarize(tpl) {
  const stats = tpl.stats || {}
  return {
    id: tpl.id,
    name: tpl.name || (tpl.source && tpl.source.title) || '未命名版式',
    sourceTitle: (tpl.source && tpl.source.title) || '',
    sourceUrl: (tpl.source && tpl.source.url) || '',
    kind: tpl.kind || (tpl.card ? 'card' : 'style'),
    cards: stats.cards || 0,
    separators: stats.separators || 0,
    blocks: stats.blocks || 0,
    paragraphs: stats.paragraphs || 0,
    units: stats.units || 0,
    sample: tpl.sample || null,
    createdAt: tpl.createdAt || '',
  }
}

export async function readTemplate(id) {
  const file = join(templatesDir(), `${id}.json`)
  const text = await fs.readFile(file, 'utf8')
  return JSON.parse(text)
}

export async function saveTemplate(tpl) {
  await ensureDirs()
  const id = tpl.id || newId(tpl.name || (tpl.source && tpl.source.title))
  const record = {
    ...tpl,
    id,
    name: tpl.name || (tpl.source && tpl.source.title) || '未命名版式',
    createdAt: tpl.createdAt || new Date().toISOString(),
  }
  await fs.writeFile(join(templatesDir(), `${id}.json`), JSON.stringify(record, null, 1), 'utf8')
  return summarize(record)
}

export async function deleteTemplate(id) {
  const file = join(templatesDir(), `${id}.json`)
  await fs.rm(file, { force: true })
  const settings = await readSettings()
  if (settings.defaultTemplate === id) {
    settings.defaultTemplate = ''
    await writeSettings(settings)
  }
  return true
}

export async function getTemplate(id) {
  if (!id) {
    const settings = await readSettings()
    if (settings.defaultTemplate) {
      return { id: settings.defaultTemplate, ...(await readTemplate(settings.defaultTemplate)) }
    }
    const list = await listTemplates()
    if (!list.length) throw new Error('还没有任何版式：先用一篇历史文章建一个版式（shiliu_reference）')
    return { id: list[0].id, ...(await readTemplate(list[0].id)) }
  }
  return { id, ...(await readTemplate(id)) }
}

export async function saveRender(html, meta = {}) {
  await ensureDirs()
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const id = `${stamp}-${Math.random().toString(36).slice(2, 6)}`
  const file = join(rendersDir(), `${id}.html`)
  await fs.writeFile(file, html, 'utf8')
  const metaFile = join(rendersDir(), `${id}.json`)
  await fs.writeFile(metaFile, JSON.stringify({ id, file, ...meta }, null, 1), 'utf8')
  return { id, path: file }
}

// ---------------------------------------------------------------- 素材库封面缓存
const coversPath = () => join(dataDir(), 'covers.json')

/** 素材库「首图」分组的缓存，免得每排一篇都开浏览器点一遍。 */
export async function readCovers() {
  try {
    return JSON.parse(await fs.readFile(coversPath(), 'utf8'))
  } catch {
    return null
  }
}

export async function writeCovers(data) {
  await fs.mkdir(dataDir(), { recursive: true })
  await fs.writeFile(coversPath(), JSON.stringify(data, null, 2), 'utf8')
  return data
}

// ---------------------------------------------------------------- 合集（分类）缓存
const albumsPath = () => join(dataDir(), 'albums.json')

/** 公众号合集列表的缓存（就是文章分类）。 */
// 登录态不猜：只有真正跑过一次浏览器操作、拿到 token 才算数。
// 存成 lastAuth = { loggedIn, at }，避免每次打开面板都去开一次浏览器。
export async function readAuth() {
  const s = await readSettings()
  return s.lastAuth || null
}

export async function writeAuth(loggedIn) {
  return writeSettings({ lastAuth: { loggedIn: !!loggedIn, at: new Date().toISOString() } })
}

export async function readAlbums() {
  try {
    return JSON.parse(await fs.readFile(albumsPath(), 'utf8'))
  } catch {
    return null
  }
}

export async function writeAlbums(data) {
  await fs.mkdir(dataDir(), { recursive: true })
  await fs.writeFile(albumsPath(), JSON.stringify(data, null, 2), 'utf8')
  return data
}
