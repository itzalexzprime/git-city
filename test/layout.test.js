import assert from 'node:assert/strict'
import { test } from 'node:test'
import { layoutCity } from '../public/layout.js'

const paths = ['readme', 'src/a', 'src/b', 'src/deep/c', 'src/deep/d', 'test/a', 'test/a',
  ...Array.from({ length: 80 }, (_, i) => `lib/m${i % 7}/f${i}`)]

test('every file gets its own lot inside its block', () => {
  const { lots, blocks } = layoutCity(paths)
  assert.equal(lots.length, paths.length)
  assert.equal(new Set(lots.map((l) => `${l.x},${l.z}`)).size, paths.length)
  lots.forEach((lot, i) => {
    const dir = paths[i].split('/').slice(0, -1).join('/')
    const b = blocks.find((x) => x.path === dir)
    assert.ok(Math.abs(lot.x - b.x) < b.w / 2 && Math.abs(lot.z - b.z) < b.d / 2, paths[i])
  })
})

test('sibling blocks never overlap', () => {
  const { blocks } = layoutCity(paths)
  const parent = (p) => p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : ''
  for (const a of blocks) for (const b of blocks) {
    if (a.path >= b.path || !a.path || !b.path || parent(a.path) !== parent(b.path)) continue
    assert.ok(Math.abs(a.x - b.x) >= (a.w + b.w) / 2 || Math.abs(a.z - b.z) >= (a.d + b.d) / 2, `${a.path} ${b.path}`)
  }
})

test('layout is deterministic', () => assert.deepEqual(layoutCity(paths), layoutCity(paths)))
