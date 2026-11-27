# 十六公众号助手 · 实现说明

[English](DETAIL.md) · [中文](DETAIL.zh.md)

这份文档写给要改这个插件的人。用户怎么用写在 [`README.zh.md`](../README.zh.md)，面板与 Host 之间的接口字段写在 [`docs/API.zh.md`](./API.zh.md)。这里讲代码怎么分工、数据放在哪、公众号那边有哪些坑。

## 插件形态

一个 DeepSeek Harness 插件包，ESM，要求 Node.js ≥ 20.10、DSH ≥ 0.2.2-rc.1。它分成两半：

- **Host**：`lib/index.js` 导出 `inject = ['webServer', 'tools']` 和 `apply(ctx)`。`apply` 做两件事：把 `/shiliu` 前缀的 HTTP handler 注册到 `ctx.webServer`，把七个工具注册到 `ctx.tools`。所有浏览器操作都留在 Host 这一半。
- **Client**：`lib/client.js`（`package.json` 的 `./client` 导出）是侧栏面板：左侧一条便签式竖栏做导航（排版 / 版式 / 账号 / 历史 + 登录状态、语言、明暗、版本），右侧稿纸内容区，每页带手写页头和一排小纸条。它不直接 import Host 模块，只通过相对路径 `/shiliu/api/*` 拿数据。

`lib/parse.js`、`lib/design.js`、`lib/wechat-html.js`、`lib/render.js` 是纯函数，不依赖 DSH、不碰文件系统，所以能直接用 Node 跑测试。`lib/browser.js` 才会加载 Playwright。

```text
dsh-shiliu-wechat-assistant/
├── lib/                  # 插件代码
├── docs/API.md           # HTTP 接口约定（英文）
├── docs/API.zh.md        # HTTP 接口约定（中文）
├── docs/DETAIL.md        # 英文版
├── docs/DETAIL.zh.md     # 本文（中文）
├── locale/{zh,en}.json   # 插件元数据（title / description / detail）
├── icon.svg              # 侧栏与插件页图标
├── scripts/test.mjs      # 零依赖测试
└── cordis.patch.yml      # bundle 注册
```

## 模块划分

| 文件 | 职责 | 主要导出 |
| --- | --- | --- |
| `lib/parse.js` | 把粘贴的内容解析成文档模型 `{ title, byline, blocks[], stats }`。支持纯文本、Markdown 子集、HTML、图片（外链 / data URI / 本地绝对路径）、落款行。 | `parseContent(content, { format })`、`inlineHtml`、`docToText`、`makeDigest`、`PARSER_VERSION` |
| `lib/design.js` | 四套主题（`hand` / `letter` / `clean` / `ink`）与自动排版。全部输出行内样式。 | `THEMES`、`THEME_LIST`、`resolveTheme`、`renderDocument(doc, options)`、`pickCoverFromDoc`、`docShape` |
| `lib/wechat-html.js` | 公众号 HTML 合规化：清洗、校验、去 base64、回填 `data-src`、图片限宽。 | `sanitize`、`validate`、`summarize`、`fillDataSrc`、`stripBase64`、`fitImages` |
| `lib/render.js` | 排版总入口：自动设计、参考版式套用、以及两者之间的回落。 | `splitEntries(doc)`、`renderWithTemplate`、`renderAuto`、`renderArticle`、`themeList` |
| `lib/extract.js` | 在浏览器页面里跑的解析函数：从正文提取字体、段落、标题、引用、图片等版式单元与配色，重复卡片结构也一并识别，抽成带槽位的模板。 | `pageAnalyze()` |
| `lib/browser.js` | Playwright 封装：持久化登录态、抓文章、上传图片、灌正文、填标题/摘要/作者/合集/封面、保存草稿。所有浏览器任务走一个串行队列。 | `buildTemplate`、`loginStatus`、`ensureLogin`、`saveDraft`、`listCovers`、`readAlbums`、`listMaterials`、`ensureDirs` |
| `lib/paths.js` | 全部路径都从这里出。 | `dshHome`、`dataDir`、`templatesDir`、`rendersDir`、`historyDir`、`uploadsDir`、`browserProfileDir`、`settingsFile` |
| `lib/config.js` | 账号设置。默认值在 `DEFAULT_SETTINGS`，读写带一层模块级缓存。 | `DEFAULT_SETTINGS`、`readSettings`、`writeSettings` |
| `lib/store.js` | 参考版式 JSON、渲染产物、素材库封面/合集缓存、登录态缓存。 | `saveTemplate`、`listTemplates`、`readTemplate`、`deleteTemplate`、`getTemplate`、`saveRender`、`readCovers`/`writeCovers`、`readAlbums`/`writeAlbums` |
| `lib/history.js` | 排版与存草稿的历史：`index.json` + 每条一个 HTML 成品，最多 120 条。 | `addHistory`、`readHistory`、`summarize`、`getHistory`、`deleteHistory` |
| `lib/progress.js` | 存草稿期间给面板轮询的进度（纯内存，单进程）。 | `beginProgress`、`reportProgress`、`finishProgress`、`failProgress`、`readProgress`、`progressBusy` |
| `lib/index.js` | 组装：HTTP 路由、工具定义、`layout` / `composeDraft` 两条主流程。 | `apply`、`inject`、`PANEL`、`BASE`、`DEFAULT_SETTINGS` |
| `lib/client.js` | 面板半边。通过 `/shiliu/api/*` 读写，不 import Host。 | 由 client 入口自行导出 |

