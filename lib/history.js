// 历史作品：每次排版、每次存草稿都留一条。
//   ~/.dsh/shiliu/history/index.json   元数据（最新在前）
//   ~/.dsh/shiliu/history/<id>.html    那一次的成品正文，能直接翻回来
// 原文也一起存，点一下就能恢复编辑；不设这个，改坏了就找不回来了。

import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { historyDir } from './paths.js'

const MAX = 120

function indexPath() {
  return join(historyDir(), 'index.json')
}

function nextId() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

async function ensureDir() {
  await fs.mkdir(historyDir(), { recursive: true })
}

/** 读索引数组（最新在前）。坏文件当成空，不让它把面板顶掉。 */
export async function readHistory() {
  try {
    const raw = await fs.readFile(indexPath(), 'utf8')
    const list = JSON.parse(raw)
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

async function writeHistory(list) {
  await ensureDir()
  await fs.writeFile(indexPath(), JSON.stringify(list, null, 2))
}

function stamp(at) {
  const d = at ? new Date(at) : new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/**
 * 记一条。entry = { kind:'render'|'draft', ok, title, category, author, album,
 *   templateId, templateName, itemCount, text, cover:{url,name,group}, html, reason, message, appmsgid }
 */
export async function addHistory(entry = {}) {
  const item = {
    id: nextId(),
    at: new Date().toISOString(),
    atText: stamp(),
    kind: entry.kind === 'draft' ? 'draft' : 'render',
    ok: entry.ok !== false,
    title: String(entry.title || ''),
    category: String(entry.category || entry.genre || ''),
    author: String(entry.author || ''),
    album: String(entry.album || ''),
    templateId: String(entry.templateId || ''),
    templateName: String(entry.templateName || ''),
    itemCount: Number(entry.itemCount || entry.poemCount || 0) || 0,
    text: String(entry.text || ''),
    cover: entry.cover && entry.cover.url
      ? { url: String(entry.cover.url), name: String(entry.cover.name || ''), group: String(entry.cover.group || '') }
      : null,
    bytes: 0,
    reason: String(entry.reason || ''),
    message: String(entry.message || ''),
    appmsgid: String(entry.appmsgid || ''),
    htmlFile: '',
  }

  if (entry.html) {
    await ensureDir()
    item.bytes = Buffer.byteLength(entry.html, 'utf8')
    const file = `${item.id}.html`
    await fs.writeFile(join(historyDir(), file), String(entry.html), 'utf8')
    item.htmlFile = file
  }

  const list = await readHistory()
  list.unshift(item)

  // 超出上限的老作品连成品文件一起清掉
  for (const old of list.slice(MAX)) {
    if (old && old.htmlFile) await fs.unlink(join(historyDir(), old.htmlFile)).catch(() => {})
  }

  await writeHistory(list.slice(0, MAX))
  return item
}

/** 列表用：去掉成品文件的路径，原文只留个开头，几十条也不至于把面板撑爆。 */
export function summarize(list) {
  return (list || []).map((it) => ({
    id: it.id,
    at: it.at,
    atText: it.atText || stamp(it.at),
    kind: it.kind,
    ok: it.ok,
    title: it.title,
    category: it.category || it.genre || '',
    author: it.author,
    album: it.album,
    templateName: it.templateName,
    itemCount: it.itemCount || it.poemCount || 0,
    bytes: it.bytes,
    reason: it.reason,
    message: it.message,
    appmsgid: it.appmsgid,
    coverUrl: it.cover ? it.cover.url : '',
    preview: String(it.text || '').slice(0, 80),
  }))
}

/** 单条详情（带原文和成品 HTML），给「恢复编辑」用。 */
export async function getHistory(id) {
  const list = await readHistory()
  const item = list.find((x) => x && x.id === id)
  if (!item) return null
  let html = ''
  if (item.htmlFile) {
    html = await fs.readFile(join(historyDir(), item.htmlFile), 'utf8').catch(() => '')
  }
  return { ...item, html }
}

export async function deleteHistory(id) {
  const list = await readHistory()
  const item = list.find((x) => x && x.id === id)
  if (!item) return false
  if (item.htmlFile) await fs.unlink(join(historyDir(), item.htmlFile)).catch(() => {})
  await writeHistory(list.filter((x) => x && x.id !== id))
  return true
}
