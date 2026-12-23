import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import https from 'node:https'
import { AppDatabase } from '../../src/main/db/database'
import { ArticleRepo } from '../../src/main/db/repositories/articles'
import { PdfRepo } from '../../src/main/db/repositories/pdfs'
import { SettingsRepo } from '../../src/main/db/repositories/settings'
import { PdfService } from '../../src/main/services/pdf'
import { PluginService } from '../../src/main/services/pluginService'
import { SettingsService } from '../../src/main/services/settings'
import type { EnrichResult } from '../../src/main/services/metadata'

const resourcesRoot = path.resolve(process.cwd(), 'resources')
const pdfFixture = path.join(process.cwd(), 'tests', 'fixtures', 'sample.pdf')

const secretBox = {
  available: true,
  encrypt: (value: string) => Buffer.from(value, 'utf8').toString('base64'),
  decrypt: (value: string) => Buffer.from(value, 'base64').toString('utf8')
}

const testCslXml = `<?xml version="1.0" encoding="utf-8"?>
<style xmlns="http://purl.org/net/xbiblio/csl" version="1.0" class="in-text" default-locale="en-US">
  <info>
    <title>Test Numeric</title>
    <id>http://www.zotero.org/styles/test-numeric</id>
    <updated>2024-01-01T00:00:00+00:00</updated>
  </info>
  <citation collapse="citation-number">
    <sort><key variable="citation-number"/></sort>
    <layout prefix="[" suffix="]" delimiter=","><text variable="citation-number"/></layout>
  </citation>
  <bibliography>
    <sort><key variable="citation-number"/></sort>
    <layout>
      <text variable="citation-number" suffix=". "/>
      <text variable="title"/>
    </layout>
  </bibliography>
</style>`

