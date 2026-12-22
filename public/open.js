// The website replaces this file with site/open.js, which has no local server to talk to.
export const CAN_DOWNLOAD = true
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

// Asks the local server to download a repository. Resolves with its name once the city can be shown.
export async function openRepo(repo, { signal, progress }) {
  try {
    const response = await fetch('open', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ repo }), signal,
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

export async function loadList(name) {
  try {
    const response = await fetch(`repos/${name}.json`)
    if (!response.ok) throw new Error(LOST)
    return await response.json()
  } catch {
    return { repos: [], error: LOST }
  }
}
