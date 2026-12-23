import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

type ParsedField =
  | { kind: 'bibliography'; source: string; items: Array<Record<string, unknown>> }
  | { kind: 'citation'; source: string; items: Array<Record<string, unknown>> }

const require = createRequire(import.meta.url)
const foreign = require('../../resources/office-plugin/shared/foreign-citations.js') as {
  parseFieldCode: (code: string) => ParsedField | null
  itemKey: (item: Record<string, unknown>) => string
  cslYear: (item: Record<string, unknown>) => string
  summarizeFields: (fields: unknown[]) => {
    citationCount: number
    bibliographyCount: number
    itemCount: number
    keys: string[]
    sources: string[]
    total: number
  }
  collectImportItems: (fields: unknown[]) => Array<{ ref: string; item: Record<string, unknown> }>
  resolveFieldItemIds: (parsed: ParsedField | null, refToId: Record<string, string>) => string[]
  scanWordOoxml: (xml: string) => Array<{ code: string; parsed: ParsedField }>
  rewriteWordOoxml: (
    xml: string,
    replacements: Array<{ kind: 'citation' | 'bibliography'; text: string } | null>
  ) => { xml: string; citations: number; bibliographies: number }
  unwrapWordOoxml: (xml: string) => {
    xml: string
    citations: number
    bibliographies: number
  }
}

