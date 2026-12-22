import { loadCity } from './open.js'
import { createScene } from './scene.js'
import { stateAt } from './state.js'
import { createSwitcher, wantedRepo } from './switcher.js'
import { createTimeline } from './timeline.js'
import { formatDate, plural } from './util.js'

const $ = (id) => document.getElementById(id)
const DAY = 86400
const QUIET_DAYS = 30
const CAPTION_MS = 350

const paceFor = (count) => ({ slow: 4, normal: Math.max(6, count / 80), fast: Math.max(18, count / 25) })

function describe(commits, k) {
  const c = commits[k]
  const gap = k ? Math.floor((c.time - commits[k - 1].time) / DAY) : 0
  const when = gap >= QUIET_DAYS ? `${formatDate(c.time)}, ${plural(gap, 'quiet day')} later` : formatDate(c.time)
  return `${c.author}, ${when}${c.tag ? `, released ${c.tag}` : ''}`
}

function createLabels(blocks) {
  const biggest = blocks.filter((b) => b.depth === 1).sort((a, b) => b.w * b.d - a.w * a.d).slice(0, 14)
  const labels = biggest.map((block) => {
    const el = document.createElement('span')
    el.textContent = block.path
    $('labels').append(el)
    return { block, el, w: el.offsetWidth }
  })
  return (city, k) => {
    const taken = []
    for (const { block, el, w } of labels) {
      const p = city.project(block.x, 0, block.z + block.d / 2)
      const x = Math.round(p.x - w / 2)
      const y = Math.round(p.y)
      const clash = taken.some((t) => x < t.x + t.w + 4 && t.x < x + w + 4 && Math.abs(y - t.y) < 22)
      el.hidden = block.born > k || clash
      if (el.hidden) continue
      taken.push({ x, y, w })
      el.style.transform = `translate(${x}px, ${y}px)`
    }
  }
}

function showDetails(state, commits) {
  $('file').textContent = state.path
  $('lines').textContent = state.lines.toLocaleString('en-US')
  $('changes').textContent = state.changes.toLocaleString('en-US')
  $('fixes').textContent = state.fixes.toLocaleString('en-US')
  const c = commits[state.last]
  $('last').textContent = !state.born ? 'Not created yet at this point'
    : `${state.alive ? 'Last changed' : 'Deleted'} ${formatDate(c.time)}: ${c.subject}`
}

function listenToPointer(canvas, city, view) {
  let down = null
  const tip = $('tip')
  canvas.addEventListener('pointerdown', (e) => {
    down = { x: e.clientX, y: e.clientY }
    tip.hidden = true
  })
  canvas.addEventListener('pointerleave', () => { tip.hidden = true })
  canvas.addEventListener('pointermove', (e) => {
    if (e.buttons || e.pointerType === 'touch') return
    const i = city.pick(e.clientX, e.clientY)
    canvas.classList.toggle('over', i >= 0)
    tip.hidden = i < 0
    if (i < 0) return
    tip.textContent = view.states[i].path
    const x = Math.min(e.clientX + 14, innerWidth - tip.offsetWidth - 8)
    tip.style.transform = `translate(${x}px, ${e.clientY + 18}px)`
  })
  canvas.addEventListener('pointerup', (e) => {
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5) view.select(city.pick(e.clientX, e.clientY))
    down = null
  })
}

// Null when the visitor stops the download, or when it fails and the switcher shows why.
async function findCity(switcher) {
  const repo = wantedRepo()
  const city = await loadCity(repo)
  if (city) return city
  // The server was restarted or has dropped this city, so ask for it again.
  if (!await switcher.fetchCity(repo)) return null
  const again = await loadCity(repo)
  if (!again) throw new Error('The history could not be loaded. Reload this page to try again.')
  $('switcher').close()
  return again
}

async function start(switcher) {
  const city = await findCity(switcher)
  if (!city) {
    $('summary').textContent = 'Choose a repository to build its city'
    return
  }
  await build(city, switcher)
}

