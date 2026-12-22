// Packs every folder into a rectangular block: its own files in a grid, its subfolders beside them.
// Computed once for every file that ever existed, so nothing moves while scrubbing.
const LOT = 2.2
const STREET = 0.8

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

function buildTree(paths) {
  const root = { path: '', files: [], dirs: new Map() }
  paths.forEach((path, index) => {
    const parts = path.split('/')
    let node = root
    for (const name of parts.slice(0, -1)) {
      if (!node.dirs.has(name)) {
        node.dirs.set(name, { path: node.path ? `${node.path}/${name}` : name, files: [], dirs: new Map() })
      }
      node = node.dirs.get(name)
    }
    node.files.push(index)
  })
  return root
}

const overlaps = (a, x, z, w, d) => x < a.x + a.w && a.x < x + w && z < a.z + a.d && a.z < z + d

// Biggest first, each box goes to the free corner that keeps the whole block smallest and squarest.
function pack(boxes) {
  const taken = []
  const placed = []
  let corners = [[0, 0]]
  let width = 0
  let depth = 0
  for (const box of boxes) {
    const w = box.w + STREET
    const d = box.d + STREET
    let best = null
    for (const [x, z] of corners) {
      const cw = Math.max(width, x + w)
      const cd = Math.max(depth, z + d)
      const cost = Math.max(cw, cd) * 1e3 + cw * cd + (x + z) * 1e-3
      if (best && cost >= best.cost) continue
      if (!taken.some((t) => overlaps(t, x, z, w - 1e-6, d - 1e-6))) best = { x, z, cost }
    }
    const { x, z } = best
    taken.push({ x, z, w: w - 1e-6, d: d - 1e-6 })
    placed.push({ box, x, z })
    width = Math.max(width, x + w)
    depth = Math.max(depth, z + d)
    corners = [...corners, [x + w, z], [x, z + d], [x + w, 0], [0, z + d]]
      .filter(([cx, cz]) => !taken.some((t) => overlaps(t, cx, cz, 1e-3, 1e-3)))
  }
  return { placed, w: width - STREET, d: depth - STREET }
}

function fileGrid(files, paths, isRoot) {
  const sorted = [...files].sort((a, b) => compare(paths[a], paths[b]) || a - b)
  const cols = Math.ceil(Math.sqrt(sorted.length))
  const lots = sorted.map((index, i) => ({
    index,
    x: ((i % cols) + 0.5) * LOT,
    z: (Math.floor(i / cols) + 0.5) * LOT,
  }))
  const w = cols * LOT
  const d = Math.ceil(sorted.length / cols) * LOT
  // Files outside any folder stand on a block of their own.
  const blocks = isRoot ? [{ path: '', depth: 0, w, d, x: w / 2, z: d / 2 }] : []
  return { w, d, lots, blocks, path: '' }
}

function measure(node, paths, depth) {
  const children = [...node.dirs.values()].map((dir) => measure(dir, paths, depth + 1))
  const boxes = node.files.length ? [...children, fileGrid(node.files, paths, depth === 0)] : children
  boxes.sort((a, b) => b.w * b.d - a.w * a.d || compare(a.path, b.path))
  const packed = pack(boxes)
  const pad = STREET / 2
  const lots = []
  const blocks = []
  for (const { box, x, z } of packed.placed) {
    const move = (item) => ({ ...item, x: item.x + x + pad, z: item.z + z + pad })
    lots.push(...box.lots.map(move))
    blocks.push(...box.blocks.map(move))
  }
  const w = packed.w + STREET
  const d = packed.d + STREET
  const own = depth === 0 ? [] : [{ path: node.path, depth, w, d, x: w / 2, z: d / 2 }]
  return { w, d, path: node.path, lots, blocks: [...own, ...blocks] }
}

export function layoutCity(paths) {
  if (!paths.length) return { lots: [], blocks: [], w: 0, d: 0 }
  const city = measure(buildTree(paths), paths, 0)
  const center = (item) => ({ ...item, x: item.x - city.w / 2, z: item.z - city.d / 2 })
  const lots = new Array(paths.length)
  for (const { index, x, z } of city.lots.map(center)) lots[index] = { x, z }
  return { lots, blocks: city.blocks.map(center), w: city.w, d: city.d }
}
