import { promises as fs, existsSync } from 'node:fs'
import path from 'node:path'
import CSL from 'citeproc'
import bundledLocaleDir from 'citeproc-locales/getLocalePath.js'
import type { Article, CitationFormatTemplate } from '@shared/types'
import type { ArticleRepo } from '../db/repositories/articles'

const CATALOG_URL = 'https://www.zotero.org/styles-files/styles.json'
const STYLE_BASE_URL = 'https://www.zotero.org/styles/'
const LOCALES_BASE_URL = 'https://raw.githubusercontent.com/citation-style-language/locales/master/'
const CATALOG_TTL_MS = 12 * 60 * 60 * 1000
const FETCH_TIMEOUT_MS = 20_000
const MAX_STYLE_BYTES = 512 * 1024
const MAX_LOCALE_BYTES = 128 * 1024
const STYLE_ID_RE = /^[a-z0-9][a-z0-9._-]{0,160}$/i
const LOCALE_RE = /^[a-z]{2,3}(?:-[a-z0-9]+)?$/i

export interface CslStyleRecord {
  styleId: string
  title: string
  parentStyleId: string | null
  locale: string
  citationFormat: string
  updatedAt: string
}

interface CslCatalogEntry {
  name: string
  title: string
  dependent?: number | boolean
  categories?: { format?: string; fields?: string[] }
  updated?: string
  href?: string
}

export interface CslFormatRequest {
  styleId: string
  clusters?: string[][]
  orderedIds?: string[]
  bibliographyIds?: string[]
}

export interface CslFormatResponse {
  citations: Array<{ text: string; sup: boolean }>
  bibliography: string[]
}

export interface CslStyleServiceOptions {
  stylesDir: string
  resourcesRoot: string
  articles: ArticleRepo
  fetchImpl?: typeof fetch
}

interface CslItem {
  id: string
  type: string
  title: string
  author?: Array<{ family?: string; given?: string; literal?: string }>
  issued?: { 'date-parts': number[][] }
  'container-title'?: string
  volume?: string
  issue?: string
  page?: string
  DOI?: string
  URL?: string
}

function decodeEntities(value: string): string {
  return String(value || '')
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
}

function stripTags(value: string): string {
  return String(value || '').replace(/<[^>]+>/g, '')
}

function decodeXmlEntities(value: string): string {
  return decodeEntities(value)
}

function parseStyleTitle(xml: string): string {
  const match = /<title>([\s\S]*?)<\/title>/i.exec(xml)
  return match ? decodeXmlEntities(match[1]).replace(/\s+/g, ' ').trim() : ''
}

