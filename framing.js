// The camera looks down along (1, HEIGHT, 1), so depth and height both end up on the screen's vertical axis.
export const VIEW = [1, 0.95, 1]
const length = Math.hypot(...VIEW)
const SIN = VIEW[1] / length
const COS = Math.SQRT2 / length
const MARGIN = 1.5
const screenY = (x, y, z) => y * COS - ((x + z) / Math.SQRT2) * SIN

// What the camera must show at each commit where the city got larger or taller:
// the middle of the ground, its radius, half of the height on screen, and how far to look up.
// `parts` are boxes on the ground { k, x, y, z, w, d, h }, with h the height at commit k.
export function framingSteps(parts) {
  let [x0, x1, z0, z1, low, high] = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity]
  const steps = []
  for (const p of [...parts].sort((a, b) => a.k - b.k)) {
    const before = `${x0},${x1},${z0},${z1},${low},${high}`
    const [w, d] = [p.w / 2, p.d / 2]
    x0 = Math.min(x0, p.x - w)
    x1 = Math.max(x1, p.x + w)
    z0 = Math.min(z0, p.z - d)
    z1 = Math.max(z1, p.z + d)
    low = Math.min(low, screenY(p.x + w, p.y, p.z + d))
    high = Math.max(high, screenY(p.x - w, p.y + p.h, p.z - d))
    if (before === `${x0},${x1},${z0},${z1},${low},${high}`) continue
    const [x, z] = [(x0 + x1) / 2, (z0 + z1) / 2]
    if (steps.at(-1)?.k === p.k) steps.pop()
    steps.push({ k: p.k, x, z, y: ((low + high) / 2 - screenY(x, 0, z)) / COS, r: Math.hypot(x1 - x0, z1 - z0) / 2, tall: (high - low) / 2 + MARGIN })
  }
  return steps
}
