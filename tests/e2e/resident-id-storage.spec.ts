import { expect, test, type Page } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const passwordsFile = process.env.ONEINDANG_PASSWORDS_FILE
const evidence = process.env.ONEINDANG_EVIDENCE
const legacyKey = 'cached_resident_id_profile'
const residentName = 'Exercise resident'
const neighborName = 'Exercise neighbor'

test.skip(process.env.VITE_ONEINDANG_EXERCISE !== '1' || !passwordsFile, 'Requires disposable resident accounts')
test.use({ video: evidence ? { mode: 'on', size: { width: 1280, height: 720 } } : 'off' })

function account(name: 'resident' | 'neighbor') {
  if (!passwordsFile) throw new Error('No disposable account credentials')
  const passwords: Record<string, string> = JSON.parse(readFileSync(passwordsFile, 'utf8'))
  return { email: `${name}@oneindang.example`, password: passwords[name] }
}

function card(page: Page) {
  return page.locator('section').filter({ has: page.getByRole('heading', { name: 'Digital Resident Identity Card' }) })
}

async function signIn(page: Page, name: 'resident' | 'neighbor') {
  await page.goto('/auth/sign-in')
  const submit = page.getByRole('button', { name: 'Sign In to BrgyConnect' })
  await expect(submit).toBeEnabled()
  const { email, password } = account(name)
  await page.getByLabel('Email address').fill(email)
  await page.getByLabel('Account password').fill(password)
  await submit.click()
  await expect(card(page).getByText(name === 'resident' ? residentName : neighborName, { exact: true })).toBeVisible()
}

async function legacyProfile() {
  const url = process.env.VITE_SUPABASE_URL ?? ''
  if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(url)) throw new Error('Expected a disposable loopback Supabase instance')
  const supabase = createClient(url, process.env.VITE_SUPABASE_ANON_KEY ?? '', {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data, error } = await supabase.auth.signInWithPassword(account('resident'))
  if (error || !data.user) throw new Error('Could not sign into the disposable resident account')
  const result = await supabase.from('profiles').select('id, full_name, purok, barangay, avatar_url, phone, address, created_at, email').eq('id', data.user.id).single()
  if (result.error) throw new Error('Could not read the disposable resident profile')
  return result.data
}

function readStorage(page: Page) {
  return page.evaluate(key => ({ cachedId: localStorage.getItem(key), theme: localStorage.getItem('theme') }), legacyKey)
}

test('resident ID storage policy: purge only the shipped profile and leave no ID after sign-out', async ({ page, context }, info) => {
  const profile = await legacyProfile()
  await page.goto('/robots.txt')
  await page.evaluate(({ key, profile }) => {
    localStorage.setItem(key, JSON.stringify(profile))
    localStorage.setItem('theme', 'light')
  }, { key: legacyKey, profile })
  await page.goto('/auth/sign-in')
  await expect.poll(() => readStorage(page)).toEqual({ cachedId: null, theme: 'light' })
  console.log('Signed-out portal startup removed the old profile without changing the theme preference.')

  await signIn(page, 'resident')
  expect(await readStorage(page)).toEqual({ cachedId: null, theme: 'light' })
  if (evidence && info.repeatEachIndex === 0) {
    await card(page).screenshot({ path: join(evidence, 'after-desktop.png'), animations: 'disabled' })
    await page.setViewportSize({ width: 390, height: 1240 })
    await expect(page.getByText('Signed in successfully! Welcome back.')).toBeHidden()
    await card(page).evaluate(element => element.scrollIntoView({ block: 'center', behavior: 'instant' }))
    await card(page).screenshot({ path: join(evidence, 'after-mobile.png'), animations: 'disabled' })
    await page.setViewportSize({ width: 1365, height: 900 })
  }

  const otherTab = await context.newPage()
  const response = await otherTab.goto('/dashboard')
  expect(response?.headers()['cache-control']).toContain('no-store')
  await expect(card(otherTab).getByText(residentName, { exact: true })).toBeVisible()
  if (evidence && info.repeatEachIndex === 0) {
    await card(otherTab).evaluate(element => element.scrollIntoView({ block: 'center', behavior: 'instant' }))
  }
  await page.getByRole('button', { name: 'User account menu' }).click()
  await page.getByRole('button', { name: 'Sign Out', exact: true }).click()
  await expect(card(page)).toHaveCount(0)
  await expect(card(otherTab)).toHaveCount(0)
  await expect(otherTab.getByText(residentName, { exact: true })).toHaveCount(0)
  expect(await readStorage(otherTab)).toEqual({ cachedId: null, theme: 'light' })
  await otherTab.reload()
  await expect(otherTab).toHaveURL(/\/auth\/sign-in/)
  if (evidence && info.repeatEachIndex === 0) {
    const video = otherTab.video()
    await otherTab.close()
    await video?.saveAs(info.outputPath('session-transition.webm'))
  }
  console.log('The other dashboard tab removed the card before reload and redirected to sign-in on reload.')
})