## 数据目录

全部落在 `$DSH_HOME/shiliu`（没设 `DSH_HOME` 就是 `~/.dsh/shiliu`）：

```text
$DSH_HOME/shiliu/
├── settings.json          # DEFAULT_SETTINGS 的持久化版本 + lastAuth + onboarded
├── templates/<id>.json    # 从历史文章提取的参考版式
├── renders/<id>.html      # 每次排版的成品
├── renders/<id>.json      # 成品元数据（标题、主题、模式、参考来源）
├── history/index.json     # 历史索引（最新在前）
├── history/<id>.html      # 那一次排版的正文，点开历史时原样取回
├── uploads/<sha1>.<ext>   # 面板里粘贴/拖入的图片，存草稿前先落盘
├── browser-profile/       # Playwright 持久化 profile（公众号登录态）
├── covers.json            # 素材库封面分组缓存
└── albums.json            # 公众号合集缓存
```

`settings.json` 的字段与默认值在 `lib/config.js` 的 `DEFAULT_SETTINGS`：`byline`、`author`、`album`、`original`、`defaultTheme`、`defaultTemplate`、`coverMode`、`lang`、`themeMode`、`onboarded`、`lastAuth`。

模板 JSON 的结构（`lib/store.js` 原样存取）：

```json
{
  "version": 2,
  "kind": "style",
  "source": { "url": "...", "title": "...", "account": "..." },
  "tokens": {
    "paper": "#ffffff", "ink": "#3e3e3e", "muted": "#a8a8a8",
    "accent": "#6f8d67", "accentSoft": "#ebefea", "rule": "#dcdcdc",
    "fontBody": "Optima-Regular, PingFangTC-light", "fontTitle": "…",
    "bodySize": 15, "lineHeight": 1.8, "letterSpacing": 0.5,
    "textAlign": "justify", "titleSize": 21, "titleAlign": "center", "gap": 40
  },
  "units": {
    "paragraph": { "html": "<section style="…"><p …><span …>{{TEXT}}</span></p></section>" },
    "heading": [{ "level": 2, "html": "<p …><strong …>{{TEXT}}</strong></p>" }],
    "byline": { "html": "<p …>{{TEXT}}</p>" },
    "quote": { "html": "<blockquote …>{{TEXT}}</blockquote>" },
    "listItem": { "html": "<p …>{{TEXT}}</p>", "marker": "•", "ordered": false },
    "image": { "html": "<section …><img src="{{SRC}}" …></section>" },
    "divider": { "html": "<section …></section>" }
  },
  "card": null,
  "head": [], "separators": [], "tail": [],
  "stats": { "sections": 5, "blocks": 28, "paragraphs": 17, "headings": 2, "units": 3, "cards": 0 },
  "sample": { "title": "…", "byline": "…", "lines": ["…"] },
  "createdAt": "2026-11-27T06:00:00.000Z"
}
```

## HTTP 接口

