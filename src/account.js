import * as browser from './browser.js'
import { command } from './command.js'
import { explain, isMissing, isSignedOut } from './repo.js'

const DEVICE_PAGE = 'https://github.com/login/device'
const LOGIN = ['auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--skip-ssh-key', '--web']

// The server hides prompts from gh, but in a window of its own somebody is there to answer them.
const WINDOW_SCRIPT = [
  'Remove-Item Env:GH_PROMPT_DISABLED -ErrorAction Ignore',
  `gh ${LOGIN.join(' ')}`,
  '$code = $LASTEXITCODE',
  "if ($code) { Read-Host 'The sign-in did not finish. Press Enter to close' }",
  'exit $code',
].join('; ')
const WINDOW = ['/v:on', '/c', 'start', 'Git City sign-in', '/wait', 'powershell', '-NoProfile', '-Command', WINDOW_SCRIPT, '&', 'exit', '!errorlevel!']

const askLogin = async (run) => (await run('gh', ['api', 'user', '--jq', '.login'])).trim()

// { login: name }, { login: null } when signed out, or {} when GitHub cannot be asked.
export async function getAccount(run = command) {
  try {
    return { login: await askLogin(run) }
  } catch (error) {
    return isSignedOut(error.message) || isMissing(error.message) ? { login: null } : {}
  }
}

function explainLogin(message) {
  if (isMissing(message)) return 'Signing in needs the GitHub CLI. Install it from https://cli.github.com, restart Git City, then press the button again.'
  const token = /\b(GH_TOKEN|GITHUB_TOKEN)\b/.exec(message)?.[1]
  if (token) return `This computer already sets a login through ${token}. Remove ${token} from your environment, restart Git City, then press the button again.`
  if (/expired/i.test(message)) return 'The code expired. Press the button to get a new one.'
  if (/access_denied/.test(message)) return 'The sign-in was declined on GitHub.'
  // The code is of no use any more, so it must not be shown again.
  const rest = message.replace(/^cmd failed: */, '')
  return explain(rest.split('\n').filter((line) => !/one-time code|^Open this URL/i.test(line)).join('\n') || 'The sign-in did not finish. Press the button to try again.')
}

// Lets gh do the whole login: it gets a one-time code, copies it, waits for the approval on GitHub
// and keeps the login in the system's password store. Git City never sees a password or a token.
export async function signIn({ signal, progress, run = command, openBrowser = browser.openBrowser }) {
  let shown = false
  const watch = (text) => {
    const code = /one-time code[^\n]*?\b([0-9A-Z]{4}-[0-9A-Z]{4})\b.*\n/i.exec(text)
    if (!code || shown) return
    shown = true
    progress({ code: code[1], copied: /copied/i.test(code[0]) })
    openBrowser(DEVICE_PAGE)
  }
  try {
    await run('gh', LOGIN, { signal, watch })
    return await askLogin(run)
  } catch (error) {
    throw new Error(explainLogin(error.message))
  }
}

// The same login in a visible PowerShell window. Windows only.
export async function signInWithPowerShell({ signal, progress, run = command }) {
  try {
    await run('gh', ['--version'], { signal })
    progress({ window: true })
    await run('cmd', WINDOW, { signal })
    return await askLogin(run)
  } catch (error) {
    throw new Error(explainLogin(error.message))
  }
}
