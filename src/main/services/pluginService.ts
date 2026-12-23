import http from 'node:http'
import https from 'node:https'
import { promises as fs, createWriteStream, existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { X509Certificate, randomUUID } from 'node:crypto'
import { generate as generateCertificate } from 'selfsigned'
import { z } from 'zod'
import { normalizeDoi, normalizeWhitespace, yearFromDate } from '@shared/normalize'
import type {
  Article,
  BrowserExtensionInstallInfo,
  BrowserKind,
  BrowserOpenResult,
  CitationFormatTemplate,
  CreateArticleInput,
  PluginReference,
  PluginStatus,
  WpsInstallResult,
  WordSetupResult
} from '@shared/types'
import { detectBrowsers, openBrowserPage } from './browserLauncher'
import { CslStyleService } from './cslStyles'
import { cslItemToCreateInput } from './cslImport'
import type { ArticleRepo } from '../db/repositories/articles'
import type { PdfRepo } from '../db/repositories/pdfs'
import type { MetadataService } from './metadata'
import type { PdfService } from './pdf'

const execFileAsync = promisify(execFile)

const MAX_CAPTURE_BODY = 2 * 1024 * 1024
const MAX_IMPORT_BODY = 5 * 1024 * 1024
const MAX_PDF_BYTES = 120 * 1024 * 1024
const METADATA_TIMEOUT_MS = 12_000

class PluginRequestError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message)
    this.name = 'PluginRequestError'
  }
}

const captureSchema = z.object({
  pageUrl: z.string().max(2000).optional(),
  doi: z.string().max(300).optional(),
  metadata: z
    .object({
      title: z.string().max(1000).optional(),
      authors: z.array(z.string().max(300)).max(100).optional(),
      journalTitle: z.string().max(300).optional(),
      year: z.number().int().min(1500).max(2200).optional(),
      publicationDate: z.string().max(40).optional(),
      volume: z.string().max(40).optional(),
      issue: z.string().max(40).optional(),
      pages: z.string().max(80).optional(),
      abstract: z.string().max(50_000).optional(),
      publisher: z.string().max(300).optional(),
      articleType: z.string().max(100).optional(),
      keywords: z.array(z.string().max(100)).max(50).optional(),
      url: z.string().max(2000).optional()
    })
    .optional()
})

type CaptureBody = z.infer<typeof captureSchema>

const referenceImportSchema = z.object({
  items: z
    .array(
      z.object({
        ref: z.string().max(400).optional(),
        item: z.unknown()
      })
    )
    .max(1000)
})

const cslFormatSchema = z.object({
  styleId: z.string().min(1).max(200),
  clusters: z.array(z.array(z.string().max(100)).max(100)).max(500).optional(),
  orderedIds: z.array(z.string().max(100)).max(2000).optional(),
  bibliographyIds: z.array(z.string().max(100)).max(2000).optional()
})

function clean(value?: string | null): string | null {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error('Metadata lookup timed out')), ms)
      })
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export interface PluginServiceOptions {
  dataDir: string
  resourcesRoot: string
  version: string
  token: string
  articles: ArticleRepo
  metadata?: Pick<MetadataService, 'enrich'>
  pdf?: Pick<PdfService, 'importOne'>
  pdfs?: Pick<PdfRepo, 'attachToArticle'>
  onArticlesIngested?: (articleIds: string[]) => void
  httpPort?: number
  httpsPort?: number
  wpsAddonsDir?: string
  resident?: boolean
  fetchImpl?: typeof fetch
  openExternalUrl?: (url: string) => Promise<void>
  trustCertificate?: (certPath: string) => Promise<void>
  analyzeCitationFormat?: (
    example: string,
    language: 'zh' | 'en'
  ) => Promise<Omit<CitationFormatTemplate, 'id' | 'source' | 'createdAt'>>
}

export class PluginService {
  private httpServer: http.Server | null = null
  private httpsServer: https.Server | null = null
  private httpPort: number
  private httpsPort: number
  private httpError: string | null = null
  private httpsError: string | null = null
  private started = false
  private readonly wordDir: string
  private readonly certDir: string
  private readonly keyPath: string
  private readonly certPath: string
  private readonly trustMarkerPath: string
  private readonly manifestPath: string
  private readonly wpsAddonsDir: string
  private readonly formatsPath: string
  private readonly cslStyles: CslStyleService
  private resident: boolean
  private extensionSeenAt = 0
  private extensionVersion: string | null = null

  constructor(private readonly options: PluginServiceOptions) {
    this.httpPort = options.httpPort ?? 47831
    this.httpsPort = options.httpsPort ?? 47832
    this.wordDir = path.join(options.dataDir, 'office-addin')
    this.certDir = path.join(this.wordDir, 'certs')
    this.keyPath = path.join(this.certDir, 'localhost.key')
    this.certPath = path.join(this.certDir, 'localhost.crt')
    this.trustMarkerPath = path.join(this.certDir, 'trusted.txt')
    this.manifestPath = path.join(this.wordDir, 'manifest.xml')
    this.formatsPath = path.join(this.wordDir, 'citation-formats.json')
    this.wpsAddonsDir = options.wpsAddonsDir ?? defaultWpsAddonsDir()
    this.resident = options.resident === true
    this.cslStyles = new CslStyleService({
      stylesDir: path.join(this.wordDir, 'csl-styles'),
      resourcesRoot: options.resourcesRoot,
      articles: options.articles,
      fetchImpl: options.fetchImpl
    })
  }

  private get wpsTargetDir(): string {
    return path.join(this.wpsAddonsDir, `LiteratureX_${this.options.version}`)
  }

  private get wpsPublishPath(): string {
    return path.join(this.wpsAddonsDir, 'publish.xml')
  }

  private get officeSource(): string {
    return path.join(this.options.resourcesRoot, 'office-plugin')
  }

  private get browserExtensionSource(): string {
    return path.join(this.options.resourcesRoot, 'browser-extension')
  }

  private get browserExtensionPreparedPath(): string {
    return path.join(this.options.dataDir, 'browser-extension')
  }

  private get signedExtensionDir(): string {
    return path.join(this.options.dataDir, 'signed-extensions')
  }

