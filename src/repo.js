import { existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { parseSlug } from '../public/slug.js'
import { command } from './command.js'

export const CACHE = join(homedir(), '.git-city', 'repos')
const REMOVE = { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }

// For the command line only. The page may name GitHub repositories, never folders.
export function parseTarget(target) {
  if (target && !target.startsWith('-') && existsSync(target) && statSync(target).isDirectory()
    && (existsSync(join(target, '.git')) || existsSync(join(target, 'HEAD')))) {
    return { dir: resolve(target), name: basename(resolve(target)) }
  }
  const slug = parseSlug(target)
  if (!slug) throw new Error(`"${target ?? ''}" is not a git folder or a GitHub name like owner/repo.`)
  return { slug, name: slug }
}

export const isMissing = (message) => /^"gh" is not installed/.test(message)
export const isSignedOut = (message) => /gh auth login|HTTP 401|Bad credentials/i.test(message)

export function explain(message, slug) {
  if (/Could not resolve to a Repository|HTTP 404/i.test(message)) return `GitHub has no repository named ${slug} that your account can open.`
  if (isSignedOut(message)) return 'You are not signed in to GitHub.'
  if (/could not read Username|Authentication failed|terminal prompts disabled|Repository not found/i.test(message)) {
    return `There is no public repository named ${slug}. If it is private, sign in first.`
  }
  if (/error connecting|RPC failed|early EOF|unexpected disconnect|Connection was reset|Could not resolve host|no such host|dial tcp|timed? ?out/i.test(message)) return 'GitHub could not be reached. Check your connection, then try again.'
  return message
}

async function cloneFromGitHub(slug, dir, options) {
  try {
    await command('gh', ['repo', 'clone', slug, dir, '--', '--bare', '--progress'], options).catch((error) => {
      if (!isSignedOut(error.message) && !isMissing(error.message)) throw error
      // Public repositories need no login.
      return command('git', ['-c', 'credential.helper=', 'clone', '--bare', '--progress', `https://github.com/${slug}.git`, dir], options)
    })
  } catch (error) {
    throw new Error(explain(error.message, slug))
  }
}

async function isComplete(dir) {
  if (!existsSync(join(dir, 'HEAD'))) return false
  return command('git', ['-C', dir, 'rev-parse', '--verify', '-q', 'HEAD^{commit}']).then(() => true, () => false)
}

// Plain git does not know the gh login, and private repositories need it.
const LOGIN = ['-c', 'credential.https://github.com.helper=', '-c', 'credential.https://github.com.helper=!gh auth git-credential']

async function follow(git) {
  // The default branch may have been renamed on GitHub. Fetch the new one before the old one is
  // pruned, so a connection lost halfway never leaves the saved copy without a branch.
  const remote = await git('ls-remote', '--symref', 'origin', 'HEAD')
  const head = /^ref: (refs\/heads\/\S+)\tHEAD$/m.exec(remote)?.[1]
  if (!head || head === (await git('symbolic-ref', '-q', 'HEAD')).trim()) return
  await git('fetch', 'origin', `+${head}:${head}`)
  await git('symbolic-ref', 'HEAD', head)
}

async function update(dir, options) {
  const git = (...args) => command('git', ['-C', dir, ...LOGIN, ...args], options)
  await follow(git)
  await git('fetch', '--progress', '--prune', 'origin', '+refs/heads/*:refs/heads/*', '+refs/tags/*:refs/tags/*')
}

const STALE_LOCK_MS = 5 * 60 * 1000
const STALE_CLONE_MS = 60 * 60 * 1000
const age = (path) => Date.now() - (statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? Date.now())

// Stopping git in the middle of an update can leave lock files, which block every later update.
function removeOldLocks(dir) {
  const refs = existsSync(join(dir, 'refs')) ? readdirSync(join(dir, 'refs'), { recursive: true }).map((f) => join('refs', f)) : []
  const locks = [...readdirSync(dir), ...refs].filter((f) => f.endsWith('.lock')).map((f) => join(dir, f))
  for (const file of locks.filter((f) => age(f) > STALE_LOCK_MS)) rmSync(file, { force: true })
}

// Removes downloads that never finished because git-city was closed by force.
export function sweep(root = CACHE) {
  if (!existsSync(root)) return
  const owners = readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory())
  for (const owner of owners) {
    const parent = join(root, owner.name)
    for (const name of readdirSync(parent).filter((n) => /\.git-[A-Za-z0-9]{6}$/.test(n))) {
      const dir = join(parent, name)
      const packs = join(dir, 'objects', 'pack')
      const parts = existsSync(packs) ? [packs, ...readdirSync(packs).map((f) => join(packs, f))] : []
      if ([dir, ...parts].every((p) => age(p) > STALE_CLONE_MS)) rmSync(dir, REMOVE)
    }
  }
}

// Clone beside the final folder and move it into place, so a stopped clone never looks finished.
async function cloneInto(dir, slug, clone, options) {
  mkdirSync(dirname(dir), { recursive: true })
  const temporary = mkdtempSync(`${dir}-`)
  try {
    await clone(slug, temporary, options)
    if (!await isComplete(temporary)) throw new Error(`${slug} has no commits yet, so there is nothing to build.`)
    rmSync(dir, REMOVE)
    renameSync(temporary, dir)
  } finally {
    rmSync(temporary, REMOVE)
  }
}

export async function fetchRepo(target, log, { root = CACHE, clone = cloneFromGitHub, signal, progress, onStale } = {}) {
  if (target.dir) return target.dir
  const dir = join(root, `${target.slug.toLowerCase()}.git`)
  const options = { signal, progress }
  if (await isComplete(dir)) {
    log(`Updating ${target.slug}`)
    removeOldLocks(dir)
    await update(dir, options).catch((error) => {
      signal?.throwIfAborted()
      log(`Could not update, using the saved copy. ${explain(error.message, target.slug)}`)
      onStale?.()
    })
    if (await isComplete(dir)) return dir
  }
  log(`Cloning ${target.slug}`)
  await cloneInto(dir, target.slug, clone, options)
  return dir
}
