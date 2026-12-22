export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x))

// Repeatable pseudo-random number in [0, 1) for an integer pair.
export function noise(a, b = 0) {
  let h = Math.imul(a + 1, 374761393) + Math.imul(b + 1, 668265263)
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

export const plural = (n, word) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`

const dates = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
export const formatDate = (seconds) => dates.format(new Date(seconds * 1000))