前缀 `/shiliu`，字段与示例见 [`docs/API.zh.md`](./API.zh.md)。路由一览：

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| GET | `/api/status` | 设置、主题、模板、登录（缓存）、进度、是否忙 |
| GET | `/api/themes` | 主题列表 |
| POST | `/api/layout` | 排版，只预览；会写一份 `renders/` |
| POST | `/api/save` | 排版 + 存草稿；忙时返回 `reason: "busy"` |
| POST | `/api/reference` | 从文章链接学版式并保存 |
| GET | `/api/templates` | 参考版式列表 |
| POST | `/api/templates/delete` | 删除参考版式 |
| GET / POST | `/api/settings` | 读设置 / 合并写设置 |
| GET / POST | `/api/login` | 读缓存的登录状态 / 发起扫码登录 |
| POST | `/api/upload` | 图片落盘，单张 ≤ 8MB、一次 ≤ 20 张 |
| GET | `/api/progress` | 存草稿进度 |
| GET | `/api/history` | 历史列表 |
| GET | `/api/history/item?id=` | 单条历史（带成品 HTML） |
| POST | `/api/history/delete` | 删除单条历史 |
| GET | `/api/covers` | 素材库封面分组（需登录） |
| GET | `/api/albums` | 公众号合集（需登录） |
| GET | `/shiliu/icon.svg`、`/shiliu/icon` | 插件图标 |
| GET | `/shiliu/uploads/<文件名>` | 暂存图片 |

响应有两种失败形状，面板要都认：

- 业务失败：`{ ok: false, reason: "empty" | "busy" | "not-logged-in" | …, message: "…" }`
- 请求本身出错（404、JSON 坏了、超大）：`{ ok: false, error: { code, message } }`

## 工具

Host 侧注册七个工具，参数与 HTTP 接口基本一一对应：

| 工具 | 参数 | 说明 |
| --- | --- | --- |
| `shiliu_layout` | `content`、`format`、`referenceUrl`、`templateId`、`themeId`、`title`、`digest`、`byline`、`showTitle`、`showByline`、`coverUrl` | 只排版、不存草稿，返回 HTML / 标题 / 摘要 / 提醒 |
| `shiliu_save_draft` | 同上，另加 `author`、`albumTitle`、`original`、`coverMode`、`waitSeconds` | 排版后直接存公众号草稿箱（不发布） |
| `shiliu_reference` | `url`、`name` | 从一篇已发布文章提取版式并保存 |
| `shiliu_list_templates` | 无 | 列出参考版式 |
| `shiliu_settings` | `action: "get" \| "set"`、`patch` | 读/改账号默认值 |
| `shiliu_login_status` | `login`、`waitSeconds` | 查登录态；`login: true` 会打开窗口等扫码 |
| `shiliu_themes` | 无 | 列出四套主题 |

## 两条主流程

**排版（只预览）**

1. `parseContent` 把内容变成文档模型；标题、落款、图片都在这一步认出来。
2. 有 `referenceUrl` 就先 `buildTemplate` 学一篇；有 `templateId` 就读本地模板。
3. `renderArticle`：有模板走 `renderWithTemplate`，模板不可用则回落 `renderAuto`，响应里带 `fallback`。
4. `sanitize` / `validate` 清洗并生成提醒，`saveRender` 留一份 HTML，返回 `file`。

**存草稿**

1. `layout` 得到成品 HTML 与标题/摘要。
2. 按 `settings` 补作者、合集、原创、封面策略；标题截 64 字、摘要截 120 字、作者截 8 字。
3. `collectLocalImages` 找出 `<img src="/shiliu/uploads/…">`，把文件交给 `browser.saveDraft`。
4. `beginProgress` → Playwright：确认登录（等扫码）→ 打开编辑器 → 填标题 → 上传正文图片并替换成 `mmbiz.qpic.cn` → 灌正文 → 摘要/作者/原创/合集/封面 → 保存 → 读回执。
5. `finishProgress`，成功时把 `onboarded` 和 `lastAuth` 写回设置；无论成败都 `addHistory` 记一条。

进度步骤的 key 依次是：`launch`、`login`、`editor`、`title`、`upload`、`body`、`digest`、`author`、`original`、`album`、`cover`、`cover-crop`、`save`。`percent` 只增不减，`trail` 最多留 40 条，5 分钟没动静按过期处理。

## 公众号 HTML 兼容性

微信编辑器会做一轮自己的过滤，`lib/wechat-html.js` 是在它之前先把坑填掉：

