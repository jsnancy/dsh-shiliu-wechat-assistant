# Shiliu Studio — Implementation Notes

[English](DETAIL.md) · [中文](DETAIL.zh.md)

This is the developer-facing companion to the user guide in [`README.md`](../README.md). The wire format for every panel request is documented in the [`API reference`](./API.md). What follows is how the code is organised, where it puts things, and which parts of the WeChat editor will bite you.

## How the plugin is put together

It is a standard DSH plugin package: ESM, Node.js 20.10 or newer, DSH 0.2.2-rc.1 or newer. There are two halves.

- **Host.** `lib/index.js` exports `inject = ['webServer', 'tools']` and `apply(ctx)`. It mounts one prefix handler at `/shiliu` through `ctx.webServer` and registers seven tools through `ctx.tools`. Anything that touches Playwright lives on this side.
- **Client.** `lib/client.js`, exposed as the package's `./client` entry, renders the side panel as a sticky-note rail (Compose / Layouts / Account / History plus sign-in state, language, light/dark and version) next to a paper content area, each page headed by a handwritten title and a row of little notes. It never imports Host code; it talks to `/shiliu/api/*` with relative URLs so it keeps working behind whatever host/port DSH is served from.

`lib/parse.js`, `lib/design.js`, `lib/wechat-html.js` and `lib/render.js` are pure functions. No DSH globals, no filesystem, no browser — which is why the test script can run them under plain Node. Playwright is only pulled in when `lib/browser.js` is actually imported.

```text
dsh-shiliu-wechat-assistant/
├── lib/                  # plugin source
├── docs/API.md           # HTTP contract (English)
├── docs/API.zh.md        # HTTP contract (Chinese)
├── docs/DETAIL.md        # this file
├── docs/DETAIL.zh.md     # Chinese version of this file
├── locale/{zh,en}.json   # plugin metadata (title / description / detail)
├── icon.svg              # sidebar + plugin-page icon
├── scripts/test.mjs      # dependency-free tests
└── cordis.patch.yml      # bundle registration
```

## Source map

| File | Responsibility | Key exports |
| --- | --- | --- |
| `lib/parse.js` | Turns pasted content into a document model `{ title, byline, blocks[], stats }`. Handles plain text, a Markdown subset, HTML, images (remote, data URI, absolute local path) and bylines. | `parseContent(content, { format })`, `inlineHtml`, `docToText`, `makeDigest`, `PARSER_VERSION` |
| `lib/design.js` | The four built-in themes (`hand`, `letter`, `clean`, `ink`) and automatic layout. Output is inline-styled HTML only. | `THEMES`, `THEME_LIST`, `resolveTheme`, `renderDocument(doc, options)`, `pickCoverFromDoc`, `docShape` |
| `lib/wechat-html.js` | Makes HTML survive the WeChat editor: sanitise, validate, strip base64, restore `data-src`, constrain images. | `sanitize`, `validate`, `summarize`, `fillDataSrc`, `stripBase64`, `fitImages` |
| `lib/render.js` | The layout entry point: automatic themes, saved templates, and the fallback between them. | `splitEntries(doc)`, `renderWithTemplate`, `renderAuto`, `renderArticle`, `themeList` |
| `lib/extract.js` | The in-page function that finds a repeated card structure in a published article and turns it into a template with slots. | `pageAnalyze()` |
| `lib/browser.js` | Playwright wrapper: persistent login, fetching articles, uploading images, filling the editor, saving drafts. Every browser job is serialised through one queue. | `buildTemplate`, `loginStatus`, `ensureLogin`, `saveDraft`, `listCovers`, `readAlbums`, `listMaterials`, `ensureDirs` |
| `lib/paths.js` | Single source of truth for every path. | `dshHome`, `dataDir`, `templatesDir`, `rendersDir`, `historyDir`, `uploadsDir`, `browserProfileDir`, `settingsFile` |
| `lib/config.js` | Account settings. Defaults live in `DEFAULT_SETTINGS`; reads and writes go through a module-level cache. | `DEFAULT_SETTINGS`, `readSettings`, `writeSettings` |
| `lib/store.js` | Template JSON, render artefacts, cached material-library covers/albums, cached login state. | `saveTemplate`, `listTemplates`, `readTemplate`, `deleteTemplate`, `getTemplate`, `saveRender`, `readCovers`/`writeCovers`, `readAlbums`/`writeAlbums` |
| `lib/history.js` | Layout/draft history: one `index.json` plus one HTML file per entry, capped at 120. | `addHistory`, `readHistory`, `summarize`, `getHistory`, `deleteHistory` |
| `lib/progress.js` | In-memory progress that the panel polls while a draft is being saved. Single process only. | `beginProgress`, `reportProgress`, `finishProgress`, `failProgress`, `readProgress`, `progressBusy` |
| `lib/index.js` | Wiring: HTTP routes, tool definitions, and the `layout` / `composeDraft` flows. | `apply`, `inject`, `PANEL`, `BASE`, `DEFAULT_SETTINGS` |
| `lib/client.js` | The panel half. Reads and writes through `/shiliu/api/*`; no Host imports. | entry-specific |

