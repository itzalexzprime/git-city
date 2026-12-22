import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseSlug } from '../public/slug.js'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const MOUNTS = [
  ['/vendor/three/', join(ROOT, 'node_modules', 'three')],
  ['/fonts/pixel/', join(ROOT, 'node_modules', '@fontsource', 'pixelify-sans', 'files')],
  ['/fonts/text/', join(ROOT, 'node_modules', '@fontsource-variable', 'atkinson-hyperlegible-next', 'files')],
  ['/', join(ROOT, 'public')],
]
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary',
  '.svg': 'image/svg+xml',
}

function locate(pathname) {
  const [prefix, folder] = MOUNTS.find(([p]) => pathname.startsWith(p))
  const file = resolve(folder, pathname.slice(prefix.length) || 'index.html')
  return file.startsWith(folder + sep) ? file : null
}

const HOME = join(ROOT, 'public', 'index.html')
const HEADERS = { 'content-security-policy': "frame-ancestors 'none'", 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' }
const BODY_LIMIT = 1000

const sendJson = (res, status, json) => res.writeHead(status, { ...HEADERS, 'content-type': 'application/json' }).end(json)

async function readBody(req) {
  let body = ''
  for await (const chunk of req.setEncoding('utf8')) if (body.length <= BODY_LIMIT) body += chunk
  if (body.length > BODY_LIMIT) throw new Error('Request too long.')
  return JSON.parse(body)
}

const isFromPage = (req) => req.headers.origin === `http://${req.headers.host}` && req.headers['content-type'] === 'application/json'

// Streams one line of JSON per step, then { done } or { error }. Closing the connection stops the work.
async function stream(res, work) {
  const left = new AbortController()
  res.on('close', () => left.abort())
  const write = (line) => { if (!res.destroyed) res.write(`${JSON.stringify(line)}\n`) }
  res.writeHead(200, { ...HEADERS, 'content-type': 'application/x-ndjson' })
  try {
    write({ done: await work({ progress: write, signal: left.signal }) })
  } catch (error) {
    write({ error: error.message })
  }
  return res.end()
}

async function openRepo(req, res, library) {
  const slug = parseSlug((await readBody(req).catch(() => null))?.repo)
  if (!slug) return sendJson(res, 400, JSON.stringify({ error: 'Type a GitHub name like owner/repo.' }))
  return stream(res, async (options) => {
    await library.open(slug, options)
    return slug
  })
}

async function sendList(res, list) {
  const answer = await list().then((repos) => ({ repos }), (error) => ({ repos: [], error: error.message }))
  return sendJson(res, 200, JSON.stringify(answer))
}

async function sendFile(res, pathname) {
  const file = locate(pathname)
  const type = file && TYPES[extname(file)]
  if (!type) return res.writeHead(404).end('Not found')
  const body = await readFile(file)
  return res.writeHead(200, { ...HEADERS, 'content-type': type }).end(body)
}

async function handle(req, res, { library, repos, account }) {
  // Refuse foreign host names, so other websites cannot read your history through DNS tricks.
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? '')) return res.writeHead(403).end('Forbidden')
  try {
    const url = new URL(req.url, 'http://localhost')
    const pathname = decodeURIComponent(url.pathname)
    const repo = url.searchParams.get('repo')
    if (req.method === 'POST') {
      if (!isFromPage(req)) return res.writeHead(403).end('Forbidden')
      if (pathname === '/open') return await openRepo(req, res, library)
      if (pathname === '/sign-in') return await stream(res, account.signIn)
      if (pathname === '/sign-in/powershell' && account.signInWithPowerShell) return await stream(res, account.signInWithPowerShell)
    }
    if (req.method !== 'GET') return res.writeHead(405).end('Method not allowed')
    // Another website may link here, but not start a download through that link or load anything else.
    if (/^(cross|same)-site$/.test(req.headers['sec-fetch-site'])) {
      if (locate(pathname) !== HOME) return res.writeHead(403).end('Forbidden')
      if (repo !== null) return res.writeHead(302, { location: '/' }).end()
    }
    if (pathname === '/data.json') {
      const slug = parseSlug(repo)
      const city = repo && !slug ? undefined : library.get(slug)
      return city ? sendJson(res, 200, city) : res.writeHead(404).end('Not found')
    }
    if (pathname === '/account.json') return sendJson(res, 200, JSON.stringify(await account.get()))
    if (pathname === '/repos/saved.json') return await sendList(res, repos.saved)
    if (pathname === '/repos/mine.json') return await sendList(res, repos.mine)
    return await sendFile(res, pathname)
  } catch {
    return res.headersSent ? res.end() : res.writeHead(404).end('Not found')
  }
}

export function startServer(city, port) {
  const server = createServer((req, res) => handle(req, res, city))
  return new Promise((done, fail) => {
    server.once('error', fail)
    server.listen(port, '127.0.0.1', () => done({ server, port: server.address().port }))
  })
}
