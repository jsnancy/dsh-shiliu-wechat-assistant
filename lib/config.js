// 账号设置：署名、作者名、默认合集、是否默认原创、默认版式、封面策略、界面语言与明暗偏好。
import { promises as fs } from 'node:fs'
import { settingsFile } from './paths.js'

export const DEFAULT_SETTINGS = {
  /** 文章落款，例如「文：十六」。空字符串表示不落款。 */
  byline: '文：十六',
  /** 公众号后台「作者」字段，最多 8 个字。 */
  author: '十六',
  /** 默认归入的合集名；空字符串表示不自动归类。 */
  album: '',
  /** 默认是否声明原创。 */
  original: true,
  /** 默认版式主题 id（hand / letter / clean / ink）。 */
  defaultTheme: 'hand',
  /** 默认参考版式 id；空字符串表示每次按内容自动设计。 */
  defaultTemplate: '',
  /** 封面策略：auto（正文首图）| none | upload（面板里选图）。 */
  coverMode: 'auto',
  /** 面板语言：zh | en。 */
  lang: 'zh',
  /** 面板明暗：system | light | dark。 */
  themeMode: 'system',
  /** 首次使用是否已经引导过。 */
  onboarded: false,
  /** 上一次真实登录状态的缓存，面板打开时不启动浏览器。 */
  lastAuth: null,
}

let cached = null

export async function readSettings() {
  if (cached) return { ...DEFAULT_SETTINGS, ...cached }
  try {
    const raw = await fs.readFile(settingsFile(), 'utf8')
    const value = JSON.parse(raw)
    cached = value && typeof value === 'object' ? value : {}
  } catch {
    cached = {}
  }
  return { ...DEFAULT_SETTINGS, ...cached }
}

export async function writeSettings(patch) {
  const current = await readSettings()
  const next = { ...current, ...(patch && typeof patch === 'object' ? patch : {}) }
  cached = next
  await fs.mkdir(settingsFile().replace(/\/[^/]+$/, ''), { recursive: true })
  await fs.writeFile(settingsFile(), JSON.stringify(next, null, 2), 'utf8')
  return next
}
