# 十六公众号助手 · 接口约定

[English](API.md) · [中文](API.zh.md)

面板（`lib/client.js`）与 Host（`lib/index.js`）之间只通过 `/shiliu` 前缀下的 HTTP 接口通信。
所有响应都是 JSON：成功带 `ok: true`，失败带 `ok: false` 和人类能看懂的 `message`。

## 基础

- 前缀：`/shiliu`
- 静态资源：`GET /shiliu/icon.svg`、`GET /shiliu/uploads/<文件名>`
- 暂存图片：粘贴/拖进来的图片先 `POST /api/upload` 落盘，正文里用返回的 `url`（`/shiliu/uploads/xxx.png`）。
  存草稿时 Host 会把这些本地图片上传到公众号素材库并替换成 `mmbiz.qpic.cn` 地址。

## 状态

`GET /api/status`

```json
{
  "ok": true,
  "settings": { "byline": "文：十六", "author": "十六", "album": "", "original": true, "defaultTheme": "hand", "coverMode": "auto", "lang": "zh", "themeMode": "system", "onboarded": false, "lastAuth": null },
  "themes": [{ "id": "hand", "name": { "zh": "手绘稿纸", "en": "Handdrawn paper" }, "desc": { "zh": "...", "en": "..." } }],
  "templates": [{ "id": "...", "name": "...", "sourceTitle": "...", "cards": 3, "separators": 1, "createdAt": "..." }],
  "loggedIn": false,
  "progress": null,
  "busy": false
}
```

## 排版（只预览）

`POST /api/layout`

请求：

```json
{
  "content": "粘贴的正文（纯文本或 HTML）",
  "format": "auto",
  "referenceUrl": "可选，mp.weixin.qq.com 文章链接",
  "templateId": "可选，已保存的参考版式 id",
  "themeId": "hand",
  "title": "可选",
  "digest": "可选",
  "byline": "可选",
  "showTitle": true,
  "showByline": true,
  "coverUrl": "可选"
}
```

响应：

```json
{
  "ok": true,
  "mode": "auto | template",
  "themeId": "hand",
  "themeName": { "zh": "手绘稿纸", "en": "Handdrawn paper" },
  "templateId": null,
  "html": "<section>…</section>",
  "title": "标题",
  "digest": "摘要",
  "warnings": [{ "code": "links", "message": "正文里有 2 个外部链接…" }],
  "cover": "https://…",
  "shape": { "blocks": 5, "paragraphs": 3, "images": 1, "quotes": 0, "lists": 1, "chars": 800, "readingMinutes": 2 },
  "stats": { "images": 1, "paragraphs": 3, "chars": 1200 },
  "reference": null,
  "fallback": null,
  "file": "/Users/…/renders/xxx.html"
}
```

失败：`{ "ok": false, "reason": "empty", "message": "粘贴框还是空的…" }`

## 存草稿

`POST /api/save`

请求：`/api/layout` 的全部字段，外加：

```json
{
  "author": "作者名（≤8 字）",
  "albumTitle": "合集名，留空不归类",
  "original": true,
  "coverMode": "auto | none",
  "coverUrl": "可选，素材库封面地址",
  "waitSeconds": 180
}
```

响应（成功）：

```json
{ "ok": true, "title": "...", "author": "...", "album": "", "original": true, "appmsgid": "...", "url": "https://mp.weixin.qq.com/", "cover": { "ok": true }, "images": { "ok": true, "images": [] }, "html": "…", "warnings": [], "stats": {} }
```

`warnings` 里除了排版提醒，还可能有存完才发现的问题：`images-upload-failed`（正文图片没传进公众号）、`cover-not-set`（封面没设上，去后台手动挑一张）。这两条不影响草稿已经存下来。

失败：`{ "ok": false, "reason": "not-logged-in", "message": "还没登录：请在弹出的窗口里扫码…" }`

传输层出错（读不到请求体、内部异常）统一是 `{ "ok": false, "error": { "code": "...", "message": "..." } }`，和业务失败的形状不同，调用方两种都要兼容。

正在存时：`{ "ok": false, "reason": "busy", "message": "上一篇还在存…" }`

## 参考版式

- `POST /api/reference` `{ "url": "...", "name": "可选" }` → `{ "ok": true, "id": "...", "name": "..." }`
  或 `{ "ok": false, "reason": "extract-failed", "message": "这篇正文里没有可读的文字，学不到版式。" }`
- `GET /api/templates` → `{ "ok": true, "templates": [...] }`
- `POST /api/templates/delete` `{ "id": "..." }` → `{ "ok": true }`

## 设置

- `GET /api/settings` → `{ "ok": true, "settings": {...} }`
- `POST /api/settings` `{ "patch": { "author": "十六", "lang": "en" } }` → `{ "ok": true, "settings": {...} }`

## 登录

- `GET /api/login` → `{ "ok": true, "loggedIn": false, "cached": true }`
- `POST /api/login` `{ "waitSeconds": 180 }` → `{ "ok": true, "loggedIn": true }`（会弹浏览器扫码）

## 图片暂存

`POST /api/upload`

```json
{ "images": [{ "name": "a.png", "data": "data:image/png;base64,..." }] }
```

响应：

```json
{ "ok": true, "images": [{ "id": "abc.png", "url": "/shiliu/uploads/abc.png", "bytes": 12345 }] }
```

单张上限 8MB，一次最多 20 张。

## 进度

`GET /api/progress` → `{ "ok": true, "progress": { "active": true, "percent": 42, "step": "editor", "label": "正在打开编辑器", "trail": [], "error": null, "result": null, "stale": false } }`

面板在存草稿期间每 400~600ms 轮询一次。

## 历史

- `GET /api/history` → `{ "ok": true, "history": [{ "id": "...", "at": "...", "atText": "2026-11-27 14:30", "kind": "draft", "ok": true, "title": "...", "preview": "…" }] }`
- `GET /api/history/item?id=xxx` → `{ "ok": true, "item": { ..., "html": "…" } }`
- `POST /api/history/delete` `{ "id": "..." }` → `{ "ok": true, "deleted": true }`

## 素材库（可选，用于封面）

- `GET /api/covers` → `{ "ok": true, "groups": [{ "name": "封面", "count": 12 }] }`（首次可能为空，需要登录后刷新）
- `GET /api/albums` → `{ "ok": true, "albums": [{ "title": "...", "id": "..." }] }`