describe('office plugin service', () => {
  let dataDir: string
  let database: AppDatabase
  let articles: ArticleRepo
  let pdfs: PdfRepo
  let pdfService: PdfService
  let service: PluginService
  let articleId: string
  let enrichResult: EnrichResult | null
  let ingested: string[][]
  let openedUrls: string[]

  beforeEach(async () => {
    dataDir = mkdtempSync(path.join(tmpdir(), 'literaturex-plugin-'))
    openedUrls = []
    database = new AppDatabase(':memory:')
    articles = new ArticleRepo(database)
    pdfs = new PdfRepo(database)
    enrichResult = null
    ingested = []
    articleId = articles.create({
      title: 'Deep Learning for Tandem Mass Spectra',
      authors: ['Hongchao Ji', 'Mei Wang'],
      journalTitle: 'Journal of Natural Products',
      year: 2024,
      volume: '87',
      issue: '4',
      pages: '1001-1012',
      doi: '10.1021/acs.jnatprod.4c00123',
      source: 'manual'
    }).id
    const settings = new SettingsService(new SettingsRepo(database), secretBox, {
      managedDir: path.join(dataDir, 'pdfs')
    })
    const metadata = { enrich: async () => enrichResult }
    pdfService = new PdfService({
      articles,
      pdfs,
      metadata: metadata as never,
      settings,
      http: {} as never,
      dataDir
    })
    service = new PluginService({
      dataDir,
      resourcesRoot,
      version: '0.1.0',
      token: 'test-plugin-token',
      articles,
      metadata,
      pdf: pdfService,
      pdfs,
      onArticlesIngested: (ids) => ingested.push(ids),
      httpPort: 0,
      httpsPort: 0,
      wpsAddonsDir: path.join(dataDir, 'jsaddons'),
      fetchImpl: (async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url === 'https://www.zotero.org/styles-files/styles.json') {
          return new Response(
            JSON.stringify([
              {
                name: 'test-numeric',
                title: 'Test Numeric',
                dependent: 0,
                categories: { format: 'numeric', fields: ['science'] }
              }
            ]),
            { status: 200 }
          )
        }
        if (url === 'https://www.zotero.org/styles/test-numeric') {
          return new Response(testCslXml, { status: 200 })
        }
        return new Response('not found', { status: 404 })
      }) as typeof fetch,
      openExternalUrl: async (url) => {
        openedUrls.push(url)
      },
      trustCertificate: async () => undefined,
      analyzeCitationFormat: async (example) => ({
        name: example.toLowerCase().includes('nature') ? 'Nature Test' : 'Example Test',
        description: 'A format learned from an example.',
        inText: '({author}, {year})',
        bibliography: '{authors}. {title}. {journal} {year}.'
      })
    })
    await service.start()
  })

  afterEach(async () => {
    await service.stop()
    database.close()
    rmSync(dataDir, { recursive: true, force: true })
  })

  it('serves the token-protected API on loopback', async () => {
    const status = service.status()
    expect(status.httpRunning).toBe(true)
    expect(status.httpPort).toBeGreaterThan(0)
    const headers = { 'X-LiteratureX-Token': 'test-plugin-token' }

    const statusResponse = await fetch(`http://127.0.0.1:${status.httpPort}/api/plugin/status`, { headers })
    expect(statusResponse.status).toBe(200)
    const statusPayload = (await statusResponse.json()) as { count: number }
    expect(statusPayload.count).toBe(1)

    const searchResponse = await fetch(
      `http://127.0.0.1:${status.httpPort}/api/plugin/search?q=${encodeURIComponent('deep learning')}`,
      { headers }
    )
    const searchPayload = (await searchResponse.json()) as { items: Array<{ id: string; title: string }> }
    expect(searchPayload.items[0]?.id).toBe(articleId)

    const refsResponse = await fetch(
      `http://127.0.0.1:${status.httpPort}/api/plugin/references?ids=${articleId}`,
      { headers }
    )
    const refsPayload = (await refsResponse.json()) as { items: Array<{ doi: string }> }
    expect(refsPayload.items[0]?.doi).toBe('10.1021/acs.jnatprod.4c00123')

    const unauthorized = await fetch(`http://127.0.0.1:${status.httpPort}/api/plugin/status`)
    expect(unauthorized.status).toBe(401)
    expect(status.token).toBe('test-plugin-token')
    expect(status.browserExtensionPath).toContain('browser-extension')
    expect(status.browserExtensionExists).toBe(true)
    expect(status.browserExtensionConnected).toBe(false)

    const heartbeat = await fetch(`http://127.0.0.1:${status.httpPort}/api/plugin/status`, {
      headers: {
        'X-LiteratureX-Token': 'test-plugin-token',
        'X-LiteratureX-Client': 'browser-extension/1.2.3'
      }
    })
    expect(heartbeat.status).toBe(200)
    const connected = service.status()
    expect(connected.browserExtensionConnected).toBe(true)
    expect(connected.browserExtensionVersion).toBe('1.2.3')
  })

  it('keeps a dedicated guide for each add-in', () => {
    expect(existsSync(service.guidePath('wps'))).toBe(true)
    expect(existsSync(service.guidePath('word'))).toBe(true)
    expect(service.guidePath('wps')).toContain(path.join('office-plugin', 'wps', 'GUIDE.md'))
    expect(service.guidePath('word')).toContain(path.join('office-plugin', 'word', 'GUIDE.md'))
    expect(existsSync(path.join(resourcesRoot, 'browser-extension', 'install.html'))).toBe(true)
  })

  it('prepares a stable browser-extension folder and detects installed browsers', async () => {
    const info = await service.prepareBrowserExtension()
    expect(info.root).toBe(path.join(dataDir, 'browser-extension'))
    expect(existsSync(path.join(info.chromePath, 'manifest.json'))).toBe(true)
    expect(existsSync(path.join(info.firefoxPath, 'manifest.json'))).toBe(true)
    expect(existsSync(path.join(info.chromePath, 'background.js'))).toBe(true)
    expect(existsSync(info.guidePath)).toBe(true)
    expect(typeof info.detected.chrome).toBe('boolean')
    expect(typeof info.detected.edge).toBe('boolean')
    expect(typeof info.detected.firefox).toBe('boolean')
    const status = service.status()
    expect(status.browserExtensionPrepared).toBe(true)
    expect(status.browserExtensionPath).toBe(info.root)
  })

  it('serves an externally stored signed Firefox package for one-click install', async () => {
    const port = service.status().httpPort
    const sourceXpi = path.join(resourcesRoot, 'browser-extension', 'LiteratureX-firefox.xpi')
    const externalXpi = path.join(dataDir, 'signed-extensions', 'LiteratureX-firefox.xpi')
    const before = await fetch(`http://127.0.0.1:${port}/extension/firefox.xpi`)
    if (!existsSync(sourceXpi)) expect(before.status).toBe(404)

    const initial = await service.prepareBrowserExtension()
    expect(Boolean(initial.firefoxXpiPath)).toBe(existsSync(sourceXpi))
    if (!existsSync(sourceXpi)) {
      const install = await service.installFirefoxExtension()
      expect(install.opened).toBe(false)
      expect(install.error).toContain('not bundled')
    }

    const xpi = Buffer.from('signed-firefox-xpi-fixture')
    mkdirSync(path.dirname(externalXpi), { recursive: true })
    writeFileSync(externalXpi, xpi)

    const info = await service.prepareBrowserExtension()
    expect(info.firefoxXpiPath).toBe(externalXpi)

    const response = await fetch(`http://127.0.0.1:${port}/extension/firefox.xpi`)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('application/x-xpinstall')
    expect(Buffer.from(await response.arrayBuffer()).equals(xpi)).toBe(true)
  })

  it('captures browser page metadata, enriches by DOI and merges duplicates', async () => {
    enrichResult = {
      record: {
        title: 'Thermal proximity coaggregation for system-wide profiling of protein complex dynamics in cells',
        authors: ['Chris Soon Heng Tan', 'Ka Diam Go', 'Radoslaw M. Sobota'],
        doi: '10.1126/science.aan0346',
        journalTitle: 'Science',
        publisher: 'American Association for the Advancement of Science (AAAS)',
        publicationDate: '2018-03-09',
        year: 2018,
        volume: '359',
        issue: '6380',
        pages: '1170-1177',
        abstract: 'A proteome-wide strategy to monitor protein complex dynamics.',
        url: 'https://doi.org/10.1126/science.aan0346',
        articleType: 'journal-article',
        keywords: ['protein complexes'],
        source: 'crossref'
      },
      sources: ['crossref', 'openalex'],
      confidence: { title: 1, doi: 1, authors: 1, journalTitle: 1, year: 1 }
    }
    const base = `http://127.0.0.1:${service.status().httpPort}/api/plugin/articles`
    const headers = { 'X-LiteratureX-Token': 'test-plugin-token', 'Content-Type': 'application/json' }
    const request = () =>
      fetch(base, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          pageUrl: 'https://www.science.org/doi/10.1126/science.aan0346',
          doi: '10.1126/science.aan0346',
          metadata: {
            title: 'Thermal proximity coaggregation',
            authors: ['Page author'],
            journalTitle: 'Science',
            year: 2018
          }
        })
      })

    const first = await request()
    expect(first.status).toBe(200)
    const created = (await first.json()) as {
      articleId: string
      created: boolean
      updated: boolean
      title: string
      doi: string
      needsReview: boolean
      warnings: string[]
    }
    expect(created.created).toBe(true)
    expect(created.warnings).toEqual([])
    expect(created.needsReview).toBe(false)
    const article = articles.get(created.articleId)
    expect(article?.title).toContain('Thermal proximity coaggregation')
    expect(article?.doi).toBe('10.1126/science.aan0346')
    expect(article?.journalTitle).toBe('Science')
    expect(article?.volume).toBe('359')
    expect(article?.issue).toBe('6380')
    expect(article?.pages).toBe('1170-1177')
    expect(article?.publisher).toContain('AAAS')
    expect(article?.url).toBe('https://www.science.org/doi/10.1126/science.aan0346')
    expect(article?.authors.map((author) => author.name)).toEqual([
      'Chris Soon Heng Tan',
      'Ka Diam Go',
      'Radoslaw M. Sobota'
    ])
    expect(article?.metadataConfidence?.doi).toBe(1)
    expect(ingested).toEqual([[created.articleId]])

    const second = await request()
    const duplicate = (await second.json()) as {
      articleId: string
      created: boolean
      updated: boolean
    }
    expect(duplicate.created).toBe(false)
    expect(duplicate.articleId).toBe(created.articleId)
    expect(articles.findRowByDoi('10.1126/science.aan0346')?.id).toBe(created.articleId)

    const invalid = await fetch(base, { method: 'POST', headers, body: JSON.stringify({ metadata: {} }) })
    expect(invalid.status).toBe(400)
  })

  it('attaches browser-captured PDF bytes, is idempotent and rejects cross-article duplicates', async () => {
    enrichResult = null
    const base = `http://127.0.0.1:${service.status().httpPort}`
    const pdfBytes = new Uint8Array(readFileSync(pdfFixture))
    const upload = (targetArticleId = articleId) =>
      fetch(
        `${base}/api/plugin/pdf?articleId=${encodeURIComponent(targetArticleId)}&sourceUrl=${encodeURIComponent(
          'https://example.org/paper.pdf'
        )}`,
        {
          method: 'POST',
          headers: { 'X-LiteratureX-Token': 'test-plugin-token', 'Content-Type': 'application/pdf' },
          body: pdfBytes
        }
      )

    const first = await upload()
    expect(first.status).toBe(200)
    const payload = (await first.json()) as { pdfId: string; articleId: string; duplicate: boolean }
    expect(payload.duplicate).toBe(false)
    expect(payload.articleId).toBe(articleId)
    const article = articles.get(articleId)
    expect(article?.pdfFiles).toHaveLength(1)
    expect(article?.pdfFiles[0]?.sourceUrl).toBe('https://example.org/paper.pdf')

    const again = await upload()
    expect(again.status).toBe(200)
    expect(((await again.json()) as { duplicate: boolean }).duplicate).toBe(true)

    const other = articles.create({ title: 'Different article', doi: '10.1000/other', source: 'manual' })
    const conflict = await fetch(
      `${base}/api/plugin/pdf?articleId=${encodeURIComponent(other.id)}`,
      {
        method: 'POST',
        headers: { 'X-LiteratureX-Token': 'test-plugin-token', 'Content-Type': 'application/pdf' },
        body: pdfBytes
      }
    )
    expect(conflict.status).toBe(409)

    const notPdf = await fetch(`${base}/api/plugin/pdf`, {
      method: 'POST',
      headers: { 'X-LiteratureX-Token': 'test-plugin-token', 'Content-Type': 'application/pdf' },
      body: new TextEncoder().encode('<html>not a pdf</html>')
    })
    expect(notPdf.status).toBe(415)
  })

  it('imports CSL items from foreign citation fields and deduplicates them', async () => {
    const base = `http://127.0.0.1:${service.status().httpPort}/api/plugin/references/import`
    const headers = { 'X-LiteratureX-Token': 'test-plugin-token', 'Content-Type': 'application/json' }
    const payload = {
      items: [
        {
          ref: 'doi:10.1021/acs.jnatprod.4c00123',
          item: {
            type: 'article-journal',
            title: 'Deep Learning for Tandem Mass Spectra',
            author: [{ family: 'Ji', given: 'Hongchao' }],
            issued: { 'date-parts': [[2024]] },
            'container-title': 'Journal of Natural Products',
            volume: '87',
            issue: '4',
            page: '1001-1012',
            DOI: '10.1021/acs.jnatprod.4c00123'
          }
        },
        {
          ref: 'title:thermal proximity coaggregation|2018',
          item: {
            type: 'article-journal',
            title: 'Thermal proximity coaggregation',
            author: [{ family: 'Tan', given: 'Chris Soon Heng' }],
            issued: { 'date-parts': [[2018]] },
            'container-title': 'Science',
            DOI: '10.1126/science.aan0346'
          }
        }
      ]
    }
    const response = await fetch(base, { method: 'POST', headers, body: JSON.stringify(payload) })
    expect(response.status).toBe(200)
    const result = (await response.json()) as {
      items: Array<{ ref: string; articleId: string; created: boolean; matched?: boolean }>
      created: number
      matched: number
    }
    expect(result.created).toBe(1)
    expect(result.matched).toBe(1)
    expect(result.items[0]?.articleId).toBe(articleId)
    expect(result.items[0]?.created).toBe(false)
    const importedId = result.items[1]?.articleId
    expect(importedId).toBeTruthy()
    expect(result.items[1]?.created).toBe(true)
    const imported = articles.get(importedId!)
    expect(imported?.title).toBe('Thermal proximity coaggregation')
    expect(imported?.authors.map((author) => author.name)).toEqual(['Chris Soon Heng Tan'])
    expect(imported?.journalTitle).toBe('Science')
    expect(imported?.year).toBe(2018)
    expect(imported?.doi).toBe('10.1126/science.aan0346')
    expect(imported?.inLibrary).toBe(true)
    expect(ingested).toHaveLength(1)
    expect(ingested[0]).toEqual(expect.arrayContaining([articleId, importedId!]))

    const missing = await fetch(base, {
      method: 'POST',
      headers,
      body: JSON.stringify({ items: [{ ref: 'bad', item: {} }] })
    })
    expect(missing.status).toBe(200)
    const missingPayload = (await missing.json()) as { items: Array<{ articleId: string | null; error?: string }> }
    expect(missingPayload.items[0]?.articleId).toBeNull()
    expect(missingPayload.items[0]?.error).toContain('Missing title or DOI')

    const invalid = await fetch(base, {
      method: 'POST',
      headers,
      body: JSON.stringify({ items: 'nope' })
    })
    expect(invalid.status).toBe(400)
  })

  it('searches, downloads, formats with and removes Zotero CSL styles', async () => {
    const port = service.status().httpPort
    const headers = { 'X-LiteratureX-Token': 'test-plugin-token', 'Content-Type': 'application/json' }
    const base = `http://127.0.0.1:${port}`

    const search = await fetch(`${base}/api/plugin/csl/search?q=test`, { headers })
    expect(search.status).toBe(200)
    const searchPayload = (await search.json()) as {
      items: Array<{ styleId: string; title: string }>
      total: number
    }
    expect(searchPayload.total).toBe(1)
    expect(searchPayload.items[0]?.styleId).toBe('test-numeric')

    const install = await fetch(`${base}/api/plugin/csl/install`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ styleId: 'test-numeric' })
    })
    expect(install.status).toBe(200)
    const installed = (await install.json()) as { format: { id: string; source: string } }
    expect(installed.format.id).toBe('csl-test-numeric')
    expect(installed.format.source).toBe('csl')

    const formats = (await (await fetch(`${base}/api/plugin/formats`, { headers })).json()) as {
      formats: Array<{ id: string; source: string }>
    }
    expect(formats.formats.some((format) => format.id === 'csl-test-numeric')).toBe(true)
    expect(formats.formats.some((format) => String(format.id).startsWith('builtin-'))).toBe(false)

    const formatted = await fetch(`${base}/api/plugin/csl/format`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        styleId: 'test-numeric',
        clusters: [[articleId]],
        orderedIds: [articleId],
        bibliographyIds: [articleId]
      })
    })
    expect(formatted.status).toBe(200)
    const formattedPayload = (await formatted.json()) as {
      citations: Array<{ text: string; sup: boolean }>
      bibliography: string[]
    }
    expect(formattedPayload.citations).toEqual([{ text: '[1]', sup: false }])
    expect(formattedPayload.bibliography[0]).toContain('Deep Learning for Tandem Mass Spectra')

    const openLibrary = await fetch(`${base}/api/plugin/open-style-library`, {
      method: 'POST',
      headers,
      body: JSON.stringify({})
    })
    expect(openLibrary.status).toBe(200)
    expect(openedUrls).toContain('https://www.zotero.org/styles')

    const removed = await fetch(`${base}/api/plugin/formats/csl-test-numeric`, {
      method: 'DELETE',
      headers
    })
    expect(removed.status).toBe(200)
    const after = (await (await fetch(`${base}/api/plugin/formats`, { headers })).json()) as {
      formats: Array<{ id: string }>
    }
    expect(after.formats.some((format) => format.id === 'csl-test-numeric')).toBe(false)
  })

  it('lists public citation formats and saves LLM-learned formats', async () => {
    const port = service.status().httpPort
    const headers = { 'X-LiteratureX-Token': 'test-plugin-token', 'Content-Type': 'application/json' }
    const base = `http://127.0.0.1:${port}/api/plugin/formats`

    const initial = (await (await fetch(base, { headers })).json()) as {
      formats: Array<{ id: string; source: string; numbered?: boolean }>
      publicStyleUrl: string
    }
    expect(initial.formats.some((format) => format.id === 'builtin-numeric')).toBe(false)
    expect(initial.formats.some((format) => format.id === 'builtin-author-year')).toBe(false)
    expect(initial.formats.some((format) => format.source === 'public')).toBe(true)
    expect(initial.formats.find((format) => format.id === 'public-gbt7714')?.numbered).toBe(true)
    expect(initial.formats.find((format) => format.id === 'public-apa')?.numbered).toBe(false)
    expect(initial.publicStyleUrl).toContain('zotero.org/styles')

    const analyze = await fetch(`${base}/analyze`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ example: 'Nature 2024 example citation', language: 'en' })
    })
    expect(analyze.status).toBe(200)
    const created = (await analyze.json()) as { format: { id: string; name: string; source: string } }
    expect(created.format.name).toBe('Nature Test')
    expect(created.format.source).toBe('custom')

    const withCustom = (await (await fetch(base, { headers })).json()) as {
      formats: Array<{ id: string }>
    }
    expect(withCustom.formats.some((format) => format.id === created.format.id)).toBe(true)

    const removed = await fetch(`${base}/${encodeURIComponent(created.format.id)}`, { method: 'DELETE', headers })
    expect(removed.status).toBe(200)
    const finalList = (await (await fetch(base, { headers })).json()) as { formats: Array<{ id: string }> }
    expect(finalList.formats.some((format) => format.id === created.format.id)).toBe(false)
  })

  it('installs, registers and uninstalls the WPS add-in without touching other add-ins', async () => {
    const addonsDir = path.join(dataDir, 'jsaddons')
    mkdirSync(addonsDir, { recursive: true })
    writeFileSync(
      path.join(addonsDir, 'publish.xml'),
      '<?xml version="1.0" encoding="UTF-8"?>\n<jsplugins>\n  <jsplugin name="Other" type="wps" url="Other_1.0.0" version="1.0.0"/>\n</jsplugins>\n',
      'utf8'
    )
    const result = await service.installWps()
    expect(existsSync(path.join(result.path, 'index.html'))).toBe(true)
    expect(existsSync(path.join(result.path, 'ui', 'taskpane.html'))).toBe(true)
    expect(existsSync(path.join(result.path, 'shared', 'app.js'))).toBe(true)
    expect(existsSync(path.join(result.path, 'shared', 'foreign-citations.js'))).toBe(true)
    expect(readFileSync(path.join(result.path, 'ui', 'taskpane.html'), 'utf8')).toContain('foreign-citations.js')
    const config = readFileSync(path.join(result.path, 'js', 'config.js'), 'utf8')
    expect(config).toContain('test-plugin-token')
    expect(config).toContain('"resident": false')
    expect(service.status().resident).toBe(false)
    const residentStatus = await service.setResident(true)
    expect(residentStatus.resident).toBe(true)
    expect(readFileSync(path.join(result.path, 'js', 'config.js'), 'utf8')).toContain('"resident": true')
    const statusResponse = await fetch(`http://127.0.0.1:${service.status().httpPort}/api/plugin/status`, {
      headers: { 'X-LiteratureX-Token': 'test-plugin-token' }
    })
    expect(((await statusResponse.json()) as { resident: boolean }).resident).toBe(true)
    await service.setResident(false)
    expect(readFileSync(path.join(result.path, 'js', 'config.js'), 'utf8')).toContain('"resident": false')
    const ribbon = readFileSync(path.join(result.path, 'ribbon.xml'), 'utf8')
    for (const id of [
      'btnAddEditCitation',
      'btnAddEditBib',
      'btnTakeover',
      'btnRefresh',
      'btnPref',
      'btnAddNote',
      'btnUnlink',
      'btnExport',
      'btnAbout'
    ]) {
      expect(ribbon).toContain(`id="${id}"`)
    }
    expect(ribbon).toContain('插入/编辑引用')
    expect(existsSync(path.join(result.path, 'images', 'citation.svg'))).toBe(true)
    expect(existsSync(path.join(result.path, 'images', 'bibliography.svg'))).toBe(true)
    expect(existsSync(path.join(result.path, 'images', 'takeover.svg'))).toBe(true)
    const publish = readFileSync(result.publishXml, 'utf8')
    expect(publish).toContain('name="LiteratureX"')
    expect(publish).toContain('name="Other"')
    expect(service.status().wpsInstalled).toBe(true)

    await service.uninstallWps()
    expect(service.status().wpsInstalled).toBe(false)
    const publishAfter = readFileSync(result.publishXml, 'utf8')
    expect(publishAfter).not.toContain('name="LiteratureX"')
    expect(publishAfter).toContain('name="Other"')
  })

  it('generates a Word manifest, local certificate and HTTPS task pane', async () => {
    const result = await service.setupWord()
    expect(result.trusted).toBe(true)
    expect(existsSync(result.certPath)).toBe(true)
    expect(existsSync(result.manifestPath)).toBe(true)
    const status = service.status()
    expect(status.httpsRunning).toBe(true)
    expect(status.httpsPort).toBeGreaterThan(0)
    const manifest = readFileSync(result.manifestPath, 'utf8')
    expect(manifest).toContain(`https://127.0.0.1:${status.httpsPort}/office/index.html`)
    expect(manifest).toContain('ReadWriteDocument')
    expect(manifest).toContain('VersionOverrides')
    expect(manifest).toContain('Office.AutoShowTaskpaneWithDocument')
    expect(manifest).toContain('AddinCommands')
    expect(manifest).toContain('/office/icon-16.png')

    const html = await new Promise<string>((resolve, reject) => {
      https
        .get(
          `https://127.0.0.1:${status.httpsPort}/office/index.html`,
          { rejectUnauthorized: false },
          (response) => {
            let body = ''
            response.on('data', (chunk) => {
              body += chunk
            })
            response.on('end', () => resolve(body))
          }
        )
        .on('error', reject)
    })
    expect(html).toContain('office.js')
    expect(html).toContain('test-plugin-token')
    expect(html).toContain('/office/app.js')
    expect(html).toContain('/office/foreign-citations.js')
    expect(html).toContain('"resident":false')
  })
})
