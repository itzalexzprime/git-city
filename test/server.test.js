import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createLibrary } from '../src/library.js'
import { parseTarget } from '../src/repo.js'
import { startServer } from '../src/server.js'

const send = (port, path, { method = 'GET', body, ...headers } = {}) => new Promise((resolve, reject) => {
  request({ port, path, method, host: '127.0.0.1', headers: { host: `localhost:${port}`, ...headers } }, (res) => {
    let text = ''
    res.on('data', (d) => { text += d }).on('end', () => resolve({ status: res.statusCode, body: text, type: res.headers['content-type'], headers: res.headers }))
  }).on('error', reject).end(body)
})

async function setup(t, { fetch = async (target) => target.slug, repos, account } = {}) {
  const read = async () => ({ commits: [], files: [] })
  const library = createLibrary({ name: 'demo' }, { fetch, read })
  const { server, port } = await startServer({ library, repos: repos ?? { saved: async () => [], mine: async () => [] }, account }, 0)
  t.after(() => { server.closeAllConnections(); server.close() })
  const open = (repo, headers) => send(port, '/open', {
    method: 'POST', origin: `http://localhost:${port}`, 'content-type': 'application/json', body: JSON.stringify({ repo }), ...headers,
  })
  return { port, library, open, get: (path, headers) => send(port, path, headers) }
}
const last = (res) => JSON.parse(res.body.trim().split('\n').at(-1))

test('serves the page and data, and nothing outside its folders', async (t) => {
  const { get } = await setup(t)
  assert.equal((await get('/')).status, 200)
  assert.deepEqual(JSON.parse((await get('/data.json')).body), { name: 'demo' })
  assert.match((await get('/vendor/three/build/three.module.js')).type, /javascript/)
  for (const p of ['/../package.json', '/%2e%2e/package.json', '/..%5cpackage.json', '/vendor/three/../../package.json', '/%']) {
    assert.notEqual((await get(p)).status, 200, p)
  }
  assert.equal((await get('/data.json', { host: 'evil.example' })).status, 403)
})

test('opens a repository and then serves it beside the first one', async (t) => {
  const { get, open } = await setup(t)
  assert.equal((await get('/data.json?repo=a/one')).status, 404)
  assert.deepEqual(last(await open('https://github.com/a/one')), { done: 'a/one' })
  assert.equal(JSON.parse((await get('/data.json?repo=A/One')).body).name, 'a/one')
  assert.equal(JSON.parse((await get('/data.json')).body).name, 'demo')
})

test('other websites cannot start downloads', async (t) => {
  let fetches = 0
  const { open, get } = await setup(t, { fetch: async () => { fetches++; return 'x' } })
  for (const headers of [{ origin: 'https://evil.example' }, { origin: 'null' }, { origin: 'http://localhost:1' }, { 'content-type': 'text/plain' }, { host: 'evil.example' }]) {
    assert.equal((await open('a/one', headers)).status, 403, JSON.stringify(headers))
  }
  assert.equal((await get('/open')).status, 404)
  // A link on another site must not open a repository by itself.
  const linked = await get('/?repo=a/one', { 'sec-fetch-site': 'cross-site' })
  assert.deepEqual([linked.status, linked.headers.location], [302, '/'])
  assert.equal((await get('/?repo=a/one', { 'sec-fetch-site': 'none' })).status, 200)
  assert.equal(fetches, 0)
})

test('refuses folders, options and oversized requests', async (t) => {
  const { open } = await setup(t)
  const dir = mkdtempSync(join(tmpdir(), 'git-city-local-'))
  mkdirSync(join(dir, '.git'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const bad of [dir, '.', '../..', '--upload-pack=x', '', 7, null]) assert.equal((await open(bad)).status, 400, String(bad))
  assert.equal((await open('a'.repeat(5000))).status, 400)
  assert.equal((await open('a/one', { body: '{' })).status, 400)
})

test('reports a failed download in plain words', async (t) => {
  const { open } = await setup(t, { fetch: async () => { throw new Error('No such repository.') } })
  assert.deepEqual(last(await open('a/one')), { error: 'No such repository.' })
})

test('leaving the page stops the download', async (t) => {
  let stopped
  const ended = new Promise((resolve) => { stopped = resolve })
  const fetch = (_t, log, { signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => { stopped(); reject(new Error('stopped')) })
    log('Working')
  })
  const { port } = await setup(t, { fetch })
  const req = request({ port, path: '/open', method: 'POST', host: '127.0.0.1', headers: { host: `localhost:${port}`, origin: `http://localhost:${port}`, 'content-type': 'application/json' } }, (res) => {
    res.once('data', () => req.destroy())
    res.on('error', () => {})
  }).on('error', () => {})
  req.end('{"repo":"a/one"}')
  await ended
})