  async start(): Promise<void> {
    if (this.started) return
    this.started = true
    await this.startHttp()
    await this.startHttps()
    await this.syncInstalledWpsConfig().catch(() => undefined)
  }

  async stop(): Promise<void> {
    const close = (server: http.Server | https.Server | null): Promise<void> =>
      new Promise((resolve) => {
        if (!server) {
          resolve()
          return
        }
        server.close(() => resolve())
      })
    const httpServer = this.httpServer
    const httpsServer = this.httpsServer
    this.httpServer = null
    this.httpsServer = null
    await Promise.all([close(httpServer), close(httpsServer)])
    this.started = false
  }

  private startHttp(): Promise<void> {
    return new Promise((resolve) => {
      try {
        const server = http.createServer((request, response) => {
          void this.handle(request, response, 'http')
        })
        server.on('error', (error) => {
          this.httpError = error.message
          this.httpServer = null
          resolve()
        })
        server.listen(this.httpPort, '127.0.0.1', () => {
          this.httpServer = server
          this.httpError = null
          const address = server.address()
          if (address && typeof address === 'object') this.httpPort = address.port
          resolve()
        })
      } catch (error) {
        this.httpError = error instanceof Error ? error.message : String(error)
        resolve()
      }
    })
  }

  private async startHttps(): Promise<void> {
    if (!existsSync(this.certPath) || !existsSync(this.keyPath)) return
    await new Promise<void>((resolve) => {
      try {
        const server = https.createServer(
          {
            key: readFileSync(this.keyPath),
            cert: readFileSync(this.certPath)
          },
          (request, response) => {
            void this.handle(request, response, 'https')
          }
        )
        server.on('error', (error) => {
          this.httpsError = error.message
          this.httpsServer = null
          resolve()
        })
        server.listen(this.httpsPort, '127.0.0.1', () => {
          this.httpsServer = server
          this.httpsError = null
          const address = server.address()
          if (address && typeof address === 'object') this.httpsPort = address.port
          resolve()
        })
      } catch (error) {
        this.httpsError = error instanceof Error ? error.message : String(error)
        resolve()
      }
    })
  }

