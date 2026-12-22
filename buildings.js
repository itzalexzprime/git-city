import * as THREE from 'three'
import { clamp, noise } from './util.js'

const QUIET = new THREE.Color('#d2d1c9')
const BUSY = new THREE.Color('#525c65')
const CHAR = new THREE.Color('#6b4a3e')
const HIDDEN = 1e-4
export const SLAB = 0.14

export const heightFor = (lines) => 0.5 + Math.sqrt(lines) * 0.3

// Walls get darker with every doubling of changes, in six flat steps like a pixel-art palette.
const busyness = (changes) => Math.round(clamp(Math.log2(Math.max(1, changes)) / 6, 0, 1) * 5) / 5

const VERTEX = `
  vec3 citySize = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  vCity = position * citySize;
  vSize = citySize;
  vFace = normal;
  vLit = aLit;
  vSeed = float(gl_InstanceID);`

const FRAGMENT = `
  float cityGlow = 0.0;
  if (vFace.y > 0.5) {
    vec2 edge = vSize.xz * 0.5 - abs(vCity.xz);
    diffuseColor.rgb *= min(edge.x, edge.y) < 0.14 ? 1.08 : 0.9;
  } else {
    bool sideways = abs(vFace.x) > 0.5;
    float across = sideways ? vCity.z / vSize.z : vCity.x / vSize.x;
    vec2 cell = vec2((across + 0.5) * 3.0, vCity.y / 0.62);
    vec2 id = floor(cell);
    vec2 f = fract(cell);
    float glass = step(0.25, f.x) * step(f.x, 0.75) * step(0.3, f.y) * step(f.y, 0.78) * step((id.y + 1.0) * 0.62, vSize.y);
    float detail = 1.0 - smoothstep(0.35, 0.7, max(fwidth(cell.x), fwidth(cell.y)));
    float pick = fract(sin(dot(vec3(id, vSeed + (sideways ? 0.5 : 0.0)), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    float on = step(pick, vLit * 0.8);
    float cover = mix(0.22, glass, detail);
    diffuseColor.rgb *= 1.0 - cover * 0.3;
    cityGlow = cover * mix(vLit * 0.8, on, detail);
  }`

function cityMaterial() {
  const material = new THREE.MeshLambertMaterial()
  material.onBeforeCompile = (shader) => {
    const varyings = 'varying vec3 vCity; varying vec3 vSize; varying vec3 vFace; varying float vLit; varying float vSeed;\n'
    shader.vertexShader = `attribute float aLit;\n${varyings}${shader.vertexShader}`
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERTEX}`)
    shader.fragmentShader = (varyings + shader.fragmentShader)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${FRAGMENT}`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(0.78, 0.66, 0.42) * cityGlow;')
  }
  return material
}

export function createBuildings(lots, radius) {
  const count = lots.length
  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
  const litAttribute = new THREE.InstancedBufferAttribute(new Float32Array(count), 1)
  box.setAttribute('aLit', litAttribute)
  const mesh = new THREE.InstancedMesh(box, cityMaterial(), count)
  mesh.castShadow = true
  mesh.receiveShadow = true
  mesh.frustumCulled = false
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), radius * 2)

  const height = new Float32Array(count)
  const tone = new Float32Array(count)
  const heat = new Float32Array(count)
  const matrix = new THREE.Matrix4()
  const color = new THREE.Color()
  const width = lots.map((_, i) => 1.5 + Math.round(noise(i) * 2) * 0.15)

  function update(states, dt, ready) {
    const grow = 1 - Math.exp(-dt * 7)
    for (let i = 0; i < count; i++) {
      const s = states[i]
      const target = s.alive && ready(i) ? heightFor(s.lines) : 0
      const gap = target - height[i]
      height[i] = Math.abs(gap) < 0.004 ? target : height[i] + gap * grow
      tone[i] += (busyness(s.changes) - tone[i]) * grow
      // A flame cools over at least a second or so, or quick playback would hide it.
      heat[i] = target ? Math.max(s.heat, heat[i] - dt / 1.6) : 0
      litAttribute.array[i] += (s.lit - litAttribute.array[i]) * grow
      const shown = height[i] > 0.02
      const w = shown ? width[i] : HIDDEN
      matrix.makeScale(w, shown ? height[i] : HIDDEN, w).setPosition(lots[i].x, lots[i].y, lots[i].z)
      mesh.setMatrixAt(i, matrix)
      mesh.setColorAt(i, color.copy(QUIET).lerp(BUSY, tone[i]).lerp(CHAR, heat[i] * 0.45))
    }
    mesh.instanceMatrix.needsUpdate = true
    mesh.instanceColor.needsUpdate = true
    litAttribute.needsUpdate = true
  }

  return { mesh, height, heat, width, update }
}
