import * as THREE from 'three'
import { noise } from './util.js'

const MAX = 4000
const PER_BUILDING = 22
const COLORS = ['#f7cf74', '#f0a04b', '#e2703a', '#a8472d', '#77736c'].map((c) => new THREE.Color(c))
const STOPS = [0.16, 0.38, 0.68, 0.86, 1]

export function createFire(lots) {
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), MAX)
  mesh.frustumCulled = false
  mesh.count = 0
  const matrix = new THREE.Matrix4()

  function update(buildings, time) {
    const beat = Math.floor(time * 12) / 12
    let n = 0
    for (let i = 0; i < lots.length && n + PER_BUILDING <= MAX; i++) {
      const heat = buildings.heat[i]
      if (heat < 0.02 || buildings.height[i] < 0.1) continue
      const w = buildings.width[i]
      for (let j = 0; j < PER_BUILDING; j++) {
        const life = (beat * (0.7 + noise(i, j) * 0.5) + noise(j, i)) % 1
        const size = (0.5 - life * 0.32) * (0.45 + heat * 0.55)
        const spread = w * (1 - life * 0.55)
        const x = lots[i].x + (noise(i, j + 50) - 0.5) * spread
        const z = lots[i].z + (noise(i, j + 90) - 0.5) * spread
        const y = lots[i].y + buildings.height[i] + life * (0.9 + heat * 1.9)
        mesh.setMatrixAt(n, matrix.makeScale(size, size, size).setPosition(x, y, z))
        mesh.setColorAt(n, COLORS[STOPS.findIndex((s) => life <= s)])
        n++
      }
    }
    mesh.count = n
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }

  return { mesh, update }
}
