import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { noise } from './util.js'

// Models by Polyfork (https://polyfork.dev), CC BY 4.0, recolored to fit the city.
const MODELS = {
  street: { file: 'street-tree-0d33f3', scale: 0.42 },
  pine: { file: 'pine-tree-3ea075', scale: 1 },
  lamp: { file: 'campus-lamp-post-579291', scale: 0.42 },
}

// Curbs are thinner than a pixel. Lighting their sides like their tops keeps them from turning into dots.
export function flatLit(geometry) {
  const normal = geometry.getAttribute('normal')
  for (let i = 0; i < normal.count; i++) normal.setXYZ(i, 0, 1, 0)
  return geometry
}

async function loadGeometry({ file, scale }) {
  const { scene } = await new GLTFLoader().loadAsync(`models/${file}.glb`)
  scene.updateMatrixWorld(true)
  let mesh
  scene.traverse((o) => { mesh ??= o.isMesh ? o : undefined })
  const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld).scale(scale, scale, scale)
  const source = geometry.getAttribute('color')
  const muted = new Float32Array(source.count * 3)
  const color = new THREE.Color()
  const hsl = {}
  for (let i = 0; i < source.count; i++) {
    color.setRGB(source.getX(i), source.getY(i), source.getZ(i)).getHSL(hsl)
    color.setHSL(hsl.h, hsl.s * 0.36, 0.16 + hsl.l * 0.78).toArray(muted, i * 3)
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(muted, 3))
  return geometry
}

function instanced(geometry, spots) {
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true }), spots.length)
  mesh.castShadow = true
  mesh.receiveShadow = true
  mesh.frustumCulled = false
  return mesh
}

export async function createGreenery(lots, lampSpots) {
  const [street, pine, lamp] = await Promise.all(Object.values(MODELS).map(loadGeometry))
  const group = new THREE.Group()
  const kinds = [
    { geometry: pine, ids: lots.map((_, i) => i).filter((i) => noise(i, 7) < 0.6) },
    { geometry: street, ids: lots.map((_, i) => i).filter((i) => noise(i, 7) >= 0.6) },
  ].map(({ geometry, ids }) => ({ ids, mesh: instanced(geometry, ids) }))
  const lawn = new THREE.InstancedMesh(flatLit(new THREE.BoxGeometry(1.8, 0.06, 1.8)),
    new THREE.MeshLambertMaterial({ color: '#a3ad98' }), lots.length)
  lawn.receiveShadow = true
  lawn.frustumCulled = false
  const lamps = instanced(lamp, lampSpots)
  group.add(lawn, lamps, ...kinds.map((k) => k.mesh))

  const size = new Float32Array(lots.length)
  const lampSize = new Float32Array(lampSpots.length)
  const matrix = new THREE.Matrix4()
  const turn = new THREE.Matrix4()

  function update(states, k, dt, ready) {
    const grow = 1 - Math.exp(-dt * 4)
    lots.forEach((lot, i) => {
      const target = states[i].born && !states[i].alive && ready(i) ? 1 : 0
      size[i] += (target - size[i]) * grow
      const s = Math.max(1e-4, size[i])
      lawn.setMatrixAt(i, matrix.makeScale(s, s, s).setPosition(lot.x, lot.y + 0.02, lot.z))
    })
    for (const { ids, mesh } of kinds) {
      ids.forEach((id, n) => {
        const s = Math.max(1e-4, size[id] * (0.75 + noise(id, 3) * 0.4))
        turn.makeRotationY(Math.floor(noise(id, 4) * 4) * (Math.PI / 2))
        const x = lots[id].x + (noise(id, 5) - 0.5) * 0.5
        const z = lots[id].z + (noise(id, 6) - 0.5) * 0.5
        mesh.setMatrixAt(n, matrix.makeScale(s, s, s).multiply(turn).setPosition(x, lots[id].y + 0.03, z))
      })
      mesh.instanceMatrix.needsUpdate = true
    }
    lampSpots.forEach((spot, i) => {
      lampSize[i] += ((spot.born <= k ? 1 : 0) - lampSize[i]) * grow
      const s = Math.max(1e-4, lampSize[i])
      lamps.setMatrixAt(i, matrix.makeScale(s, s, s).setPosition(spot.x, spot.y, spot.z))
    })
    lawn.instanceMatrix.needsUpdate = true
    lamps.instanceMatrix.needsUpdate = true
  }

  return { group, update }
}
