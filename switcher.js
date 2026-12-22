import { drawStreet, houseIcon } from './houses.js'
import { CAN_DOWNLOAD, loadAccount, loadList, openRepo, setupCommand, signIn, signInWithPowerShell } from './open.js'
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

export function createSwitcher() {
  const dialog = $('switcher')
  const search = $('wanted')
  const lists = { saved: { repos: [] }, mine: { repos: [], loading: true } }
  let current = null
  if (!CAN_DOWNLOAD) search.placeholder = 'Find a city'
  let task = null // the download or sign-in that is running
  let account = {}
  let rounds = 0 // answers to an older refresh are ignored
  let blocked = null // what could not be opened while signed out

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
    if (lists.mine.loading) nodes.push(el('p', 'note', 'Loading your GitHub repositories'))
    if (lists.mine.error && account.login !== null) nodes.push(el('p', 'note', lists.mine.error))
    $('repos').replaceChildren(...nodes)
    if (focused) [...$('repos').querySelectorAll('.row')].find((r) => r.dataset.name === focused)?.focus()
  }

  function refresh() {
    const round = ++rounds
    for (const name of ['saved', 'mine']) {
      loadList(name).then((list) => {
        if (round !== rounds) return
        lists[name] = list
        render()
      })
    }
    loadAccount().then((found) => {
      if (round !== rounds) return
      account = found
      $('login').textContent = account.login ?? ''
      $('signed-in').hidden = !account.login
      $('signed-out').hidden = account.login !== null
      $('sign-in-shell').hidden = $('other-account-shell').hidden = !account.powershell
      render()
    })
  }

  function showProblem(message) {
    $('problem').textContent = message ?? ''
    $('problem').hidden = !message
  }

  function showPanel(name, focus) {
    for (const id of ['choose', 'download', 'approve', 'setup']) $(id).hidden = id !== name
    if (!dialog.open) dialog.showModal()
    focus.focus()
  }

  function startTask() {
    task?.abort()
    task = new AbortController()
    return task
  }

  function open(problem) {
    showProblem(problem)
    showPanel('choose', search)
    render()
    refresh()
  }

  // Shows the street being built. Resolves true once the city is ready.
  async function fetchCity(name) {
    const controller = startTask()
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
    showPanel('download', $('stop'))
    draw()
    const timer = setInterval(() => { if (!calm) step++; draw() }, STEP_MS)
    const result = await openRepo(name, { signal: controller.signal, progress: (p) => { state = p } })
    clearInterval(timer)
    if (task !== controller) return false
    task = null
    if (result.done) return true
    blocked = result.error ? name : null
    if (dialog.open) open(result.error)
    return false
  }

  async function choose(repo) {
    if (!repo.home && !await fetchCity(repo.name)) return
    dialog.close() // so the Back button does not return to an open dialog
    location.assign(repo.home ? './' : repoUrl(repo.name))
  }

  function showCode({ code, copied, window }) {
    if (window) {
      $('approve-text').textContent = 'A PowerShell window opened. Follow the steps there, and this page goes on by itself.'
      return
    }
    $('code').textContent = code
    $('code').hidden = $('approve-help').hidden = false
    $('approve-text').textContent = copied
      ? 'GitHub opened in your browser. Paste this code there and approve. It is already copied.'
      : 'GitHub opened in your browser. Type this code there and approve.'
  }

  // One press: gets a code, opens GitHub, waits for the approval, then goes on with what was wanted.
  async function startSignIn(method) {
    const wanted = account.login === null ? blocked : null
    const controller = startTask()
    $('approve-text').textContent = method === signIn ? 'Getting a code from GitHub' : 'Opening PowerShell'
    $('code').hidden = $('approve-help').hidden = true
    showPanel('approve', $('stop-sign-in'))
    const result = await method({ signal: controller.signal, progress: showCode })
    if (task !== controller) return
    task = null
    if (!dialog.open) return
    if (result.done) lists.mine = { repos: [], loading: true }
    open(result.error)
    if (result.done && wanted) choose({ name: wanted })
  }

  // On the website: hands over one command that sets everything up on the visitor's computer.
  async function showSetup() {
    const { app, text } = setupCommand
    $('setup-title').textContent = `Sign in with ${app}`
    $('command').textContent = text
    const copied = await navigator.clipboard.writeText(text).then(() => true, () => false)
    $('setup-text').textContent = `${copied ? 'Command copied.' : 'Copy this command.'} Open ${app}, paste it and press Enter. It downloads Git City, signs you in to GitHub and opens your cities.`
    showPanel('setup', $('setup-back'))
  }

  if (setupCommand) {
    $('get').hidden = false
    $('get-command').textContent = `Sign in with ${setupCommand.app}`
    $('get-command').addEventListener('click', showSetup)
    $('setup-back').addEventListener('click', () => open())
  }

  const stop = () => task?.abort()

  $('switch').addEventListener('click', () => {
    blocked = null
    search.value = ''
    open()
  })
  $('dismiss').addEventListener('click', () => dialog.close())
  for (const id of ['sign-in', 'other-account']) $(id).addEventListener('click', () => startSignIn(signIn))
  for (const id of ['sign-in-shell', 'other-account-shell']) $(id).addEventListener('click', () => startSignIn(signInWithPowerShell))
  for (const button of [$('stop'), $('stop-sign-in')]) {
    button.addEventListener('click', stop)
    // The Enter that started it may still be held down.
    button.addEventListener('keydown', (e) => { if (e.repeat) e.preventDefault() })
  }
  dialog.addEventListener('close', stop)
  dialog.addEventListener('cancel', (e) => {
    if (!task) return
    e.preventDefault()
    stop()
  })
  dialog.addEventListener('pointerdown', (e) => { if (e.target === dialog && !task) dialog.close() })
  search.addEventListener('input', () => { blocked = null; showProblem(); render(); $('repos').scrollTop = 0 })
  $('choose').addEventListener('submit', (e) => {
    e.preventDefault()
    if (search.value.trim()) $('repos').querySelector('.row')?.click()
  })
  dialog.addEventListener('keydown', (e) => {
    const move = { ArrowDown: 1, ArrowUp: -1 }[e.key]
    if (!move || $('choose').hidden) return
    e.preventDefault()
    const stops = [search, ...$('repos').querySelectorAll('.row')]
    const at = Math.max(0, stops.indexOf(document.activeElement))
    stops[Math.min(stops.length - 1, Math.max(0, at + move))].focus()
  })

  return { fetchCity, open, setCurrent: (name) => { current = name } }
}
