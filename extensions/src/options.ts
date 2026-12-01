import { api, readSettings, writeSettings } from './shared/api'
import { applyI18n, t } from './shared/i18n'

const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T

function setStatus(text: string, kind: 'info' | 'success' | 'error' = 'info'): void {
  const element = byId<HTMLDivElement>('status')
  element.textContent = text
  element.classList.remove('hidden', 'success', 'error')
  if (kind !== 'info') element.classList.add(kind)
}

async function load(): Promise<void> {
  const settings = await readSettings()
  byId<HTMLInputElement>('baseUrl').value = settings.baseUrl
  byId<HTMLInputElement>('token').value = settings.token
  byId<HTMLInputElement>('autoPdf').checked = settings.autoPdf
}

async function save(): Promise<void> {
  const baseUrl = byId<HTMLInputElement>('baseUrl').value.trim() || 'http://127.0.0.1:47831'
  const token = byId<HTMLInputElement>('token').value.trim()
  const autoPdf = byId<HTMLInputElement>('autoPdf').checked
  await writeSettings({ baseUrl, token, autoPdf })
  setStatus(t('settingsSaved'), 'success')
}

interface TestResult {
  ok: boolean
  error?: string
  name?: string
  version?: string
  count?: number
}

async function test(): Promise<void> {
  const button = byId<HTMLButtonElement>('test')
  button.disabled = true
  try {
    await save()
    setStatus(t('testing'))
    const result = (await api.runtime.sendMessage({ type: 'lx:test-connection' })) as TestResult
    if (!result?.ok) throw new Error(result?.error || 'Connection failed')
    setStatus(
      `${t('connected')} · ${t('version', { version: result.version ?? '' })} · ${t('libraryCount', {
        count: result.count ?? 0
      })}`,
      'success'
    )
  } catch (error) {
    setStatus(t('connectionFailed', { error: error instanceof Error ? error.message : String(error) }), 'error')
  } finally {
    button.disabled = false
  }
}

async function init(): Promise<void> {
  applyI18n(document)
  byId('form').addEventListener('submit', (event) => {
    event.preventDefault()
    void save()
  })
  byId('test').addEventListener('click', () => void test())
  await load()
}

void init()
