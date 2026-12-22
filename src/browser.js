import { spawn } from 'node:child_process'

export function openBrowser(url) {
  const [file, args] = process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]]
  spawn(file, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref()
}
