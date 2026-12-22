import { STOPPED } from './command.js'
import { readHistory } from './history.js'
import { fetchRepo } from './repo.js'

// Rejects when the visitor leaves, while the shared download goes on for the others.
function untilAborted(promise, signal) {
  if (!signal) return promise
  return new Promise((resolve, reject) => {
    const leave = () => reject(new Error(STOPPED))
    signal.addEventListener('abort', leave, { once: true })
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', leave))
  })
}

// Holds the repository git-city was started with, and the last few opened from the page.
export function createLibrary(home, { homeSlug, fetch = fetchRepo, read = readHistory, keep = 4 } = {}) {
  const homeCity = JSON.stringify(home)
  const cities = new Map()
  const jobs = new Map()

  function get(slug) {
    if (!slug) return homeCity
    const key = slug.toLowerCase()
    return cities.get(key) ?? (key === homeSlug?.toLowerCase() ? homeCity : undefined)
  }

  async function build(slug, signal, report) {
    let stale
    const dir = await fetch({ slug, name: slug }, (text) => report({ text }), { signal, progress: report, onStale: () => { stale = true } })
    signal.throwIfAborted()
    report({ text: 'Reading history' })
    const city = JSON.stringify({ name: slug, stale, ...await read(dir) })
    signal.throwIfAborted()
    const key = slug.toLowerCase()
    cities.delete(key)
    cities.set(key, city)
    while (cities.size > keep) cities.delete(cities.keys().next().value)
  }

  function startJob(key, slug) {
    const job = { controller: new AbortController(), listeners: new Set(), latest: null }
    const report = (progress) => {
      if (progress.text === job.latest?.text && progress.percent === job.latest?.percent) return
      job.latest = progress
      for (const listener of job.listeners) listener(progress)
    }
    jobs.set(key, job)
    job.done = build(slug, job.controller.signal, report).finally(() => { if (jobs.get(key) === job) jobs.delete(key) })
    job.done.catch(() => {})
    return job
  }

  async function open(slug, { progress = () => {}, signal } = {}) {
    if (signal?.aborted) throw new Error(STOPPED)
    const key = slug.toLowerCase()
    const job = jobs.get(key) ?? startJob(key, slug)
    const listener = (p) => progress(p)
    job.listeners.add(listener)
    if (job.latest) listener(job.latest)
    // The last one to leave stops the download. The key goes too, so nobody joins a stopped one.
    const quit = () => {
      job.listeners.delete(listener)
      if (job.listeners.size) return
      if (jobs.get(key) === job) jobs.delete(key)
      job.controller.abort()
    }
    signal?.addEventListener('abort', quit, { once: true })
    try {
      await untilAborted(job.done, signal)
    } finally {
      signal?.removeEventListener('abort', quit)
      job.listeners.delete(listener)
    }
  }

  return { get, open }
}