function parseParentStyleId(xml: string): string | null {
  const linkRe = /<link\b[^>]*>/gi
  let match: RegExpExecArray | null
  while ((match = linkRe.exec(xml))) {
    const tag = match[0]
    if (!/\brel\s*=\s*["']independent-parent["']/i.test(tag)) continue
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1] || ''
    const id = href.split('/').filter(Boolean).pop() || ''
    if (STYLE_ID_RE.test(id)) return id.toLowerCase()
  }
  return null
}

function parseDefaultLocale(xml: string): string {
  const match = /<style\b[^>]*\bdefault-locale\s*=\s*["']([^"']+)["']/i.exec(xml)
  return match && LOCALE_RE.test(match[1]) ? match[1] : ''
}

function parseCitationFormat(xml: string): string {
  const match = /<category\b[^>]*\bcitation-format\s*=\s*["']([^"']+)["']/i.exec(xml)
  if (match) return match[1].trim().toLowerCase()
  if (/<text\s+variable\s*=\s*["']citation-number["']/i.test(xml) || /\bcollapse\s*=\s*["']citation-number["']/i.test(xml)) {
    return 'numeric'
  }
  return ''
}

function cslNameToAuthor(raw: string): { family?: string; given?: string; literal?: string } | null {
  const name = raw.trim()
  if (!name) return null
  const comma = name.indexOf(',')
  if (comma > 0) {
    const family = name.slice(0, comma).trim()
    const given = name.slice(comma + 1).trim()
    if (!family && !given) return null
    return given ? { family, given } : { family }
  }
  if (/[\u3400-\u9fff]/.test(name)) return { literal: name }
  const parts = name.split(/\s+/)
  if (parts.length === 1) return { literal: name }
  return { family: parts[parts.length - 1], given: parts.slice(0, -1).join(' ') }
}

function articleToCslItem(article: Article): CslItem {
  const authors = (article.authors || [])
    .map((author) => cslNameToAuthor(author.name))
    .filter((author): author is { family?: string; given?: string; literal?: string } => Boolean(author))
  const item: CslItem = {
    id: article.id,
    type: article.articleType === 'book-chapter' ? 'chapter' : 'article-journal',
    title: article.title || 'Untitled'
  }
  if (authors.length) item.author = authors
  if (article.year) item.issued = { 'date-parts': [[article.year]] }
  else if (article.publicationDate) {
    const year = Number(String(article.publicationDate).slice(0, 4))
    if (Number.isFinite(year)) item.issued = { 'date-parts': [[year]] }
  }
  if (article.journalTitle) item['container-title'] = article.journalTitle
  if (article.volume) item.volume = article.volume
  if (article.issue) item.issue = article.issue
  if (article.pages) item.page = article.pages
  if (article.doi) item.DOI = article.doi
  if (article.url) item.URL = article.url
  return item
}

function citationHtmlToOutput(html: string): { text: string; sup: boolean } {
  let raw = String(html == null ? '' : html).trim()
  let sup = false
  const supMatch = /^<sup>([\s\S]*)<\/sup>$/i.exec(raw)
  if (supMatch) {
    sup = true
    raw = supMatch[1]
  }
  const text = decodeEntities(stripTags(raw)).replace(/\s+/g, ' ').trim()
  return { text, sup }
}

function bibliographyEntryToText(entry: string): string {
  let raw = String(entry == null ? '' : entry)
  raw = raw.replace(/<\/(?:div|p)>/gi, ' ').replace(/<br\s*\/?>/gi, ' ')
  return decodeEntities(stripTags(raw)).replace(/\s+/g, ' ').trim()
}

function uniqueIds(clusters: string[][]): string[] {
  const result: string[] = []
  for (const cluster of clusters) {
    for (const id of cluster) {
      if (id && !result.includes(id)) result.push(id)
    }
  }
  return result
}

export class CslStyleService {
  private readonly stylesDir: string
  private readonly resourcesRoot: string
  private readonly articles: ArticleRepo
  private readonly fetchImpl: typeof fetch
  private catalog: CslCatalogEntry[] | null = null
  private catalogFetchedAt = 0

  constructor(options: CslStyleServiceOptions) {
    this.stylesDir = options.stylesDir
    this.resourcesRoot = options.resourcesRoot
    this.articles = options.articles
    this.fetchImpl = options.fetchImpl ?? fetch
  }

  private metadataPath(styleId: string): string {
    return path.join(this.stylesDir, `${styleId}.json`)
  }

  private stylePath(styleId: string): string {
    return path.join(this.stylesDir, `${styleId}.csl`)
  }

  private localePath(locale: string): string {
    return path.join(this.stylesDir, 'locales', `locales-${locale}.xml`)
  }

  private catalogCachePath(): string {
    return path.join(this.stylesDir, 'catalog.json')
  }

  private validateStyleId(styleId: string): string {
    const value = String(styleId || '').trim().toLowerCase()
    if (!STYLE_ID_RE.test(value)) throw new Error('Invalid CSL style id')
    return value
  }

  private validateLocale(locale: string): string {
    const value = String(locale || '').trim()
    return LOCALE_RE.test(value) ? value : ''
  }

  private async fetchText(url: string, maxBytes: number): Promise<string> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
    try {
      const response = await this.fetchImpl(url, { signal: controller.signal })
      if (!response.ok) throw new Error(`HTTP ${response.status} while fetching ${url}`)
      const buffer = Buffer.from(await response.arrayBuffer())
      if (buffer.length > maxBytes) throw new Error(`Response too large: ${url}`)
      return buffer.toString('utf8')
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new Error('连接 Zotero 样式库超时，请检查网络')
      }
      throw error
    } finally {
      clearTimeout(timer)
    }
  }

  private async loadCatalog(): Promise<CslCatalogEntry[]> {
    if (this.catalog && Date.now() - this.catalogFetchedAt < CATALOG_TTL_MS) return this.catalog
    const cachePath = this.catalogCachePath()
    try {
      const raw = await this.fetchText(CATALOG_URL, 12 * 1024 * 1024)
      const parsed = JSON.parse(raw) as unknown
      if (Array.isArray(parsed)) {
        this.catalog = parsed as CslCatalogEntry[]
        this.catalogFetchedAt = Date.now()
        await fs.mkdir(this.stylesDir, { recursive: true }).catch(() => undefined)
        await fs.writeFile(cachePath, raw, 'utf8').catch(() => undefined)
        return this.catalog
      }
    } catch (error) {
      if (existsSync(cachePath)) {
        try {
          const parsed = JSON.parse(await fs.readFile(cachePath, 'utf8')) as unknown
          if (Array.isArray(parsed)) {
            this.catalog = parsed as CslCatalogEntry[]
            this.catalogFetchedAt = Date.now()
            return this.catalog
          }
        } catch {
          /* fall through to network error */
        }
      }
      throw new Error(
        `无法连接 Zotero 样式库：${error instanceof Error ? error.message : String(error)}`
      )
    }
    throw new Error('Zotero 样式库目录格式无效')
  }

  async search(query: string): Promise<{
    items: Array<{
      styleId: string
      title: string
      format: string
      fields: string[]
      dependent: boolean
    }>
    total: number
  }> {
    const catalog = await this.loadCatalog()
    const q = String(query || '').trim().toLowerCase()
    const tokens = q.split(/\s+/).filter(Boolean)
    const installed = new Set((await this.listInstalled()).map((record) => record.styleId))
    const scored: Array<{ score: number; entry: CslCatalogEntry }> = []
    for (const entry of catalog) {
      if (!entry || typeof entry.name !== 'string') continue
      const name = entry.name.toLowerCase()
      const title = String(entry.title || entry.name).toLowerCase()
      if (tokens.length && !tokens.every((token) => title.includes(token) || name.includes(token))) {
        continue
      }
      let score = 0
      if (!tokens.length) score = 0
      else if (title === q || name === q) score = 100
      else if (title.startsWith(q) || name.startsWith(q)) score = 80
      else score = 50
      if (installed.has(entry.name.toLowerCase())) score += 1
      scored.push({ score, entry })
    }
    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score
      return String(a.entry.title || a.entry.name).localeCompare(String(b.entry.title || b.entry.name))
    })
    const limit = 30
    const selected = scored
      .slice(0, limit)
      .map(({ entry }) => ({
        styleId: entry.name.toLowerCase(),
        title: String(entry.title || entry.name),
        format: entry.categories?.format || '',
        fields: Array.isArray(entry.categories?.fields) ? entry.categories!.fields! : [],
        dependent: Boolean(entry.dependent)
      }))
    return { items: selected, total: scored.length }
  }

  private async ensureLocale(locale: string): Promise<string> {
    const safe = this.validateLocale(locale) || 'en-US'
    const target = this.localePath(safe)
    if (existsSync(target)) return fs.readFile(target, 'utf8')
    const candidates = [
      path.join(bundledLocaleDir, `locales-${safe}.xml`),
      path.join(this.resourcesRoot, 'office-plugin', 'csl', 'locales', `locales-${safe}.xml`)
    ]
    for (const bundled of candidates) {
      if (!existsSync(bundled)) continue
      const xml = await fs.readFile(bundled, 'utf8')
      await fs.mkdir(path.dirname(target), { recursive: true }).catch(() => undefined)
      await fs.writeFile(target, xml, 'utf8').catch(() => undefined)
      return xml
    }
    try {
      const xml = await this.fetchText(`${LOCALES_BASE_URL}locales-${safe}.xml`, MAX_LOCALE_BYTES)
      await fs.mkdir(path.dirname(target), { recursive: true }).catch(() => undefined)
      await fs.writeFile(target, xml, 'utf8').catch(() => undefined)
      return xml
    } catch (error) {
      if (safe !== 'en-US') {
        return this.ensureLocale('en-US')
      }
      throw new Error(
        `无法获取 CSL 语言区域文件 ${safe}：${error instanceof Error ? error.message : String(error)}`
      )
    }
  }

  async install(styleId: string): Promise<CitationFormatTemplate> {
    const requestedId = this.validateStyleId(styleId)
    await fs.mkdir(this.stylesDir, { recursive: true })
    let currentId = requestedId
    let requestedXml = ''
    let finalXml = ''
    let parentStyleId: string | null = null
    let title = ''
    try {
      requestedXml = await this.fetchText(`${STYLE_BASE_URL}${currentId}`, MAX_STYLE_BYTES)
      title = parseStyleTitle(requestedXml) || requestedId
      finalXml = requestedXml
      const seen = new Set<string>([currentId])
      for (let depth = 0; depth < 4; depth += 1) {
        const parent = parseParentStyleId(finalXml)
        if (!parent || seen.has(parent)) break
        seen.add(parent)
        parentStyleId = parent
        currentId = parent
        finalXml = await this.fetchText(`${STYLE_BASE_URL}${parent}`, MAX_STYLE_BYTES)
      }
    } catch (error) {
      throw new Error(
        `下载 CSL 样式失败：${error instanceof Error ? error.message : String(error)}`
      )
    }
    const locale = parseDefaultLocale(finalXml) || parseDefaultLocale(requestedXml) || 'en-US'
    const citationFormat = parseCitationFormat(finalXml) || parseCitationFormat(requestedXml) || ''
    await this.ensureLocale(locale).catch(() => undefined)
    await fs.writeFile(this.stylePath(requestedId), finalXml, 'utf8')
    const record: CslStyleRecord = {
      styleId: requestedId,
      title,
      parentStyleId,
      locale,
      citationFormat,
      updatedAt: new Date().toISOString()
    }
    await fs.writeFile(this.metadataPath(requestedId), JSON.stringify(record, null, 2), 'utf8')
    return this.toFormatTemplate(record)
  }

  async remove(styleId: string): Promise<boolean> {
    const id = this.validateStyleId(styleId)
    let removed = false
    for (const file of [this.metadataPath(id), this.stylePath(id)]) {
      if (existsSync(file)) {
        await fs.rm(file, { force: true })
        removed = true
      }
    }
    return removed
  }

  private toFormatTemplate(record: CslStyleRecord): CitationFormatTemplate {
    return {
      id: `csl-${record.styleId}`,
      name: record.title,
      description: `Zotero CSL 样式${record.citationFormat ? ` · ${record.citationFormat}` : ''}`,
      inText: '',
      bibliography: '',
      numbered: record.citationFormat === 'numeric',
      source: 'csl',
      cslStyleId: record.styleId
    }
  }

  async listInstalled(): Promise<CslStyleRecord[]> {
    if (!existsSync(this.stylesDir)) return []
    let names: string[] = []
    try {
      names = await fs.readdir(this.stylesDir)
    } catch {
      return []
    }
    const records: CslStyleRecord[] = []
    for (const file of names) {
      if (!file.endsWith('.json') || file === 'catalog.json') continue
      try {
        const parsed = JSON.parse(await fs.readFile(path.join(this.stylesDir, file), 'utf8')) as CslStyleRecord
        if (parsed && typeof parsed.styleId === 'string' && typeof parsed.title === 'string') {
          if (existsSync(this.stylePath(parsed.styleId))) records.push(parsed)
        }
      } catch {
        /* skip broken metadata */
      }
    }
    records.sort((a, b) => a.title.localeCompare(b.title))
    return records
  }

  async listFormats(): Promise<CitationFormatTemplate[]> {
    return (await this.listInstalled()).map((record) => this.toFormatTemplate(record))
  }

  async format(request: CslFormatRequest): Promise<CslFormatResponse> {
    const styleId = this.validateStyleId(request.styleId)
    if (!existsSync(this.stylePath(styleId)) || !existsSync(this.metadataPath(styleId))) {
      throw new Error('未安装该 CSL 样式，请先下载')
    }
    let record: CslStyleRecord
    try {
      record = JSON.parse(await fs.readFile(this.metadataPath(styleId), 'utf8')) as CslStyleRecord
    } catch {
      throw new Error('CSL 样式元数据损坏，请重新下载')
    }
    const styleXml = await fs.readFile(this.stylePath(styleId), 'utf8')
    let localeName = this.validateLocale(record.locale) || 'en-US'
    let localeXml: string
    try {
      localeXml = await this.ensureLocale(localeName)
    } catch (error) {
      localeName = 'en-US'
      localeXml = await this.ensureLocale('en-US')
    }

    const clusters = Array.isArray(request.clusters)
      ? request.clusters.map((cluster) => (Array.isArray(cluster) ? cluster.filter((id) => typeof id === 'string') : []))
      : undefined
    const bibliographyIds = Array.isArray(request.bibliographyIds)
      ? request.bibliographyIds.filter((id) => typeof id === 'string')
      : undefined
    const orderedIdsInput = Array.isArray(request.orderedIds)
      ? request.orderedIds.filter((id) => typeof id === 'string')
      : undefined

    const allIds: string[] = []
    const addId = (id: string): void => {
      if (id && !allIds.includes(id)) allIds.push(id)
    }
    if (orderedIdsInput) orderedIdsInput.forEach(addId)
    if (clusters) clusters.forEach((cluster) => cluster.forEach(addId))
    if (bibliographyIds) bibliographyIds.forEach(addId)

    const items: Record<string, CslItem> = {}
    for (const id of allIds) {
      const article = this.articles.get(id)
      if (article) items[id] = articleToCslItem(article)
    }

    const sys = {
      retrieveLocale: () => localeXml,
      retrieveItem: (id: string) => items[id]
    }
    const engine = new CSL.Engine(sys, styleXml, localeName)
    const citations: Array<{ text: string; sup: boolean }> = []
    const bibliography: string[] = []

    const updateIds: string[] = []
    const addUpdateId = (id: string): void => {
      if (items[id] && !updateIds.includes(id)) updateIds.push(id)
    }
    if (clusters) {
      const ordered = orderedIdsInput && orderedIdsInput.length ? orderedIdsInput : uniqueIds(clusters)
      ordered.forEach(addUpdateId)
      if (bibliographyIds) bibliographyIds.forEach(addUpdateId)
      engine.updateItems(updateIds)
      for (const cluster of clusters) {
        const valid = cluster.filter((id) => Boolean(items[id]))
        if (!valid.length) {
          citations.push({ text: '', sup: false })
          continue
        }
        const html = engine.makeCitationCluster(valid.map((id) => ({ id })))
        citations.push(citationHtmlToOutput(html))
      }
    } else if (bibliographyIds && bibliographyIds.length) {
      bibliographyIds.forEach(addUpdateId)
      engine.updateItems(updateIds)
    }

    if (bibliographyIds && bibliographyIds.length) {
      const result = engine.makeBibliography()
      if (result && Array.isArray(result[1])) {
        for (const entry of result[1]) bibliography.push(bibliographyEntryToText(entry))
      }
    }

    return { citations, bibliography }
  }
}
