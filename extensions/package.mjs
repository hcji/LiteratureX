import { createWriteStream } from 'node:fs'
import { mkdir, readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const { ZipArchive } = require('archiver')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const releaseDir = path.join(root, 'release')
const extensionDir = path.join(root, 'resources', 'browser-extension')
const packageJson = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
const version = typeof packageJson.version === 'string' ? packageJson.version : '0.1.0'

await mkdir(releaseDir, { recursive: true })

async function zip(kind) {
  const source = path.join(extensionDir, kind)
  const target = path.join(releaseDir, `LiteratureX-extension-${kind}-${version}.zip`)
  await new Promise((resolve, reject) => {
    const output = createWriteStream(target)
    const archive = new ZipArchive({ zlib: { level: 9 } })
    output.on('close', resolve)
    output.on('error', reject)
    archive.on('error', reject)
    archive.pipe(output)
    archive.directory(source, false)
    void archive.finalize()
  })
  console.log(target)
}

await zip('chrome')
await zip('firefox')