describe('office foreign citation parser', () => {
  it('parses a Zotero citation field containing complete CSL metadata', () => {
    const payload = {
      citationID: 'abc123',
      properties: { formattedCitation: '(Ji et al., 2024)', noteIndex: 0 },
      citationItems: [
        {
          id: 1,
          uris: ['http://zotero.org/users/local/abcd/items/ITEM1'],
          itemData: {
            type: 'article-journal',
            title: 'Deep Learning for Tandem Mass Spectra',
            author: [{ family: 'Ji', given: 'Hongchao' }],
            issued: { 'date-parts': [['2024']] },
            'container-title': 'Journal of Natural Products',
            volume: '87',
            issue: '4',
            page: '1001-1012',
            DOI: '10.1021/acs.jnatprod.4c00123'
          }
        },
        {
          id: 2,
          itemData: {
            type: 'article-journal',
            title: 'Second Paper',
            issued: { 'date-parts': [[2023, 5, 1]] }
          }
        }
      ],
      schema: 'https://github.com/citation-style-language/schema/raw/master/csl-citation.json'
    }
    const code = ` ADDIN ZOTERO_ITEM CSL_CITATION ${JSON.stringify(payload)} \\* MERGEFORMAT `
    const parsed = foreign.parseFieldCode(code)
    expect(parsed?.kind).toBe('citation')
    expect(parsed?.source).toBe('Zotero')
    expect(parsed?.items).toHaveLength(2)
    expect(parsed?.items[0]?.title).toBe('Deep Learning for Tandem Mass Spectra')
    expect(parsed?.items[0]?.DOI).toBe('10.1021/acs.jnatprod.4c00123')
    expect(foreign.itemKey(parsed!.items[0])).toBe('doi:10.1021/acs.jnatprod.4c00123')
    expect(foreign.itemKey(parsed!.items[1])).toBe('title:second paper|2023')
  })

  it('recognizes Zotero and CSL bibliographies', () => {
    expect(
      foreign.parseFieldCode('ADDIN ZOTERO_BIBL {"uncited":[],"omitted":[],"custom":[]} CSL_BIBLIOGRAPHY')
    ).toEqual({ kind: 'bibliography', source: 'Zotero', items: [] })
    expect(foreign.parseFieldCode('ADDIN Mendeley Bibliography CSL_BIBLIOGRAPHY')).toEqual({
      kind: 'bibliography',
      source: 'Mendeley',
      items: []
    })
  })

  it('parses legacy Mendeley CSL citation fields', () => {
    const payload = {
      citationID: 'm1',
      citationItems: [
        {
          id: 'ITEM-1',
          itemData: {
            type: 'article-journal',
            title: 'My paper',
            author: [{ family: 'Smith', given: 'John' }],
            issued: { 'date-parts': [['2007']] }
          }
        }
      ]
    }
    const parsed = foreign.parseFieldCode(
      `ADDIN Mendeley Citation{11111111-2222-3333-4444-555555555555} CSL_CITATION ${JSON.stringify(payload)}`
    )
    expect(parsed?.kind).toBe('citation')
    expect(parsed?.source).toBe('Mendeley')
    expect(parsed?.items[0]?.title).toBe('My paper')
  })

  it('parses EndNote traveling libraries and bibliographies', () => {
    const record = `<EndNote><Cite><Author>Bronk Ramsey</Author><Year>2009</Year><rec><record>
      <ref-type name="Journal Article">17</ref-type>
      <contributors><authors><author>Bronk Ramsey, Christopher</author><author>李, 明</author></authors></contributors>
      <titles><title>Bayesian Analysis &amp; Radiocarbon Dates</title><secondary-title>Radiocarbon</secondary-title></titles>
      <pages>337-360</pages><volume>51</volume><number>1</number>
      <dates><year>2009</year></dates>
      <electronic-resource-num>10.1017/jling.2015.0042</electronic-resource-num>
    </record></rec></Cite></EndNote>`
    const parsed = foreign.parseFieldCode(`ADDIN EN.CITE ${record}`)
    expect(parsed?.kind).toBe('citation')
    expect(parsed?.source).toBe('EndNote')
    expect(parsed?.items).toHaveLength(1)
    const item = parsed!.items[0]!
    expect(item.title).toBe('Bayesian Analysis & Radiocarbon Dates')
    expect(item['container-title']).toBe('Radiocarbon')
    expect(item.DOI).toBe('10.1017/jling.2015.0042')
    expect(item.author).toEqual([
      { family: 'Bronk Ramsey', given: 'Christopher' },
      { family: '李', given: '明' }
    ])
    expect(foreign.cslYear(item)).toBe('2009')
    expect(foreign.parseFieldCode('ADDIN EN.REFLIST')).toEqual({
      kind: 'bibliography',
      source: 'EndNote',
      items: []
    })
  })

  it('ignores unrelated or malformed fields', () => {
    expect(foreign.parseFieldCode(' PAGE "1" \\* MERGEFORMAT ')).toBeNull()
    expect(foreign.parseFieldCode('ADDIN ZOTERO_ITEM CSL_CITATION {not json}')).toBeNull()
    expect(foreign.parseFieldCode('ADDIN ZOTERO_ITEM CSL_CITATION {"citationItems":[]}')).toBeNull()
    expect(foreign.parseFieldCode('')).toBeNull()
  })

  it('accepts field codes wrapped in field braces', () => {
    expect(foreign.parseFieldCode('{ ADDIN EN.REFLIST }')).toEqual({
      kind: 'bibliography',
      source: 'EndNote',
      items: []
    })
  })

  it('summarizes detected fields and deduplicates import payloads', () => {
    const first = foreign.parseFieldCode(
      `ADDIN ZOTERO_ITEM CSL_CITATION ${JSON.stringify({
        citationItems: [
          {
            itemData: {
              type: 'article-journal',
              title: 'Deep Learning for Tandem Mass Spectra',
              DOI: '10.1021/acs.jnatprod.4c00123'
            }
          }
        ]
      })}`
    )
    const second = foreign.parseFieldCode(
      `ADDIN ZOTERO_ITEM CSL_CITATION ${JSON.stringify({
        citationItems: [
          {
            itemData: {
              type: 'article-journal',
              title: 'Deep Learning for Tandem Mass Spectra',
              DOI: '10.1021/acs.jnatprod.4c00123'
            }
          },
          {
            itemData: {
              type: 'article-journal',
              title: 'Second Paper',
              issued: { 'date-parts': [[2023, 5, 1]] }
            }
          }
        ]
      })}`
    )
    const bib = foreign.parseFieldCode('ADDIN ZOTERO_BIBL {"uncited":[]} CSL_BIBLIOGRAPHY')
    const summary = foreign.summarizeFields([
      { parsed: first },
      second,
      { parsed: bib }
    ])
    expect(summary).toMatchObject({
      citationCount: 2,
      bibliographyCount: 1,
      itemCount: 2,
      total: 3,
      sources: ['Zotero']
    })
    expect(summary.keys).toEqual(['doi:10.1021/acs.jnatprod.4c00123', 'title:second paper|2023'])
    expect(summary.total).toBe(3)

    const payload = foreign.collectImportItems([first!, second!, bib!])
    expect(payload).toHaveLength(2)
    expect(payload[0]).toMatchObject({ ref: 'doi:10.1021/acs.jnatprod.4c00123' })
    expect(payload[1]).toMatchObject({ ref: 'title:second paper|2023' })

    const mapping = {
      'doi:10.1021/acs.jnatprod.4c00123': 'article-1',
      'title:second paper|2023': 'article-2'
    }
    expect(foreign.resolveFieldItemIds(second, mapping)).toEqual(['article-1', 'article-2'])
    expect(foreign.resolveFieldItemIds(bib, mapping)).toEqual([])
  })

  it('scans complex and simple fields in Word OOXML', () => {
    const citation = JSON.stringify({
      citationItems: [
        {
          itemData: {
            type: 'article-journal',
            title: 'Bayesian Analysis & Radiocarbon Dates',
            DOI: '10.1017/jling.2015.0042'
          }
        }
      ]
    })
    const split = Math.floor(citation.length / 2)
    const xml =
      '<pkg:package xmlns:pkg="http://schemas.microsoft.com/office/2006/xmlPackage"><pkg:part pkg:name="/word/document.xml"><pkg:xmlData>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      '<w:p>' +
      '<w:r><w:t xml:space="preserve">Text </w:t></w:r>' +
      '<w:r><w:rPr><w:b/></w:rPr><w:fldChar w:fldCharType="begin"/></w:r>' +
      `<w:r><w:instrText xml:space="preserve"> ADDIN ZOTERO_ITEM CSL_CITATION ${citation
        .slice(0, split)
        .replace(/&/g, '&amp;')}</w:instrText></w:r>` +
      `<w:r><w:instrText xml:space="preserve">${citation
        .slice(split)
        .replace(/&/g, '&amp;')} </w:instrText></w:r>` +
      '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
      '<w:r><w:t>(Bronk Ramsey, 2009)</w:t></w:r>' +
      '<w:r><w:fldChar w:fldCharType="end"/></w:r>' +
      '<w:r><w:t xml:space="preserve"> more</w:t></w:r>' +
      '</w:p>' +
      '<w:p>' +
      '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
      '<w:r><w:instrText xml:space="preserve"> ADDIN ZOTERO_BIBL {"uncited":[]} CSL_BIBLIOGRAPHY </w:instrText></w:r>' +
      '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
      '<w:r><w:t>Old bibliography</w:t></w:r>' +
      '<w:r><w:fldChar w:fldCharType="end"/></w:r>' +
      '</w:p>' +
      '<w:p><w:fldSimple w:instr=" ADDIN EN.REFLIST "><w:r><w:t>Old EndNote list</w:t></w:r></w:fldSimple></w:p>' +
      '</w:body></w:document>' +
      '</pkg:xmlData></pkg:part></pkg:package>'
    const scanned = foreign.scanWordOoxml(xml)
    expect(scanned.map((entry) => entry.parsed.kind)).toEqual(['citation', 'bibliography', 'bibliography'])
    expect(scanned[0]?.parsed.source).toBe('Zotero')
    expect(scanned[0]?.parsed.items[0]?.title).toBe('Bayesian Analysis & Radiocarbon Dates')
    expect(scanned[2]?.parsed.source).toBe('EndNote')

    const rewritten = foreign.rewriteWordOoxml(xml, [
      { kind: 'citation', text: '(Bronk Ramsey, 2009)' },
      { kind: 'bibliography', text: '参考文献\nEntry 1 & 2' },
      null
    ])
    expect(rewritten.citations).toBe(1)
    expect(rewritten.bibliographies).toBe(1)
    expect(rewritten.xml).toContain('<w:t xml:space="preserve">Text </w:t>')
    expect(rewritten.xml).toContain('<w:rPr><w:b/></w:rPr>')
    expect(rewritten.xml).toContain('(Bronk Ramsey, 2009)')
    expect(rewritten.xml).toContain('参考文献')
    expect(rewritten.xml).toContain('Entry 1 &amp; 2')
    expect(rewritten.xml).toContain('<w:br/>')
    expect(rewritten.xml).not.toContain('ZOTERO_ITEM')
    expect(rewritten.xml).not.toContain('ZOTERO_BIBL')
    expect(rewritten.xml).toContain('Old EndNote list')

    const unwrapped = foreign.unwrapWordOoxml(xml)
    expect(unwrapped.citations).toBe(1)
    expect(unwrapped.bibliographies).toBe(2)
    expect(unwrapped.xml).not.toContain('ZOTERO_ITEM')
    expect(unwrapped.xml).not.toContain('ZOTERO_BIBL')
    expect(unwrapped.xml).not.toContain('EN.REFLIST')
    expect(unwrapped.xml).not.toContain('fldChar')
    expect(unwrapped.xml).toContain('(Bronk Ramsey, 2009)')
    expect(unwrapped.xml).toContain('Old bibliography')
    expect(unwrapped.xml).toContain('Old EndNote list')
    expect(unwrapped.xml).toContain('<w:t xml:space="preserve">Text </w:t>')
  })
})
