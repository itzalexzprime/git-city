import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { HIDDEN } from '../public/state.js'

const run = promisify(execFile)
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'
const HUGE_COMMIT = 40 // a commit touching more files than this is a sweep, not a bug fix
const SKIPPED = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|composer\.lock|cargo\.lock|gemfile\.lock|poetry\.lock|uv\.lock|go\.sum|node_modules\/.*|[^/]+\.min\.(js|css)|[^/]+\.map)$/i

const words = (list) => new RegExp(`(?<![\\p{L}\\p{N}_])(?:${list})(?![\\p{L}\\p{N}_])`, 'iu')
const FIX = words('fix(?:es|ed|ing)?|bug(?:s|fix(?:es)?)?|hotfix(?:es)?|crash(?:es|ed)?|regressions?|исправ\\p{L}*|почин\\p{L}*|фикс\\p{L}*|баг(?:и|а|ов|фикс)?')
const HARMLESS = words('typos?|lint(?:ing)?|docs?|readme|spelling|whitespace|опечат\\p{L}*')

export const isFix = (subject) => FIX.test(subject) && !HARMLESS.test(subject)

// Pin every setting that could change the output, so personal git config cannot break parsing.
const PINNED = ['core.quotePath=false', 'log.showRoot=true', 'log.showSignature=false', 'i18n.logOutputEncoding=UTF-8']
const gitArgs = (dir, args) => ['--literal-pathspecs', '-C', dir, ...PINNED.flatMap((s) => ['-c', s]), ...args]
const LOG = ['log', '--first-parent', '--diff-merges=first-parent', '--reverse', '--no-color', '--no-ext-diff',
  '--find-renames', '-O/dev/null', '-z']

async function git(dir, ...args) {
  const { stdout } = await run('git', gitArgs(dir, args), { maxBuffer: 1 << 28 })
  return stdout
}

async function* nulTokens(dir, args) {
  const child = spawn('git', gitArgs(dir, args), { stdio: ['ignore', 'pipe', 'pipe'] })
  let errors = ''
  child.stderr.setEncoding('utf8').on('data', (d) => { errors += d })
  const exit = new Promise((resolve, reject) => child.on('error', reject).on('close', resolve))
  exit.catch(() => {})
  let rest = ''
  for await (const chunk of child.stdout.setEncoding('utf8')) {
    const parts = (rest + chunk).split('\0')
    rest = parts.pop()
    yield* parts
  }
  if (rest) yield rest
  if (await exit) throw new Error(`git could not read the history: ${errors.trim()}`)
}

function parseHeader(text) {
  const [hash, author, time, subject, body = ''] = text.split('\x1f')
  const bodyTitle = body.split('\n').map((l) => l.trim()).find(Boolean)
  const title = /^Merge (pull request|branch|remote-tracking)/.test(subject) && bodyTitle ? bodyTitle : subject
  return { hash: hash.slice(0, 10), full: hash, author, time: Number(time), subject: title }
}

async function readCommits(dir) {
  const format = '%x01%H%x1f%aN%x1f%at%x1f%s%x1f%b%x02'
  const tokens = nulTokens(dir, [...LOG, '--numstat', `--format=${format}`])
  const commits = []
  let renaming = null
  for await (const token of tokens) {
    if (renaming) {
      renaming.paths.push(token)
      if (renaming.paths.length === 2) {
        const [from, path] = renaming.paths
        commits.at(-1).changes.push({ ...renaming.change, from, path })
        renaming = null
      }
      continue
    }
    let text = token.replace(/^\n+/, '')
    if (text.startsWith('\x01')) {
      const end = text.indexOf('\x02')
      commits.push({ ...parseHeader(text.slice(1, end)), changes: [] })
      text = text.slice(end + 1).replace(/^\n+/, '')
    }
    const stat = /^(-|\d+)\t(-|\d+)\t([^]*)$/.exec(text)
    if (!stat) continue
    const change = { added: Number(stat[1]), deleted: Number(stat[2]), binary: stat[1] === '-' }
    if (stat[3]) commits.at(-1).changes.push({ ...change, path: stat[3] })
    else renaming = { change, paths: [] }
  }
  return commits
}

// Only additions and deletions of whole files are listed, as "A" or "D" status per commit.
async function readLifecycle(dir) {
  const born = new Set()
  const gone = new Set()
  let hash = ''
  let status = ''
  const tokens = nulTokens(dir, [...LOG, '--name-status', '--format=%x01%H'])
  let skip = 0
  for await (const token of tokens) {
    const text = token.replace(/^\n+/, '')
    if (skip) {
      if (status === 'A') born.add(`${hash}\0${token}`)
      if (status === 'D') gone.add(`${hash}\0${token}`)
      skip--
    } else if (text.startsWith('\x01')) {
      hash = text.slice(1, 65).trim()
    } else if (/^[A-Z]\d*$/.test(text)) {
      status = text[0]
      skip = status === 'R' || status === 'C' ? 2 : 1
    }
  }
  return { born, gone }
}

