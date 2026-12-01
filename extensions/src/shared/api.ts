import type { ExtensionSettings } from './types'

export const DEFAULT_BASE_URL = 'http://127.0.0.1:47831'

export const api = (globalThis as typeof globalThis & { browser?: typeof chrome }).browser ?? chrome

export async function readSettings(): Promise<ExtensionSettings> {
  const stored = await api.storage.local.get(['baseUrl', 'token', 'autoPdf'])
  const baseUrl =
    typeof stored.baseUrl === 'string' && stored.baseUrl.trim()
      ? stored.baseUrl.trim().replace(/\/+$/, '')
      : DEFAULT_BASE_URL
  return {
    baseUrl,
    token: typeof stored.token === 'string' ? stored.token.trim() : '',
    autoPdf: stored.autoPdf !== false
  }
}

export async function writeSettings(settings: ExtensionSettings): Promise<void> {
  await api.storage.local.set({
    baseUrl: settings.baseUrl.trim().replace(/\/+$/, ''),
    token: settings.token.trim(),
    autoPdf: settings.autoPdf
  })
}
