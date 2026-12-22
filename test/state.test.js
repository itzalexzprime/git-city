import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FIRE_COMMITS, stateAt } from '../public/state.js'

const file = {
  names: [[2, 'a.js'], [6, 'b.js']],
  events: [[2, 10, 0], [4, 12, 1], [6, 12, 0], [30, -1, 0]],
}

test('state before, during and after a file lives', () => {
  assert.equal(stateAt(file, 1).born, false)
  assert.deepEqual([stateAt(file, 2).lines, stateAt(file, 2).path], [10, 'a.js'])
  assert.equal(stateAt(file, 29).path, 'b.js')
  assert.equal(stateAt(file, 30).alive, false)
  assert.equal(stateAt(file, 30).born, true)
})

test('fire starts at the fix, fades, and goes out', () => {
  assert.equal(stateAt(file, 3).heat, 0)
  assert.equal(stateAt(file, 4).heat, 1)
  assert.ok(stateAt(file, 8).heat > 0 && stateAt(file, 8).heat < 1)
  assert.equal(stateAt(file, 4 + FIRE_COMMITS).heat, 0)
})

test('counts changes and fixes up to the commit', () => {
  assert.deepEqual([stateAt(file, 5).changes, stateAt(file, 5).fixes], [2, 1])
})