## Data directory

Everything sits under `$DSH_HOME/shiliu` (or `~/.dsh/shiliu` when `DSH_HOME` is unset):

```text
$DSH_HOME/shiliu/
├── settings.json          # persisted DEFAULT_SETTINGS + lastAuth + onboarded
├── templates/<id>.json    # layout templates learned from published articles
├── renders/<id>.html      # layout output, one file per render
├── renders/<id>.json      # render metadata (title, theme, mode, reference source)
├── history/index.json     # history index, newest first
├── history/<id>.html      # the article body of that render, served back verbatim
├── uploads/<sha1>.<ext>   # pasted/dropped images, staged before saving a draft
├── browser-profile/       # Playwright persistent profile (WeChat login state)
├── covers.json            # cached cover groups from the material library
└── albums.json            # cached WeChat album list
```

`settings.json` mirrors `DEFAULT_SETTINGS` in `lib/config.js`: `byline`, `author`, `album`, `original`, `defaultTheme`, `defaultTemplate`, `coverMode`, `lang`, `themeMode`, `onboarded`, `lastAuth`.

A template file is stored verbatim by `lib/store.js`:

```json
{
  "version": 1,
  "kind": "card",
  "source": { "url": "...", "title": "...", "account": "..." },
  "head": ["<section>…</section>"],
  "card": { "html": "<section>…{{TITLE}}…</section>", "lineUnit": "<p …>{{LINE}}</p>" },
  "separators": ["…"],
  "tail": ["…"],
  "stats": { "blocks": 12, "cards": 3, "separators": 1, "head": 1, "tail": 1 },
  "sample": { "title": "…", "byline": "…", "lines": ["…"] },
  "createdAt": "2026-11-27T06:00:00.000Z"
}
```

## HTTP surface

