// 存一篇草稿要经过登录、编辑器、标题、正文、摘要、作者、原创、合集、封面、保存十来步，
// 以前面板上只有一个「存…」，出问题也不知道卡在哪。这里记一份当前进度，
// 前端按几百毫秒一次来问，把「第几步 / 百分之几 / 在干什么」画出来。

let current = null

function nextId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

/** 开一次新任务。返回任务 id。 */
export function beginProgress(meta = {}) {
  current = {
    id: nextId(),
    active: true,
    startedAt: Date.now(),
    updatedAt: Date.now(),
    percent: 0,
    step: 'begin',
    label: '准备',
    title: '',
    category: '',
    trail: [],
    error: null,
    result: null,
    ...meta,
  }
  return current.id
}

/** 走到某一步。[percent] 只增不减，免得前端进度条来回抽。 */
export function reportProgress({ key, label, percent } = {}) {
  if (!current) return
  current.active = true
  if (key) current.step = String(key)
  if (label) current.label = String(label)
  if (typeof percent === 'number' && Number.isFinite(percent)) {
    current.percent = Math.max(current.percent, Math.min(100, Math.round(percent)))
  }
  current.updatedAt = Date.now()
  if (label || key) {
    current.trail.push({ at: current.updatedAt, key: current.step, label: current.label })
    if (current.trail.length > 40) current.trail.shift()
  }
}

/** 顺利结束。 */
export function finishProgress(result = {}) {
  if (!current) return
  current.active = false
  current.percent = 100
  current.label = result.ok ? '完成' : '没成功'
  current.finishedAt = Date.now()
  current.updatedAt = current.finishedAt
  current.result = {
    ok: !!result.ok,
    title: result.title || '',
    reason: result.reason || '',
    appmsgid: result.appmsgid || '',
  }
}

/** 抛异常结束（保留现场，前端据此显示可操作的提示）。 */
export function failProgress(err) {
  if (!current) return
  current.active = false
  current.error = (err && err.message) || String(err || '未知错误')
  current.label = '出错'
  current.finishedAt = Date.now()
  current.updatedAt = current.finishedAt
}

const STALE_MS = 5 * 60 * 1000

/** 前端轮询用。超过 5 分钟没动静就当作已经停了（浏览器崩了这类情况）。 */
export function readProgress() {
  if (!current) return null
  const stale = current.active && Date.now() - current.updatedAt > STALE_MS
  return { ...current, stale }
}

export function progressBusy() {
  const p = readProgress()
  return !!(p && p.active && !p.stale)
}
