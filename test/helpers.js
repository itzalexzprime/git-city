import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

export function makeRepo(t) {
  const dir = mkdtempSync(join(tmpdir(), 'git city тест '))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: 'pipe' })
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Test')
  git('config', 'user.email', 'test@example.invalid')
  git('config', 'core.autocrlf', 'false')
  git('config', 'commit.gpgsign', 'false')
  const write = (path, content) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), content)
  }
  const commit = (message, ...body) => {
    git('add', '-A')
    git('commit', '-q', '--allow-empty', '-m', message, ...body.flatMap((b) => ['-m', b]))
  }
  return { dir, git, write, commit }
}

export const lines = (n, word = 'line') => Array.from({ length: n }, (_, i) => `${word} ${i}\n`).join('')