All routes are under the `/shiliu` prefix. Request and response fields, examples included, are in [`API.md`](./API.md). At a glance:

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/status` | Settings, themes, templates, cached login state, progress, busy flag |
| GET | `/api/themes` | Theme list |
| POST | `/api/layout` | Lay out content, preview only; writes a file under `renders/` |
| POST | `/api/save` | Lay out and save a draft; returns `reason: "busy"` while another save is running |
| POST | `/api/reference` | Learn a layout from an article URL and store it |
| GET | `/api/templates` | List saved layouts |
| POST | `/api/templates/delete` | Delete a saved layout |
| GET / POST | `/api/settings` | Read settings / merge a patch |
| GET / POST | `/api/login` | Read cached login state / start the QR login flow |
| POST | `/api/upload` | Stage images; 8 MB per image, 20 images per request |
| GET | `/api/progress` | Progress of the current draft save |
| GET | `/api/history` | History list |
| GET | `/api/history/item?id=` | One history entry, including its HTML |
| POST | `/api/history/delete` | Delete a history entry |
| GET | `/api/covers` | Material-library cover groups (requires login) |
| GET | `/api/albums` | WeChat albums (requires login) |
| GET | `/shiliu/icon.svg`, `/shiliu/icon` | Plugin icon |
| GET | `/shiliu/uploads/<name>` | Staged image files |

Failures come in two shapes and the panel has to handle both:

- Business failure: `{ ok: false, reason: "empty" | "busy" | "not-logged-in" | …, message: "…" }`
- Transport failure (404, malformed JSON, oversized body): `{ ok: false, error: { code, message } }`

## Tools

Seven tools are registered on the Host. Their arguments mirror the HTTP routes closely enough that the panel and the model can share documentation:

| Tool | Arguments | Notes |
| --- | --- | --- |
| `shiliu_layout` | `content`, `format`, `referenceUrl`, `templateId`, `themeId`, `title`, `digest`, `byline`, `showTitle`, `showByline`, `coverUrl` | Layout only; returns HTML, title, digest, warnings |
| `shiliu_save_draft` | the same, plus `author`, `albumTitle`, `original`, `coverMode`, `waitSeconds` | Lays out and saves to the WeChat draft box; never publishes |
| `shiliu_reference` | `url`, `name` | Extract and store a layout from a published article |
| `shiliu_list_templates` | — | List saved layouts |
| `shiliu_settings` | `action: "get" \| "set"`, `patch` | Read or change account defaults |
| `shiliu_login_status` | `login`, `waitSeconds` | Check login; `login: true` opens the window and waits for a scan |
| `shiliu_themes` | — | List the four themes |

## The two pipelines

**Layout (preview only)**

1. `parseContent` builds the document model; titles, bylines and images are recognised here.
2. If `referenceUrl` is given, `buildTemplate` learns that article first; if `templateId` is given, the stored template is loaded.
3. `renderArticle` renders with the template when possible and falls back to `renderAuto` when it is not; the response carries `fallback` in that case.
4. `sanitize` / `validate` clean the HTML and collect warnings, `saveRender` keeps a copy, and the response includes `file`.

**Saving a draft**

1. Run the layout pipeline to get the HTML, title and digest.
2. Fill in author, album, originality and cover mode from `settings`. Titles are truncated to 64 characters, digests to 120, authors to 8.
3. `collectLocalImages` finds every `<img src="/shiliu/uploads/…">` and hands the files to `browser.saveDraft`.
4. `beginProgress`, then in Playwright: confirm login (waiting for a scan if needed) → open the editor → set the title → upload body images and rewrite them to `mmbiz.qpic.cn` URLs → inject the body → digest/author/original/album/cover → save → read back the receipt.
5. `finishProgress`; on success write `onboarded` and `lastAuth` back to settings. Either way, `addHistory` records the attempt.

Progress step keys, in order: `launch`, `login`, `editor`, `title`, `upload`, `body`, `digest`, `author`, `original`, `album`, `cover`, `cover-crop`, `save`. `percent` never decreases, `trail` holds at most 40 entries, and a run that has not moved for five minutes is treated as stale.

## WeChat HTML compatibility

The WeChat editor applies its own filter before anything is published. `lib/wechat-html.js` runs first so that what reaches the editor is already acceptable:

- **Inline styles only.** WeChat drops `<style>` blocks and `class` / `id` attributes. `design.js` writes everything into `style="…"`, and `sanitize` removes any remaining `class`, `id` and `data-*` attributes.
- **Tag allowlist.** Only `section`, `p`, `span`, `strong`, `em`, `br`, `img`, `hr`, `blockquote`, lists, headings, tables, `a`, `figure` and a few text-level tags survive. `script`, `style`, `iframe`, `svg`, `canvas`, `video`, `audio`, `form`, `input`, `button`, `object` and `embed` are removed together with their content.
- **Attribute allowlist.** Only `style`, `src`, `href`, `alt`, `width` and `height` are kept. `on*` handlers, `javascript:` / `vbscript:` / `data:text/html` URLs, and `expression()`, `javascript:` or `position: fixed` inside `style` are stripped.
- **Images need a real `src`.** Lazy-loaded images often only carry `data-src`; `fillDataSrc` copies it over. An `<img>` with no `src` at all is dropped.
- **Image width is constrained.** Every image gets `max-width:100%;width:auto;height:auto;display:block;margin:0 auto;`, otherwise it overflows on phones.
- **Base64 backgrounds must go.** A base64 image in the body can break the editor's save button, so `stripBase64` removes it and `validate` raises `base64-images` for body images.
- **External links are flattened.** Readers cannot open off-site links inside a WeChat article, so `parse.inlineHtml` turns `[label](url)` into plain text. If an `<a href="http…">` survives anyway, `validate` reports `links`.
- **`&nbsp;` becomes a normal space**, which avoids odd gaps in the editor.

Warnings from `validate` never block a save. The codes are `tags`, `local-images`, `base64-images`, `links` and `fixed`.

## Layout extraction: how it works and where it stops

**Extraction**

1. `buildTemplate(url)` fetches the article HTML in Node (and checks that `js_content` is present), then loads it into headless Chromium via `setContent`. The title and account name come from `#activity-name` / `#js_name`.
2. `pageAnalyze()` runs in the page. It starts from `#js_content, .rich_media_content`, takes the direct children, and computes a structural signature for each subtree: tag name plus the `style` attribute plus child count, hashed.
3. Any structure that appears at least twice and contains text is a card candidate. The most repeated group wins. Nodes before the first card become `head`, nodes between cards become `separators`, and nodes after the last card become `tail`.
4. Slots are found inside the card: the title is the first element whose `style` mentions `font-size: 16px` (falling back to the first text node), the byline is a `<p>` starting with `文:` or `作者:`, and body lines are the remaining non-empty `<p>` elements. The first line is replaced by a `<!-- __LINES__ -->` comment and the rest are removed. The title text becomes `{{TITLE}}`, the byline `{{BYLINE}}`, and a cloned first line becomes the `lineUnit` with its text replaced by `{{LINE}}`.
5. The result is stored as the JSON shown above.

