import { readdir, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { parseSlug } from '../public/slug.js'
import { command } from './command.js'
import { CACHE, explain } from './repo.js'

const folders = async (dir) => (await readdir(dir, { withFileTypes: true }).catch(() => [])).filter((d) => d.isDirectory()).map((d) => d.name)
const modified = (file) => stat(file).then((s) => s.mtimeMs, () => 0)

async function describeSaved({ dir, slug }) {
  const config = await readFile(join(dir, 'config'), 'utf8').catch(() => '')
  const remote = parseSlug(/^\s*url = (.+)$/m.exec(config)?.[1])
  if (!remote) return null
  // Folders are lowercase, so the letter case comes from the remote. A repository that moved on GitHub
  // has another name there, and that name would not find this copy.
  const name = remote.toLowerCase() === slug ? remote : slug
  const packs = join(dir, 'objects', 'pack')
  const sizes = await Promise.all((await readdir(packs).catch(() => [])).map((f) => stat(join(packs, f)).then((s) => s.size, () => 0)))
  const used = Math.max(await modified(join(dir, 'HEAD')), await modified(join(dir, 'FETCH_HEAD')))
  return { name, size: Math.round(sizes.reduce((a, b) => a + b, 0) / 1024), used }
}

// Repositories already downloaded, the last used first.
export async function listSaved(root = CACHE) {
  const owners = await folders(root)
  const dirs = (await Promise.all(owners.map(async (owner) => (
    (await folders(join(root, owner))).filter((d) => d.endsWith('.git')).map((d) => ({ dir: join(root, owner, d), slug: `${owner}/${d.slice(0, -4)}` })))))).flat()
  const found = (await Promise.all(dirs.map(describeSaved))).filter(Boolean)
  return found.sort((a, b) => b.used - a.used).map(({ name, size }) => ({ name, size }))
}

// Every repository the gh login can open, including those of organizations, the last pushed first.
async function askGitHub() {
  const query = '.[] | {name: .full_name, about: .description, private, size}'
  try {
    const out = await command('gh', ['api', '--paginate', 'user/repos?per_page=100&sort=pushed', '--jq', query])
    return out.split('\n').filter(Boolean).map((line) => JSON.parse(line))
  } catch (error) {
    throw new Error(explain(error.message))
  }
}

// Everyone who asks while a question is running gets the same answer. After forget(), it is asked anew.
export function shareOne(question) {
  let running = null
  function ask() {
    if (running) return running
    const mine = question().finally(() => { if (running === mine) running = null })
    running = mine
    return mine
  }
  return { ask, forget: () => { running = null } }
}

export const mine = shareOne(askGitHub)
