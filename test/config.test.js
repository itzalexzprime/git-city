import assert from 'node:assert/strict'
import { test } from 'node:test'
import { headLineCounts, readHistory } from '../src/history.js'
import { stateAt } from '../public/state.js'
import { lines, makeRepo } from './helpers.js'

test('personal git settings do not change the result', async (t) => {
  const { dir, git, write, commit } = makeRepo(t)
  write('a.js', lines(20)); commit('один')
  git('mv', 'a.js', 'b.js'); commit('two')
  git('config', 'log.showRoot', 'false')
  git('config', 'log.showSignature', 'true')
  git('config', 'i18n.logOutputEncoding', 'UTF-16')
  git('config', 'diff.orderFile', 'missing-file')
  const { files, commits } = await readHistory(dir)
  assert.equal(commits[0].subject, 'один')
  assert.equal(files.length, 1)
  assert.equal(stateAt(files[0], 1).lines, 20)
})