**Application**

`renderArticle` calls `splitEntries(doc)` first: content is split on `---`, each entry's first text block becomes a card title, the remaining text lines become its body, and images are collected separately. For each card the renderer substitutes `{{TITLE}}`, `{{BYLINE}}` and `<!-- __LINES__ -->` (or `{{LINES}}`), emits one line per body line from `lineUnit` (or repeats `lineUnit` markup), appends images after the text, inserts `separators` between entries, adds `head` and `tail` once, and sanitises the result.

**Limits**

- Only **repeated-card articles** work: the body needs at least two siblings with the same structure and some text. An article written as one big HTML blob, or with a unique layout per section, fails extraction and falls back to automatic design.
- The title slot relies on the `font-size: 16px` heuristic. If the original article used a different size, the title may end up in the first text node of the card instead.
- Templates depend on **inline styles**. Extraction HTML is sanitised, so `class` / `id` hooks are lost; articles styled through a `<style>` block will lose their look when reused.
- Non-text elements inside the card (rules, QR codes, sample images) are kept as they are. Rendering only substitutes text and appends images; it never clears the card's original images.
- Content without `---` produces a single card. Entries that contain only images are skipped.
- Templates are learned from public articles, so their images are `mmbiz.qpic.cn` links. If the originals were deleted or restricted, the reused layout will show the same broken images.

## Covers and login

- Automatic covers use the first `http(s)`, non-SVG image in the article (`pickCoverFromDoc`). A staged `/shiliu/uploads/…` path does not qualify; the image only becomes eligible after `saveDraft` uploads it to the material library and gets a CDN URL back.
- Setting a cover goes through the material-library dialog: the image is located by URL among the thumbnails. If it is not there, the save returns `cover-not-in-library` and the draft simply has no cover. The square cover is cropped from the centre at 1:1.
- Login is detected from the backend URL/HTML containing `token=\d+`, not from cookies — a guest session also sets `slave_sid` and friends. The session lives in `browser-profile/`, and all browser work is serialised so two flows can never fight over the same profile.

## Development and tests

```sh
# Pure-function tests: no browser, no Playwright required
node scripts/test.mjs

# Same thing through npm
npm test
```

`scripts/test.mjs` covers parsing, `---` splitting, image recognition, all four themes, template fallback, and `sanitize` / `fillDataSrc` / `validate`. It exits with status 1 on the first failed assertion.

A quick manual render:

```sh
node --input-type=module -e "
import('./lib/render.js').then(({ renderArticle }) => {
  const out = renderArticle({ content: 'Title\n\nBody', themeId: 'hand' })
  console.log(out.title, out.html.length)
})
"
```

Installing a local build for debugging:

```sh
plugin_manager install_bundle target=/absolute/path/to/dsh-shiliu-wechat-assistant
```

Once the plugin is registered in the profile, its HTTP surface is available on the DSH origin under `/shiliu`:

```sh
curl -s http://127.0.0.1:<DSH web port>/shiliu/api/status
```

## Known rough edges

- `GET /api/login` only returns the cached `settings.lastAuth`; it does not open a browser or verify the session. The Account tab's "refresh" can therefore show a stale state. A real check requires POST (which waits for a scan) or the `shiliu_login_status` tool.
- Transport failures use `{ ok:false, error:{ code, message } }` while business failures use `{ ok:false, reason, message }`; both exist and the client must handle both.
- `history.js` still reads legacy `genre` / `poemCount` fields from the older plugin (new records write `category` / `itemCount`). Harmless for the panel, but old entries expose those keys.
- `package.json`'s `files` list omits `scripts/`, so the test script ships with the repository but not with the published npm package.
