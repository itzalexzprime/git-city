import { spawn } from 'node:child_process'

// Nobody is there to answer a login prompt, so git and gh must fail instead of asking.
const QUIET = { GIT_TERMINAL_PROMPT: '0', GIT_ASKPASS: '', GCM_INTERACTIVE: 'never', GH_PROMPT_DISABLED: '1', LANGUAGE: 'en' }
export const STOPPED = 'The download was stopped.'
const PHASES = { 'Receiving objects': 'Downloading', 'Resolving deltas': 'Unpacking' }

const WINDOWS = process.platform === 'win32'
const NOISE = /:\s+\d+% \(|^remote: (Enumerating|Counting|Compressing|Total)|^Cloning into/
const running = new Map()
let closing = false

// gh starts git, which starts more programs. Killing gh alone would leave those running.
function killTree(child) {
  if (!child.pid) return undefined
  if (!WINDOWS) {
    try { return process.kill(-child.pid) } catch { return child.kill() }
  }
  return spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }).on('error', () => child.kill())
}

// Stops everything that still runs, and waits until it has ended.
export async function stopAll() {
  closing = true
  const ends = [...running.values()]
  for (const child of running.keys()) killTree(child)
  await Promise.allSettled(ends)
}

const readable = (errors) => errors.split(/[\r\n]+/).filter((line) => line.trim() && !NOISE.test(line)).join('\n').trim()

function readProgress(text, progress) {
  const found = [...text.matchAll(/(Receiving objects|Resolving deltas):\s+(\d+)%/g)].at(-1)
  if (found) progress({ text: PHASES[found[1]], percent: Number(found[2]) })
}

export function command(file, args, { signal, progress, watch, input } = {}) {
  let child
  const result = new Promise((resolve, reject) => {
    if (closing || signal?.aborted) throw new Error(STOPPED)
    // On macOS and Linux a group of its own lets killTree reach every program in it.
    child = spawn(file, args, { stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'], windowsHide: true, detached: !WINDOWS, env: { ...process.env, ...QUIET } })
    child.stdin?.on('error', () => {}).end(input)
    const stop = () => killTree(child)
    signal?.addEventListener('abort', stop, { once: true })
    let out = ''
    let errors = ''
    child.stdout.setEncoding('utf8').on('data', (d) => { out += d })
    child.stderr.setEncoding('utf8').on('data', (d) => {
      errors = (errors + d).slice(-4000)
      if (progress) readProgress(errors, progress)
      watch?.(errors)
    })
    child.on('error', (error) => {
      reject(error.code === 'ENOENT' ? new Error(`"${file}" is not installed or not on your PATH.`) : error)
    })
    child.on('close', (code) => {
      signal?.removeEventListener('abort', stop)
      if (closing || signal?.aborted) reject(new Error(STOPPED))
      else if (code) reject(new Error(`${file} failed: ${readable(errors)}`))
      else resolve(out)
    })
  })
  if (child) {
    running.set(child, result)
    const forget = () => running.delete(child)
    result.then(forget, forget)
  }
  return result
}
