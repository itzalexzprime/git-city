import { drawStreet, houseIcon } from './houses.js'
import { CAN_DOWNLOAD, loadList, openRepo } from './open.js'
import { parseSlug } from './slug.js'

const $ = (id) => document.getElementById(id)
const MOST_ROWS = 100
const STEP_MS = 160
const same = (a, b) => a.toLowerCase() === b.toLowerCase()

export const repoUrl = (slug) => `./?repo=${slug}`
export const wantedRepo = () => new URLSearchParams(location.search).get('repo') || null

function el(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text) node.textContent = text
  return node
}

// Splits everything we know into the groups shown for what is typed.
export function groupRepos(saved, mine, typed, canDownload = true) {
  const query = typed.trim().toLowerCase()
  const slug = parseSlug(typed)
  const matches = (r) => r.name.toLowerCase().includes(slug?.toLowerCase() ?? query)
  const known = saved.map((s) => ({ ...(s.home ? {} : mine.find((m) => same(m.name, s.name))), ...s }))
  const others = mine.filter((m) => !saved.some((s) => !s.home && same(s.name, m.name)))
  const isExact = (r) => Boolean(slug) && !r.home && same(r.name, slug)
  const isKnown = [...known, ...others].some(isExact)
  const groups = [
    { title: canDownload ? 'On this computer' : 'Ready to visit', repos: known.filter(matches) },
    { title: 'Your GitHub repositories', repos: others.filter(matches) },
    { title: 'From GitHub', repos: canDownload && slug && !isKnown ? [{ name: slug, about: 'Download this repository' }] : [] },
  ].filter((g) => g.repos.length)
  // A full name goes first, because Enter opens the first row.
  const exactFirst = (list, test) => [...list.filter(test), ...list.filter((x) => !test(x))]
  return exactFirst(groups.map((g) => ({ ...g, repos: exactFirst(g.repos, isExact) })), (g) => isExact(g.repos[0]))
}

function invitation() {
  const note = el('p', 'note', 'To build a city from any repository, ')
  const link = el('a', '', 'run Git City on your computer')
  link.href = 'https://github.com/itzalexzprime/git-city#readme'
  note.append(link)
  return note
}

