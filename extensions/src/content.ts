import { scrapeDocument } from './shared/scrape'

const MAX_PDF_BYTES = 120 * 1024 * 1024
const CHUNK_SIZE = 4 * 1024 * 1024
const runtime =
  (globalThis as typeof globalThis & { browser?: typeof chrome }).browser?.runtime ?? chrome.runtime

interface FetchPdfMessage {
  type: 'lx:fetch-pdf'
  url: string
  transferId: string
}

async function fetchPdfBytes(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url, { credentials: 'include', redirect: 'follow', cache: 'no-store' })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const buffer = await response.arrayBuffer()
  if (buffer.byteLength < 5) throw new Error('Empty PDF response')
  if (buffer.byteLength > MAX_PDF_BYTES) throw new Error('PDF exceeds the 120 MB limit')
  const header = new TextDecoder('latin1').decode(new Uint8Array(buffer.slice(0, 1024)))
  if (!header.includes('%PDF-')) {
    const type = response.headers.get('content-type') ?? 'unknown type'
    throw new Error(`The link did not return a PDF (${type})`)
  }
  return buffer
}

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  const step = 0x8000
  for (let index = 0; index < bytes.length; index += step) {
    binary += String.fromCharCode(...bytes.subarray(index, index + step))
  }
  return btoa(binary)
}

function transferBuffer(buffer: ArrayBuffer, transferId: string): void {
  const port = runtime.connect({ name: 'lx-pdf' })
  const bytes = new Uint8Array(buffer)
  const total = Math.max(1, Math.ceil(bytes.byteLength / CHUNK_SIZE))
  port.postMessage({ type: 'lx-pdf-start', transferId, total, size: bytes.byteLength })
  for (let index = 0; index < total; index += 1) {
    const chunk = bytes.slice(index * CHUNK_SIZE, (index + 1) * CHUNK_SIZE)
    port.postMessage({ type: 'lx-pdf-chunk', transferId, index, data: toBase64(chunk) })
  }
  port.postMessage({ type: 'lx-pdf-end', transferId })
  setTimeout(() => port.disconnect(), 2000)
}

const scope = globalThis as typeof globalThis & { __lxContentLoaded?: boolean }
if (!scope.__lxContentLoaded) {
  scope.__lxContentLoaded = true
  runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
    const value = message as { type?: string }
    if (!value || typeof value.type !== 'string') return false
    if (value.type === 'lx:ping') {
      sendResponse({ ok: true })
      return false
    }
    if (value.type === 'lx:scrape') {
      try {
        sendResponse({ ok: true, result: scrapeDocument(document, location.href) })
      } catch (error) {
        sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) })
      }
      return false
    }
    if (value.type === 'lx:fetch-pdf') {
      const request = value as FetchPdfMessage
      fetchPdfBytes(request.url)
        .then((buffer) => {
          sendResponse({ ok: true, size: buffer.byteLength })
          transferBuffer(buffer, request.transferId)
        })
        .catch((error: unknown) => {
          sendResponse({ ok: false, error: error instanceof Error ? error.message : String(error) })
        })
      return true
    }
    return false
  })
}
