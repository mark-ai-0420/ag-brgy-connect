const CACHE_NAME = 'brgyconnect-public-v3'
const LEGACY_CACHES = new Set(['brgyconnect-v1', 'brgyconnect-v2'])
const OFFLINE_EMERGENCY = '/emergency-offline.html'
const PUBLIC_ASSETS = new Set(
  ['/logo.jpg', '/manifest.json', OFFLINE_EMERGENCY].map((path) => new URL(path, self.location.origin).href)
)

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME)
    // Only the install can write to this cache. Never store a response to a portal request.
    await cache.addAll(Array.from(PUBLIC_ASSETS, (url) => new Request(url, {
      cache: 'reload',
      credentials: 'omit',
      redirect: 'error',
    })))
    await self.skipWaiting()
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(keys.filter((key) => LEGACY_CACHES.has(key)).map((key) => caches.delete(key)))
    await self.clients.claim()
  })())
})

async function emergencyNavigation(request) {
  try {
    return await fetch(request)
  } catch (error) {
    const cache = await caches.open(CACHE_NAME)
    const fallback = await cache.match(OFFLINE_EMERGENCY)
    if (fallback) return fallback
    throw error
  }
}

async function publicAsset(request) {
  const cache = await caches.open(CACHE_NAME)
  // Look up the install URL so browser-added image headers cannot miss a fixed public asset.
  return await cache.match(request.url) ?? fetch(request)
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  if (request.mode === 'navigate') {
    if (url.pathname === '/emergency' || url.pathname === '/emergency/') {
      event.respondWith(emergencyNavigation(request))
    }
    return
  }

  if (PUBLIC_ASSETS.has(url.href) && !request.headers.has('Authorization') && !request.headers.has('Range')) {
    event.respondWith(publicAsset(request))
  }
})
