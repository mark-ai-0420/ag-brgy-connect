const CACHE_NAME = 'oneindang-offline-v1'
const OFFLINE_PAGE = '/oneindang-offline.html'
const BRAND_ASSETS = ['/oneindang-icon.svg', '/oneindang-manifest.webmanifest']
const SCOPE_PATH = '/oneindang'

self.addEventListener('install', (event) => {
  const assets = [OFFLINE_PAGE, ...BRAND_ASSETS].map((path) => new Request(path, {
    cache: 'reload',
    credentials: 'omit',
    redirect: 'error',
  }))
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(assets)))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

async function navigate(request) {
  try {
    return await fetch(request, { cache: 'no-store', redirect: 'manual' })
  } catch (networkError) {
    const cache = await caches.open(CACHE_NAME)
    const fallback = await cache.match(OFFLINE_PAGE)
    if (fallback) return fallback
    throw networkError
  }
}

function isExercisePath(path) {
  return path === SCOPE_PATH || path.startsWith(`${SCOPE_PATH}/`)
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  if (request.mode === 'navigate') {
    if (isExercisePath(url.pathname)) event.respondWith(navigate(request))
    return
  }

  // A controlled document can request URLs outside its scope; only its exact branding URLs are ours.
  if (!BRAND_ASSETS.some((path) => url.href === new URL(path, self.location.origin).href)) return

  event.respondWith((async () => {
    const client = event.clientId ? await self.clients.get(event.clientId) : null
    if (!client || !isExercisePath(new URL(client.url).pathname)) return fetch(request)
    const cache = await caches.open(CACHE_NAME)
    return await cache.match(request) ?? fetch(request, { redirect: 'error' })
  })())
})
