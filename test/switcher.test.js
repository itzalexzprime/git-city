import assert from 'node:assert/strict'
import { test } from 'node:test'
import { groupRepos } from '../public/switcher.js'

const saved = [{ name: 'app', home: true }, { name: 'Expressjs/express', size: 9 }, { name: 'me/tool-old' }]
const mine = [{ name: 'me/tool-old', about: 'Old', private: true, size: 5 }, { name: 'me/tool-kit' }, { name: 'me/tool' }]
const names = (typed) => groupRepos(saved, mine, typed).map((g) => [g.title, g.repos.map((r) => r.name)])

test('everything is listed once, with details from GitHub', () => {
  assert.deepEqual(names(''), [
    ['On this computer', ['app', 'Expressjs/express', 'me/tool-old']],
    ['Your GitHub repositories', ['me/tool-kit', 'me/tool']],
  ])
  assert.deepEqual(groupRepos(saved, mine, 'tool-old')[0].repos[0], { name: 'me/tool-old', about: 'Old', private: true, size: 5 })
})

test('an unknown name can be downloaded, a known one is not offered twice', () => {
  assert.deepEqual(names('facebook/react'), [['From GitHub', ['facebook/react']]])
  assert.deepEqual(names('https://github.com/expressjs/express'), [['On this computer', ['Expressjs/express']]])
  assert.deepEqual(names('nothing here'), [])
})

test('Enter opens exactly the name that was typed', () => {
  const first = (typed) => names(typed)[0][1][0]
  assert.equal(first('me/tool'), 'me/tool') // not me/tool-old, which is on this computer
  assert.equal(first('expressjs/expres'), 'expressjs/expres')
  assert.equal(first('tool'), 'me/tool-old')
})

test('the website offers no downloads', () => {
  assert.deepEqual(groupRepos([{ name: 'a/one' }], [], 'b/two', false), [])
  assert.equal(groupRepos([{ name: 'a/one' }], [], '', false)[0].title, 'Ready to visit')
})

test('the page and the website offer the same functions', async () => {
  const [local, website] = await Promise.all([import('../public/open.js'), import('../site/open.js').catch((e) => e)])
  assert.deepEqual(Object.keys(website).sort(), Object.keys(local).sort())
})
