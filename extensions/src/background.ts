import { api, readSettings } from './shared/api'
import { t } from './shared/i18n'
import type { CaptureResponse, PageMetadata, PdfResponse, ScrapeResult } from './shared/types'

const MAX_PDF_BYTES = 120 * 1024 * 1024
const HEARTBEAT_ALARM = 'lx-heartbeat'
const clientHeader = `browser-extension/${api.runtime.getManifest().version}`

interface TransferState {
  chunks: string[]
  total: number
  size: number
  resolve: (buffer: ArrayBuffer) => void
  reject: (error: Error) => void
}

const transfers = new Map<string, TransferState>()

function createTransferId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`
}

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

function waitForTransfer(transferId: string): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    transfers.set(transferId, { chunks: [], total: -1, size: 0, resolve, reject })
  })
}

function failTransfer(transferId: string, error: Error): void {
  const state = transfers.get(transferId)
  if (!state) return
  transfers.delete(transferId)
  state.reject(error)
}

api.runtime.onConnect.addListener((port) => {
  if (port.name !== 'lx-pdf') return
  let transferId: string | null = null
  port.onMessage.addListener((message: unknown) => {
    const value = message as {
      type?: string
      transferId?: string
      total?: number
      size?: number
      index?: number
      data?: string
    }
    if (!value || typeof value.type !== 'string') return
    if (value.type === 'lx-pdf-start' && typeof value.transferId === 'string') {
      transferId = value.transferId
      const state = transfers.get(transferId)
      if (state) {
        state.total = value.total ?? 0
        state.size = value.size ?? 0
      }
      return
    }
    if (value.type === 'lx-pdf-chunk' && transferId && typeof value.index === 'number' && typeof value.data === 'string') {
      const state = transfers.get(transferId)
      if (state) state.chunks[value.index] = value.data
      return
    }
    if (value.type === 'lx-pdf-end' && transferId) {
      const state = transfers.get(transferId)
      if (!state) return
      try {
        const parts = state.chunks.map((chunk) => decodeBase64(chunk))
        const total = parts.reduce((sum, part) => sum + part.byteLength, 0)
        const merged = new Uint8Array(total)
        let offset = 0
        for (const part of parts) {
          merged.set(part, offset)
          offset += part.byteLength
        }
        transfers.delete(transferId)
        state.resolve(merged.buffer)
      } catch (error) {
        failTransfer(transferId, error instanceof Error ? error : new Error(String(error)))
      }
    }
  })
  port.onDisconnect.addListener(() => {
    if (transferId) failTransfer(transferId, new Error('PDF transfer interrupted'))
  })
})

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const settings = await readSettings()
  if (!settings.token) throw new Error(t('noToken'))
  const headers = new Headers(init.headers)
  headers.set('X-LiteratureX-Token', settings.token)
  headers.set('X-LiteratureX-Client', clientHeader)
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  const response = await fetch(`${settings.baseUrl}${path}`, { ...init, headers, cache: 'no-store' })
  const payload = (await response.json().catch(() => ({}))) as { error?: string }
  if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`)
  return payload as T
}

async function heartbeat(): Promise<void> {
  const settings = await readSettings()
  if (!settings.token) return
  try {
    await fetch(`${settings.baseUrl}/api/plugin/status`, {
      headers: {
        'X-LiteratureX-Token': settings.token,
        'X-LiteratureX-Client': clientHeader
      },
      cache: 'no-store'
    })
  } catch {
    /* LiteratureX may be closed; the next save retries */
  }
}

function scheduleHeartbeat(): void {
  try {
    void api.alarms.create(HEARTBEAT_ALARM, { periodInMinutes: 5 })
  } catch {
    /* alarms are best effort */
  }
}

api.alarms?.onAlarm?.addListener((alarm) => {
  if (alarm.name === HEARTBEAT_ALARM) void heartbeat()
})

async function ensureContentScript(tabId: number): Promise<void> {
  await api.scripting.executeScript({ target: { tabId }, files: ['content.js'] })
}

async function scrapeTab(tabId: number): Promise<ScrapeResult> {
  await ensureContentScript(tabId)
  const response = (await api.tabs.sendMessage(tabId, { type: 'lx:scrape' })) as
    | { ok: true; result: ScrapeResult }
    | { ok: false; error?: string }
  if (!response?.ok) throw new Error(response?.error || 'Unable to read this page')
  return response.result
}

