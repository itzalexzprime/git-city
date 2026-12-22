import assert from 'node:assert/strict'
import { test } from 'node:test'
import { parseSlug } from '../public/slug.js'

test('reads names and pasted GitHub links', () => {
  for (const [text, slug] of [
    ['facebook/react', 'facebook/react'],
    ['  facebook/react/ ', 'facebook/react'],
    ['https://github.com/facebook/react.git', 'facebook/react'],
    ['github.com/facebook/react', 'facebook/react'],
    ['https://www.github.com/facebook/react/tree/main/packages?tab=readme#top', 'facebook/react'],
    ['git@github.com:facebook/react.git', 'facebook/react'],
    ['github/.github', 'github/.github'],
  ]) assert.equal(parseSlug(text), slug, text)
})

test('refuses everything else', () => {
  for (const text of ['', 'react', 'a/b/c', '../..', 'a/..', '-x/y', '--upload-pack=x', 'C:\\code\\app', '/etc/passwd', 'https://evil.example/a/b', 'a/b c', 'a/.git', null, undefined, 7]) {
    assert.equal(parseSlug(text), null, String(text))
  }
})
