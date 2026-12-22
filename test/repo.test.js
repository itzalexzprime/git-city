import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { command } from '../src/command.js'
import { explain, fetchRepo, parseTarget, sweep } from '../src/repo.js'
import { lines, makeRepo } from './helpers.js'

const out = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: 'pipe' }).trim()

function setup(t) {
  const source = makeRepo(t)
  const root = mkdtempSync(join(tmpdir(), 'git-city-cache-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const logs = []
  let clones = 0
  const clone = (_slug, dir) => { clones++; execFileSync('git', ['clone', '-q', '--bare', source.dir, dir], { stdio: 'pipe' }) }
  const fetch = () => fetchRepo({ slug: 'me/demo' }, (l) => logs.push(l), { root, clone })
  return { ...source, root, logs, fetch, clones: () => clones }
}

test('an update follows a renamed default branch and moved tags', async (t) => {
  const s = setup(t)
  s.write('a', lines(1)); s.commit('one'); s.git('tag', 'v1')
  await s.fetch()
  s.git('branch', '-m', 'main', 'trunk')
  s.write('a', lines(2)); s.commit('two'); s.git('tag', '-f', 'v1')
  const dir = await s.fetch()
  assert.equal(out(dir, 'rev-parse', 'HEAD'), out(s.dir, 'rev-parse', 'HEAD'))
  assert.equal(out(dir, 'rev-parse', 'v1'), out(s.dir, 'rev-parse', 'v1'))
  assert.equal(s.clones(), 1)
  assert.ok(!s.logs.some((l) => /could not/i.test(l)), s.logs.join())
})

test('a half-finished clone is replaced', async (t) => {
  const s = setup(t)
  s.write('a', lines(1)); s.commit('one')
  const broken = join(s.root, 'me', 'demo.git')
  mkdirSync(broken, { recursive: true })
  writeFileSync(join(broken, 'HEAD'), 'ref: refs/heads/.invalid\n')
  const dir = await s.fetch()
  assert.equal(out(dir, 'rev-parse', 'HEAD'), out(s.dir, 'rev-parse', 'HEAD'))
})

test('names with a leading dot are valid', () => {
  assert.equal(parseTarget('github/.github').slug, 'github/.github')
  for (const bad of ['.a/b', '-a/b']) assert.throws(() => parseTarget(bad), undefined, bad)
})

test('an empty repository is explained and not kept', async (t) => {
  const s = setup(t)
  await assert.rejects(s.fetch(), /no commits yet/)
  s.write('a', lines(1)); s.commit('one')
  assert.equal(out(await s.fetch(), 'rev-parse', 'HEAD'), out(s.dir, 'rev-parse', 'HEAD'))
})

test('a stopped command ends, and progress is read from git', async () => {
  const seen = []
  const script = "process.stderr.write('Receiving objects:   7% (7/100)\\rReceiving objects:  42% (42/100), 1 MiB\\r'); setInterval(() => {}, 1000)"
  const stop = new AbortController()
  await assert.rejects(command(process.execPath, ['-e', script], {
    signal: stop.signal,
    progress: (p) => { seen.push(p); if (p.percent === 42) stop.abort() },
  }), /stopped/i)
  assert.deepEqual(seen.at(-1), { text: 'Downloading', percent: 42 })
})

test('a dropped connection is explained without the progress output', async () => {
  const text = 'Receiving objects:  10% (1/10)\\rReceiving objects:  20% (2/10)\\rerror: RPC failed; curl 56 Recv failure: Connection was reset\\nfatal: early EOF\\n'
  const failed = await command(process.execPath, ['-e', `process.stderr.write('${text}'); process.exitCode = 1`]).catch((e) => e)
  assert.match(failed.message, /early EOF/)
  assert.doesNotMatch(failed.message, /Receiving/)
  assert.match(explain(failed.message, 'a/b'), /could not be reached/)
})

test('an old lock left by a stopped update does not block the next one', async (t) => {
  const s = setup(t)
  s.write('a', lines(1)); s.commit('one')
  const dir = await s.fetch()
  const lock = join(dir, 'refs', 'heads', 'main.lock')
  mkdirSync(join(dir, 'refs', 'heads'), { recursive: true })
  writeFileSync(lock, '')
  utimesSync(lock, 1, 1)
  s.write('a', lines(2)); s.commit('two')
  await s.fetch()
  assert.equal(out(dir, 'rev-parse', 'HEAD'), out(s.dir, 'rev-parse', 'HEAD'))
})

test('old unfinished downloads are swept, new ones and real copies stay', (t) => {
  const s = setup(t)
  const make = (name, old) => {
    const dir = join(s.root, 'me', name)
    mkdirSync(join(dir, 'objects', 'pack'), { recursive: true })
    if (old) for (const d of [join(dir, 'objects', 'pack'), dir]) utimesSync(d, 1, 1)
    return dir
  }
  const [old, fresh, real] = [make('a.git-Ab12Cd', true), make('b.git-Ab12Cd', false), make('c.git', true)]
  sweep(s.root)
  assert.deepEqual([old, fresh, real].map((d) => existsSync(d)), [false, true, true])
})

test('git never opens a password window', async (t) => {
  const before = { ...process.env }
  t.after(() => { for (const key of ['GIT_ASKPASS', 'SSH_ASKPASS']) if (before[key] === undefined) delete process.env[key]; else process.env[key] = before[key] })
  Object.assign(process.env, { GIT_ASKPASS: 'echo', SSH_ASKPASS: 'echo' })
  const asked = command('git', ['-c', 'credential.helper=', 'credential', 'fill'], { input: 'protocol=https\nhost=example.invalid\n\n' })
  await assert.rejects(asked, /could not read Username/)
})
