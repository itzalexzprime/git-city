#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { parseArgs } from 'node:util'
import { readHistory } from '../src/history.js'
import { stopAll } from '../src/command.js'
import { createLibrary } from '../src/library.js'
import { fetchRepo, parseTarget, sweep } from '../src/repo.js'
import { listMine, listSaved } from '../src/repos.js'
import { startServer } from '../src/server.js'

const USAGE = `Usage: git-city <owner/repo or folder> [--port 4173] [--no-open]

  git-city expressjs/express
  git-city .`

const log = (text) => process.stdout.write(`${text}\n`)

function openBrowser(url) {
  const [file, args] = process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]]
  spawn(file, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref()
}

async function serve(city, port) {
  try {
    return await startServer(city, port)
  } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error
    return startServer(city, 0)
  }
}

async function quit() {
  await stopAll()
  setImmediate(() => process.exit(0)) // after the unfinished folders are removed
}
process.on('SIGINT', quit)
process.on('SIGTERM', quit)

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { port: { type: 'string', default: '4173' }, 'no-open': { type: 'boolean' }, help: { type: 'boolean', short: 'h' } },
  })
  if (values.help || positionals.length !== 1) {
    log(USAGE)
    process.exit(values.help ? 0 : 1)
  }
  const wanted = Number(values.port)
  if (!Number.isInteger(wanted) || wanted < 0 || wanted > 65535) throw new Error('--port must be a number from 0 to 65535.')
  const target = parseTarget(positionals[0])
  try { sweep() } catch { /* a folder in use is swept next time */ }
  let stale
  const dir = await fetchRepo(target, log, { onStale: () => { stale = true } })
  log('Reading history')
  const history = await readHistory(dir)
  const library = createLibrary({ name: target.name, stale, ...history }, { homeSlug: target.slug })
  // A folder from the command line has no GitHub name, so the page returns to it through "/".
  const home = target.dir ? [{ name: target.name, home: true }] : []
  const repos = { mine: listMine, saved: async () => [...home, ...await listSaved()] }
  const { port } = await serve({ library, repos }, wanted)
  const url = `http://localhost:${port}`
  log(`${history.commits.length} commits, ${history.files.length} files\nYour city is at ${url} (Ctrl+C to stop)`)
  if (!values['no-open']) openBrowser(url)
} catch (error) {
  process.stderr.write(`${error.message}\n`)
  process.exit(1)
}
