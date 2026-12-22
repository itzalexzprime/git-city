import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as THREE from 'three'
import { VIEW, framingSteps } from '../public/framing.js'

test('every corner of a small, tall city fits in the framed height', () => {
  const parts = [
    { k: 0, x: 0, y: 0, z: 0, w: 12, d: 10, h: 0 },
    { k: 0, x: -5, y: 0.14, z: -4, w: 2, d: 2, h: 14 },
    { k: 3, x: 4, y: 0.14, z: 3, w: 2, d: 2, h: 30 },
  ]
  const steps = framingSteps(parts)
  assert.deepEqual(steps.map((s) => s.k), [0, 3])
  for (const step of steps) {
    const camera = new THREE.OrthographicCamera(-50, 50, step.tall, -step.tall, 1, 500)
    camera.position.set(step.x, step.y, step.z).addScaledVector(new THREE.Vector3(...VIEW).normalize(), 200)
    camera.lookAt(step.x, step.y, step.z)
    camera.updateMatrixWorld()
    const ys = parts.filter((p) => p.k <= step.k).flatMap((p) => [-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [0, p.h].map((h) => (
      new THREE.Vector3(p.x + (a * p.w) / 2, p.y + h, p.z + (b * p.d) / 2).project(camera).y)))))
    assert.ok(Math.max(...ys) < 1 && Math.min(...ys) > -1, ys.join())
    assert.ok(Math.abs(Math.max(...ys) + Math.min(...ys)) < 1e-6, 'centered')
  }
})
