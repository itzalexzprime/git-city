// Builds the website in dist/: the page, and a few cities made beforehand from public repositories.
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { command } from '../src/command.js'
import { readHistory } from '../src/history.js'
import { fetchRepo } from '../src/repo.js'

// Everything listed here is published for anyone to see. The first one opens by default.
const CITIES = ['expressjs/express', 'facebook/react']

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const DIST = join(ROOT, 'dist')
const PACKAGES = [
  ['three/LICENSE', 'vendor/three/LICENSE'],
  ['three/build/three.module.js', 'vendor/three/build/three.module.js'],
  ['three/build/three.core.js', 'vendor/three/build/three.core.js'],
  ['three/examples/jsm/controls/OrbitControls.js', 'vendor/three/examples/jsm/controls/OrbitControls.js'],
  ['three/examples/jsm/loaders/GLTFLoader.js', 'vendor/three/examples/jsm/loaders/GLTFLoader.js'],
  ['three/examples/jsm/utils', 'vendor/three/examples/jsm/utils'],
  ['@fontsource/pixelify-sans/LICENSE', 'fonts/pixel/LICENSE'],
  ['@fontsource/pixelify-sans/files/pixelify-sans-latin-400-normal.woff2', 'fonts/pixel/pixelify-sans-latin-400-normal.woff2'],
  ['@fontsource/pixelify-sans/files/pixelify-sans-cyrillic-400-normal.woff2', 'fonts/pixel/pixelify-sans-cyrillic-400-normal.woff2'],
  ['@fontsource-variable/atkinson-hyperlegible-next/LICENSE', 'fonts/text/LICENSE'],
  ['@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-wght-normal.woff2', 'fonts/text/atkinson-hyperlegible-next-latin-wght-normal.woff2'],
]
const log = (text) => process.stdout.write(`${text}\n`)

async function buildCity(name) {
  const about = JSON.parse(await command('gh', ['api', `repos/${name}`, '--jq', '{private, size, about: .description}']))
  if (about.private !== false) throw new Error(`${name} is private and must not be published.`)
  const history = await readHistory(await fetchRepo({ slug: name, name }, log))
  const file = `cities/${name.toLowerCase()}.json`
  mkdirSync(dirname(join(DIST, file)), { recursive: true })
  writeFileSync(join(DIST, file), JSON.stringify({ name, ...history }))
  log(`${name}: ${history.commits.length} commits, ${history.files.length} files`)
  return { name, about: about.about, size: about.size, file }
}

rmSync(DIST, { recursive: true, force: true })
cpSync(join(ROOT, 'public'), DIST, { recursive: true })
cpSync(join(ROOT, 'site'), DIST, { recursive: true })
for (const [from, to] of PACKAGES) cpSync(join(ROOT, 'node_modules', from), join(DIST, to), { recursive: true })
const cities = await Promise.all(CITIES.map(buildCity))
writeFileSync(join(DIST, 'cities.json'), JSON.stringify(cities))
writeFileSync(join(DIST, '.nojekyll'), '') // GitHub Pages must serve the files as they are
log(`Website ready in ${DIST}`)
