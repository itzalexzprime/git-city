import assert from 'node:assert/strict'
import { test } from 'node:test'
import { headLineCounts, readHistory } from '../src/history.js'
import { stateAt } from '../public/state.js'
import { lines, makeRepo } from './helpers.js'

test('a file is hidden only while it is binary', async (t) => {
  const { dir, git, write, commit } = makeRepo(t)
  const binary = Buffer.from([1, 0, 2, 0])
  write('a.txt', lines(5)); write('pic.bin', binary); commit('text')
  write('a.txt', binary); commit('binary')
  write('a.txt', lines(9)); commit('text again')
  write('a.txt', lines(11)); git('rm', '-q', 'pic.bin'); commit('more')
  const { files } = await readHistory(dir)
  assert.equal(files.length, 1)
  assert.deepEqual([0, 1, 2, 3].map((k) => stateAt(files[0], k).alive), [true, false, true, true])
  assert.equal(stateAt(files[0], 1).born, false)
  assert.deepEqual([2, 3].map((k) => stateAt(files[0], k).lines), [9, 11])
  assert.deepEqual(Object.fromEntries(await headLineCounts(dir)), { 'a.txt': 11 })
})
