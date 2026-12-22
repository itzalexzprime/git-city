// A file is { names: [[commit, path]], events: [[commit, lines, isFix]] }, both in commit order.
// lines === -1 means the file was deleted in that commit; HIDDEN means it is binary from there on.
export const HIDDEN = -2
export const FIRE_COMMITS = 10
export const LIT_COMMITS = 25

function lastAtOrBefore(list, k) {
  let lo = 0
  let hi = list.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (list[mid][0] <= k) lo = mid + 1
    else hi = mid
  }
  return lo - 1
}

export function stateAt(file, k) {
  const at = lastAtOrBefore(file.events, k)
  if (at < 0 || file.events[at][1] === HIDDEN) {
    return { born: false, alive: false, path: file.names[Math.max(0, lastAtOrBefore(file.names, k))][1], lines: 0, changes: 0, fixes: 0, heat: 0, lit: 0, last: -1 }
  }
  const [last, lines] = file.events[at]
  const alive = lines >= 0
  let fixes = 0
  let lastFix = -Infinity
  for (let i = 0; i <= at; i++) {
    if (!file.events[i][2]) continue
    fixes++
    lastFix = file.events[i][0]
  }
  return {
    born: true,
    alive,
    path: file.names[Math.max(0, lastAtOrBefore(file.names, k))][1],
    lines: alive ? lines : 0,
    changes: at + 1,
    fixes,
    heat: alive ? Math.max(0, 1 - (k - lastFix) / FIRE_COMMITS) : 0,
    lit: alive ? Math.max(0, 1 - (k - last) / LIT_COMMITS) : 0,
    last,
  }
}
