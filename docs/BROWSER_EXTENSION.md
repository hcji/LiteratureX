# Browser Extension (Chrome / Edge / Firefox)

LiteratureX ships a local browser extension that saves article metadata and, when available, the PDF into the desktop library. It is a local-load extension: manifests, icons and permissions are store-ready, but this repository does not submit or sign store packages.

## Architecture

```
Chrome / Firefox
  popup / right-click link menu
    └─ content script
         ├─ citation_* / Dublin Core / Open Graph / JSON-LD scraping
         ├─ DOI detection (meta, URL)
         └─ same-origin PDF fetch with the browser session
              │ chunks over runtime port
              ▼
         background (service worker / event page)
              ├─ POST /api/plugin/articles   metadata
              └─ POST /api/plugin/pdf        raw PDF bytes
                        │ X-LiteratureX-Token
                        ▼
              PluginService  127.0.0.1:47831
                ├─ MetadataService.enrich (Crossref / OpenAlex / ...)
                ├─ ArticleRepo.upsertFromSource
                └─ PdfService.importOne(articleId, sourceUrl)
```

The background context is the only place that calls `127.0.0.1`; this avoids mixed-content and page CSP issues. The content script only reads the page and fetches publisher PDFs.

## Source and build

```
extensions/
  src/background.ts        capture/save orchestration, PDF transfer, context menu
  src/content.ts           DOM scraping + same-origin PDF fetch
  src/popup.ts             preview and save button
  src/options.ts           API URL, token, auto-PDF
  src/shared/              api, i18n, scrape, types
  manifests/               chrome.json (MV3 service worker), firefox.json (MV3 event page)
  public/                  popup/options HTML/CSS, icons, _locales, install.html, GUIDE.md
  build.mjs                esbuild IIFE bundles → resources/browser-extension/{chrome,firefox}
  package.mjs              store-ready zip files → release/
```

Commands:

```bat
npm run build:extension     # rebuild resources/browser-extension
npm run package:extension   # zip both browsers into release/
npm run typecheck           # includes extensions/tsconfig.json
npm test                    # pretest rebuilds the extension
```

`resources/browser-extension/` is generated and git-ignored. `resources/` is copied into the packaged app by `electron-builder.yml` (`extraResources`), so the extension is available at `process.resourcesPath/resources/browser-extension`.

## Capture API

All routes require `X-LiteratureX-Token`. The token is generated once per installation (`application_settings.plugin_token`) and shown as a copy button in Settings → Citation add-ins → Browser extension.

### `POST /api/plugin/articles`

```json
{
  "pageUrl": "https://www.science.org/doi/10.1126/science.aan0346",
  "doi": "10.1126/science.aan0346",
  "metadata": {
    "title": "Thermal proximity coaggregation ...",
    "authors": ["Chris Soon Heng Tan", "Ka Diam Go"],
    "journalTitle": "Science",
    "year": 2018,
    "volume": "359",
    "issue": "6380",
    "pages": "1170-1177",
    "abstract": "...",
    "keywords": ["protein complexes"]
  }
}
```

- Body limit: 2 MB.
- Enrichment by DOI/title is capped at 12 seconds; failures are returned in `warnings` while page metadata is still saved.
- DOI/title dedupe uses `ArticleRepo.upsertFromSource`; repeated saves merge instead of duplicating.
- Response: `{ articleId, created, updated, title, doi, needsReview, warnings }`.

### `POST /api/plugin/pdf`

`Content-Type: application/pdf`, raw bytes, limit 120 MB. Query parameters: `articleId?`, `sourceUrl?`, `fileName?`.

- The body is streamed to `<userData>/.tmp/browser-<uuid>.pdf`, validated for `%PDF-`, imported with `PdfService.importOne({ mode: 'managed', articleId, sourceUrl })`, then deleted.
- Duplicate SHA: an unassigned PDF is attached to `articleId`; a PDF attached to another article returns `409`; the same article is idempotent.
- Without `articleId` the PDF is imported on its own, extracting metadata and creating/merging the article.
- A PDF whose DOI belongs to another existing article returns `409` instead of violating the DOI unique index.

## Permissions and privacy

| Permission | Why |
| --- | --- |
| `activeTab` + `scripting` | Read the current page only when the user opens the popup/context menu |
| `storage` | Save the API URL, token, auto-PDF flag |
| `contextMenus` (Chrome) / `menus` (Firefox) | "Save to LiteratureX" on PDF links |
| `host_permissions: http://127.0.0.1/*` | Talk to the local app only |
| `optional_host_permissions: http(s)://*/*` | Fetch cross-origin PDFs; requested on first save, can be denied |

The token is stored in `chrome.storage.local` / `browser.storage.local`. No telemetry, no third-party upload; metadata enrichment happens in the desktop app.

## Loading

Browsers do not allow an external app to install an extension silently. LiteratureX therefore assists with everything except the final browser confirmation:

1. Settings → Citation add-ins → Browser extension → **Install / update browser extension**.
2. The app copies the extension to `<userData>/browser-extension` (stable, writable path) and opens a wizard with the exact paths.
3. Use **Copy path** and **Open Chrome / Edge extensions** or **Open Firefox debugging**, then load the folder shown in the wizard.
4. Paste the token into the extension options and test the connection. The wizard shows **Connected** after the extension sends a heartbeat.

**Chrome / Edge**

1. `chrome://extensions` (or `edge://extensions`) → Developer mode.
2. Load unpacked → `<userData>/browser-extension/chrome`.
3. Open the extension options, paste the token from LiteratureX, test the connection.

**Firefox 140+**

1. `about:debugging#/runtime/this-firefox` → Load Temporary Add-on.
2. Select `<userData>/browser-extension/firefox/manifest.json`.
3. Temporary add-ons disappear after restart. Permanent installation requires an AMO-signed package; signing/submission is out of scope for this repository.

If an older copy was loaded from the installation directory, remove it first and load the prepared folder. Chrome/Edge usually keep the unpacked extension until you remove it; Firefox temporary add-ons last only for the session.

## Troubleshooting

- **Connection failed**: LiteratureX must be running; check the HTTP port in Settings (default 47831) and the token.
- **Metadata saved, no PDF**: the page may have no PDF link, the PDF may require a subscription/institutional login, or the cross-origin host permission was denied. The article remains in the library; download an OA copy in the app or drag the PDF in.
- **Wrong article merged**: dedupe is DOI first, then exact normalized title + journal + year. Edit the metadata in the app to correct it.
- **Firefox extension disappeared**: temporary add-ons do not survive browser restarts.

## Testing status

- Integration tests cover the capture endpoint, DOI enrichment, dedupe, PDF upload/attach/idempotency/conflict, token auth and extension asset presence.
- Unit tests cover the DOM scraper with Happy DOM.
- The extension is manually loadable in Chrome/Edge and Firefox. Automated Firefox extension testing is not part of the repo; Chromium extension automation requires `npx playwright install chromium`.