async function readTags(dir) {
  const out = await git(dir, 'for-each-ref', 'refs/tags', '--sort=creatordate',
    '--format=%(if)%(*objectname)%(then)%(*objectname)%(else)%(objectname)%(end) %(refname:short)')
  return new Map(out.split('\n').filter(Boolean).map((line) => {
    const space = line.indexOf(' ')
    return [line.slice(0, space), line.slice(space + 1)]
  }))
}

// git gives no line counts when a file switches between binary and text, so measure the file itself.
async function measureSwitches(dir, commits, lifecycle) {
  const text = new Set(commits.flatMap((c) => c.changes.filter((x) => x.added + x.deleted > 0).map((x) => x.path)))
  const queue = commits.flatMap((c) => c.changes
    .filter((x) => x.binary && text.has(x.path) && !lifecycle.gone.has(`${c.full}\0${x.path}`))
    .map((x) => ({ commit: c.full, path: x.path })))
  const measured = new Map()
  const worker = async () => {
    for (let job = queue.pop(); job; job = queue.pop()) {
      const out = await git(dir, 'diff', '--numstat', '--no-renames', '-O/dev/null', EMPTY_TREE, job.commit, '--', job.path)
      const count = Number(out.split('\t')[0])
      if (out && !Number.isNaN(count)) measured.set(`${job.commit}\0${job.path}`, count)
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker))
  return measured
}

function replay(commits, lifecycle, measured) {
  const files = []
  const living = new Map()
  const resting = new Map()
  const open = (path, k) => {
    const old = resting.get(path)
    if (old) {
      resting.delete(path)
      living.set(path, old)
      return old
    }
    const file = { names: [[k, path]], events: [], lines: 0 }
    files.push(file)
    living.set(path, file)
    return file
  }
  commits.forEach((commit, k) => {
    const burns = commit.fix && commit.changes.length <= HUGE_COMMIT
    // Take renamed files off the map first, so swaps and chains inside one commit stay correct.
    const moved = new Map()
    for (const { from } of commit.changes) {
      if (from === undefined || !living.has(from)) continue
      moved.set(from, living.get(from))
      living.delete(from)
    }
    const deletions = commit.changes.filter((c) => lifecycle.gone.has(`${commit.full}\0${c.path}`))
    const others = commit.changes.filter((c) => !deletions.includes(c))
    for (const { path } of deletions) {
      const file = living.get(path)
      if (!file) continue
      const wasHidden = file.lines === HIDDEN
      file.lines = 0
      file.events.push([k, wasHidden ? HIDDEN : -1, 0])
      living.delete(path)
      resting.set(path, file)
    }
    for (const change of others) {
      let file = change.from === undefined ? living.get(change.path) : moved.get(change.from)
      if (file && change.from !== undefined) {
        file.names.push([k, change.path])
        living.set(change.path, file)
      }
      file ??= open(change.path, k)
      if (change.binary) file.lines = measured.get(`${commit.full}\0${change.path}`) ?? HIDDEN
      else file.lines += change.added - change.deleted
      const isNew = lifecycle.born.has(`${commit.full}\0${change.path}`)
      file.events.push([k, file.lines, burns && !isNew ? 1 : 0])
    }
  })
  return files
}

export async function readHistory(dir) {
  try {
    await git(dir, 'rev-parse', '--verify', '-q', 'HEAD^{commit}')
  } catch {
    throw new Error('This repository has no commits yet, or it is not a git repository.')
  }
  const [raw, lifecycle, tags] = await Promise.all([readCommits(dir), readLifecycle(dir), readTags(dir)])
  const commits = raw.map((c) => ({ ...c, fix: isFix(c.subject) }))
  const measured = await measureSwitches(dir, commits, lifecycle)
  const files = replay(commits, lifecycle, measured)
    .filter((f) => f.events.some(([, lines]) => lines >= 0) && !SKIPPED.test(f.names.at(-1)[1]))
    .map(({ names, events }) => ({ names, events }))
  return {
    files,
    commits: commits.map(({ hash, full, author, time, subject, fix, changes }) => ({
      hash, author, time, subject, fix,
      tag: tags.get(full) ?? null,
      churn: changes.reduce((sum, c) => (c.binary || SKIPPED.test(c.path) ? sum : sum + c.added + c.deleted), 0),
    })),
  }
}

// Independent check: line counts of the files at HEAD, measured against an empty tree.
export async function headLineCounts(dir) {
  const out = await git(dir, 'diff', '--numstat', '-z', '--no-renames', '-O/dev/null', EMPTY_TREE, 'HEAD')
  return new Map(out.split('\0').filter(Boolean).map((l) => l.split('\t'))
    .filter(([added, , path]) => added !== '-' && !SKIPPED.test(path))
    .map(([added, , ...path]) => [path.join('\t'), Number(added)]))
}
