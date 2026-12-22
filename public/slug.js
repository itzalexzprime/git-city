const LINK = /^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/|git@github\.com:)/i
const SLUG = /^[a-z0-9_][a-z0-9_-]*\/(?!\.{1,2}$)[a-z0-9_.-]+$/i

// "owner/repo" from a typed name or a pasted GitHub link, or null. Shared by the page and the server.
export function parseSlug(text) {
  if (typeof text !== 'string') return null
  const typed = text.trim()
  const link = LINK.test(typed)
  const path = typed.replace(LINK, '').replace(link ? /[?#].*$/ : /$^/, '')
  const parts = path.replace(/\/$/, '').split('/')
  const slug = (link ? parts.slice(0, 2) : parts).join('/').replace(/\.git$/, '')
  return SLUG.test(slug) ? slug : null
}