export function createSwitcher() {
  const dialog = $('switcher')
  const search = $('wanted')
  const lists = { saved: { repos: [] }, mine: { repos: [], loading: true } }
  let current = null
  if (!CAN_DOWNLOAD) search.placeholder = 'Find a city'
  let download = null

  function row(repo, isFirst) {
    const button = el('button', 'row')
    button.type = 'button'
    button.dataset.name = `${repo.home ? 'home ' : ''}${repo.name}`
    const text = el('span', 'about')
    text.append(el('span', 'name', repo.name))
    if (repo.about) text.append(el('span', 'note', repo.about))
    button.append(houseIcon(repo.name, repo.size), text)
    // GitHub names contain a slash and folder names cannot, so the name alone is enough.
    const isOpen = current && same(repo.name, current)
    if (repo.private) button.append(el('span', 'mark', 'Private'))
    if (isOpen) button.append(el('span', 'mark', 'Open now'))
    if (isFirst && search.value.trim()) button.append(el('kbd', '', 'Enter'))
    button.addEventListener('click', () => choose(repo))
    return button
  }

  function render() {
    const focused = document.activeElement?.dataset?.name
    const groups = groupRepos(lists.saved.repos, lists.mine.repos, search.value, CAN_DOWNLOAD)
    const nodes = []
    let shown = 0
    for (const { title, repos } of groups) {
      const visible = repos.slice(0, MOST_ROWS)
      const section = el('section')
      const list = el('ul')
      visible.forEach((repo) => {
        const item = el('li')
        item.append(row(repo, shown++ === 0))
        list.append(item)
      })
      section.append(el('h3', '', title), list)
      if (repos.length > visible.length) section.append(el('p', 'note', `${repos.length - visible.length} more. Type to find them`))
      nodes.push(section)
    }
    if (!shown && !lists.mine.loading) nodes.push(el('p', 'note', CAN_DOWNLOAD ? 'No match. To open any other repository, type owner/repo' : 'This city is not on the website'))
    if (!CAN_DOWNLOAD) nodes.push(invitation())
    if (lists.mine.loading) nodes.push(el('p', 'note', 'Loading your GitHub repositories'))
    if (lists.mine.error) nodes.push(el('p', 'note', lists.mine.error))
    $('repos').replaceChildren(...nodes)
    if (focused) [...$('repos').querySelectorAll('.row')].find((r) => r.dataset.name === focused)?.focus()
  }

  function refresh() {
    for (const name of ['saved', 'mine']) {
      loadList(name).then((list) => {
        lists[name] = list
        render()
      })
    }
  }

  function showProblem(message) {
    $('problem').textContent = message ?? ''
    $('problem').hidden = !message
  }

  function showDownload(on) {
    $('choose').hidden = on
    $('download').hidden = !on
    if (on) $('stop').focus()
    else search.focus()
  }

  function open(problem) {
    showProblem(problem)
    if (!dialog.open) dialog.showModal()
    showDownload(false)
    render()
    refresh()
  }

  // Shows the street being built. Resolves true once the city is ready.
  async function fetchCity(name) {
    const controller = new AbortController()
    download?.abort()
    download = controller
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
    let state = { text: 'Contacting GitHub' }
    let step = 0
    const draw = () => {
      drawStreet($('street'), name, state.percent, step)
      if ($('doing').textContent !== state.text) $('doing').textContent = state.text
      $('percent').textContent = state.percent === undefined ? '' : `${state.percent}%`
      if (state.percent === undefined) $('street').removeAttribute('aria-valuenow')
      else $('street').setAttribute('aria-valuenow', state.percent)
    }
    $('target').textContent = name
    showProblem()
    if (!dialog.open) dialog.showModal()
    showDownload(true)
    draw()
    const timer = setInterval(() => { if (!calm) step++; draw() }, STEP_MS)
    const result = await openRepo(name, { signal: controller.signal, progress: (p) => { state = p } })
    clearInterval(timer)
    if (download !== controller) return false
    download = null
    if (result.done) return true
    if (dialog.open) open(result.error)
    return false
  }

  async function choose(repo) {
    if (!repo.home && !await fetchCity(repo.name)) return
    dialog.close() // so the Back button does not return to an open dialog
    location.assign(repo.home ? './' : repoUrl(repo.name))
  }

  const stop = () => download?.abort()

  $('switch').addEventListener('click', () => {
    search.value = ''
    open()
  })
  $('dismiss').addEventListener('click', () => dialog.close())
  $('stop').addEventListener('click', stop)
  // The Enter that started the download may still be held down.
  $('stop').addEventListener('keydown', (e) => { if (e.repeat) e.preventDefault() })
  dialog.addEventListener('close', stop)
  dialog.addEventListener('cancel', (e) => {
    if (!download) return
    e.preventDefault()
    stop()
  })
  dialog.addEventListener('pointerdown', (e) => { if (e.target === dialog && !download) dialog.close() })
  search.addEventListener('input', () => { showProblem(); render(); $('repos').scrollTop = 0 })
  $('choose').addEventListener('submit', (e) => {
    e.preventDefault()
    if (search.value.trim()) $('repos').querySelector('.row')?.click()
  })
  dialog.addEventListener('keydown', (e) => {
    const move = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (!move || download) return
    e.preventDefault()
    const stops = [search, ...$('repos').querySelectorAll('.row')]
    const at = Math.max(0, stops.indexOf(document.activeElement))
    stops[Math.min(stops.length - 1, Math.max(0, at + move))].focus()
  })

  return { fetchCity, open, setCurrent: (name) => { current = name } }
}
