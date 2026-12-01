import {
  extractDois,
  normalizeDoi,
  normalizeWhitespace,
  stripHtml,
  yearFromDate
} from '@shared/normalize'
import type { PageMetadata, ScrapeResult } from './types'

function jsonLdNodes(doc: Document): Record<string, unknown>[] {
  const nodes: Record<string, unknown>[] = []
  for (const script of Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))) {
    try {
      const parsed = JSON.parse(script.textContent ?? '') as unknown
      const items = Array.isArray(parsed) ? parsed : [parsed]
      for (const item of items) {
        if (!item || typeof item !== 'object') continue
        const node = item as Record<string, unknown>
        nodes.push(node)
        const graph = node['@graph']
        if (Array.isArray(graph)) {
          for (const entry of graph) {
            if (entry && typeof entry === 'object') nodes.push(entry as Record<string, unknown>)
          }
        }
      }
    } catch {
      /* ignore malformed JSON-LD */
    }
  }
  return nodes
}

function textValue(value: unknown): string | undefined {
  if (typeof value === 'string') return normalizeWhitespace(stripHtml(value)) || undefined
  if (Array.isArray(value)) return textValue(value[0])
  if (value && typeof value === 'object' && 'name' in value) {
    return textValue((value as { name?: unknown }).name)
  }
  return undefined
}

function nameList(value: unknown): string[] {
  if (typeof value === 'string') return [normalizeWhitespace(value)].filter(Boolean)
  if (Array.isArray(value)) return value.flatMap((entry) => nameList(entry))
  if (value && typeof value === 'object') {
    const name = (value as { name?: unknown }).name
    if (typeof name === 'string') return [normalizeWhitespace(name)].filter(Boolean)
  }
  return []
}

function splitList(value?: string | null): string[] {
  if (!value) return []
  return value
    .split(/\s*(?:;|\band\b)\s*/i)
    .map((item) => normalizeWhitespace(item))
    .filter((item) => item.length > 1)
}

function articleNode(nodes: Record<string, unknown>[]): Record<string, unknown> | undefined {
  return nodes.find((node) => {
    const type = node['@type']
    const types = Array.isArray(type) ? type : [type]
    return types.some(
      (entry) => typeof entry === 'string' && /(?:scholarly|journal|news|review)?article|report/i.test(entry)
    )
  })
}

function resolveHttpUrl(raw: string | null | undefined, base: string): string | null {
  if (!raw) return null
  try {
    const url = new URL(raw, base)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    return url.toString()
  } catch {
    return null
  }
}

