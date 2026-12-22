import assert from 'node:assert/strict'
import { test } from 'node:test'
import { headLineCounts, isFix, readHistory } from '../src/history.js'
import { stateAt } from '../public/state.js'
import { lines, makeRepo } from './helpers.js'

const alive = (history, k) => Object.fromEntries(history.files
  .map((f) => [f, stateAt(f, k)]).filter(([, s]) => s.alive).map(([, s]) => [s.path, s.lines]))

test('replays edits, renames, deletes, merges, binaries and odd names to match HEAD', async (t) => {
  const { dir, git, write, commit } = makeRepo(t)
  write('src/a.js', lines(20))
  write('папка/файл с пробелом.txt', 'раз\nдва')
  write('logo.bin', Buffer.from([0, 1, 2, 0, 255]))
  commit('start')
  write('src/a.js', lines(25))
  commit('fix: crash on start')
  git('mv', 'src/a.js', 'src/b.js')
  commit('rename')
  git('checkout', '-q', '-b', 'side')
  write('src/side.js', lines(7))
  commit('side work')
  git('checkout', '-q', 'main')
  write('src/main.js', lines(3))
  commit('main work')
  git('merge', '-q', '--no-ff', 'side', '-m', 'Merge pull request #1 from x/side', '-m', 'Fix the side door')
  git('rm', '-q', 'src/main.js')
  commit('remove main')

  const history = await readHistory(dir)
  const last = history.commits.length - 1
  assert.deepEqual(alive(history, last), Object.fromEntries(await headLineCounts(dir)))
  assert.deepEqual(alive(history, last), { 'src/b.js': 25, 'папка/файл с пробелом.txt': 2, 'src/side.js': 7 })
  assert.equal(history.files.filter((f) => stateAt(f, last).path === 'src/b.js').length, 1)
  assert.equal(alive(history, 0)['src/a.js'], 20)
  const merge = history.commits.find((c) => c.subject === 'Fix the side door')
  assert.equal(merge.fix, true)
})

test('a file that comes back keeps its building', async (t) => {
  const { dir, git, write, commit } = makeRepo(t)
  write('a.js', lines(5)); commit('one')
  git('rm', '-q', 'a.js'); commit('two')
  write('a.js', lines(9)); commit('three')
  const { files } = await readHistory(dir)
  assert.equal(files.length, 1)
  assert.deepEqual([0, 1, 2].map((k) => stateAt(files[0], k).alive), [true, false, true])
  assert.equal(stateAt(files[0], 2).lines, 9)
})

test('lockfiles are left out', async (t) => {
  const { dir, write, commit } = makeRepo(t)
  write('package-lock.json', lines(900)); write('a.js', lines(1)); commit('one')
  const { files } = await readHistory(dir)
  assert.deepEqual(files.map((f) => stateAt(f, 0).path), ['a.js'])
})

test('empty repository gives a clear error', async (t) => {
  const { dir } = makeRepo(t)
  await assert.rejects(readHistory(dir), /no commits/i)
})

test('fix detection matches whole words only', () => {
  for (const s of ['Fix login', 'bugfix: x', 'fixes #3', 'Исправил вход', 'баг в меню', 'hotfix']) assert.ok(isFix(s), s)
  for (const s of ['add prefix', 'debug output', 'fixture data', 'suffix', 'багаж', 'new page']) assert.ok(!isFix(s), s)
})