function isPdfUrl(url: string): boolean {
  return /\.pdf(?:$|[?#])/i.test(url) || /\/(?:pdf|pdfdirect|epdf)(?:$|[?#/])/i.test(url)
}

function fileNameFromUrl(url: string): string {
  try {
    const name = decodeURIComponent(new URL(url).pathname.split('/').pop() ?? '')
    return name && /\.pdf$/i.test(name) ? name : 'browser-capture.pdf'
  } catch {
    return 'browser-capture.pdf'
  }
}

async function readPdfResponse(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url, { credentials: 'include', redirect: 'follow', cache: 'no-store' })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const buffer = await response.arrayBuffer()
  if (buffer.byteLength < 5) throw new Error('Empty PDF response')
  if (buffer.byteLength > MAX_PDF_BYTES) throw new Error(t('pdfTooLarge'))
  const header = new TextDecoder('latin1').decode(new Uint8Array(buffer.slice(0, 1024)))
  if (!header.includes('%PDF-')) throw new Error('The link did not return a PDF')
  return buffer
}

async function fetchPdfFromTab(tabId: number, url: string): Promise<ArrayBuffer> {
  const transferId = createTransferId()
  const pending = waitForTransfer(transferId)
  const timeout = setTimeout(() => {
    failTransfer(transferId, new Error('PDF transfer timed out'))
  }, 120_000)
  try {
    const ack = (await api.tabs.sendMessage(tabId, {
      type: 'lx:fetch-pdf',
      url,
      transferId
    })) as { ok?: boolean; error?: string } | undefined
    if (!ack?.ok) throw new Error(ack?.error || 'Unable to fetch the PDF from this page')
    return await pending
  } catch (error) {
    failTransfer(transferId, error instanceof Error ? error : new Error(String(error)))
    throw error
  } finally {
    clearTimeout(timeout)
  }
}

async function fetchPdfInBackground(url: string): Promise<ArrayBuffer> {
  return readPdfResponse(url)
}

async function fetchPdf(tabId: number, url: string): Promise<ArrayBuffer> {
  let pageError: unknown = null
  try {
    return await fetchPdfFromTab(tabId, url)
  } catch (error) {
    pageError = error
  }
  try {
    return await fetchPdfInBackground(url)
  } catch (error) {
    const pageMessage = pageError instanceof Error ? pageError.message : String(pageError)
    const backgroundMessage = error instanceof Error ? error.message : String(error)
    throw new Error(`${pageMessage}; ${backgroundMessage}`)
  }
}

async function uploadPdf(
  tabId: number,
  url: string,
  articleId?: string
): Promise<PdfResponse> {
  const buffer = await fetchPdf(tabId, url)
  const settings = await readSettings()
  if (!settings.token) throw new Error(t('noToken'))
  const params = new URLSearchParams({ sourceUrl: url, fileName: fileNameFromUrl(url) })
  if (articleId) params.set('articleId', articleId)
  const response = await fetch(`${settings.baseUrl}/api/plugin/pdf?${params.toString()}`, {
    method: 'POST',
    headers: {
      'X-LiteratureX-Token': settings.token,
      'X-LiteratureX-Client': clientHeader,
      'Content-Type': 'application/pdf'
    },
    body: buffer
  })
  const payload = (await response.json().catch(() => ({}))) as { error?: string } & PdfResponse
  if (!response.ok) throw new Error(payload.error || `HTTP ${response.status}`)
  return payload
}

function capturePayload(pageUrl: string, metadata: PageMetadata): Record<string, unknown> {
  return {
    pageUrl,
    doi: metadata.doi ?? undefined,
    metadata: {
      title: metadata.title ?? undefined,
      authors: metadata.authors ?? [],
      journalTitle: metadata.journalTitle ?? undefined,
      year: metadata.year ?? undefined,
      publicationDate: metadata.publicationDate ?? undefined,
      volume: metadata.volume ?? undefined,
      issue: metadata.issue ?? undefined,
      pages: metadata.pages ?? undefined,
      abstract: metadata.abstract ?? undefined,
      publisher: metadata.publisher ?? undefined,
      articleType: metadata.articleType ?? undefined,
      keywords: metadata.keywords ?? []
    }
  }
}

interface SaveMessage {
  type: 'lx:save'
  tabId: number
  pageUrl: string
  metadata: PageMetadata
  isPdfPage?: boolean
  pdfCandidates?: string[]
}

async function handleSave(message: SaveMessage): Promise<{
  capture?: CaptureResponse
  pdf?: PdfResponse
  pdfError?: string
  warnings?: string[]
}> {
  const metadata = message.metadata ?? { pageUrl: message.pageUrl }
  const pdfCandidates = (message.pdfCandidates ?? []).filter((url) => /^https?:\/\//i.test(url)).slice(0, 3)
  const hasArticleMetadata = Boolean(metadata.doi || metadata.title)
  let capture: CaptureResponse | undefined
  let captureError: unknown = null
  if (hasArticleMetadata) {
    try {
      capture = await request<CaptureResponse>('/api/plugin/articles', {
        method: 'POST',
        body: JSON.stringify(capturePayload(message.pageUrl, metadata))
      })
    } catch (error) {
      captureError = error
    }
  }
  let pdf: PdfResponse | undefined
  let pdfError: string | undefined
  if (pdfCandidates.length) {
    let lastError: unknown = null
    for (const candidate of pdfCandidates) {
      try {
        pdf = await uploadPdf(message.tabId, candidate, capture?.articleId)
        break
      } catch (error) {
        lastError = error
      }
    }
    if (!pdf) pdfError = lastError instanceof Error ? lastError.message : String(lastError)
  }
  if (!capture && !pdf) {
    if (captureError) throw captureError
    throw new Error(t('noArticle'))
  }
  return {
    capture,
    pdf,
    pdfError,
    warnings: capture?.warnings ?? []
  }
}

async function handleSaveLink(tabId: number, linkUrl: string, pageUrl: string): Promise<void> {
  try {
    const url = /^https?:\/\//i.test(linkUrl) ? linkUrl : pageUrl
    if (!/^https?:\/\//i.test(url)) throw new Error(t('unsupportedPage'))
    if (isPdfUrl(url)) {
      await ensureContentScript(tabId).catch(() => undefined)
      const pdf = await uploadPdf(tabId, url)
      await showBadge('✓', [22, 163, 74, 255])
      console.info('[LiteratureX] PDF saved', pdf.articleId ?? '')
      return
    }
    const scraped = await scrapeTab(tabId)
    const result = await handleSave({
      type: 'lx:save',
      tabId,
      pageUrl,
      metadata: scraped.metadata,
      isPdfPage: scraped.isPdfPage,
      pdfCandidates: scraped.pdfs.map((item) => item.url)
    })
    await showBadge('✓', [22, 163, 74, 255])
    console.info('[LiteratureX] Saved', result.capture?.title ?? '')
  } catch (error) {
    await showBadge('!', [220, 38, 38, 255])
    console.error('[LiteratureX] Save failed', error)
  }
}

let badgeTimer: ReturnType<typeof setTimeout> | null = null
async function showBadge(text: string, color: [number, number, number, number]): Promise<void> {
  try {
    await api.action.setBadgeBackgroundColor({ color })
    await api.action.setBadgeText({ text })
    if (badgeTimer) clearTimeout(badgeTimer)
    badgeTimer = setTimeout(() => {
      void api.action.setBadgeText({ text: '' })
    }, 4000)
  } catch {
    /* badge is best effort */
  }
}

const menus = ((globalThis as typeof globalThis & { browser?: { menus?: unknown } }).browser?.menus ??
  (chrome as unknown as { menus?: unknown }).menus ??
  chrome.contextMenus) as
  | {
      removeAll?: (callback?: () => void) => void | Promise<void>
      create?: (props: { id: string; title: string; contexts: string[] }) => void
      onClicked?: {
        addListener: (
          callback: (
            info: { menuItemId: string | number; linkUrl?: string },
            tab?: { id?: number; url?: string }
          ) => void
        ) => void
      }
    }
  | undefined

function setupContextMenus(): void {
  if (!menus?.create) return
  const create = (): void => {
    try {
      menus.create?.({ id: 'lx-save-link', title: t('actionTitle'), contexts: ['link'] })
    } catch {
      /* context menu is best effort */
    }
  }
  try {
    if ((globalThis as typeof globalThis & { browser?: unknown }).browser) {
      void Promise.resolve(menus.removeAll?.()).then(create, create)
    } else {
      menus.removeAll?.(create)
    }
  } catch {
    create()
  }
}

api.runtime.onInstalled.addListener(() => {
  setupContextMenus()
  scheduleHeartbeat()
  void heartbeat()
})
api.runtime.onStartup.addListener(() => {
  setupContextMenus()
  scheduleHeartbeat()
  void heartbeat()
})

menus?.onClicked?.addListener((info, tab) => {
  if (info.menuItemId !== 'lx-save-link' || tab?.id == null) return
  const linkUrl = info.linkUrl ?? ''
  const pageUrl = tab.url ?? linkUrl
  void handleSaveLink(tab.id, linkUrl, pageUrl)
})

api.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
  const value = message as { type?: string }
  if (!value || typeof value.type !== 'string') return false
  if (value.type === 'lx:save') {
    handleSave(value as SaveMessage)
      .then((result) => sendResponse({ ok: true, ...result }))
      .catch((error: unknown) =>
        sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) })
      )
    return true
  }
  if (value.type === 'lx:test-connection') {
    request<{ name: string; version: string; count: number }>('/api/plugin/status')
      .then((result) => sendResponse({ ok: true, ...result }))
      .catch((error: unknown) =>
        sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) })
      )
    return true
  }
  if (value.type === 'lx:scrape-tab') {
    const payload = value as { tabId?: number }
    if (!payload.tabId) {
      sendResponse({ ok: false, error: 'Missing tab' })
      return false
    }
    scrapeTab(payload.tabId)
      .then((result) => sendResponse({ ok: true, result }))
      .catch((error: unknown) =>
        sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) })
      )
    return true
  }
  return false
})

scheduleHeartbeat()
void heartbeat()
