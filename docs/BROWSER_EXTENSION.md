# Browser Extension (Chrome / Edge / Firefox)

LiteratureX ships a local browser extension that saves article metadata and, when available, the PDF into the desktop library. Chrome/Edge are loaded as unpacked extensions; Firefox uses an AMO-signed package so it can be installed with one click or by dragging the `.xpi`, and survives browser restarts.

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
  sign-firefox.mjs         AMO unlisted signing → <userData>/signed-extensions/LiteratureX-firefox.xpi
```

Commands:

```bat
npm run build:extension          # rebuild resources/browser-extension
npm run package:extension        # zip both browsers into release/
npm run sign:extension:firefox   # require AMO_API_KEY / AMO_API_SECRET; signed XPI
npm run typecheck                # includes extensions/tsconfig.json
npm test                         # pretest rebuilds the extension
```

`resources/browser-extension/` is generated and git-ignored. `resources/` is copied into the packaged app by `electron-builder.yml` (`extraResources`), so the extension is available at `process.resourcesPath/resources/browser-extension`. Signed Firefox packages are deliberately kept **outside the project**, under `<userData>/signed-extensions/`.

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

Browsers do not let an external app silently install an extension. Chrome/Edge therefore keep the manual confirmation; Firefox is signed and can be installed with one click, by dragging the `.xpi`, or by double-clicking it.

1. Settings → Citation add-ins → Browser extension → **Install / update browser extension**.
2. The app copies the extension to `<userData>/browser-extension` (stable, writable path) and opens a wizard with the exact paths.
3. Chrome/Edge: use **Copy path** and **Open Chrome / Edge extensions**, then load the folder. Firefox: use **Install in Firefox**; or drag `<userData>/signed-extensions/LiteratureX-firefox.xpi` into Firefox / double-click it.
4. Paste the token into the extension options and test the connection. The wizard shows **Connected** after the extension sends a heartbeat.

**Chrome / Edge**

1. `chrome://extensions` (or `edge://extensions`) → Developer mode.
2. Load unpacked → `<userData>/browser-extension/chrome`.
3. Open the extension options, paste the token from LiteratureX, test the connection.

**Firefox 140+**

The app serves the signed package at `http://127.0.0.1:<httpPort>/extension/firefox.xpi` with `Content-Type: application/x-xpinstall`; **Install in Firefox** opens that URL in the detected Firefox. Installation is also possible by dragging the `.xpi` into a Firefox window, by double-clicking the file, or via `about:addons` → gear → **Install Add-on From File**.

For temporary development, use `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on** → `firefox/manifest.json`. Temporary add-ons disappear after restart.

### Signing the Firefox package

Firefox release/beta only installs signed add-ons. Signing is free through AMO's unlisted (self-distribution) channel:

1. Create API credentials at `https://addons.mozilla.org/developers/addon/api/key/`.
2. Store them **outside the project** at `<userData>/secrets/amo.env` (Windows: `%APPDATA%\LiteratureX\secrets\amo.env`):

```bat
AMO_API_KEY=your-key
AMO_API_SECRET=your-secret
```

   Alternatively set the same variables in the environment.
3. Run `npm run sign:extension:firefox`.

The script builds the extension, calls `web-ext sign --channel unlisted` with a temporary artifacts directory, and writes the signed package to `<userData>/signed-extensions/LiteratureX-firefox.xpi` plus a versioned copy in the same folder. The signed package is never written into the repository; the app serves the stable file at `/extension/firefox.xpi`.

Packaged builds do not bundle the signed XPI. Distribute it alongside the app, or place it in the target machine's `<userData>/signed-extensions/` so the in-app one-click button appears; otherwise Firefox users can still drag/double-click the XPI.

`LITERATUREX_AMO_ENV` and `LITERATUREX_SIGNED_EXTENSION_DIR` override the credentials file and output directory for CI.

The AMO add-on ID is `browser-extension@literaturex.app` and the version comes from `package.json`; AMO rejects reusing an already signed version, so bump the app version for every signed release.

If an older copy was loaded from the installation directory, remove it first and load the prepared folder. Chrome/Edge usually keep the unpacked extension until you remove it; Firefox temporary add-ons last only for the session.

## Troubleshooting

- **Connection failed**: LiteratureX must be running; check the HTTP port in Settings (default 47831) and the token.
- **Metadata saved, no PDF**: the page may have no PDF link, the PDF may require a subscription/institutional login, or the cross-origin host permission was denied. The article remains in the library; download an OA copy in the app or drag the PDF in.
- **Wrong article merged**: dedupe is DOI first, then exact normalized title + journal + year. Edit the metadata in the app to correct it.
- **Firefox extension disappeared**: temporary add-ons do not survive browser restarts. Install the signed `.xpi` instead.
- **Firefox refuses to install the XPI**: the build is unsigned, or the same version was already signed on AMO. Run `npm run sign:extension:firefox` after bumping the app version.
- **Install in Firefox does nothing**: Firefox was not detected or the local HTTP server is not running. Check Settings → technical info, or drag the `.xpi` into Firefox manually.
- **The one-click button is missing**: the build has no signed XPI in `<userData>/signed-extensions/`. Run the signing script, or use the temporary add-on flow for development.

## Testing status

- Integration tests cover the capture endpoint, DOI enrichment, dedupe, PDF upload/attach/idempotency/conflict, token auth, extension asset presence, and the signed Firefox XPI route when a package is present.
- Unit tests cover the DOM scraper with Happy DOM.
- The extension is manually loadable in Chrome/Edge and Firefox. Automated Firefox extension testing is not part of the repo; Chromium extension automation requires `npx playwright install chromium`.
