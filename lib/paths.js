// 路径：插件数据放 $DSH_HOME/shiliu（设置、参考版式、渲染产物、历史、浏览器登录态、图片暂存）。
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

function envDir(name) {
  const raw = process.env[name]
  if (typeof raw === 'string' && raw.trim()) return resolve(raw.trim())
  return null
}

/** DeepSeek Harness 的家目录（$DSH_HOME，否则 ~/.dsh）。 */
export function dshHome() {
  return envDir('DSH_HOME') || join(homedir(), '.dsh')
}

/** 本插件的数据目录。 */
export function dataDir() {
  return join(dshHome(), 'shiliu')
}

/** 从历史文章提取出来的参考版式。 */
export function templatesDir() {
  return join(dataDir(), 'templates')
}

/** 每次渲染产出的 HTML 留档。 */
export function rendersDir() {
  return join(dataDir(), 'renders')
}

/** 排版 / 存草稿的历史记录。 */
export function historyDir() {
  return join(dataDir(), 'history')
}

/** 公众号后台登录态（Playwright 持久化 profile）。 */
export function browserProfileDir() {
  return join(dataDir(), 'browser-profile')
}

/** 面板里粘贴进来的图片暂存目录（上传公众号前先落盘）。 */
export function uploadsDir() {
  return join(dataDir(), 'uploads')
}

export function settingsFile() {
  return join(dataDir(), 'settings.json')
}
