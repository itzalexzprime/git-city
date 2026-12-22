// Used on the website instead of public/open.js. The cities were built beforehand.
export const CAN_DOWNLOAD = false

const load = async (path) => {
  const response = await fetch(path)
  if (!response.ok) throw new Error('The city could not be loaded. Check your connection, then reload this page.')
  return response.json()
}
const cities = load('cities.json')
cities.catch(() => {})

const find = async (repo) => (await cities).find((c) => c.name.toLowerCase() === repo.toLowerCase())

export async function loadCity(repo) {
  const city = repo ? await find(repo) : (await cities)[0]
  return city ? load(city.file) : null
}

export async function openRepo(repo) {
  try {
    if (await find(repo)) return { done: repo }
    return { error: `${repo} is not on this website.` }
  } catch (error) {
    return { error: error.message }
  }
}

export async function loadList(name) {
  try {
    return { repos: name === 'saved' ? await cities : [] }
  } catch (error) {
    return { repos: [], error: error.message }
  }
}
