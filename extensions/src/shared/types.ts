export interface PageMetadata {
  title?: string
  authors?: string[]
  journalTitle?: string
  year?: number
  publicationDate?: string
  volume?: string
  issue?: string
  pages?: string
  abstract?: string
  publisher?: string
  articleType?: string
  keywords?: string[]
  doi?: string
  pageUrl: string
  siteName?: string
}

export interface PdfCandidate {
  url: string
  label?: string
}

export interface ScrapeResult {
  metadata: PageMetadata
  pdfs: PdfCandidate[]
  isPdfPage: boolean
}

export interface CaptureResponse {
  articleId: string
  created: boolean
  updated: boolean
  title: string
  doi?: string | null
  needsReview?: boolean
  warnings?: string[]
}

export interface PdfResponse {
  pdfId?: string | null
  articleId?: string | null
  title?: string | null
  duplicate?: boolean
  warnings?: string[]
}

export interface ExtensionSettings {
  baseUrl: string
  token: string
  autoPdf: boolean
}
