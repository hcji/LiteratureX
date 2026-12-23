import type { CreateArticleInput } from '@shared/types'
import { isCjk, normalizeDoi, normalizeWhitespace, stripHtml } from '@shared/normalize'

function clean(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed ? trimmed : null
}

function firstString(value: unknown): string | null {
  if (Array.isArray(value)) {
    for (const entry of value) {
      const found = clean(entry)
      if (found) return found
    }
    return null
  }
  return clean(value)
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
}

function nameToAuthor(value: unknown): string | null {
  if (typeof value === 'string') return clean(value)
  const entry = record(value)
  if (!entry) return null
  const literal = clean(entry.literal) ?? clean(entry.name)
  if (literal) return literal
  const family = clean(entry.family)
  const given = clean(entry.given)
  if (!family && !given) return null
  if (!given) return family
  if (!family) return given
  return isCjk(`${family}${given}`) ? `${family}${given}` : `${given} ${family}`
}

function authorList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const result: string[] = []
  for (const entry of value) {
    const name = nameToAuthor(entry)
    if (!name) continue
    const normalized = normalizeWhitespace(name)
    if (!normalized || seen.has(normalized)) continue
    seen.add(normalized)
    result.push(normalized)
    if (result.length >= 100) break
  }
  return result
}

function yearPart(value: unknown): number | null {
  const raw = typeof value === 'number' ? String(value) : typeof value === 'string' ? value : ''
  const match = raw.match(/\b(1[5-9]\d{2}|20\d{2}|21\d{2})\b/)
  if (!match) return null
  const year = Number(match[1])
  return Number.isFinite(year) ? year : null
}

function dateFields(entry: Record<string, unknown>): { year: number | null; publicationDate: string | null } {
  const keys = ['issued', 'published-print', 'published-online', 'original-date']
  for (const key of keys) {
    const value = record(entry[key])
    if (!value) continue
    const parts = value['date-parts']
    if (Array.isArray(parts) && Array.isArray(parts[0])) {
      const digits = parts[0].map((part) => {
        const num = Number(part)
        return Number.isFinite(num) ? Math.trunc(num) : NaN
      })
      const year = Number.isFinite(digits[0]) ? digits[0] : null
      if (year != null) {
        const month = Number.isFinite(digits[1]) && digits[1] >= 1 && digits[1] <= 12 ? digits[1] : null
        const day = Number.isFinite(digits[2]) && digits[2] >= 1 && digits[2] <= 31 ? digits[2] : null
        const publicationDate =
          month != null
            ? `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day ?? 1).padStart(2, '0')}`
            : null
        return { year, publicationDate }
      }
    }
    const raw = clean(value.raw)
    if (raw) {
      const year = yearPart(raw)
      if (year != null) {
        const dateMatch = raw.match(/\b(\d{4})[-/](\d{1,2})(?:[-/](\d{1,2}))?\b/)
        const publicationDate = dateMatch
          ? `${dateMatch[1]}-${dateMatch[2]!.padStart(2, '0')}-${(dateMatch[3] ?? '01').padStart(2, '0')}`
          : null
        return { year, publicationDate }
      }
    }
  }
  return { year: yearPart(entry.year), publicationDate: clean(entry.publicationDate) }
}

function mapType(value: unknown): string | null {
  const type = clean(value)
  if (!type) return null
  switch (type.toLowerCase()) {
    case 'article':
    case 'article-journal':
    case 'article-magazine':
    case 'article-newspaper':
      return 'journal-article'
    case 'chapter':
      return 'book-chapter'
    case 'paper-conference':
      return 'proceedings-article'
    case 'book':
    case 'thesis':
    case 'report':
    case 'webpage':
      return type.toLowerCase()
    default:
      return type
  }
}

function keywordList(entry: Record<string, unknown>): string[] {
  const values: string[] = []
  const raw = entry.keyword
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const value = clean(item)
      if (value) values.push(value)
    }
  } else if (typeof raw === 'string') {
    for (const item of raw.split(/[\n;]+/)) {
      const value = item.trim()
      if (value) values.push(value)
    }
  }
  if (Array.isArray(entry.keywords)) {
    for (const item of entry.keywords) {
      const value = clean(item)
      if (value) values.push(value)
    }
  }
  return [...new Set(values)].slice(0, 50)
}

export function cslItemToCreateInput(value: unknown): CreateArticleInput | null {
  const entry = record(value)
  if (!entry) return null
  const title = normalizeWhitespace(clean(entry.title) ?? '')
  const doi = normalizeDoi(clean(entry.DOI) ?? clean(entry.doi))
  if (!title && !doi) return null
  const journalTitle = firstString(entry['container-title']) ?? firstString(entry['collection-title'])
  const authors = authorList(entry.author)
  const editors = authors.length ? [] : authorList(entry.editor)
  const { year, publicationDate } = dateFields(entry)
  const pages = clean(entry.page) ?? clean(entry.pages)
  const abstractRaw = clean(entry.abstract)
  const url = firstString(entry.URL) ?? firstString(entry.url)
  return {
    title: title || doi || 'Untitled',
    doi,
    journalTitle,
    publisher: clean(entry.publisher),
    publicationDate,
    year,
    volume: clean(entry.volume),
    issue: clean(entry.issue),
    pages,
    abstract: abstractRaw ? stripHtml(abstractRaw) : null,
    url: url && /^https?:\/\//i.test(url) ? url.slice(0, 2000) : null,
    articleType: mapType(entry.type),
    keywords: keywordList(entry),
    authors: authors.length ? authors : editors,
    source: doi ? 'doi' : 'manual',
    inLibrary: true,
    needsReview: !doi || !journalTitle || !year
  }
}