test('resident ID storage policy: an already-open dashboard switches to the current resident', async ({ page, context }) => {
  await signIn(page, 'resident')
  const otherTab = await context.newPage()
  await otherTab.goto('/dashboard')
  await expect(card(otherTab).getByText(residentName, { exact: true })).toBeVisible()
  await signIn(page, 'neighbor')
  await expect(card(otherTab).getByText(neighborName, { exact: true })).toBeVisible()
  await expect(card(otherTab).getByText(residentName, { exact: true })).toHaveCount(0)
  expect((await readStorage(otherTab)).cachedId).toBeNull()
  console.log('Signing in as the other resident replaced the open dashboard card without a reload.')
})

test.describe('resident ID photo updates', () => {
  // The disposable stack uses a second HTTP loopback origin instead of the hosted HTTPS storage origin.
  test.use({ bypassCSP: true })

  test('resident ID storage policy: an upload started by one account cannot change the next account photo', async ({ page, context }) => {
    await signIn(page, 'resident')
    const file = card(page).locator('input[type=file]')
    const sample = join(process.cwd(), 'public/logo.jpg')
    await file.setInputFiles(sample)
    await expect(page.getByText('Resident ID Photo updated!', { exact: true })).toBeVisible()
    await expect(card(page).getByAltText(residentName, { exact: true })).toBeVisible()
    expect((await readStorage(page)).cachedId).toBeNull()

    let resolveUpload!: (status: number) => void
    let releaseUpload!: () => void
    const uploaded = new Promise<number>(resolve => { resolveUpload = resolve })
    const release = new Promise<void>(resolve => { releaseUpload = resolve })
    await page.route('**/storage/v1/object/avatars/**', async route => {
      if (route.request().method() !== 'POST') {
        await route.continue()
        return
      }
      const response = await route.fetch()
      resolveUpload(response.status())
      await release
      await route.fulfill({ response })
    })

    try {
      await file.setInputFiles(sample)
      expect(await uploaded).toBe(200)
      const otherTab = await context.newPage()
      await signIn(otherTab, 'neighbor')
      await expect(card(page).getByText(neighborName, { exact: true })).toBeVisible()
    } finally {
      releaseUpload()
    }
    await expect(page.getByText('Sign in to the same resident account before updating its photo')).toBeVisible()
    await page.reload()
    await expect(card(page).getByText(neighborName, { exact: true })).toBeVisible()
    await expect(card(page).getByAltText(neighborName, { exact: true })).toHaveCount(0)
    console.log('The original resident could update their own photo without browser persistence; the late upload was rejected after switching accounts.')
  })
})

test('resident ID storage policy: idle expiry also removes the open card', async ({ page, context }) => {
  await page.clock.install()
  await signIn(page, 'resident')
  const otherTab = await context.newPage()
  await otherTab.goto('/dashboard')
  await expect(card(otherTab).getByText(residentName, { exact: true })).toBeVisible()
  await page.clock.fastForward(25 * 60 * 1000 + 1000)
  await expect(page.getByRole('dialog', { name: 'Session Expiring Soon' })).toBeVisible()
  await page.clock.runFor(5 * 60 * 1000)
  await expect(page).toHaveURL(/\/auth\/sign-in/)
  await expect(card(otherTab)).toHaveCount(0)
  expect((await readStorage(otherTab)).cachedId).toBeNull()
  console.log('The idle timeout navigated to sign-in and cleared the card in the other tab.')
})