  private async handle(request: http.IncomingMessage, response: http.ServerResponse, scheme: 'http' | 'https'): Promise<void> {
    response.setHeader('Access-Control-Allow-Origin', '*')
    response.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS')
    response.setHeader('Access-Control-Allow-Headers', 'X-LiteratureX-Token, Content-Type')
    response.setHeader('Access-Control-Allow-Private-Network', 'true')
    response.setHeader('Cache-Control', 'no-store')
    if (request.method === 'OPTIONS') {
      response.writeHead(204)
      response.end()
      return
    }
    const url = new URL(request.url ?? '/', `${scheme}://127.0.0.1`)
    const pathname = url.pathname
    const method = request.method ?? 'GET'
    if (!pathname.startsWith('/api/plugin/') && method !== 'GET') {
      this.sendJson(response, 405, { error: 'Method not allowed' })
      return
    }
    if (pathname.startsWith('/api/plugin/') && !['GET', 'POST', 'DELETE'].includes(method)) {
      this.sendJson(response, 405, { error: 'Method not allowed' })
      return
    }
    try {
      if (pathname === '/extension/firefox.xpi' && method === 'GET') {
        const xpiPath = this.firefoxSignedXpiPath()
        if (!xpiPath) {
          this.sendJson(response, 404, { error: 'Signed Firefox package is not available' })
          return
        }
        await this.sendXpi(response, xpiPath)
        return
      }
      if (pathname === '/office' || pathname === '/office/' || pathname === '/office/index.html') {
        this.sendHtml(response, this.wordTaskpaneHtml(scheme))
        return
      }
      if (pathname === '/office/support.html') {
        this.sendHtml(response, this.supportHtml())
        return
      }
      if (pathname.startsWith('/office/')) {
        const file = pathname.slice('/office/'.length)
        const allowed = new Set([
          'app.js',
          'app.css',
          'foreign-citations.js',
          'icon-16.png',
          'icon-32.png',
          'icon-80.png'
        ])
        if (allowed.has(file)) {
          const filePath = path.join(this.officeSource, 'shared', file)
          const contentType = file.endsWith('.js')
            ? 'text/javascript; charset=utf-8'
            : file.endsWith('.css')
              ? 'text/css; charset=utf-8'
              : 'image/png'
          await this.sendFile(response, filePath, contentType)
          return
        }
      }
      if (pathname.startsWith('/api/plugin/')) {
        if (request.headers['x-literaturex-token'] !== this.options.token) {
          this.sendJson(response, 401, { error: 'Invalid LiteratureX plugin token' })
          return
        }
        this.touchExtensionClient(request)
        if (pathname === '/api/plugin/status') {
          this.sendJson(response, 200, {
            name: 'LiteratureX',
            version: this.options.version,
            count: this.options.articles.list({ scope: 'library', limit: 1 }).total,
            resident: this.resident
          })
          return
        }
        if (pathname === '/api/plugin/search') {
          const query = (url.searchParams.get('q') ?? '').trim()
          const limit = Math.min(Math.max(Number(url.searchParams.get('limit') ?? 30) || 30, 1), 100)
          this.sendJson(response, 200, this.search(query, limit))
          return
        }
        if (pathname === '/api/plugin/references') {
          const ids = (url.searchParams.get('ids') ?? '')
            .split(',')
            .map((id) => id.trim())
            .filter(Boolean)
            .slice(0, 200)
          this.sendJson(response, 200, { items: this.references(ids) })
          return
        }
        if (pathname === '/api/plugin/references/import' && method === 'POST') {
          await this.importReferences(request, response)
          return
        }
        if (pathname === '/api/plugin/formats' && method === 'GET') {
          this.sendJson(response, 200, {
            formats: [
              ...this.builtinFormats(),
              ...(await this.customFormats()),
              ...(await this.cslStyles.listFormats())
            ],
            publicStyleUrl: 'https://www.zotero.org/styles'
          })
          return
        }
        if (pathname === '/api/plugin/csl/search' && method === 'GET') {
          const query = (url.searchParams.get('q') ?? '').trim().slice(0, 200)
          try {
            this.sendJson(response, 200, await this.cslStyles.search(query))
          } catch (error) {
            throw new PluginRequestError(error instanceof Error ? error.message : String(error), 502)
          }
          return
        }
        if (pathname === '/api/plugin/csl/install' && method === 'POST') {
          const body = await this.readJsonBody(request)
          const styleId = typeof body.styleId === 'string' ? body.styleId.trim() : ''
          if (!styleId) throw new PluginRequestError('styleId is required', 400)
          try {
            const format = await this.cslStyles.install(styleId)
            this.sendJson(response, 200, { format })
          } catch (error) {
            throw new PluginRequestError(error instanceof Error ? error.message : String(error), 400)
          }
          return
        }
        if (pathname === '/api/plugin/csl/format' && method === 'POST') {
          let payload: z.infer<typeof cslFormatSchema>
          try {
            payload = cslFormatSchema.parse(await this.readJsonBody(request))
          } catch (error) {
            throw new PluginRequestError(
              error instanceof z.ZodError ? error.issues[0]?.message ?? 'Invalid CSL format payload' : 'Invalid CSL format payload',
              400
            )
          }
          try {
            this.sendJson(response, 200, await this.cslStyles.format(payload))
          } catch (error) {
            throw new PluginRequestError(error instanceof Error ? error.message : String(error), 400)
          }
          return
        }
        if (pathname === '/api/plugin/open-style-library' && method === 'POST') {
          if (!this.options.openExternalUrl) {
            throw new PluginRequestError('Opening the system browser is not available', 503)
          }
          try {
            await this.options.openExternalUrl('https://www.zotero.org/styles')
            this.sendJson(response, 200, { ok: true, url: 'https://www.zotero.org/styles' })
          } catch (error) {
            throw new PluginRequestError(error instanceof Error ? error.message : String(error), 502)
          }
          return
        }
        if (pathname === '/api/plugin/formats/analyze' && method === 'POST') {
          const body = await this.readJsonBody(request)
          const example = typeof body.example === 'string' ? body.example.slice(0, 8000) : ''
          const language = body.language === 'zh' ? 'zh' : 'en'
          if (!example.trim()) {
            this.sendJson(response, 400, { error: 'Paste a citation example first' })
            return
          }
          if (!this.options.analyzeCitationFormat) {
            this.sendJson(response, 503, { error: 'AI citation analysis is not available' })
            return
          }
          const draft = await this.options.analyzeCitationFormat(example, language)
          const format: CitationFormatTemplate = {
            id: `custom-${randomUUID()}`,
            source: 'custom',
            createdAt: new Date().toISOString(),
            ...draft
          }
          const formats = await this.customFormats()
          formats.push(format)
          await this.writeCustomFormats(formats)
          this.sendJson(response, 200, { format })
          return
        }
        if (pathname.startsWith('/api/plugin/formats/') && method === 'DELETE') {
          const id = decodeURIComponent(pathname.slice('/api/plugin/formats/'.length))
          if (id.startsWith('csl-')) {
            const removed = await this.cslStyles.remove(id.slice(4)).catch(() => false)
            if (!removed) {
              this.sendJson(response, 404, { error: 'Citation format not found' })
              return
            }
            this.sendJson(response, 200, { ok: true })
            return
          }
          const formats = await this.customFormats()
          const next = formats.filter((format) => format.id !== id)
          if (next.length === formats.length) {
            this.sendJson(response, 404, { error: 'Citation format not found' })
            return
          }
          await this.writeCustomFormats(next)
          this.sendJson(response, 200, { ok: true })
          return
        }
        if (pathname === '/api/plugin/articles' && method === 'POST') {
          await this.captureArticle(request, response)
          return
        }
        if (pathname === '/api/plugin/pdf' && method === 'POST') {
          await this.receiveArticlePdf(request, response, url)
          return
        }
      }
      this.sendJson(response, 404, { error: 'Not found' })
    } catch (error) {
      if (error instanceof PluginRequestError) {
        this.sendJson(response, error.status, { error: error.message })
        return
      }
      this.sendJson(response, 500, { error: error instanceof Error ? error.message : String(error) })
    }
  }

  private search(query: string, limit: number): { items: PluginReference[]; total: number } {
    if (query) {
      const result = this.options.articles.search({ scope: 'library', search: query, limit })
      return {
        items: result.items.map((item) => this.toReference(item.article)),
        total: result.total
      }
    }
    const result = this.options.articles.list({ scope: 'library', limit, sort: 'created_at' })
    return { items: result.items.map((article) => this.toReference(article)), total: result.total }
  }

  private references(ids: string[]): PluginReference[] {
    const seen = new Set<string>()
    const result: PluginReference[] = []
    for (const id of ids) {
      if (seen.has(id)) continue
      seen.add(id)
      const article = this.options.articles.get(id)
      if (article) result.push(this.toReference(article))
    }
    return result
  }

  private async importReferences(request: http.IncomingMessage, response: http.ServerResponse): Promise<void> {
    let body: z.infer<typeof referenceImportSchema>
    try {
      body = referenceImportSchema.parse(await this.readJsonBody(request, MAX_IMPORT_BODY))
    } catch (error) {
      if (error instanceof PluginRequestError) throw error
      if (error instanceof z.ZodError) {
        throw new PluginRequestError(error.issues[0]?.message ?? 'Invalid reference payload', 400)
      }
      throw new PluginRequestError('Invalid reference payload', 400)
    }
    const results: Array<{
      ref?: string
      articleId: string | null
      title?: string
      created?: boolean
      updated?: boolean
      error?: string
    }> = []
    const ingested: string[] = []
    for (const entry of body.items) {
      const input = cslItemToCreateInput(entry.item)
      if (!input) {
        results.push({ ref: entry.ref, articleId: null, error: 'Missing title or DOI' })
        continue
      }
      const result = this.options.articles.upsertFromSource(input, { inLibrary: true, source: input.source })
      if (result.created || result.updated) ingested.push(result.article.id)
      results.push({
        ref: entry.ref,
        articleId: result.article.id,
        title: result.article.title,
        created: result.created,
        updated: result.updated
      })
    }
    if (ingested.length) this.options.onArticlesIngested?.([...new Set(ingested)])
    this.sendJson(response, 200, {
      items: results,
      created: results.filter((item) => item.created).length,
      matched: results.filter((item) => item.articleId && !item.created).length
    })
  }

