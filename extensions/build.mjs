import { build } from 'esbuild'
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const outRoot = path.join(root, 'resources', 'browser-extension')
const sourceDir = path.join(root, 'extensions', 'src')
const publicDir = path.join(root, 'extensions', 'public')
const manifestsDir = path.join(root, 'extensions', 'manifests')
const chromeDir = path.join(outRoot, 'chrome')
const firefoxDir = path.join(outRoot, 'firefox')

const packageJson = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
const version = typeof packageJson.version === 'string' ? packageJson.version : '0.1.0'

// Rebuild only the generated browser folders; keep any root-level artifacts
// (for example a signed Firefox XPI placed next to them) untouched.
await rm(chromeDir, { recursive: true, force: true })
await rm(firefoxDir, { recursive: true, force: true })
await mkdir(chromeDir, { recursive: true })

await build({
  entryPoints: ['background', 'content', 'popup', 'options'].map((name) =>
    path.join(sourceDir, `${name}.ts`)
  ),
  outdir: chromeDir,
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['chrome110', 'firefox128'],
  alias: {
    '@shared': path.join(root, 'src', 'shared')
  },
  sourcemap: false,
  minify: false,
  logLevel: 'info'
})

await cp(publicDir, chromeDir, { recursive: true, force: true })
await writeManifest('chrome')

await cp(chromeDir, firefoxDir, { recursive: true, force: true })
await writeManifest('firefox')

await cp(path.join(publicDir, 'install.html'), path.join(outRoot, 'install.html'))
await cp(path.join(publicDir, 'GUIDE.md'), path.join(outRoot, 'GUIDE.md'))

async function writeManifest(kind) {
  const template = JSON.parse(await readFile(path.join(manifestsDir, `${kind}.json`), 'utf8'))
  const manifest = { ...template, version }
  await writeFile(
    path.join(kind === 'chrome' ? chromeDir : firefoxDir, 'manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf8'
  )
}

console.log(`Browser extension ${version} built into ${outRoot}`)
