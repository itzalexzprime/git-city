import { clamp } from './util.js'

const STEP = 5
const BAR = 4
const BASE = 44 // y of the ground line; the skyline stands on it, fix embers and versions sit below

const MAJOR = /^v?(\d+)\.0(?:\.0)?$/

export function createTimeline(canvas, commits) {
  const context = canvas.getContext('2d')
  const colors = Object.fromEntries(['ink', 'stone', 'slate', 'muted', 'ember'].map((name) => (
    [name, getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim()])))
  let bins = []
  let width = 0

  const toX = (k) => (commits.length < 2 ? 0 : (k / (commits.length - 1)) * (width - BAR))

  function layout() {
    const ratio = Math.min(devicePixelRatio, 2)
    width = canvas.clientWidth
    canvas.width = width * ratio
    canvas.height = canvas.clientHeight * ratio
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    const count = Math.max(1, Math.floor(width / STEP))
    bins = Array.from({ length: count }, () => ({ churn: 0, n: 0, fixes: 0 }))
    commits.forEach((c, k) => {
      const bin = bins[clamp(Math.floor(toX(k) / STEP), 0, count - 1)]
      bin.churn += c.churn
      bin.n++
      if (c.fix) bin.fixes++
    })
    const top = Math.log1p(Math.max(...bins.map((b) => b.churn)))
    for (const bin of bins) bin.h = bin.n ? Math.max(1, Math.round((Math.log1p(bin.churn) / top) ** 2 * 10)) * 4 : 0
  }

  function draw(k) {
    const head = toX(k)
    context.clearRect(0, 0, width, canvas.clientHeight)
    bins.forEach((bin, i) => {
      const x = i * STEP
      context.fillStyle = x <= head ? colors.slate : colors.stone
      context.fillRect(x, BASE - bin.h, BAR, bin.h)
      if (!bin.fixes) return
      context.globalAlpha = x <= head ? 1 : 0.4
      context.fillStyle = colors.ember
      context.fillRect(x, BASE + 2, BAR, Math.min(4, bin.fixes) * 2)
      context.globalAlpha = 1
    })
    context.font = '500 13px "Atkinson Hyperlegible Next"'
    context.textBaseline = 'bottom'
    let free = 0
    commits.forEach((c, i) => {
      const major = c.tag && MAJOR.exec(c.tag)
      if (!major) return
      const text = `${major[1]}.0`
      const x = Math.min(Math.round(toX(i)), width - context.measureText(text).width)
      if (x < free) return
      context.fillStyle = i <= k ? colors.ink : colors.muted
      context.fillText(text, x, 72)
      free = x + context.measureText(text).width + 8
    })
    context.fillStyle = colors.ink
    context.fillRect(Math.round(head), 0, 2, BASE + 4)
  }

  return { draw, layout }
}
