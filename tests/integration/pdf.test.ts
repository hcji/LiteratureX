import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, existsSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { AppDatabase } from '../../src/main/db/database'
import { ArticleRepo } from '../../src/main/db/repositories/articles'
import { PdfRepo } from '../../src/main/db/repositories/pdfs'
import { SettingsRepo } from '../../src/main/db/repositories/settings'
import { SettingsService } from '../../src/main/services/settings'
import { PdfService } from '../../src/main/services/pdf'
import type { EnrichResult } from '../../src/main/services/metadata'

const secretBox = {
  available: true,
  encrypt: (value: string) => Buffer.from(value, 'utf8').toString('base64'),
  decrypt: (value: string) => Buffer.from(value, 'base64').toString('utf8')
}

const fixture = path.join(process.cwd(), 'tests', 'fixtures', 'sample.pdf')
const boilerplateFixture = path.join(process.cwd(), 'tests', 'fixtures', 'publisher-boilerplate.pdf')

describe('PDF extraction and import', () => {
  let dataDir: string
  let database: AppDatabase
  let articles: ArticleRepo
  let pdfs: PdfRepo
  let settings: SettingsService
  let service: PdfService
  let enrichResult: EnrichResult | null

  beforeEach(() => {
    dataDir = mkdtempSync(path.join(tmpdir(), 'literaturex-pdf-'))
    database = new AppDatabase(':memory:')
    articles = new ArticleRepo(database)
    pdfs = new PdfRepo(database)
    enrichResult = null
    settings = new SettingsService(new SettingsRepo(database), secretBox, { managedDir: path.join(dataDir, 'pdfs') })
    service = new PdfService({
      articles,
      pdfs,
      metadata: { enrich: async () => enrichResult } as never,
      settings,
      http: {} as never,
      dataDir
    })
  })

  afterEach(() => {
    database.close()
    rmSync(dataDir, { recursive: true, force: true })
  })

  it('extracts text, metadata, DOI and title from a PDF', async () => {
    const extracted = await service.extract(readFileSync(fixture))
    expect(extracted.pageCount).toBe(1)
    expect(extracted.text).toContain('Deep Learning for Predicting Tandem Mass Spectra')
    expect(extracted.text).toContain('molecular networking')
    expect(extracted.doi).toBe('10.1021/acs.jnatprod.4c00123')
    expect(extracted.title).toContain('Deep Learning for Predicting Tandem Mass Spectra')
    expect(extracted.authors).toContain('Hongchao Ji')
    expect(extracted.abstract).toContain('deep learning model')
    expect(extracted.journalTitle).toBe('Journal of Natural Products')
    expect(extracted.year).toBe(2024)
    expect(extracted.volume).toBe('87')
    expect(extracted.issue).toBe('4')
    expect(extracted.pagesRange).toBe('1001-1012')
  })

  it('ignores boilerplate PDF titles and reads wrapped titles and Science-style citations', async () => {
    const extracted = await service.extract(readFileSync(boilerplateFixture))
    expect(extracted.info.Title).toBe('Science Journals — AAAS')
    expect(extracted.title).toBe(
      'Thermal proximity coaggregation for system-wide profiling of protein complex dynamics in cells'
    )
    expect(extracted.journalTitle).toBe('Science')
    expect(extracted.volume).toBe('359')
    expect(extracted.pagesRange).toBe('1170-1177')
    expect(extracted.year).toBe(2018)
  })

  it('refreshes missing metadata from the attached PDF and respects user edits', async () => {
    const buffer = readFileSync(fixture)
    const sha256 = createHash('sha256').update(buffer).digest('hex')
    const article = articles.create({
      title: 'Science Journals — AAAS',
      source: 'manual'
    })
    pdfs.create({
      articleId: article.id,
      filePath: fixture,
      storageMode: 'linked',
      sha256,
      size: statSync(fixture).size
    })

    const result = await service.refreshArticleMetadata(article.id)
    expect(result.usedPdf).toBe(true)
    expect(result.updatedFields).toEqual(
      expect.arrayContaining([
        'title',
        'doi',
        'authors',
        'journalTitle',
        'year',
        'volume',
        'issue',
        'pages',
        'abstract'
      ])
    )
    const refreshed = articles.get(article.id)
    expect(refreshed?.title).toBe('Deep Learning for Predicting Tandem Mass Spectra of Plant Natural Products')
    expect(refreshed?.doi).toBe('10.1021/acs.jnatprod.4c00123')
    expect(refreshed?.authors.map((author) => author.name)).toEqual(['Hongchao Ji', 'Mei Wang', 'Li Zhang'])
    expect(refreshed?.journalTitle).toBe('Journal of Natural Products')
    expect(refreshed?.year).toBe(2024)
    expect(refreshed?.volume).toBe('87')
    expect(refreshed?.issue).toBe('4')
    expect(refreshed?.pages).toBe('1001-1012')
    expect(refreshed?.needsReview).toBe(false)
    expect(articles.getFulltext(article.id)?.text).toContain('Deep Learning for Predicting Tandem Mass Spectra')

    const editedBuffer = readFileSync(boilerplateFixture)
    const edited = articles.create({ title: 'Temporary title', source: 'manual' })
    articles.update(edited.id, { title: 'My custom title' })
    pdfs.create({
      articleId: edited.id,
      filePath: boilerplateFixture,
      storageMode: 'linked',
      sha256: createHash('sha256').update(editedBuffer).digest('hex'),
      size: statSync(boilerplateFixture).size
    })
    const editedResult = await service.refreshArticleMetadata(edited.id)
    expect(articles.get(edited.id)?.title).toBe('My custom title')
    expect(articles.get(edited.id)?.journalTitle).toBe('Science')
    expect(articles.get(edited.id)?.year).toBe(2018)
    expect(editedResult.updatedFields).not.toContain('title')
  })

  it('imports a PDF into the unified library and indexes its full text', async () => {
    const result = await service.importPaths([fixture])
    expect(result.imported).toBe(1)
    expect(result.items[0].status).toBe('imported')
    const articleId = result.items[0].articleId as string
    const article = articles.get(articleId)
    expect(article?.title).toContain('Deep Learning')
    expect(article?.doi).toBe('10.1021/acs.jnatprod.4c00123')
    expect(article?.authors.length).toBeGreaterThan(0)
    expect(article?.pdfFiles.length).toBe(1)
    expect(existsSync(article?.pdfFiles[0].filePath ?? '')).toBe(true)
    const storedPath = article?.pdfFiles[0].filePath ?? ''
    expect(storedPath).toContain(path.join('2024-Journal of Natural Products'))
    expect(path.basename(storedPath)).toMatch(/^2024-Ji-Deep Learning/)
    expect(article?.inLibrary).toBe(true)

    const search = articles.search({ scope: 'library', search: 'molecular networking', limit: 10 })
    expect(search.total).toBe(1)
    expect(search.items[0].article.id).toBe(articleId)

    const duplicate = await service.importPaths([fixture])
    expect(duplicate.duplicates).toBe(1)
    expect(duplicate.imported).toBe(0)
  })

  it('keeps linked storage files in place', async () => {
    const result = await service.importPaths([fixture], { mode: 'linked' })
    const articleId = result.items[0].articleId as string
    const article = articles.get(articleId)
    expect(article?.pdfFiles[0].storageMode).toBe('linked')
    expect(article?.pdfFiles[0].filePath).toBe(path.resolve(fixture))
  })

  it('walks nested subfolders when scanning a folder import', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'literaturex-nested-'))
    try {
      mkdirSync(path.join(root, 'a', 'b'), { recursive: true })
      const nested = path.join(root, 'a', 'b', 'nested.pdf')
      const upper = path.join(root, 'a', 'upper.PDF')
      writeFileSync(nested, '')
      writeFileSync(upper, '')
      writeFileSync(path.join(root, 'ignore.txt'), '')
      const files = await service.scanDirectory(root)
      expect(files).toEqual([nested, upper].sort((a, b) => a.localeCompare(b)))
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
