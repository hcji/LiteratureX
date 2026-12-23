import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import type { BrowserKind, BrowserOpenResult } from '@shared/types'

const execFileAsync = promisify(execFile)

const WINDOWS_NAMES: Record<BrowserKind, { exe: string; where: string[] }> = {
  chrome: { exe: 'chrome.exe', where: ['chrome.exe'] },
  edge: { exe: 'msedge.exe', where: ['msedge.exe'] },
  firefox: { exe: 'firefox.exe', where: ['firefox.exe'] }
}

const POSIX_NAMES: Record<BrowserKind, string[]> = {
  chrome: ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'],
  edge: ['microsoft-edge', 'microsoft-edge-stable'],
  firefox: ['firefox']
}

const MAC_PATHS: Record<BrowserKind, string[]> = {
  chrome: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'],
  edge: ['/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'],
  firefox: ['/Applications/Firefox.app/Contents/MacOS/firefox']
}

function windowsCandidates(kind: BrowserKind): string[] {
  const programFiles = process.env['PROGRAMFILES'] ?? process.env['ProgramFiles']
  const programFilesX86 = process.env['ProgramFiles(x86)'] ?? process.env['PROGRAMFILES(X86)']
  const localAppData = process.env['LOCALAPPDATA']
  const join = (base: string | undefined, ...parts: string[]): string | null =>
    base ? path.join(base, ...parts) : null
  const candidates =
    kind === 'chrome'
      ? [
          join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
          join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
          join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe')
        ]
      : kind === 'edge'
        ? [
            join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
            join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
            join(localAppData, 'Microsoft', 'Edge', 'Application', 'msedge.exe')
          ]
        : [
            join(programFiles, 'Mozilla Firefox', 'firefox.exe'),
            join(programFilesX86, 'Mozilla Firefox', 'firefox.exe'),
            join(localAppData, 'Mozilla Firefox', 'firefox.exe')
          ]
  return candidates.filter((value): value is string => Boolean(value))
}

async function registryPath(exe: string): Promise<string | null> {
  if (process.platform !== 'win32') return null
  const roots = ['HKLM', 'HKCU']
  const subkeys = [
    'SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths',
    'SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\App Paths'
  ]
  for (const root of roots) {
    for (const subkey of subkeys) {
      try {
        const { stdout } = await execFileAsync('reg.exe', ['query', `${root}\\${subkey}\\${exe}`, '/ve'], {
          windowsHide: true,
          timeout: 5000
        })
        const match = stdout.match(/REG_SZ\s+(.+)$/m)
        const value = match?.[1]?.trim()
        if (value && existsSync(value)) return value
      } catch {
        /* try the next registry location */
      }
    }
  }
  return null
}

async function wherePath(names: string[]): Promise<string | null> {
  if (process.platform !== 'win32') return null
  for (const name of names) {
    try {
      const { stdout } = await execFileAsync('where.exe', [name], { windowsHide: true, timeout: 5000 })
      const first = stdout
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find(Boolean)
      if (first && existsSync(first)) return first
    } catch {
      /* try the next name */
    }
  }
  return null
}

async function posixPath(names: string[]): Promise<string | null> {
  for (const name of names) {
    try {
      const { stdout } = await execFileAsync('which', [name], { timeout: 5000 })
      const value = stdout.trim()
      if (value) return value
    } catch {
      /* try the next name */
    }
  }
  return null
}

export async function detectBrowser(kind: BrowserKind): Promise<string | null> {
  if (process.platform === 'win32') {
    for (const candidate of windowsCandidates(kind)) {
      if (existsSync(candidate)) return candidate
    }
    const fromRegistry = await registryPath(WINDOWS_NAMES[kind].exe)
    if (fromRegistry) return fromRegistry
    return wherePath(WINDOWS_NAMES[kind].where)
  }
  if (process.platform === 'darwin') {
    for (const candidate of MAC_PATHS[kind]) {
      if (existsSync(candidate)) return candidate
    }
    return null
  }
  return posixPath(POSIX_NAMES[kind])
}

export async function detectBrowsers(): Promise<Record<BrowserKind, boolean>> {
  const [chrome, edge, firefox] = await Promise.all([
    detectBrowser('chrome'),
    detectBrowser('edge'),
    detectBrowser('firefox')
  ])
  return { chrome: Boolean(chrome), edge: Boolean(edge), firefox: Boolean(firefox) }
}

export async function openBrowserPage(kind: BrowserKind, url?: string): Promise<BrowserOpenResult> {
  const executable = await detectBrowser(kind)
  if (!executable) {
    return { opened: false, browser: kind, error: `${kind} was not found on this machine` }
  }
  const target = url ?? (kind === 'firefox' ? 'about:debugging#/runtime/this-firefox' : `${kind}://extensions`)
  const args = kind === 'firefox' ? ['-new-tab', target] : [target]
  try {
    await new Promise<void>((resolve, reject) => {
      const child = spawn(executable, args, {
        detached: true,
        stdio: 'ignore',
        windowsHide: true
      })
      child.once('error', reject)
      child.once('spawn', () => {
        child.unref()
        resolve()
      })
    })
    return { opened: true, browser: kind, path: executable }
  } catch (error) {
    return {
      opened: false,
      browser: kind,
      path: executable,
      error: error instanceof Error ? error.message : String(error)
    }
  }
}
