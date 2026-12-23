import { mkdtempSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { AppDatabase } from '../../src/main/db/database'
import { ArticleRepo } from '../../src/main/db/repositories/articles'
import { CslStyleService } from '../../src/main/services/cslStyles'

const styleXml = `<?xml version="1.0" encoding="utf-8"?>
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
      <names variable="author"><name form="short" and="symbol" delimiter=", "/></names>
      <text variable="title" prefix=" "/>
      <text variable="container-title" prefix=". "/>
    </layout>
  </bibliography>
</style>`

const dependentXml = `<?xml version="1.0" encoding="utf-8"?>
<style xmlns="http://purl.org/net/xbiblio/csl" version="1.0" class="in-text" default-locale="en-US">
  <info>
    <title>Dependent Test</title>
    <id>http://www.zotero.org/styles/dependent-test</id>
    <link href="http://www.zotero.org/styles/test-numeric" rel="independent-parent"/>
    <updated>2024-01-01T00:00:00+00:00</updated>
  </info>
</style>`

const catalog = [
  {
    name: 'test-numeric',
    title: 'Test Numeric',
    dependent: 0,
    categories: { format: 'numeric', fields: ['science'] }
  },
  {
    name: 'dependent-test',
    title: 'Dependent Test',
    dependent: 1,
    categories: { format: 'numeric', fields: ['science'] }
  }
]

describe('CSL style service', () => {
  it('searches, installs, formats and removes Zotero CSL styles', async () => {
    const dataDir = mkdtempSync(path.join(tmpdir(), 'literaturex-csl-'))
    const database = new AppDatabase(':memory:')
    const articles = new ArticleRepo(database)
    const article = articles.create({
      title: 'Deep Learning for Tandem Mass Spectra',
      authors: ['Hongchao Ji', 'Mei Wang'],
      journalTitle: 'Journal of Natural Products',
      year: 2024,
      volume: '87',
      issue: '4',
      pages: '1001-1012',
      doi: '10.1021/acs.jnatprod.4c00123',
      source: 'manual'
    })
    const fetchImpl = (async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url === 'https://www.zotero.org/styles-files/styles.json') {
        return new Response(JSON.stringify(catalog), { status: 200 })
      }
      if (url === 'https://www.zotero.org/styles/test-numeric') {
        return new Response(styleXml, { status: 200 })
      }
      if (url === 'https://www.zotero.org/styles/dependent-test') {
        return new Response(dependentXml, { status: 200 })
      }
      return new Response('not found', { status: 404 })
    }) as typeof fetch
    const service = new CslStyleService({
      stylesDir: path.join(dataDir, 'csl-styles'),
      resourcesRoot: path.resolve(process.cwd(), 'resources'),
      articles,
      fetchImpl
    })
    try {
      const search = await service.search('test')
      expect(search.total).toBe(2)
      expect(search.items.map((item) => item.styleId)).toEqual(['test-numeric', 'dependent-test'])

      const format = await service.install('dependent-test')
      expect(format).toMatchObject({
        id: 'csl-dependent-test',
        name: 'Dependent Test',
        source: 'csl',
        cslStyleId: 'dependent-test',
        numbered: true
      })
      expect(existsSync(path.join(dataDir, 'csl-styles', 'dependent-test.csl'))).toBe(true)
      const formats = await service.listFormats()
      expect(formats.map((item) => item.id)).toContain('csl-dependent-test')

      const result = await service.format({
        styleId: 'dependent-test',
        clusters: [[article.id]],
        orderedIds: [article.id],
        bibliographyIds: [article.id]
      })
      expect(result.citations).toEqual([{ text: '[1]', sup: false }])
      expect(result.bibliography).toHaveLength(1)
      expect(result.bibliography[0]).toContain('Deep Learning for Tandem Mass Spectra')
      expect(result.bibliography[0]).toContain('Journal of Natural Products')

      expect(await service.remove('dependent-test')).toBe(true)
      expect(await service.listFormats()).toEqual([])
    } finally {
      database.close()
      rmSync(dataDir, { recursive: true, force: true })
    }
  })
})
