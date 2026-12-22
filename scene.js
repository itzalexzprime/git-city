import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { SLAB, createBuildings, heightFor } from './buildings.js'
import { createFire } from './fire.js'
import { VIEW, framingSteps } from './framing.js'
import { createGreenery, flatLit } from './greenery.js'
import { layoutCity } from './layout.js'

const PIXEL = 2
const FLAMES = 2.5 // room to leave above a roof
const FOG = '#c9ccc8'
const PAVING = ['#b3b6b0', '#c0c2bb', '#cbccc5', '#d3d4cd'].map((c) => new THREE.Color(c))

function createBlocks(blocks) {
  const mesh = new THREE.InstancedMesh(flatLit(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)), new THREE.MeshLambertMaterial(), blocks.length)
  mesh.receiveShadow = true
  mesh.frustumCulled = false
  const size = new Float32Array(blocks.length)
  const matrix = new THREE.Matrix4()
  blocks.forEach((b, i) => mesh.setColorAt(i, PAVING[Math.min(b.depth, PAVING.length - 1)]))
  const update = (k, dt) => {
    const grow = 1 - Math.exp(-dt * 6)
    blocks.forEach((b, i) => {
      size[i] += ((b.born <= k ? 1 : 0) - size[i]) * grow
      const s = Math.max(1e-4, size[i])
      mesh.setMatrixAt(i, matrix.makeScale(b.w * s, SLAB, b.d * s).setPosition(b.x, (b.depth - 1) * SLAB - (1 - s) * SLAB, b.z))
    })
    mesh.instanceMatrix.needsUpdate = true
  }
  return { mesh, update }
}

function bornByFolder(files) {
  const born = new Map()
  for (const file of files) {
    const path = file.names.at(-1)[1]
    const first = file.events.find(([, lines]) => lines >= 0)[0]
    for (let end = path.lastIndexOf('/'); ; end = path.lastIndexOf('/', end - 1)) {
      const dir = end > 0 ? path.slice(0, end) : ''
      born.set(dir, Math.min(born.get(dir) ?? Infinity, first))
      if (end <= 0) break
    }
  }
  return born
}

// The ground itself is the sky color; only the shadows on it are drawn.
function createShade(radius) {
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(radius * 12, radius * 12).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.16 }))
  shade.position.y = -SLAB
  shade.receiveShadow = true
  return shade
}

// Every block and every height a building ever had, with the commit where it appears.
function cityParts(files, blocks, lots) {
  const ground = blocks.map((b) => ({ k: b.born, x: b.x, y: 0, z: b.z, w: b.w, d: b.d, h: 0 }))
  const heights = files.flatMap((file, i) => file.events.filter(([, lines]) => lines >= 0)
    .map(([k, lines]) => ({ k, x: lots[i].x, y: lots[i].y, z: lots[i].z, w: 1, d: 1, h: heightFor(lines) + FLAMES })))
  return [...ground, ...heights]
}

// Frames the built part of the city until the visitor pans or zooms.
function createFollow(camera, controls, steps, radius, view) {
  const move = new THREE.Vector3()
  let on = true
  const stop = () => { on = false }
  const canvas = controls.domElement
  let fingers = 0
  canvas.addEventListener('wheel', stop, { passive: true })
  canvas.addEventListener('pointerdown', (e) => {
    fingers += e.pointerType === 'touch' ? 1 : 0
    if (e.button || e.ctrlKey || e.metaKey || e.shiftKey || fingers > 1) stop()
  })
  for (const type of ['pointerup', 'pointercancel']) {
    addEventListener(type, (e) => { if (e.pointerType === 'touch') fingers = Math.max(0, fingers - 1) })
  }
  function update(k, dt) {
    if (!on) return
    const step = steps.findLast((s) => s.k <= k) ?? steps[0]
    const ease = 1 - Math.exp(-dt * 1.8)
    const zoom = Math.min(controls.maxZoom, radius / Math.max(step.r, 9), (camera.top * view.open) / step.tall)
    camera.zoom += (zoom - camera.zoom) * ease
    camera.updateProjectionMatrix()
    move.set(step.x, step.y, step.z).sub(controls.target).multiplyScalar(ease)
    controls.target.add(move)
    camera.position.add(move)
  }
  const resume = () => { on = true }
  return { update, resume }
}

function createMarker() {
  const marker = new THREE.Mesh(new THREE.ConeGeometry(0.8, 1.3, 4).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: '#2b3036' }))
  marker.visible = false
  return marker
}

