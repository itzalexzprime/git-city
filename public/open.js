// The website replaces this file with site/open.js, which has no local server to talk to.
export const CAN_DOWNLOAD = true
export const setupCommand = null
const LOST = 'The connection to git-city was lost. Check that it is still running in your terminal.'

// The city of a repository, or of the starting one. Null when the server does not have it yet.
export async function loadCity(repo) {
  const response = await fetch(repo ? `data.json?repo=${encodeURIComponent(repo)}` : 'data.json')
  if (response.ok) return response.json()
  if (response.status === 404 && repo) return null
  throw new Error('The history could not be loaded. Restart git-city and reload this page.')
}

async function* readLines(body) {
  let rest = ''
  for (const reader = body.pipeThrough(new TextDecoderStream()).getReader(); ;) {
    const { done, value } = await reader.read()
    if (done) return
    const lines = (rest + value).split('\n')
    rest = lines.pop()
    yield* lines
  }
}

// Starts something slow on the local server, and passes on what it reports until it is { done } or { error }.
async function ask(path, body, { signal, progress }) {
  try {
    const response = await fetch(path, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal,
    })
    if (!response.ok) {
      const answer = await response.json().catch(() => ({}))
      return { error: answer.error ?? LOST }
    }
    for await (const line of readLines(response.body)) {
      const message = JSON.parse(line)
      if (message.done || message.error) return message
      progress(message)
    }
    return { error: LOST }
  } catch {
    return signal.aborted ? { stopped: true } : { error: LOST }
  }
}

export const openRepo = (repo, options) => ask('open', { repo }, options)
export const signIn = (options) => ask('sign-in', {}, options)
export const signInWithPowerShell = (options) => ask('sign-in/powershell', {}, options)

// { login: name }, { login: null } when signed out, or no login when unknown. `powershell` is true on Windows.
export const loadAccount = () => fetch('account.json').then((r) => (r.ok ? r.json() : {})).catch(() => ({}))

export async function loadList(name) {
  try {
    const response = await fetch(`repos/${name}.json`)
    if (!response.ok) throw new Error(LOST)
    return await response.json()
  } catch {
    return { repos: [], error: LOST }
  }
}
