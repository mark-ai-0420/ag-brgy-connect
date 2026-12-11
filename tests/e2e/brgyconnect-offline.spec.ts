import { expect, test, type Page } from '@playwright/test'

async function activatePortalWorker(page: Page) {
  await page.evaluate(async () => { await navigator.serviceWorker.register('/sw.js') })
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.state)).toBe('activated')
}

test.describe('BrgyConnect offline access (README policy)', () => {
  test('activation removes the two shipped legacy caches, not the OneIndang cache', async ({ page }) => {
    await page.goto('/robots.txt')
    await page.evaluate(async () => {
      await (await caches.open('brgyconnect-v1')).add('/logo.jpg')
      await (await caches.open('brgyconnect-v2')).add('/manifest.json')
      await (await caches.open('oneindang-offline-v1')).add('/oneindang-offline.html')
    })

    await activatePortalWorker(page)

    const saved = await page.evaluate(async () => {
      const names = await caches.keys()
      const exercise = await caches.match('/oneindang-offline.html', { cacheName: 'oneindang-offline-v1' })
      return { names: names.sort(), exercise: exercise?.status }
    })
    expect(saved).toEqual({ names: ['brgyconnect-public-v3', 'oneindang-offline-v1'], exercise: 200 })
  })

  test('only named public files are available offline, including the 911 fallback', async ({ page, context }) => {
    await page.goto('/robots.txt')
    await activatePortalWorker(page)

    const tracking = await page.goto('/track')
    expect(tracking?.status()).toBe(200)
    expect(tracking?.fromServiceWorker()).toBe(false)

    const emergency = await page.goto('/emergency')
    expect(emergency?.status()).toBe(200)
    await expect(page.getByRole('heading', { name: 'Emergency Hotlines & Disaster Response' })).toBeVisible()

    const networkOnly = ['/manifest.json?source=pwa', '/seed-images/medical.jpg']
    const responses = Promise.all(networkOnly.map((path) => page.waitForResponse((response) =>
      response.url().endsWith(path) && response.request().resourceType() === 'fetch'
    )))
    await page.evaluate((paths) => Promise.all(paths.map(async (path) => {
      await (await fetch(path, { cache: 'no-store' })).arrayBuffer()
    })), networkOnly)
    for (const response of await responses) {
      expect(response.status()).toBe(200)
      expect(response.fromServiceWorker()).toBe(false)
    }

    await context.setOffline(true)
    const offline = await page.reload()
    expect(offline?.fromServiceWorker()).toBe(true)
    await expect(page.getByRole('heading', { name: 'Emergency guidance offline' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Call 911' })).toHaveAttribute('href', 'tel:911')

    const cache = await page.evaluate(async () => {
      const requests = await (await caches.open('brgyconnect-public-v3')).keys()
      const offlineStatus = async (path: string) =>
        fetch(path, { cache: 'no-store' }).then((response) => response.status, () => null)
      return {
        keys: requests.map(({ url }) => new URL(url).pathname + new URL(url).search).sort(),
        logo: await offlineStatus('/logo.jpg'),
        manifest: await offlineStatus('/manifest.json'),
        tracking: await offlineStatus('/track'),
      }
    })
    expect(cache).toEqual({
      keys: ['/emergency-offline.html', '/logo.jpg', '/manifest.json'],
      logo: 200,
      manifest: 200,
      tracking: null,
    })
  })
})
