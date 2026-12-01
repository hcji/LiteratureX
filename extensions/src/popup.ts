import { api, readSettings } from './shared/api'
import { applyI18n, t } from './shared/i18n'
import type { CaptureResponse, ExtensionSettings, PdfResponse, ScrapeResult } from './shared/types'

const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T

let tabId: number | null = null
let tabTitle = ''
let scrape: ScrapeResult | null = null
let settings: ExtensionSettings | null = null
let saving = false

interface SaveResult {
  ok: boolean
  error?: string
  capture?: CaptureResponse
  pdf?: PdfResponse
  pdfError?: string
  warnings?: string[]
}

function show(id: string, visible = true): void {
  byId(id).classList.toggle('hidden', !visible)
}

function setMessage(text: string, kind: 'info' | 'success' | 'error' = 'info'): void {
  const element = byId<HTMLDivElement>('message')
  if (!text) {
    element.classList.add('hidden')
    element.textContent = ''
    return
  }
  element.textContent = text
  element.classList.remove('hidden', 'success', 'error')
  if (kind !== 'info') element.classList.add(kind)
}

function setBusy(busy: boolean): void {
  const button = byId<HTMLButtonElement>('save')
  if (busy) {
    button.dataset['idleLabel'] = button.textContent ?? t('save')
    button.textContent = t('saving')
  } else {
    button.textContent = button.dataset['idleLabel'] ?? t('save')
  }
  button.disabled = busy
}

function showUnsupported(reason: string): void {
  show('loading', false)
  show('details', false)
  show('setup', false)
  show('unsupported')
  byId('unsupported').textContent = reason
  byId<HTMLButtonElement>('save').disabled = true
}

function showSetup(): void {
  show('loading', false)
  show('details', false)
  show('unsupported', false)
  show('setup')
  byId<HTMLButtonElement>('save').disabled = true
}

function render(): void {
  if (!scrape) return
  const metadata = scrape.metadata
  show('loading', false)
  show('setup', false)
  show('unsupported', false)
  show('details')
  byId('title').textContent = metadata.title || tabTitle || t('unsupportedPage')
  byId('authors').textContent = metadata.authors?.length ? metadata.authors.join(', ') : '—'
  byId('journal').textContent = metadata.journalTitle || '—'
  byId('year').textContent = metadata.year ? String(metadata.year) : '—'
  byId('doi').textContent = metadata.doi || '—'
  const pdf = scrape.pdfs[0]
  const pdfState = byId('pdf-state')
  pdfState.textContent = pdf ? t('pdfFound') : t('pdfMissing')
  pdfState.classList.toggle('available', Boolean(pdf))
  const hasMetadata = Boolean(metadata.title || metadata.doi)
  const pdfOnly = !hasMetadata && Boolean(pdf)
  const button = byId<HTMLButtonElement>('save')
  button.textContent = pdfOnly ? t('savePdfOnly') : t('save')
  button.disabled = !hasMetadata && !pdf
  if (!hasMetadata && !pdf) setMessage(t('noArticle'), 'error')
}

async function save(): Promise<void> {
  if (saving || !scrape || tabId == null) return
  const currentSettings = settings ?? (await readSettings())
  if (!currentSettings.token) {
    showSetup()
    return
  }
  const pdfCandidates = currentSettings.autoPdf ? scrape.pdfs.map((item) => item.url).slice(0, 3) : []
  const firstPdf = pdfCandidates[0]
  if (firstPdf) {
    try {
      const targetOrigin = new URL(firstPdf).origin
      const pageOrigin = new URL(scrape.metadata.pageUrl).origin
      if (targetOrigin !== pageOrigin) {
        await api.permissions.request({ origins: [`${targetOrigin}/*`] })
      }
    } catch {
      /* keep going; the page fetch may still work */
    }
  }
  saving = true
  setBusy(true)
  setMessage('')
  try {
    const result = (await api.runtime.sendMessage({
      type: 'lx:save',
      tabId,
      pageUrl: scrape.metadata.pageUrl,
      metadata: scrape.metadata,
      isPdfPage: scrape.isPdfPage,
      pdfCandidates
    })) as SaveResult
    if (!result?.ok) throw new Error(result?.error || 'Save failed')
    if (result.pdf && !result.pdfError) {
      setMessage(t('savedWithPdf'), 'success')
    } else if (result.capture && result.pdfError) {
      setMessage(t('pdfFailed', { error: result.pdfError }), 'error')
    } else if (result.capture) {
      setMessage(t('savedMetadataOnly'), 'success')
    } else {
      setMessage(t('saved'), 'success')
    }
    const button = byId<HTMLButtonElement>('save')
    button.textContent = t('saved')
    button.disabled = true
  } catch (error) {
    setMessage(error instanceof Error ? error.message : String(error), 'error')
    setBusy(false)
  } finally {
    saving = false
  }
}

function looksLikePdf(url: string): boolean {
  return /\.pdf(?:$|[?#])/i.test(url) || /\/(?:pdf|pdfdirect|epdf)(?:$|[?#/])/i.test(url)
}

async function init(): Promise<void> {
  applyI18n(document)
  byId('options').addEventListener('click', () => void api.runtime.openOptionsPage())
  byId('open-options').addEventListener('click', () => void api.runtime.openOptionsPage())
  byId('save').addEventListener('click', () => void save())
  try {
    const [tab] = await api.tabs.query({ active: true, currentWindow: true })
    tabId = tab?.id ?? null
    tabTitle = tab?.title ?? ''
    if (!tabId || !/^https?:/i.test(tab?.url ?? '')) {
      showUnsupported(t('unsupportedPage'))
      return
    }
    settings = await readSettings()
    if (!settings.token) {
      showSetup()
      return
    }
    if (looksLikePdf(tab.url ?? '')) {
      scrape = { metadata: { pageUrl: tab.url as string }, pdfs: [{ url: tab.url as string }], isPdfPage: true }
      render()
      return
    }
    await api.scripting.executeScript({ target: { tabId }, files: ['content.js'] })
    const response = (await api.tabs.sendMessage(tabId, { type: 'lx:scrape' })) as
      | { ok: true; result: ScrapeResult }
      | { ok: false; error?: string }
    if (!response?.ok) throw new Error(response?.error || t('noArticle'))
    scrape = response.result
    render()
  } catch (error) {
    showUnsupported(error instanceof Error ? error.message : String(error))
  }
}

void init()