export function scrapeDocument(doc: Document, locationUrl: string): ScrapeResult {
  const metas = new Map<string, string[]>()
  for (const element of Array.from(doc.querySelectorAll('meta'))) {
    const key = (element.getAttribute('name') ?? element.getAttribute('property') ?? '').toLowerCase().trim()
    const content = element.getAttribute('content')?.trim()
    if (!key || !content) continue
    const values = metas.get(key) ?? []
    values.push(content)
    metas.set(key, values)
  }
  const first = (...keys: string[]): string | undefined => {
    for (const key of keys) {
      const value = metas.get(key)?.find((entry) => entry.trim().length > 0)
      if (value) return normalizeWhitespace(value)
    }
    return undefined
  }
  const all = (...keys: string[]): string[] => keys.flatMap((key) => metas.get(key) ?? [])

  const nodes = jsonLdNodes(doc)
  const jsonArticle = articleNode(nodes)

  const isPdfPage = doc.contentType === 'application/pdf' || /\.pdf(?:$|[?#])/i.test(locationUrl)

  const title =
    first('citation_title', 'dc.title', 'dcterms.title', 'og:title', 'twitter:title') ??
    textValue(jsonArticle?.headline) ??
    textValue(jsonArticle?.name) ??
    (isPdfPage ? undefined : normalizeWhitespace(doc.title) || undefined)

  const authorValues = all('citation_author', 'dc.creator', 'dcterms.creator')
  const jsonAuthors = nameList(jsonArticle?.author)
  const authors = [...new Set([...authorValues.flatMap(splitList), ...jsonAuthors])].slice(0, 100)

  const journalTitle =
    first('citation_journal_title', 'prism.publicationname', 'dc.source', 'dcterms.ispartof') ??
    textValue((jsonArticle?.isPartOf as { name?: unknown } | undefined)?.name) ??
    first('og:site_name')

  const date =
    first(
      'citation_publication_date',
      'citation_date',
      'dc.date',
      'dcterms.date',
      'prism.publicationdate',
      'article:published_time'
    ) ?? textValue(jsonArticle?.datePublished)
  const year = yearFromDate(date ?? null) ?? undefined

  const firstPage = first('citation_firstpage', 'prism.startingpage')
  const lastPage = first('citation_lastpage', 'prism.endingpage')
  const pages =
    first('citation_pages', 'prism.page') ??
    (firstPage ? (lastPage && lastPage !== firstPage ? `${firstPage}-${lastPage}` : firstPage) : undefined) ??
    textValue(jsonArticle?.pagination)

  const keywords = [
    ...new Set(
      all('citation_keywords', 'keywords')
        .flatMap((value) => value.split(/[,;]/))
        .map((value) => normalizeWhitespace(value))
        .filter((value) => value.length > 1)
    )
  ].slice(0, 50)

  let decodedUrl = locationUrl
  try {
    decodedUrl = decodeURIComponent(locationUrl)
  } catch {
    /* keep the original URL */
  }
  const identifierText = [
    first('citation_doi', 'prism.doi', 'dc.identifier', 'dcterms.identifier'),
    Array.isArray(jsonArticle?.identifier) || typeof jsonArticle?.identifier === 'object'
      ? JSON.stringify(jsonArticle?.identifier)
      : typeof jsonArticle?.identifier === 'string'
        ? jsonArticle.identifier
        : undefined,
    locationUrl,
    decodedUrl,
    first('og:url', 'citation_public_url')
  ]
    .filter((value): value is string => Boolean(value))
    .join(' ')
  const doi = normalizeDoi(extractDois(identifierText)[0] ?? null) ?? undefined

  const pdfUrls = new Set<string>()
  const addPdf = (raw: string | null | undefined): void => {
    const resolved = resolveHttpUrl(raw, locationUrl)
    if (resolved) pdfUrls.add(resolved)
  }
  addPdf(first('citation_pdf_url'))
  if (isPdfPage) addPdf(locationUrl)
  for (const link of Array.from(doc.querySelectorAll('link[href]'))) {
    if ((link.getAttribute('type') ?? '').toLowerCase().includes('pdf')) addPdf(link.getAttribute('href'))
  }
  for (const anchor of Array.from(doc.querySelectorAll('a[href]'))) {
    const href = anchor.getAttribute('href')
    if (!href) continue
    if (/\.pdf(?:$|[?#])/i.test(href) || /\/(?:pdf|pdfdirect|epdf)(?:$|[?#/])/i.test(href)) {
      addPdf(href)
    }
    if (pdfUrls.size >= 8) break
  }
  const pdfs = [...pdfUrls].slice(0, 8).map((url) => ({ url }))

  const metadata: PageMetadata = {
    pageUrl: locationUrl,
    title: title || undefined,
    authors: authors.length ? authors : undefined,
    journalTitle: journalTitle || undefined,
    year,
    publicationDate: date,
    volume: first('citation_volume', 'prism.volume') ?? textValue(jsonArticle?.volumeNumber),
    issue: first('citation_issue', 'prism.number') ?? textValue(jsonArticle?.issueNumber),
    pages,
    abstract:
      first('citation_abstract', 'dc.description', 'dcterms.abstract', 'og:description', 'description') ??
      textValue(jsonArticle?.abstract),
    publisher: first('citation_publisher', 'dc.publisher') ?? textValue(jsonArticle?.publisher),
    articleType: first('citation_section', 'prism.aggregationtype') ?? textValue(jsonArticle?.['@type']),
    keywords: keywords.length ? keywords : undefined,
    doi,
    siteName: first('og:site_name')
  }

  return { metadata, pdfs, isPdfPage }
}