export async function createScene(canvas, files, calm) {
  const paths = files.map((f) => f.names.at(-1)[1])
  const plan = layoutCity(paths)
  const born = bornByFolder(files)
  const blocks = plan.blocks.map((b) => ({ ...b, born: born.get(b.path) ?? 0 }))
  const lots = plan.lots.map((lot, i) => ({ ...lot, y: (paths[i].split('/').length - 1) * SLAB }))
  const radius = Math.max(12, Math.hypot(plan.w, plan.d) / 2)

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false })
  // Draw small and let CSS scale it up with hard edges: that is the whole pixel-art effect.
  renderer.setPixelRatio(devicePixelRatio / Math.round(PIXEL * devicePixelRatio))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.BasicShadowMap

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(FOG)
  scene.add(new THREE.HemisphereLight('#f4f5f2', '#a7a79f', 2.1))
  const sun = new THREE.DirectionalLight('#fff4e2', 1.7)
  sun.position.set(-0.9, 1.5, 0.55).multiplyScalar(radius * 1.5)
  sun.castShadow = true
  sun.shadow.mapSize.set(4096, 4096)
  sun.shadow.normalBias = 0.12
  Object.assign(sun.shadow.camera, { left: -radius, right: radius, top: radius, bottom: -radius, near: 1, far: radius * 5 })
  scene.add(sun)

  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, radius * 8)
  camera.position.set(...VIEW).normalize().multiplyScalar(radius * 4)
  const controls = new OrbitControls(camera, canvas)
  controls.enableDamping = !calm
  controls.minPolarAngle = 0.45
  controls.maxPolarAngle = 1.3
  controls.minZoom = 0.3
  controls.maxZoom = Math.max(4, radius / 5)
  controls.zoomToCursor = true

  const lampSpots = blocks.filter((b) => b.depth === 1 && b.w > 6 && b.d > 6).flatMap((b) => [[-1, 1], [1, 1], [1, -1]].map(([sx, sz]) => (
    { x: b.x + sx * (b.w / 2 - 0.4), y: SLAB, z: b.z + sz * (b.d / 2 - 0.4), born: b.born })))
  const ground = createBlocks(blocks)
  const buildings = createBuildings(lots, radius)
  const fire = createFire(lots)
  const greenery = await createGreenery(lots, lampSpots)
  const marker = createMarker()
  const view = { open: 1 } // share of the window that the timeline leaves free
  const follow = createFollow(camera, controls, framingSteps(cityParts(files, blocks, lots)), radius, view)
  scene.add(createShade(radius), ground.mesh, buildings.mesh, fire.mesh, greenery.group, marker)

  function resize(footer) {
    const w = innerWidth
    const h = innerHeight
    renderer.setSize(w, h, false)
    view.open = (h - footer) / h
    const half = Math.max(radius * 0.72, (radius * 1.04 * h) / w)
    camera.top = half
    camera.bottom = -half
    camera.left = (-half * w) / h
    camera.right = (half * w) / h
    // Shift the picture up so the city sits in the space above the timeline.
    camera.setViewOffset(w, h, 0, footer / 2, w, h)
  }

  const raycaster = new THREE.Raycaster()
  const pointer = new THREE.Vector2()
  function pick(x, y) {
    raycaster.setFromCamera(pointer.set((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), camera)
    return raycaster.intersectObject(buildings.mesh)[0]?.instanceId ?? -1
  }

  const spot = new THREE.Vector3()
  function project(x, y, z) {
    spot.set(x, y, z).project(camera)
    return { x: ((spot.x + 1) / 2) * innerWidth, y: ((1 - spot.y) / 2) * innerHeight }
  }

  const start = performance.now()
  const wave = (i) => calm || performance.now() - start > 200 + (Math.hypot(lots[i].x, lots[i].z) / radius) * 1400

  function frame(states, k, dt, time, selected) {
    const step = calm ? 1e3 : dt
    ground.update(k, step)
    buildings.update(states, step, wave)
    greenery.update(states, k, step, wave)
    fire.update(buildings, calm ? 0.4 : time)
    marker.visible = selected >= 0 && states[selected].alive
    if (marker.visible) {
      const bob = calm ? 0 : Math.round(Math.sin(time * 4) * 2) * 0.1
      marker.position.set(lots[selected].x, lots[selected].y + buildings.height[selected] + 1.4 + bob, lots[selected].z)
    }
    controls.update()
    follow.update(k, step)
    renderer.render(scene, camera)
  }

  return { blocks, follow: follow.resume, frame, pick, project, resize }
}
