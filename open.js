// Used on the website instead of public/open.js. The cities were built beforehand.
export const CAN_DOWNLOAD = false

// A website cannot start programs, so visitors get one command that downloads Git City, signs in and starts it.
const REPO = 'https://github.com/itzalexzprime/git-city'
const LOGIN = 'gh auth login --hostname github.com --git-protocol https --web'
const START = 'node bin/git-city.js expressjs/express'
const POWERSHELL = `cd ~; if (!(Test-Path git-city)) { git clone ${REPO} }; if (Test-Path git-city/bin/git-city.js) { cd git-city; git pull; npm.cmd install; gh auth status; if ($LASTEXITCODE) { ${LOGIN} }; ${START} }`
const TERMINAL = `cd ~ && { [ -d git-city ] || git clone ${REPO}; } && [ -f git-city/bin/git-city.js ] && cd git-city && git pull && npm install && { gh auth status || ${LOGIN}; ${START}; }`
const isWindows = typeof navigator === 'undefined' || /win/i.test(navigator.userAgentData?.platform ?? navigator.platform)
export const setupCommand = isWindows ? { app: 'PowerShell', text: POWERSHELL } : { app: 'Terminal', text: TERMINAL }

const load = async (path) => {
  const response = await fetch(path)
  if (!response.ok) throw new Error('The city could not be loaded. Check your connection, then reload this page.')
  return response.json()
}
const cities = load('cities.json')
cities.catch(() => {})

const find = async (repo) => (await cities).find((c) => c.name.toLowerCase() === repo.toLowerCase())

export async function loadCity(repo) {
  const city = repo ? await find(repo) : (await cities)[0]
  return city ? load(city.file) : null
}

export async function openRepo(repo) {
  try {
    if (await find(repo)) return { done: repo }
    return { error: `${repo} is not on this website.` }
  } catch (error) {
    return { error: error.message }
  }
}

// The website has nothing to sign in to.
export const signIn = async () => ({ error: 'Sign in works only in Git City on your computer.' })
export const signInWithPowerShell = signIn
export const loadAccount = async () => ({})

export async function loadList(name) {
  try {
    return { repos: name === 'saved' ? await cities : [] }
  } catch (error) {
    return { repos: [], error: error.message }
  }
}