- **只留行内样式。** 公众号会丢掉 `<style>` 和 `class` / `id`。`design.js` 的所有样式都写成 `style="…"`，`sanitize` 也会把 `class`、`id`、`data-*` 一并删掉。
- **标签白名单。** 只保留 `section`、`p`、`span`、`strong`、`em`、`br`、`img`、`hr`、`blockquote`、列表、标题、表格、`a`、`figure`、`code` 等；`script`、`style`、`iframe`、`svg`、`canvas`、`video`、`audio`、`form`、`input`、`button`、`object`、`embed` 连内容一起删。
- **属性白名单。** 只留 `style`、`src`、`href`、`alt`、`width`、`height`；`on*` 事件、`javascript:` / `vbscript:` / `data:text/html` 链接都去掉；`style` 里的 `expression()`、`javascript:`、`position: fixed` 也会被清。
- **图片必须有 `src`。** 懒加载留下的 `data-src` 会被 `fillDataSrc` 回填成 `src`；没有 `src` 的 `<img>` 直接删。
- **图片限宽。** 统一补 `max-width:100%;width:auto;height:auto;display:block;margin:0 auto;`，否则手机上横向溢出。
- **base64 背景图必须删。** 公众号带 base64 背景时「保存」按钮会失灵；`stripBase64` 专门干这个，`validate` 会为 base64 正文图给提醒。
- **外链转文字。** 公众号正文里的站外链接点不开，`parse.inlineHtml` 把 `[文字](url)` 压成文字；如果最终 HTML 里仍有 `<a href="http…">`，`validate` 会给 `links` 提醒。
- **`&nbsp;` 换成普通空格**，避免编辑器里出现奇怪的间距。

`validate` 返回的提醒不阻断保存，提醒码有：`tags`、`local-images`、`base64-images`、`links`、`fixed`。

## 参考版式的提取原理与限制

**怎么提取**

1. `buildTemplate(url)` 先在 Node 里抓文章 HTML（校验页面里有 `js_content`），读出标题与账号名。公众号的关键样式是 `//res.wx.qq.com/...css` 这种协议相对外链，`setContent` 的页面没有站点地址会全部不加载，所以先注入 `<base href="<origin>/">`，再 `setContent(..., { waitUntil: 'load' })`，让外链样式表真正生效。
2. `pageAnalyze()` 在页面里跑：根节点是 `#js_content, .rich_media_content`。用 `TreeWalker` 找文本节点，归到最近的块级祖先，过滤不可见 / 空块，再按位置排序；每块按文字长度加权取字号、字重、字色、背景、字距、行高、字体、对齐，并量出相邻块的实际间距。
3. 按内容分类：`文/作者/编辑/来源：` 是署名；`•·● / 1. / （1） / ①` 开头是列表；`h1–h6` 且字号足够大（或加粗）才算标题，小号 `<h3>` 多为图注；`<blockquote>`、带底色/边框且文字够长的是引用；其余是正文段落。
4. 为每一类挑一个「单元外壳」：从块向上最多 4 层，要求父级文字与本块一致，遇到底色、边框、圆角、阴影等装饰就停下。克隆外壳，清掉原图，只把最长的一段文字换成 `{{TEXT}}`；字体、字号、行高、字距、颜色落在文字父级，内外边距、背景、边框、圆角、阴影落在单元根。重复结构按 HTML 签名分组，正文段落优先选接近正文颜色/字号/对齐、且不是 `<section>` 大容器的组合；标题只认同级样本。
5. 同时从正文、标题、引用块、装饰里统计 `tokens`（纸色、正文色、次要色、强调色、浅强调色、分隔线色、正文/标题字体、字号、行高、字距、对齐、标题字号、段距）。另外保留旧的重复卡片检测：有重复结构就再存一份 `card`，没有也不影响长文版式。
6. 结果存成 JSON，就是上面「数据目录」里那个结构。`kind` 为 `style` 的是长文版式，`kind` 为 `card` 的是老卡片版式。

**怎么套用**

`renderArticle` 先看模板：`kind === 'style'` 且 `units` 存在，就走 `renderStyleTemplate`；否则走老的 `renderWithTemplate`（卡片模式）。

长文模式不拆卡片，整篇连续排：标题用 `tokens` 生成（`titleSize` 粗体、`titleAlign` 对齐）；正文段落套 `units.paragraph`；各级标题只在 `units.heading` 里找**同级**样本，找不到就用 `bodySize + 8/5/3` 的降级标题；引用、列表、图片、分隔线分别套 `units.quote` / `units.listItem` / `units.image` / `units.divider`，没有样本就用与 `tokens` 协调的默认样式。图片槽位是 `{{SRC}}`，文字槽位是 `{{TEXT}}`，替换完统一 `sanitize`。

**限制**