test('lists repositories, and says why it cannot', async (t) => {
  const repos = { saved: async () => [{ name: 'a/one' }], mine: async () => { throw new Error('Sign in first.') } }
  const { get } = await setup(t, { repos })
  assert.deepEqual(JSON.parse((await get('/repos/saved.json')).body), { repos: [{ name: 'a/one' }] })
  assert.deepEqual(JSON.parse((await get('/repos/mine.json')).body), { repos: [], error: 'Sign in first.' })
})

test('accepts GitHub names and rejects options', () => {
  assert.equal(parseTarget('expressjs/express').slug, 'expressjs/express')
  assert.equal(parseTarget('https://github.com/expressjs/express.git').slug, 'expressjs/express')
  for (const bad of ['--upload-pack=x', 'a/b/c', 'nope', '-x/y', '../..', '']) assert.throws(() => parseTarget(bad), undefined, bad)
})

test('other websites cannot get around the guard through other addresses', async (t) => {
  let lists = 0
  const repos = { saved: async () => [], mine: async () => { lists++; return [] } }
  const { get } = await setup(t, { repos })
  for (const from of ['cross-site', 'same-site']) {
    for (const path of ['/index.html?repo=a/one', '/x%2f..%2findex.html?repo=a/one', '//?repo=a/one']) {
      assert.notEqual((await get(path, { 'sec-fetch-site': from })).status, 200, path)
    }
    assert.equal((await get('/repos/mine.json', { 'sec-fetch-site': from })).status, 403)
  }
  assert.equal(lists, 0)
  assert.equal((await get('/', { 'sec-fetch-site': 'cross-site' })).status, 200)
  assert.match((await get('/')).headers['content-security-policy'], /frame-ancestors 'none'/)
})

test('a pasted link in the address finds the opened city', async (t) => {
  const { get, open } = await setup(t)
  await open('a/one')
  for (const repo of ['https://github.com/a/one', 'a/one.git']) {
    assert.equal((await get(`/data.json?repo=${encodeURIComponent(repo)}`)).status, 200, repo)
  }
  assert.equal((await get('/data.json?repo=nonsense')).status, 404)
})

test('sign-in streams the code, and only the page may start it', async (t) => {
  let starts = 0
  let windows = 0
  const account = {
    get: async () => ({ login: 'octocat' }),
    signIn: async ({ progress }) => { starts++; progress({ code: '6C1F-AB12', copied: true }); return 'octocat' },
    signInWithPowerShell: async () => { windows++; return 'octocat' },
  }
  const { port, get } = await setup(t, { account })
  const press = (headers) => send(port, '/sign-in', { method: 'POST', origin: `http://localhost:${port}`, 'content-type': 'application/json', body: '{}', ...headers })
  assert.deepEqual((await press()).body.trim().split('\n').map((l) => JSON.parse(l)), [{ code: '6C1F-AB12', copied: true }, { done: 'octocat' }])
  assert.equal((await press({ origin: 'https://evil.example' })).status, 403)
  const window = (headers) => send(port, '/sign-in/powershell', { method: 'POST', origin: `http://localhost:${port}`, 'content-type': 'application/json', body: '{}', ...headers })
  assert.equal((await window({ origin: 'https://evil.example' })).status, 403)
  assert.equal(windows, 0)
  assert.deepEqual(JSON.parse((await window()).body), { done: 'octocat' })
  assert.equal((await get('/sign-in')).status, 404)
  assert.equal(starts, 1)
  assert.deepEqual(JSON.parse((await get('/account.json')).body), { login: 'octocat' })
  assert.equal((await get('/account.json', { 'sec-fetch-site': 'cross-site' })).status, 403)
})
