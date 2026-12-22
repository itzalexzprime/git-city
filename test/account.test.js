import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getAccount, signIn, signInWithPowerShell } from '../src/account.js'

const COPIED = '\n! One-time code (6C1F-AB12) copied to clipboard\nOpen this URL to continue in your web browser: https://github.com/login/device\n'
const fail = (message) => async () => { throw new Error(message) }

function fakeGh(output, end = async () => '') {
  const calls = []
  const run = async (file, args, { watch } = {}) => {
    calls.push([file, ...args].join(' '))
    if (args[0] === 'api') return 'octocat\n'
    for (let i = 10; i < output.length + 10; i += 10) watch(output.slice(0, i))
    return end()
  }
  return { run, calls }
}

test('one press gets a code, opens GitHub once, and ends with the account name', async () => {
  const { run, calls } = fakeGh(COPIED)
  const [seen, opened] = [[], []]
  const login = await signIn({ run, progress: (p) => seen.push(p), openBrowser: (url) => opened.push(url) })
  assert.equal(login, 'octocat')
  assert.deepEqual(seen, [{ code: '6C1F-AB12', copied: true }])
  assert.deepEqual(opened, ['https://github.com/login/device'])
  assert.match(calls[0], /^gh auth login .*--web/)
})

test('says so when the code could not be copied', async () => {
  const { run } = fakeGh('! First copy your one-time code: 6C1F-AB12\nOpen this URL')
  const seen = []
  await signIn({ run, progress: (p) => seen.push(p), openBrowser: () => {} })
  assert.deepEqual(seen, [{ code: '6C1F-AB12', copied: false }])
})

test('a failed sign-in is explained in plain words', async () => {
  const attempt = (message) => signIn({ run: fakeGh('', fail(message)).run, progress: () => {}, openBrowser: () => {} })
  await assert.rejects(attempt('gh failed: failed to authenticate via web browser: This device_code has expired. (expired_token)'), /code expired/)
  await assert.rejects(attempt('gh failed: The authorization request was denied (access_denied)'), /declined/)
  await assert.rejects(attempt(`gh failed: ${COPIED.trim()}\nfailed to authenticate via web browser: Post "https://github.com/login/oauth/access_token": dial tcp: no such host`), /could not be reached/)
  await assert.rejects(attempt(`gh failed: ${COPIED.trim()}\nopen hosts.yml: Access is denied.`), (e) => /Access is denied/.test(e.message) && !/6C1F|declined|login\/device/.test(e.message))
  await assert.rejects(attempt('gh failed: The value of the GH_TOKEN environment variable is being used for authentication.'), /remove GH_TOKEN/i)
  await assert.rejects(attempt('"gh" is not installed or not on your PATH.'), /cli\.github\.com/)
})

test('tells signed in, signed out and unknown apart', async () => {
  assert.deepEqual(await getAccount(async () => 'octocat\n'), { login: 'octocat' })
  assert.deepEqual(await getAccount(fail('gh failed: To get started with GitHub CLI, please run:  gh auth login')), { login: null })
  assert.deepEqual(await getAccount(fail('"gh" is not installed or not on your PATH.')), { login: null })
  assert.deepEqual(await getAccount(fail('error connecting to api.github.com')), {})
})

test('PowerShell opens in a window, runs the gh login, and the account is read afterwards', async () => {
  const calls = []
  const run = async (file, args) => { calls.push([file, ...args].join(' ')); return 'octocat\n' }
  const seen = []
  assert.equal(await signInWithPowerShell({ run, progress: (p) => seen.push(p) }), 'octocat')
  assert.match(calls[0], /^gh --version/)
  assert.match(calls[1], /^cmd .*start .*\/wait powershell .*gh auth login /)
  assert.deepEqual(seen, [{ window: true }])
})

test('PowerShell sign-in explains a missing gh and a closed window', async () => {
  const seen = []
  const missing = signInWithPowerShell({ run: fail('"gh" is not installed or not on your PATH.'), progress: (p) => seen.push(p) })
  await assert.rejects(missing, /cli\.github\.com/)
  assert.deepEqual(seen, []) // no window for nothing
  const closed = async (file) => { if (file === 'cmd') throw new Error('cmd failed: '); return '' }
  await assert.rejects(signInWithPowerShell({ run: closed, progress: () => {} }), /did not finish/)
})