- 正文里必须有一段段可读的文字。整篇是图片、视频、纯装饰空块的文章，学不到版式，会提示换一篇；能抽到标题但没有正文段落时也会失败。
- 外链样式表通过 `<base>` 加载，但字体仍取决于本机是否安装。原文用的商业字体、特殊字体在读者手机上不一定有，模板会保留字体栈，读不到时按系统字体回退。
- 公众号编辑器常给段落留出 60px 以上的空行。套用时会把段距压到「一行行高」以内，避免每段之间出现巨大空白；如果原文确实靠大留白做节奏，这个节奏会被压平。
- 复杂图文混排（一段文字里夹小图标、多图并排、SVG/动画、背景图）只能学到大致外壳；正文文字单元会主动去掉原图，图片只从独立成块的图里学。
- 模板依赖**行内样式**。`sanitize` 会丢掉 `class` / `id`，所以单元在提取时已经把 computed 排版写进 `style`；如果原文章靠外部 CSS 的伪元素、媒体查询做响应式，这部分学不到。
- 老卡片模板的标题槽位仍靠「`font-size: 16px`」这个启发式找。历史卡片文章若用别的字号写标题，标题文字可能被塞进卡片第一个文本节点。
- 没有 `---` 的内容在卡片模式里只生成一张卡片；长文模式不按 `---` 拆，`---` 会变成一条分隔线。
- 提取的模板来自公开文章，图片是 `mmbiz.qpic.cn` 外链，公众号里通常能显示；若原图被删除或限制，套用后同样显示不出来。

## 封面与登录

- 自动封面取正文里第一张 `http(s)`、非 SVG 的图（`pickCoverFromDoc`）。本机上传的 `/shiliu/uploads/…` 不算，要等 `saveDraft` 把它们传到素材库、换回 CDN 地址后才可能成为封面。
- 设封面走公众号的图片库弹窗：按 URL 在缩略图里找同一张图，找不到就返回 `cover-not-in-library`，这篇草稿就没有封面。1:1 小封面固定按画面中心裁。
- 登录判据不是 cookie（游客态也会写 `slave_sid` 等 cookie），而是后台 URL/HTML 里是否出现 `token=\d+`。登录态存在 `browser-profile/`，所有浏览器操作串行执行，避免两个流程抢同一个 profile。

## 开发与测试

```sh
# 纯函数测试：不启动浏览器、不需要 playwright
node scripts/test.mjs

# 同一条，走 npm script
npm test
```

`scripts/test.mjs` 覆盖解析（含 HTML 的标题层级 / 列表 / 分隔线 / 落款）、`---` 拆分、图片识别、四套主题渲染、长文版式渲染、老卡片模板、模板回落、`sanitize` / `fillDataSrc` / `validate`，任何一条失败就 `process.exit(1)`。

临时看一眼渲染结果：

```sh
node --input-type=module -e "
import('./lib/render.js').then(({ renderArticle }) => {
  const out = renderArticle({ content: '标题\n\n正文', themeId: 'hand' })
  console.log(out.title, out.html.length)
})
"
```

装进本机 DSH 调试：

```sh
plugin_manager install_bundle target=/absolute/path/to/dsh-shiliu-wechat-assistant
```

**改完 Host 侧代码（`lib/index.js`、`lib/browser.js` 这些）要重启 DSH。** 插件模块在宿主进程里只 import 一次，面板上的「禁用 / 启用」只是重跑一遍 `apply`，不会重新读文件；不重启的话，工具和接口还在跑旧代码。只有 `lib/client.js` 是浏览器每次加载时取，刷新页面就够。

插件注册进 profile 后，面板在宿主里打开；Host 接口挂在宿主同源的 `/shiliu` 下，用 `curl` 检查：

```sh
curl -s http://127.0.0.1:<DSH web 端口>/shiliu/api/status
```

## 已知问题

- `GET /api/login` 只回 `settings.lastAuth` 的缓存，不会真的开浏览器查；「刷新登录状态」目前看到的可能是旧状态。要真实检查得走 POST（会等扫码）或 `shiliu_login_status` 工具。
- 传输层失败的响应是 `{ ok:false, error:{ code, message } }`，业务失败是 `{ ok:false, reason, message }`，两套形状并存，客户端要分别处理。
- `history.js` 里仍保留从旧插件带过来的 `genre` / `poemCount` 兼容读取（新记录写 `category` / `itemCount`），不影响面板，但读旧数据时会看到这两个字段。
- 存草稿是一个长任务：面板关掉或请求断开，宿主那边会继续跑完（这是故意的，草稿不会存一半就停）。期间再点存，会回「上一篇还在存」。进度超过 5 分钟没动静会被当成已经停了。

