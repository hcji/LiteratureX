import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readdir, rm, stat } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const firefoxDir = path.join(root, 'resources', 'browser-extension', 'firefox')
const webExtCli = path.join(root, 'node_modules', 'web-ext', 'bin', 'web-ext.js')
const packageJson = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
const version = typeof packageJson.version === 'string' ? packageJson.version : '0.1.0'

function defaultUserDataDir() {
  const override = process.env['LITERATUREX_USER_DATA']
  if (override) return path.resolve(override)
  if (process.platform === 'win32') {
    const appData = process.env['APPDATA'] ?? path.join(os.homedir(), 'AppData', 'Roaming')
    return path.join(appData, 'LiteratureX')
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'LiteratureX')
  }
  return path.join(process.env['XDG_CONFIG_HOME'] ?? path.join(os.homedir(), '.config'), 'LiteratureX')
}

const userDataDir = defaultUserDataDir()
const signedDir = process.env['LITERATUREX_SIGNED_EXTENSION_DIR']
  ? path.resolve(process.env['LITERATUREX_SIGNED_EXTENSION_DIR'])
  : path.join(userDataDir, 'signed-extensions')
const stableXpi = path.join(signedDir, 'LiteratureX-firefox.xpi')
const versionedXpi = path.join(signedDir, `LiteratureX-extension-firefox-${version}-signed.xpi`)
const secretsPath = process.env['LITERATUREX_AMO_ENV']
  ? path.resolve(process.env['LITERATUREX_AMO_ENV'])
  : path.join(userDataDir, 'secrets', 'amo.env')

function readSecrets() {
  if (!existsSync(secretsPath)) return {}
  const values = {}
  for (const line of readFileSync(secretsPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const match = /^(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)$/.exec(trimmed)
    if (!match) continue
    let value = match[2].trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    values[match[1]] = value
  }
  return values
}

const secrets = readSecrets()
const apiKey = process.env['AMO_API_KEY'] ?? process.env['WEB_EXT_API_KEY'] ?? secrets['AMO_API_KEY']
const apiSecret =
  process.env['AMO_API_SECRET'] ?? process.env['WEB_EXT_API_SECRET'] ?? secrets['AMO_API_SECRET']

if (!existsSync(webExtCli)) {
  console.error('web-ext is not installed. Run: npm install')
  process.exit(1)
}
if (!existsSync(path.join(firefoxDir, 'manifest.json'))) {
  console.error('The Firefox extension is not built. Run: npm run build:extension')
  process.exit(1)
}
if (!apiKey || !apiSecret) {
  console.error(
    [
      'AMO API credentials are required.',
      '',
      `Store them outside the project in ${secretsPath}:`,
      '  AMO_API_KEY=your-key',
      '  AMO_API_SECRET=your-secret',
      '',
      'Or set AMO_API_KEY / AMO_API_SECRET in the environment.',
      'Create credentials at https://addons.mozilla.org/developers/addon/api/key/',
      '',
      'The add-on is signed on the unlisted channel: it is not published on AMO,',
      'but Firefox accepts the resulting XPI for installation.'
    ].join('\n')
  )
  process.exit(1)
}

const artifactsDir = await mkdtemp(path.join(os.tmpdir(), 'literaturex-amo-'))
try {
  console.log(`Signing LiteratureX Firefox extension ${version} on the AMO unlisted channel...`)
  await new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        webExtCli,
        'sign',
        '--source-dir',
        firefoxDir,
        '--artifacts-dir',
        artifactsDir,
        '--channel',
        'unlisted',
        '--no-input'
      ],
      {
        cwd: root,
        stdio: 'inherit',
        env: { ...process.env, WEB_EXT_API_KEY: apiKey, WEB_EXT_API_SECRET: apiSecret }
      }
    )
    child.once('error', reject)
    child.once('exit', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`web-ext sign exited with code ${code}`))
    })
  })

  const produced = (await readdir(artifactsDir)).filter((file) => file.endsWith('.xpi'))
  if (!produced.length) throw new Error('AMO signing finished but no .xpi was produced')
  const newest = await Promise.all(
    produced.map(async (file) => ({
      file,
      modified: (await stat(path.join(artifactsDir, file))).mtimeMs
    }))
  ).then((entries) => entries.sort((left, right) => right.modified - left.modified)[0].file)

  // Keep signed packages outside the project so they are never committed or
  // bundled by accident; the app reads them from the user data directory.
  await mkdir(signedDir, { recursive: true })
  await copyFile(path.join(artifactsDir, newest), stableXpi)
  await copyFile(path.join(artifactsDir, newest), versionedXpi)

  console.log('')
  console.log(`Signed Firefox package: ${stableXpi}`)
  console.log(`Versioned copy:         ${versionedXpi}`)
  console.log(`Credentials source:     ${existsSync(secretsPath) ? secretsPath : 'environment'}`)
  console.log('The app serves it at /extension/firefox.xpi for one-click install.')
} finally {
  await rm(artifactsDir, { recursive: true, force: true })
}
