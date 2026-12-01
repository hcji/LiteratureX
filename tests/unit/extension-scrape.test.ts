import { describe, expect, it } from 'vitest'
import { Window } from 'happy-dom'
import { scrapeDocument } from '../../extensions/src/shared/scrape'

function documentFrom(html: string, url = 'https://example.org/article'): Document {
  const window = new Window({ url })
  window.document.write(html)
  return window.document as unknown as Document
}

describe('browser extension page scraper', () => {
  it('reads Highwire citation meta tags and PDF links', () => {
    const doc = documentFrom(`
      <html>
        <head>
          <title>Fallback title</title>
          <meta name="citation_title" content="Thermal proximity coaggregation for protein complexes" />
          <meta name="citation_author" content="Chris Soon Heng Tan" />
          <meta name="citation_author" content="Ka Diam Go" />
          <meta name="citation_journal_title" content="Science" />
          <meta name="citation_publication_date" content="2018/03/09" />
          <meta name="citation_volume" content="359" />
          <meta name="citation_issue" content="6380" />
          <meta name="citation_firstpage" content="1170" />
          <meta name="citation_lastpage" content="1177" />
          <meta name="citation_doi" content="10.1126/science.aan0346" />
          <meta name="citation_abstract" content="A proteome-wide strategy." />
          <meta name="citation_keywords" content="protein complexes; mass spectrometry" />
          <meta name="citation_pdf_url" content="/doi/pdf/10.1126/science.aan0346" />
        </head>
        <body>
          <a href="/supplement.pdf">Supplement</a>
        </body>
      </html>
    `)

    const result = scrapeDocument(doc, 'https://www.science.org/doi/10.1126/science.aan0346')
    expect(result.isPdfPage).toBe(false)
    expect(result.metadata.title).toBe('Thermal proximity coaggregation for protein complexes')
    expect(result.metadata.authors).toEqual(['Chris Soon Heng Tan', 'Ka Diam Go'])
    expect(result.metadata.journalTitle).toBe('Science')
    expect(result.metadata.year).toBe(2018)
    expect(result.metadata.volume).toBe('359')
    expect(result.metadata.issue).toBe('6380')
    expect(result.metadata.pages).toBe('1170-1177')
    expect(result.metadata.doi).toBe('10.1126/science.aan0346')
    expect(result.metadata.abstract).toBe('A proteome-wide strategy.')
    expect(result.metadata.keywords).toEqual(['protein complexes', 'mass spectrometry'])
    expect(result.pdfs.map((item) => item.url)).toEqual([
      'https://www.science.org/doi/pdf/10.1126/science.aan0346',
      'https://www.science.org/supplement.pdf'
    ])
  })

  it('falls back to JSON-LD ScholarlyArticle data and DOI in the URL', () => {
    const doc = documentFrom(`
      <html>
        <head>
          <script type="application/ld+json">
            {
              "@type": "ScholarlyArticle",
              "headline": "A JSON-LD paper title",
              "author": [{ "@type": "Person", "name": "Ada Lovelace" }, { "name": "Alan Turing" }],
              "datePublished": "2024-05-01",
              "isPartOf": { "name": "Journal of Structured Data" },
              "pagination": "1-10",
              "identifier": { "propertyID": "DOI", "value": "10.1234/jsd.2024.1" }
            }
          </script>
        </head>
        <body></body>
      </html>
    `, 'https://doi.org/10.1234/jsd.2024.1')

    const result = scrapeDocument(doc, 'https://doi.org/10.1234/jsd.2024.1')
    expect(result.metadata.title).toBe('A JSON-LD paper title')
    expect(result.metadata.authors).toEqual(['Ada Lovelace', 'Alan Turing'])
    expect(result.metadata.journalTitle).toBe('Journal of Structured Data')
    expect(result.metadata.year).toBe(2024)
    expect(result.metadata.pages).toBe('1-10')
    expect(result.metadata.doi).toBe('10.1234/jsd.2024.1')
  })

  it('treats a PDF URL as a PDF page and prefers no site title', () => {
    const doc = documentFrom('<html><head><title>paper.pdf</title></head><body></body></html>', 'https://example.org/files/paper.pdf')
    const result = scrapeDocument(doc, 'https://example.org/files/paper.pdf')
    expect(result.isPdfPage).toBe(true)
    expect(result.metadata.title).toBeUndefined()
    expect(result.pdfs[0]?.url).toBe('https://example.org/files/paper.pdf')
  })
})