  private touchExtensionClient(request: http.IncomingMessage): void {
    const raw = request.headers['x-literaturex-client']
    const value = Array.isArray(raw) ? raw[0] : raw
    const match = typeof value === 'string' ? /^browser-extension\/(.+)$/i.exec(value) : null
    if (!match) return
    this.extensionSeenAt = Date.now()
    this.extensionVersion = match[1] ?? null
  }

  private httpUrl(value?: string | null): string | null {
    const candidate = clean(value)
    if (!candidate) return null
    try {
      const parsed = new URL(candidate)
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.toString()
    } catch {
      /* not a valid absolute URL */
    }
    return null
  }

  private async captureArticle(request: http.IncomingMessage, response: http.ServerResponse): Promise<void> {
    let body: CaptureBody
    try {
      body = captureSchema.parse(await this.readJsonBody(request, MAX_CAPTURE_BODY))
    } catch (error) {
      if (error instanceof PluginRequestError) throw error
      if (error instanceof z.ZodError) {
        throw new PluginRequestError(error.issues[0]?.message ?? 'Invalid capture payload', 400)
      }
      throw new PluginRequestError('Invalid capture payload', 400)
    }
    const meta = body.metadata ?? {}
    const pageUrl = this.httpUrl(body.pageUrl ?? meta.url)
    const doi = normalizeDoi(body.doi ?? null)
    const titleInput = normalizeWhitespace(meta.title ?? '')
    const offline = process.env['LITERATUREX_OFFLINE'] === '1'
    const warnings: string[] = []
    let enrichment: Awaited<ReturnType<MetadataService['enrich']>> = null
    if (!offline && this.options.metadata && (doi || titleInput)) {
      try {
        enrichment = await withTimeout(
          this.options.metadata.enrich({
            title: titleInput || null,
            doi,
            journalTitle: clean(meta.journalTitle),
            abstract: clean(meta.abstract),
            authors: meta.authors ?? [],
            year: meta.year ?? null
          }),
          METADATA_TIMEOUT_MS
        )
      } catch (error) {
        warnings.push(`Metadata lookup failed: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
    const record = enrichment?.record ?? null
    const title = normalizeWhitespace(record?.title ?? titleInput)
    if (!title) throw new PluginRequestError('A title or DOI is required', 400)
    const resolvedDoi = clean(record?.doi) ?? doi ?? null
    const journalTitle = clean(record?.journalTitle) ?? clean(meta.journalTitle)
    const year = record?.year ?? meta.year ?? yearFromDate(record?.publicationDate ?? meta.publicationDate ?? null)
    const authors = (record?.authors?.length ? record.authors : (meta.authors ?? []))
      .map((author) => author.trim())
      .filter((author) => author.length > 0)
      .slice(0, 100)
    const keywords = [...new Set([...(record?.keywords ?? []), ...(meta.keywords ?? [])].map((keyword) => keyword.trim()).filter(Boolean))].slice(0, 50)
    const input: CreateArticleInput = {
      title,
      doi: resolvedDoi,
      journalTitle,
      publisher: clean(record?.publisher) ?? clean(meta.publisher),
      publicationDate: clean(record?.publicationDate) ?? clean(meta.publicationDate),
      year,
      volume: clean(record?.volume) ?? clean(meta.volume),
      issue: clean(record?.issue) ?? clean(meta.issue),
      pages: clean(record?.pages) ?? clean(meta.pages),
      abstract: clean(record?.abstract) ?? clean(meta.abstract),
      url: pageUrl ?? clean(record?.url),
      articleType: clean(record?.articleType) ?? clean(meta.articleType),
      keywords,
      authors,
      source: resolvedDoi ? 'doi' : 'manual',
      inLibrary: true,
      needsReview: !resolvedDoi || !journalTitle || !year
    }
    const result = this.options.articles.upsertFromSource(input, { inLibrary: true, source: input.source })
    const article = result.article
    const confidence: Record<string, number> = {
      title: record?.title ? (enrichment?.confidence.title ?? 0.8) : title ? 0.6 : 0,
      doi: record?.doi ? (enrichment?.confidence.doi ?? 1) : doi ? 0.7 : 0,
      authors: record?.authors?.length ? (enrichment?.confidence.authors ?? 0.7) : authors.length ? 0.6 : 0,
      journal: record?.journalTitle ? (enrichment?.confidence.journalTitle ?? 0.7) : journalTitle ? 0.6 : 0,
      year: record?.year ? (enrichment?.confidence.year ?? 0.9) : year ? 0.6 : 0
    }
    const needsReview = !article.doi || !article.journalTitle || !article.year
    this.options.articles.update(article.id, { metadataConfidence: confidence, needsReview }, false)
    if (result.created || result.updated) this.options.onArticlesIngested?.([article.id])
    this.sendJson(response, 200, {
      articleId: article.id,
      created: result.created,
      updated: result.updated,
      title: article.title,
      doi: article.doi ?? null,
      needsReview,
      warnings
    })
  }

  private async receiveArticlePdf(
    request: http.IncomingMessage,
    response: http.ServerResponse,
    url: URL
  ): Promise<void> {
    if (!this.options.pdf) throw new PluginRequestError('PDF import is not available', 503)
    const articleId = clean(url.searchParams.get('articleId'))
    if (articleId && !this.options.articles.getRow(articleId)) {
      throw new PluginRequestError('Article not found', 404)
    }
    const sourceUrl = this.httpUrl((url.searchParams.get('sourceUrl') ?? '').slice(0, 2000))
    const requestedName = clean(url.searchParams.get('fileName')) ?? 'browser-capture.pdf'
    const fileName = requestedName.replace(/[\\/:*?"<>|]/g, ' ').slice(-180).trim() || 'browser-capture.pdf'
    const tempDir = path.join(this.options.dataDir, '.tmp')
    await fs.mkdir(tempDir, { recursive: true })
    const tempPath = path.join(tempDir, `browser-${randomUUID()}.pdf`)
    try {
      await this.receivePdf(request, tempPath)
      const handle = await fs.open(tempPath, 'r')
      try {
        const head = Buffer.alloc(5)
        await handle.read(head, 0, 5, 0)
        if (head.toString('latin1') !== '%PDF-') {
          throw new PluginRequestError('The uploaded file is not a PDF', 415)
        }
      } finally {
        await handle.close()
      }
      const item = await this.options.pdf.importOne(tempPath, {
        mode: 'managed',
        articleId: articleId ?? undefined,
        sourceUrl: sourceUrl ?? undefined
      })
      if (item.status === 'error') {
        if (/UNIQUE constraint failed: articles\.doi_normalized/i.test(item.error ?? '')) {
          throw new PluginRequestError('This PDF belongs to another article already in the library', 409)
        }
        throw new PluginRequestError(item.error ?? 'PDF import failed', 400)
      }
      if (item.status === 'duplicate') {
        if (articleId && item.pdfId && !item.articleId) {
          if (!this.options.pdfs) throw new PluginRequestError('PDF attach is not available', 503)
          this.options.pdfs.attachToArticle(item.pdfId, articleId)
          this.sendJson(response, 200, {
            pdfId: item.pdfId,
            articleId,
            title: item.title ?? null,
            duplicate: true,
            warnings: item.warnings ?? []
          })
          return
        }
        if (articleId && item.articleId && item.articleId !== articleId) {
          throw new PluginRequestError('This PDF is already attached to another article', 409)
        }
        this.sendJson(response, 200, {
          pdfId: item.pdfId ?? null,
          articleId: item.articleId ?? articleId ?? null,
          title: item.title ?? null,
          duplicate: true,
          warnings: item.warnings ?? []
        })
        return
      }
      this.sendJson(response, 200, {
        pdfId: item.pdfId ?? null,
        articleId: item.articleId ?? articleId ?? null,
        title: item.title ?? null,
        duplicate: false,
        fileName,
        warnings: item.warnings ?? []
      })
    } finally {
      await fs.rm(tempPath, { force: true }).catch(() => undefined)
    }
  }

  private receivePdf(request: http.IncomingMessage, targetPath: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const declared = Number(request.headers['content-length'] ?? NaN)
      if (Number.isFinite(declared) && declared > MAX_PDF_BYTES) {
        reject(new PluginRequestError('PDF exceeds the 120 MB limit', 413))
        return
      }
      const output = createWriteStream(targetPath)
      let size = 0
      let settled = false
      const fail = (error: unknown): void => {
        if (settled) return
        settled = true
        output.destroy()
        reject(error instanceof Error ? error : new Error(String(error)))
      }
      request.on('data', (chunk: Buffer) => {
        size += chunk.length
        if (size > MAX_PDF_BYTES) {
          request.destroy()
          fail(new PluginRequestError('PDF exceeds the 120 MB limit', 413))
        }
      })
      request.on('aborted', () => fail(new PluginRequestError('Upload aborted', 400)))
      request.on('error', fail)
      output.on('error', fail)
      output.on('finish', () => {
        if (settled) return
        settled = true
        if (!size) reject(new PluginRequestError('The PDF body is empty', 400))
        else resolve()
      })
      request.pipe(output)
    })
  }

  private toReference(article: Article): PluginReference {
    return {
      id: article.id,
      title: article.title,
      authors: article.authors.map((author) => author.name),
      journalTitle: article.journalTitle ?? null,
      year: article.year ?? null,
      volume: article.volume ?? null,
      issue: article.issue ?? null,
      pages: article.pages ?? null,
      doi: article.doi ?? null,
      url: article.url ?? null
    }
  }

  private builtinFormats(): CitationFormatTemplate[] {
    return [
      {
        id: 'public-apa',
        name: 'APA (public CSL style)',
        description: 'Template inspired by the open-source APA CSL style.',
        inText: '({author}, {year})',
        bibliography: '{authors}. ({year}). {title}. {journal}, {volume}({issue}), {pages}. {doi}',
        numbered: false,
        source: 'public'
      },
      {
        id: 'public-gbt7714',
        name: 'GB/T 7714 (public CSL style)',
        description: 'Template inspired by the open-source GB/T 7714 CSL style.',
        inText: '[{index}]',
        bibliography: '[{index}] {authors}. {title}[J]. {journal}, {year}, {volume}({issue}): {pages}.',
        numbered: true,
        source: 'public'
      },
      {
        id: 'public-nature',
        name: 'Nature (public CSL style)',
        description: 'Template inspired by the open-source Nature CSL style.',
        inText: '{index}',
        bibliography: '{index}. {authors}. {title}. {journal} {volume}, {pages} ({year}).',
        numbered: true,
        source: 'public'
      },
      {
        id: 'public-ieee',
        name: 'IEEE (public CSL style)',
        description: 'Template inspired by the open-source IEEE CSL style.',
        inText: '[{index}]',
        bibliography: '[{index}] {authors}, "{title}," {journal}, vol. {volume}, no. {issue}, pp. {pages}, {year}.',
        numbered: true,
        source: 'public'
      }
    ]
  }

  private async customFormats(): Promise<CitationFormatTemplate[]> {
    try {
      const raw = await fs.readFile(this.formatsPath, 'utf8')
      const parsed = JSON.parse(raw) as CitationFormatTemplate[]
      if (!Array.isArray(parsed)) return []
      return parsed.filter(
        (format) =>
          format &&
          typeof format.id === 'string' &&
          typeof format.name === 'string' &&
          typeof format.bibliography === 'string' &&
          typeof format.inText === 'string'
      )
    } catch {
      return []
    }
  }

  private async writeCustomFormats(formats: CitationFormatTemplate[]): Promise<void> {
    await fs.mkdir(this.wordDir, { recursive: true })
    await fs.writeFile(this.formatsPath, JSON.stringify(formats.slice(0, 100), null, 2), 'utf8')
  }

  private readJsonBody(request: http.IncomingMessage, maxBytes = 1_000_000): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      let data = ''
      request.on('data', (chunk: Buffer) => {
        data += chunk.toString('utf8')
        if (data.length > maxBytes) {
          request.destroy()
          reject(new PluginRequestError('Request body is too large', 413))
        }
      })
      request.on('end', () => {
        try {
          resolve(JSON.parse(data || '{}') as Record<string, unknown>)
        } catch {
          resolve({})
        }
      })
      request.on('error', reject)
    })
  }

  status(): PluginStatus {
    return {
      version: this.options.version,
      httpRunning: Boolean(this.httpServer),
      httpsRunning: Boolean(this.httpsServer),
      httpPort: this.httpPort,
      httpsPort: this.httpsPort,
      httpError: this.httpError,
      httpsError: this.httpsError,
      wpsInstalled: existsSync(this.wpsTargetDir),
      wpsPath: this.wpsTargetDir,
      wpsPublishPath: this.wpsPublishPath,
      wordManifestExists: existsSync(this.manifestPath),
      wordManifestPath: this.manifestPath,
      certExists: existsSync(this.certPath) && existsSync(this.keyPath),
      wordTrusted: existsSync(this.certPath) && existsSync(this.trustMarkerPath),
      token: this.options.token,
      resident: this.resident,
      browserExtensionPath: this.browserExtensionPath(),
      browserExtensionGuidePath: this.browserExtensionGuidePath(),
      browserExtensionExists: existsSync(this.browserExtensionSource),
      browserExtensionPrepared: existsSync(this.browserExtensionPreparedPath),
      browserExtensionConnected: Date.now() - this.extensionSeenAt < 15 * 60 * 1000,
      browserExtensionVersion: this.extensionVersion
    }
  }

  guidePath(kind: 'wps' | 'word'): string {
    return path.join(this.officeSource, kind, 'GUIDE.md')
  }

  browserExtensionPath(): string {
    return existsSync(this.browserExtensionPreparedPath) ? this.browserExtensionPreparedPath : this.browserExtensionSource
  }

  browserExtensionGuidePath(): string {
    return path.join(this.browserExtensionPath(), 'install.html')
  }

  private firefoxSignedXpiPath(): string | null {
    const candidates = [
      path.join(this.signedExtensionDir, 'LiteratureX-firefox.xpi'),
      path.join(this.browserExtensionPath(), 'LiteratureX-firefox.xpi'),
      path.join(this.browserExtensionSource, 'LiteratureX-firefox.xpi')
    ]
    return candidates.find((candidate) => existsSync(candidate)) ?? null
  }

  private firefoxInstallUrl(): string | null {
    if (!this.httpServer) return null
    return `http://127.0.0.1:${this.httpPort}/extension/firefox.xpi`
  }

  async installFirefoxExtension(): Promise<BrowserOpenResult> {
    if (!this.firefoxSignedXpiPath()) {
      return {
        opened: false,
        browser: 'firefox',
        error: 'The signed Firefox package is not bundled in this build'
      }
    }
    const url = this.firefoxInstallUrl()
    if (!url) {
      return {
        opened: false,
        browser: 'firefox',
        error: 'The local plugin server is not running'
      }
    }
    return openBrowserPage('firefox', url)
  }

  async prepareBrowserExtension(): Promise<BrowserExtensionInstallInfo> {
    if (!existsSync(this.browserExtensionSource)) {
      throw new Error('Browser extension files are not built')
    }
    const target = this.browserExtensionPreparedPath
    await fs.mkdir(target, { recursive: true })
    await fs.cp(this.browserExtensionSource, target, { recursive: true, force: true })
    const sourceXpi = path.join(this.browserExtensionSource, 'LiteratureX-firefox.xpi')
    if (!existsSync(sourceXpi)) {
      await fs.rm(path.join(target, 'LiteratureX-firefox.xpi'), { force: true })
    }
    return {
      root: target,
      chromePath: path.join(target, 'chrome'),
      firefoxPath: path.join(target, 'firefox'),
      guidePath: path.join(target, 'install.html'),
      detected: await detectBrowsers(),
      firefoxXpiPath: this.firefoxSignedXpiPath()
    }
  }

  openBrowserExtensionPage(kind: BrowserKind): Promise<BrowserOpenResult> {
    return openBrowserPage(kind)
  }

  async installWps(): Promise<WpsInstallResult> {
    const source = path.join(this.officeSource, 'wps')
    if (!existsSync(source)) throw new Error('WPS add-in assets are missing from the installation')
    await fs.mkdir(this.wpsAddonsDir, { recursive: true })
    await fs.rm(this.wpsTargetDir, { recursive: true, force: true })
    await fs.mkdir(this.wpsTargetDir, { recursive: true })
    await fs.cp(source, this.wpsTargetDir, { recursive: true })
    await fs.cp(path.join(this.officeSource, 'shared'), path.join(this.wpsTargetDir, 'shared'), { recursive: true })
    await this.writeWpsConfig(this.wpsTargetDir)
    await fs.writeFile(
      path.join(this.wpsTargetDir, 'manifest.xml'),
      `<?xml version="1.0" encoding="UTF-8"?>\n<JsPlugin>\n  <ApiVersion>1.0.0</ApiVersion>\n  <Name>LiteratureX</Name>\n  <Description>Insert citations and a bibliography from the LiteratureX library.</Description>\n</JsPlugin>\n`,
      'utf8'
    )
    await this.writePublishXml()
    return { path: this.wpsTargetDir, publishXml: this.wpsPublishPath }
  }

  async uninstallWps(): Promise<void> {
    await fs.rm(this.wpsTargetDir, { recursive: true, force: true })
    if (existsSync(this.wpsPublishPath)) {
      let xml = await fs.readFile(this.wpsPublishPath, 'utf8')
      xml = xml.replace(/<jsplugin\b[^>]*\bname="LiteratureX"[^>]*\/>\s*/gi, '')
      await fs.writeFile(this.wpsPublishPath, xml, 'utf8')
    }
  }

  async setResident(enabled: boolean): Promise<PluginStatus> {
    this.resident = enabled === true
    await this.syncInstalledWpsConfig().catch(() => undefined)
    return this.status()
  }

  private async writeWpsConfig(targetDir: string): Promise<void> {
    const config = {
      apiBase: `http://127.0.0.1:${this.httpPort}`,
      token: this.options.token,
      host: 'wps',
      version: this.options.version,
      resident: this.resident
    }
    await fs.writeFile(
      path.join(targetDir, 'js', 'config.js'),
      `window.__LX_CONFIG__ = ${JSON.stringify(config, null, 2)}\n`,
      'utf8'
    )
  }

  private async syncInstalledWpsConfig(): Promise<void> {
    if (!existsSync(path.join(this.wpsTargetDir, 'js'))) return
    await this.writeWpsConfig(this.wpsTargetDir)
  }

  private async writePublishXml(): Promise<void> {
    const entry = `  <jsplugin name="LiteratureX" type="wps" url="LiteratureX_${this.options.version}" version="${this.options.version}" enable="enable_dev" install="null" customDomain="" debug=""/>`
    let xml = ''
    if (existsSync(this.wpsPublishPath)) {
      xml = await fs.readFile(this.wpsPublishPath, 'utf8')
    }
    if (!xml.trim()) {
      xml = '<?xml version="1.0" encoding="UTF-8"?>\n<jsplugins>\n</jsplugins>\n'
    }
    xml = xml.replace(/<jsplugin\b[^>]*\bname="LiteratureX"[^>]*\/>\s*/gi, '')
    if (xml.indexOf('</jsplugins>') >= 0) {
      xml = xml.replace('</jsplugins>', `${entry}\n</jsplugins>`)
    } else {
      xml = `${xml.trim()}\n<jsplugins>\n${entry}\n</jsplugins>\n`
    }
    await fs.writeFile(this.wpsPublishPath, xml, 'utf8')
  }

  async setupWord(): Promise<WordSetupResult> {
    await fs.mkdir(this.certDir, { recursive: true })
    await this.ensureCertificate()
    let trusted = existsSync(this.trustMarkerPath)
    let trustError: string | null = null
    if (!trusted) {
      try {
        if (this.options.trustCertificate) await this.options.trustCertificate(this.certPath)
        else await defaultTrustCertificate(this.certPath)
        await fs.writeFile(this.trustMarkerPath, new Date().toISOString(), 'utf8')
        trusted = true
      } catch (error) {
        trustError = error instanceof Error ? error.message : String(error)
      }
    }
    if (!this.httpsServer) await this.startHttps()
    await this.writeWordManifest()
    return {
      manifestPath: this.manifestPath,
      certPath: this.certPath,
      trusted,
      trustError,
      httpsRunning: Boolean(this.httpsServer),
      httpsError: this.httpsError
    }
  }

  private async ensureCertificate(): Promise<void> {
    if (existsSync(this.certPath) && existsSync(this.keyPath)) {
      try {
        const cert = new X509Certificate(await fs.readFile(this.certPath, 'utf8'))
        if (new Date(cert.validTo).getTime() > Date.now() + 86400000) return
      } catch {
        /* regenerate */
      }
    }
    const pems = await generateCertificate([{ name: 'commonName', value: 'localhost' }], {
      keySize: 2048,
      algorithm: 'sha256',
      notAfterDate: new Date(Date.now() + 3650 * 24 * 60 * 60 * 1000),
      extensions: [
        { name: 'basicConstraints', cA: false },
        { name: 'keyUsage', digitalSignature: true, keyEncipherment: true },
        { name: 'extKeyUsage', serverAuth: true },
        {
          name: 'subjectAltName',
          altNames: [
            { type: 2, value: 'localhost' },
            { type: 7, ip: '127.0.0.1' },
            { type: 7, ip: '::1' }
          ]
        }
      ]
    })
    await fs.writeFile(this.keyPath, pems.private, { encoding: 'utf8', mode: 0o600 })
    await fs.writeFile(this.certPath, pems.cert, 'utf8')
    await fs.rm(this.trustMarkerPath, { force: true }).catch(() => undefined)
  }

  private async writeWordManifest(): Promise<void> {
    const base = `https://127.0.0.1:${this.httpsPort}`
    const manifest = `<?xml version="1.0" encoding="UTF-8"?>
<OfficeApp xmlns="http://schemas.microsoft.com/office/appforoffice/1.1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:bt="http://schemas.microsoft.com/office/officeappbasictypes/1.0" xsi:type="TaskPaneApp">
  <Id>6f2c2f1e-3c1a-4b7e-9c6d-4d2a5b8e7c41</Id>
  <Version>1.0.0.0</Version>
  <ProviderName>LiteratureX</ProviderName>
  <DefaultLocale>zh-CN</DefaultLocale>
  <DisplayName DefaultValue="LiteratureX 参考文献" />
  <Description DefaultValue="从本地 LiteratureX 文库搜索文献，并在 Word 中插入引用与参考文献表。" />
  <IconUrl DefaultValue="${base}/office/icon-32.png" />
  <HighResolutionIconUrl DefaultValue="${base}/office/icon-80.png" />
  <SupportUrl DefaultValue="${base}/office/support.html" />
  <AppDomains>
    <AppDomain>${base}</AppDomain>
  </AppDomains>
  <Hosts>
    <Host Name="Document" />
  </Hosts>
  <Requirements>
    <Sets>
      <Set Name="WordApi" MinVersion="1.1" />
    </Sets>
  </Requirements>
  <DefaultSettings>
    <SourceLocation DefaultValue="${base}/office/index.html" />
  </DefaultSettings>
  <Permissions>ReadWriteDocument</Permissions>
  <VersionOverrides xmlns="http://schemas.microsoft.com/office/taskpaneappversionoverrides" xsi:type="VersionOverridesV1_0">
    <Requirements>
      <bt:Sets DefaultMinVersion="1.1">
        <bt:Set Name="AddinCommands" MinVersion="1.1" />
      </bt:Sets>
    </Requirements>
    <Hosts>
      <Host xsi:type="Document">
        <DesktopFormFactor>
          <ExtensionPoint xsi:type="PrimaryCommandSurface">
            <OfficeTab id="TabHome">
              <Group id="LX.Group">
                <Label resid="LX.Group.Label" />
                <Icon>
                  <bt:Image size="16" resid="LX.Icon.16" />
                  <bt:Image size="32" resid="LX.Icon.32" />
                  <bt:Image size="80" resid="LX.Icon.80" />
                </Icon>
                <Control xsi:type="Button" id="LX.OpenTaskpane">
                  <Label resid="LX.Button.Label" />
                  <Supertip>
                    <Title resid="LX.Button.Label" />
                    <Description resid="LX.Button.Tooltip" />
                  </Supertip>
                  <Icon>
                    <bt:Image size="16" resid="LX.Icon.16" />
                    <bt:Image size="32" resid="LX.Icon.32" />
                    <bt:Image size="80" resid="LX.Icon.80" />
                  </Icon>
                  <Action xsi:type="ShowTaskpane">
                    <TaskpaneId>Office.AutoShowTaskpaneWithDocument</TaskpaneId>
                    <SourceLocation resid="LX.Taskpane.Url" />
                  </Action>
                </Control>
              </Group>
            </OfficeTab>
          </ExtensionPoint>
        </DesktopFormFactor>
      </Host>
    </Hosts>
    <Resources>
      <bt:Images>
        <bt:Image id="LX.Icon.16" DefaultValue="${base}/office/icon-16.png" />
        <bt:Image id="LX.Icon.32" DefaultValue="${base}/office/icon-32.png" />
        <bt:Image id="LX.Icon.80" DefaultValue="${base}/office/icon-80.png" />
      </bt:Images>
      <bt:Urls>
        <bt:Url id="LX.Taskpane.Url" DefaultValue="${base}/office/index.html" />
      </bt:Urls>
      <bt:ShortStrings>
        <bt:String id="LX.Group.Label" DefaultValue="LiteratureX" />
        <bt:String id="LX.Button.Label" DefaultValue="LiteratureX 参考文献" />
      </bt:ShortStrings>
      <bt:LongStrings>
        <bt:String id="LX.Button.Tooltip" DefaultValue="搜索本地文库并插入引用与参考文献表" />
      </bt:LongStrings>
    </Resources>
  </VersionOverrides>
</OfficeApp>
`
    await fs.mkdir(this.wordDir, { recursive: true })
    await fs.writeFile(this.manifestPath, manifest, 'utf8')
  }

  private wordTaskpaneHtml(scheme: 'http' | 'https'): string {
    const port = scheme === 'https' ? this.httpsPort : this.httpPort
    const host = scheme === 'https' ? '127.0.0.1' : '127.0.0.1'
    const config = {
      apiBase: `${scheme}://${host}:${port}`,
      token: this.options.token,
      host: 'word',
      version: this.options.version,
      resident: this.resident
    }
    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>LiteratureX 参考文献</title>
<link rel="stylesheet" href="/office/app.css" />
<script src="https://appsforoffice.microsoft.com/lib/1/hosted/office.js"></script>
<script>window.__LX_CONFIG__ = ${JSON.stringify(config)};</script>
</head>
<body>
<div id="app"></div>
<script src="/office/foreign-citations.js"></script>
<script src="/office/app.js"></script>
</body>
</html>`
  }

  private supportHtml(): string {
    return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><title>LiteratureX 插件帮助</title>
<style>body{font-family:Segoe UI,Microsoft YaHei UI,sans-serif;margin:24px;max-width:720px;line-height:1.7;color:#16202a}h1{font-size:18px}h2{font-size:14px;margin-top:20px}code{background:#eef2f5;padding:2px 5px;border-radius:4px}p{font-size:13px}</style>
</head><body>
<h1>LiteratureX 参考文献插件</h1>
<h2>使用方式</h2>
<p>保持 LiteratureX 桌面应用运行，在任务窗格搜索文献，选择后点击“插入引用”。点击“参考文献表”会把已引用文献的完整条目插入文档末尾。</p>
<h2>Word 加载</h2>
<p>在 Word 中打开“插入 → 获取加载项 → 我的加载项 → 上传我的加载项”，选择 LiteratureX 生成的 <code>manifest.xml</code>。</p>
<h2>无法连接</h2>
<p>确认 LiteratureX 正在运行；本地插件服务地址为 <code>https://127.0.0.1:${this.httpsPort}</code>。首次使用需要在设置中安装 Word 加载项并信任本地证书。</p>
<h2>隐私</h2>
<p>插件只访问本机 127.0.0.1 上的 LiteratureX 服务；参考文献数据不会离开本机。</p>
</body></html>`
  }

  private async sendFile(response: http.ServerResponse, filePath: string, contentType: string): Promise<void> {
    try {
      const data = await fs.readFile(filePath)
      response.writeHead(200, { 'Content-Type': contentType })
      response.end(data)
    } catch {
      response.writeHead(404)
      response.end('Not found')
    }
  }

  private async sendXpi(response: http.ServerResponse, filePath: string): Promise<void> {
    try {
      const data = await fs.readFile(filePath)
      response.writeHead(200, {
        'Content-Type': 'application/x-xpinstall',
        'Content-Length': data.length,
        'Content-Disposition': `inline; filename="${path.basename(filePath)}"`
      })
      response.end(data)
    } catch {
      response.writeHead(404)
      response.end('Not found')
    }
  }

  private sendJson(response: http.ServerResponse, status: number, payload: unknown): void {
    const body = JSON.stringify(payload)
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
    response.end(body)
  }

  private sendHtml(response: http.ServerResponse, html: string): void {
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    response.end(html)
  }
}

function defaultWpsAddonsDir(): string {
  const override = process.env['LITERATUREX_WPS_ADDONS_DIR']
  if (override) return path.resolve(override)
  if (process.platform === 'win32') {
    return path.join(os.homedir(), 'AppData', 'Roaming', 'kingsoft', 'wps', 'jsaddons')
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Containers', 'com.kingsoft.wpsoffice.mac', 'Data', '.kingsoft', 'wps', 'jsaddons')
  }
  return path.join(os.homedir(), '.local', 'share', 'Kingsoft', 'wps', 'jsaddons')
}

async function defaultTrustCertificate(certPath: string): Promise<void> {
  if (process.platform !== 'win32') {
    throw new Error('Automatic certificate trust is only implemented on Windows. Trust the generated certificate manually.')
  }
  await execFileAsync('certutil.exe', ['-user', '-addstore', '-f', 'Root', certPath], {
    windowsHide: true
  })
}
