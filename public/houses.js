import { clamp, noise } from './util.js'

export const HOUSE = 16 // one house is drawn on a grid of 16 by 16 pixels
const WALLS = ['#5c646b', '#7e8b78', '#8d9088', '#6f7a80']
const SHADE = 'rgb(43 48 54 / 22%)'
const ROOF = '#2b3036'
const LIT = '#f6e9c6'
const DARK = '#3c434a'
const EMPTY = '#a9aba3'

const seedOf = (name) => [...name].reduce((h, c) => Math.imul(h ^ c.codePointAt(0), 16777619), 2166136261)

function planHouse(name, size) {
  const seed = seedOf(name)
  const pick = (salt, n) => Math.floor(noise(seed, salt) * n)
  // Bigger repositories get taller houses: 100 KB is a cottage, 100 MB is a tower.
  const tall = size === undefined ? 5 + pick(1, 4) : clamp(Math.round(Math.log10(size + 1) * 2.2), 4, 12)
  const w = [7, 9, 11][pick(2, 3)]
  return { seed, w, h: tall, x: Math.floor((HOUSE - w) / 2), wall: WALLS[pick(3, WALLS.length)], roof: pick(4, 3) }
}

function drawRoof(context, { x, w, h, roof }, left) {
  const top = HOUSE - h
  context.fillStyle = ROOF
  context.fillRect(left + x - 1, top - 1, w + 2, 1)
  if (roof === 1) context.fillRect(left + x + 1, top - 2, w - 2, 1)
  if (roof === 2) context.fillRect(left + x + w - 3, top - 3, 2, 2)
}

// Draws the house of one repository. The same name always gets the same house.
export function drawHouse(context, name, size, left = 0) {
  const house = planHouse(name, size)
  const { seed, x, w, h, wall } = house
  const top = HOUSE - h
  context.fillStyle = wall
  context.fillRect(left + x, top, w, h)
  context.fillStyle = SHADE
  context.fillRect(left + x + w - 2, top, 2, h)
  for (let y = top + 1; y < HOUSE - 3; y += 2) {
    for (let wx = 1; wx < w - 2; wx += 2) {
      context.fillStyle = noise(seed + y, wx) > 0.55 ? LIT : DARK
      context.fillRect(left + x + wx, y, 1, 1)
    }
  }
  context.fillStyle = ROOF
  context.fillRect(left + x + (w >> 1) - 1, HOUSE - 2, 2, 2)
  drawRoof(context, house, left)
}

export function houseIcon(name, size) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = HOUSE
  canvas.setAttribute('aria-hidden', 'true')
  drawHouse(canvas.getContext('2d'), name, size)
  return canvas
}

// A street that is built house by house. Without a percentage, one lit plot walks along it.
export function drawStreet(canvas, name, percent, step) {
  const context = canvas.getContext('2d')
  const count = Math.floor(canvas.width / HOUSE)
  const built = percent === undefined ? 0 : (percent / 100) * count
  context.clearRect(0, 0, canvas.width, canvas.height)
  for (let i = 0; i < count; i++) {
    const left = i * HOUSE
    const rise = clamp(built - i, 0, 1)
    if (rise > 0) {
      context.save()
      context.beginPath()
      context.rect(left, HOUSE - Math.ceil(rise * HOUSE), HOUSE, HOUSE)
      context.clip()
      drawHouse(context, `${name} ${i}`, undefined, left)
      context.restore()
    }
    context.fillStyle = percent === undefined && i === step % count ? ROOF : EMPTY
    context.fillRect(left + 2, HOUSE, HOUSE - 4, 1)
  }
}