async function build({ name, stale, commits, files }, switcher) {
  switcher.setCurrent(name)
  document.title = `${name}, Git City`
  $('repo').textContent = name
  if (!files.length) throw new Error('This repository has no text files to build with.')

  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
  const canvas = $('city')
  await Promise.all(['14px "Pixelify Sans"', '500 13px "Atkinson Hyperlegible Next"'].map((font) => document.fonts.load(font)))
  const city = await createScene(canvas, files, calm)
  const timeline = createTimeline($('skyline'), commits)
  const placeLabels = createLabels(city.blocks)
  const pace = paceFor(commits.length)
  const end = commits.length - 1
  const view = { k: -1, position: end, playing: false, selected: -1, states: [], captionAt: 0 }

  view.select = (i) => {
    view.selected = i
    $('details').hidden = i < 0
    if (i >= 0) showDetails(view.states[i], commits)
  }

  function caption(force) {
    const now = performance.now()
    if (!force && now - view.captionAt < CAPTION_MS) return
    view.captionAt = now
    $('subject').textContent = commits[view.k].subject
    $('subject').classList.toggle('fix', commits[view.k].fix)
    $('meta').textContent = describe(commits, view.k)
  }

  function show(k) {
    if (k === view.k) return
    view.k = k
    view.states = files.map((f) => stateAt(f, k))
    $('summary').textContent = `${plural(view.states.filter((s) => s.alive).length, 'file')} after ${plural(k + 1, 'commit')}${stale ? ', saved copy, could not update' : ''}`
    $('scrub').value = k
    $('scrub').setAttribute('aria-valuetext', `Commit ${k + 1}, ${formatDate(commits[k].time)}`)
    timeline.draw(k)
    caption(!view.playing)
    if (view.selected >= 0) showDetails(view.states[view.selected], commits)
  }

  function play(on) {
    if (on && view.position >= end) view.position = 0
    view.playing = on
    if (on) city.follow()
    $('play').classList.toggle('playing', on)
    $('details').setAttribute('aria-live', on ? 'off' : 'polite') // no flood of updates while it plays
    $('play').setAttribute('aria-label', on ? 'Pause' : 'Play')
    if (!on) caption(true)
  }

  function resize() {
    city.resize(document.querySelector('footer').offsetHeight)
    timeline.layout()
    if (view.k >= 0) timeline.draw(view.k)
  }

  $('find').addEventListener('focus', () => {
    $('paths').replaceChildren(...view.states.filter((s) => s.alive).map((s) => new Option(s.path, s.path)))
  })
  $('find').addEventListener('change', (e) => {
    const i = view.states.findIndex((s) => s.alive && s.path === e.target.value.trim())
    if (i >= 0) view.select(i)
  })
  $('scrub').max = end
  $('scrub').addEventListener('input', (e) => {
    play(false)
    view.position = Number(e.target.value)
  })
  $('play').addEventListener('click', () => play(!view.playing))
  $('close').addEventListener('click', () => view.select(-1))
  addEventListener('resize', resize)
  addEventListener('keydown', (e) => {
    if ($('switcher').open) return
    if (e.key === 'Escape') view.select(-1)
    if (e.key !== ' ' || e.target.closest?.('button, #speed, #find')) return
    e.preventDefault()
    if (!e.repeat) play(!view.playing)
  })
  listenToPointer(canvas, city, view)

  resize()
  let before = performance.now()
  function tick(now) {
    const elapsed = Math.min(1, Math.max(0, (now - before) / 1000))
    const dt = Math.min(0.1, elapsed)
    before = now
    if (view.playing) {
      const speed = pace[document.querySelector('input[name=speed]:checked').value]
      view.position = Math.min(end, view.position + elapsed * speed)
    }
    show(Math.floor(view.position))
    if (view.playing && view.position >= end) play(false)
    city.frame(view.states, view.k, dt, now / 1000, view.selected)
    placeLabels(city, view.k)
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

start(createSwitcher()).catch((error) => {
  $('summary').textContent = error.message
  throw error
})
