import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { createLibrary } from '../src/library.js'
import { shareOne } from '../src/repos.js'
import { listSaved } from '../src/repos.js'

const home = { name: 'demo', commits: [], files: [] }
const read = async (dir) => ({ commits: [dir], files: [] })
const tick = () => new Promise((resolve) => setImmediate(resolve))

test('two repositories are kept apart, whatever the letter case', async () => {
  const library = createLibrary(home, { fetch: async (t) => t.slug, read })
  assert.equal(library.get('a/one'), undefined)
  await library.open('A/One')
  await library.open('b/two')
  assert.deepEqual(JSON.parse(library.get('a/one')), { name: 'A/One', commits: ['A/One'], files: [] })
  assert.equal(JSON.parse(library.get('b/two')).name, 'b/two')
  assert.equal(JSON.parse(library.get()).name, 'demo')
})

test('opening the same repository twice at once downloads it once', async () => {
  let fetches = 0
  let finish
  const fetch = (t, log) => { fetches++; log('Working'); return new Promise((r) => { finish = () => r(t.slug) }) }
  const library = createLibrary(home, { fetch, read })
  const seen = []
  const first = library.open('a/one', { progress: () => {} })
  const second = library.open('A/one', { progress: (p) => seen.push(p.text) })
  await tick()
  finish()
  await Promise.all([first, second])
  assert.equal(fetches, 1)
  assert.equal(seen[0], 'Working')
})

test('a download stops only when nobody waits for it, and can start again', async () => {
  const signals = []
  const fetch = (t, _log, { signal }) => new Promise((resolve, reject) => {
    signals.push(signal)
    signal.addEventListener('abort', () => reject(new Error('stopped')))
    if (signals.length === 2) resolve(t.slug)
  })
  const library = createLibrary(home, { fetch, read })
  const [a, b] = [new AbortController(), new AbortController()]
  const waits = [library.open('a/one', { signal: a.signal }), library.open('a/one', { signal: b.signal })]
  const results = Promise.allSettled(waits)
  await tick()
  a.abort()
  assert.equal(signals[0].aborted, false)
  b.abort()
  assert.equal(signals[0].aborted, true)
  await library.open('a/one') // must not join the stopped download
  assert.ok(library.get('a/one'))
  assert.deepEqual((await results).map((r) => r.status), ['rejected', 'rejected'])
})

test('a failed update keeps the city that was already open', async () => {
  let fail = false
  const fetch = async (t) => { if (fail) throw new Error('offline'); return t.slug }
  const library = createLibrary(home, { fetch, read })
  await library.open('a/one')
  fail = true
  await assert.rejects(library.open('a/one'), /offline/)
  assert.ok(library.get('a/one'))
})

test('old cities are dropped, the first one stays', async () => {
  const library = createLibrary(home, { fetch: async (t) => t.slug, read, keep: 2 })
  for (const slug of ['a/1', 'a/2', 'a/3']) await library.open(slug)
  assert.deepEqual(['a/1', 'a/2', 'a/3', undefined].map((s) => Boolean(library.get(s))), [false, true, true, true])
})

test('saved repositories keep their real names, unfinished folders are skipped', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'git-city-saved-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const save = (path, url) => {
    mkdirSync(join(root, path), { recursive: true })
    writeFileSync(join(root, path, 'HEAD'), 'ref: refs/heads/main\n')
    writeFileSync(join(root, path, 'config'), `[remote "origin"]\n\turl = ${url}\n`)
  }
  save('facebook/react.git', 'https://github.com/Facebook/React.git')
  save('me/dots.js.git', 'git@github.com:Me/dots.js.git')
  save('old/moved.git', 'https://github.com/new/moved.git') // listed as the name that finds this copy
  save('me/half.git-Ab12Cd', 'https://github.com/me/half.git')
  mkdirSync(join(root, 'empty'))
  mkdirSync(join(root, 'me', 'nothing.git'))
  assert.deepEqual((await listSaved(root)).map((r) => r.name).sort(), ['Facebook/React', 'Me/dots.js', 'old/moved'])
  assert.deepEqual(await listSaved(join(root, 'missing')), [])
})

test('questions are shared, but never across a change of account', async () => {
  const answers = []
  const shared = shareOne(() => new Promise((resolve) => { answers.push(resolve) }))
  const [a, b] = [shared.ask(), shared.ask()]
  shared.forget()
  const c = shared.ask()
  answers[0]('old')
  await a
  assert.equal(shared.ask(), c) // the old answer must not clear the new question
  answers[1]('new')
  assert.deepEqual([await a, await b, await c, answers.length], ['old', 'old', 'new', 2])
})
