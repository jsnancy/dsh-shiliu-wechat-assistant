# Shiliu Studio · API Reference

[English](API.md) · [中文](API.zh.md)

The panel (`lib/client.js`) and the Host (`lib/index.js`) talk only through HTTP routes under the `/shiliu` prefix.
Every response is JSON: success carries `ok: true`, failure carries `ok: false` plus a human-readable `message`.

## Basics

- Prefix: `/shiliu`
- Static assets: `GET /shiliu/icon.svg`, `GET /shiliu/uploads/<filename>`
- Staged images: pasted or dropped images are first written to disk by `POST /api/upload`; the body then uses the returned `url` (`/shiliu/uploads/xxx.png`).
  When saving a draft, the Host uploads these local images to the WeChat media library and replaces the URLs with `mmbiz.qpic.cn` addresses.

## Status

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

## Layout (preview only)

`POST /api/layout`

Request:

```json
{
  "content": "Pasted body (plain text or HTML)",
  "format": "auto",
  "referenceUrl": "Optional, an mp.weixin.qq.com article URL",
  "templateId": "Optional, a saved reference-layout id",
  "themeId": "hand",
  "title": "Optional",
  "digest": "Optional",
  "byline": "Optional",
  "showTitle": true,
  "showByline": true,
  "coverUrl": "Optional"
}
```

Response:

```json
{
  "ok": true,
  "mode": "auto | template",
  "themeId": "hand",
  "themeName": { "zh": "手绘稿纸", "en": "Handdrawn paper" },
  "templateId": null,
  "html": "<section>…</section>",
  "title": "Title",
  "digest": "Digest",
  "warnings": [{ "code": "links", "message": "The body contains 2 external links…" }],
  "cover": "https://…",
  "shape": { "blocks": 5, "paragraphs": 3, "images": 1, "quotes": 0, "lists": 1, "chars": 800, "readingMinutes": 2 },
  "stats": { "images": 1, "paragraphs": 3, "chars": 1200 },
  "reference": null,
  "fallback": null,
  "file": "/Users/…/renders/xxx.html"
}
```

Failure: `{ "ok": false, "reason": "empty", "message": "The paste box is still empty…" }`

## Save draft

`POST /api/save`

Request: every field from `/api/layout`, plus:

```json
{
  "author": "Author name (≤8 characters)",
  "albumTitle": "Collection name; empty means no collection",
  "original": true,
  "coverMode": "auto | none",
  "coverUrl": "Optional, a media-library cover URL",
  "waitSeconds": 180
}
```

Success response:

```json
{ "ok": true, "title": "...", "author": "...", "album": "", "original": true, "appmsgid": "...", "url": "https://mp.weixin.qq.com/", "cover": { "ok": true }, "images": { "ok": true, "images": [] }, "html": "…", "warnings": [], "stats": {} }
```

Besides layout warnings, `warnings` may contain problems discovered after saving: `images-upload-failed` (body images did not reach WeChat) and `cover-not-set` (no cover was set; pick one manually in the backend). Neither affects the fact that the draft was saved.

Failure: `{ "ok": false, "reason": "not-logged-in", "message": "Not signed in: scan the QR code in the window…" }`

Transport errors (unreadable request body, internal exception) always use `{ "ok": false, "error": { "code": "...", "message": "..." } }`, which is a different shape from business failures. Callers must handle both.

While a save is running: `{ "ok": false, "reason": "busy", "message": "The previous article is still saving…" }`

## Reference layouts

- `POST /api/reference` `{ "url": "...", "name": "optional" }` → `{ "ok": true, "id": "...", "name": "..." }`
  or `{ "ok": false, "reason": "extract-failed", "message": "This article has no readable text in the body, so there is no layout to learn." }`
- `GET /api/templates` → `{ "ok": true, "templates": [...] }`
- `POST /api/templates/delete` `{ "id": "..." }` → `{ "ok": true }`

## Settings

- `GET /api/settings` → `{ "ok": true, "settings": {...} }`
- `POST /api/settings` `{ "patch": { "author": "十六", "lang": "en" } }` → `{ "ok": true, "settings": {...} }`

## Sign-in

- `GET /api/login` → `{ "ok": true, "loggedIn": false, "cached": true }`
- `POST /api/login` `{ "waitSeconds": 180 }` → `{ "ok": true, "loggedIn": true }` (opens a browser window for the QR scan)

## Image staging

`POST /api/upload`

```json
{ "images": [{ "name": "a.png", "data": "data:image/png;base64,..." }] }
```

Response:

```json
{ "ok": true, "images": [{ "id": "abc.png", "url": "/shiliu/uploads/abc.png", "bytes": 12345 }] }
```

One image may be at most 8 MB; at most 20 images per request.

## Progress

`GET /api/progress` → `{ "ok": true, "progress": { "active": true, "percent": 42, "step": "editor", "label": "Opening the editor", "trail": [], "error": null, "result": null, "stale": false } }`

The panel polls every 400–600 ms while a draft is being saved.

## History

- `GET /api/history` → `{ "ok": true, "history": [{ "id": "...", "at": "...", "atText": "2026-11-27 14:30", "kind": "draft", "ok": true, "title": "...", "preview": "…" }] }`
- `GET /api/history/item?id=xxx` → `{ "ok": true, "item": { ..., "html": "…" } }`
- `POST /api/history/delete` `{ "id": "..." }` → `{ "ok": true, "deleted": true }`

## Media library (optional, used for covers)

- `GET /api/covers` → `{ "ok": true, "groups": [{ "name": "Cover", "count": 12 }] }` (may be empty at first; refresh after signing in)
- `GET /api/albums` → `{ "ok": true, "albums": [{ "title": "...", "id": "..." }] }`
