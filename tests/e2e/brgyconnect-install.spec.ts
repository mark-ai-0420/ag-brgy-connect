import { devices, expect, test, type Locator } from '@playwright/test'

async function expectUncovered(button: Locator, state: string) {
  const coveredPoints = await button.evaluate((element) => {
    const { left, right, top, bottom } = element.getBoundingClientRect()
    // Sample inside the rounded corners as well as the center: a center click alone missed the launcher overlap.
    const points = [[left + 8, top + 8], [right - 8, top + 8],
      [left + 8, bottom - 8], [right - 8, bottom - 8], [(left + right) / 2, (top + bottom) / 2]]
    return points.filter(([x, y]) => !element.contains(document.elementFromPoint(x, y)))
  })
  expect.soft(coveredPoints, `Install App hit area with ${state}`).toEqual([])
}

test.describe('BrgyConnect install action with Ka-Daine (install overlap follow-up)', () => {
  for (const variant of [
    { name: 'desktop keyboard', viewport: { width: 1365, height: 900 }, touch: false },
    { name: 'mobile touch', viewport: devices['iPhone 13'].viewport, touch: true },
    { name: 'short landscape touch', viewport: { width: 667, height: 375 }, touch: true },
  ]) {
    test.describe(variant.name, () => {
      test.use({ viewport: variant.viewport, hasTouch: variant.touch, isMobile: variant.touch })

      test('keeps Install App actionable with chat closed or open', async ({ page }) => {
        await page.emulateMedia({ reducedMotion: 'reduce' })
        await page.goto('/emergency')
        const launcher = page.getByRole('button', { name: 'Chat with Ka-Daine AI Resident Assistant' })
        const banner = page.getByRole('complementary', { name: 'PWA install prompt' })
        const install = banner.getByRole('button', { name: 'Install App' })
        // Drive the public browser event after hydration without installing anything on the test machine.
        await page.waitForFunction(() => !window.dispatchEvent(Object.assign(
          new Event('beforeinstallprompt', { cancelable: true }), {
            prompt: async () => { document.documentElement.dataset.installRequested = 'true' },
            userChoice: Promise.resolve({ outcome: 'dismissed' }),
          },
        )))
        await expect(launcher).toBeVisible()
        await expect(install).toBeVisible()
        await expectUncovered(install, 'the chat launcher')

        await launcher.click()
        const chat = page.getByRole('dialog', { name: 'Ka-Daine AI Resident Assistant Chat' })
        await expect(chat).toBeVisible()
        await expectUncovered(install, 'the open chat panel')
        const composer = chat.getByRole('textbox', { name: 'Type your question for Ka-Daine' })
        const composerReceivesInput = await composer.evaluate((element) => {
          const { left, top, height } = element.getBoundingClientRect()
          return document.elementFromPoint(left + 12, top + height / 2) === element
        })
        expect(composerReceivesInput, 'the chat composer is not clipped').toBe(true)
        const lastSuggestion = chat.getByRole('button', { name: 'Emergency Hotlines', exact: true })
        await lastSuggestion.click({ trial: true, timeout: 3000 })
        if (variant.touch) {
          await install.tap({ timeout: 3000 })
        } else {
          await banner.getByRole('button', { name: 'Maybe Later' }).focus()
          await page.keyboard.press('Tab')
          await expect(install).toBeFocused()
          await page.keyboard.press('Enter')
        }
        await expect(page.locator('html')).toHaveAttribute('data-install-requested', 'true')
        await expect(banner).toBeHidden()
        await expect(chat).toBeVisible()
      })
    })
  }
})
