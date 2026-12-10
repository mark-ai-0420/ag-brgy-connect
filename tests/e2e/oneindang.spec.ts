import { expect, test, devices } from '@playwright/test'
import type { Browser, Page } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'

test.skip(process.env.VITE_ONEINDANG_EXERCISE !== '1', 'Requires the disposable OneIndang stack')
const url = process.env.VITE_SUPABASE_URL ?? ''
const accounts: Record<string, string> = process.env.ONEINDANG_PASSWORDS_FILE
  ? JSON.parse(readFileSync(process.env.ONEINDANG_PASSWORDS_FILE, 'utf8')) : {}
const key = process.env.VITE_SUPABASE_ANON_KEY ?? ''
const evidence = process.env.ONEINDANG_EVIDENCE
const demo = '/oneindang'
const daineId = '11111111-1111-1111-1111-111111111111'
const bunaId = 'c3a1d0e6-78d7-4705-b52f-996f3be10007'

async function login(page: Page, account: string) {
  await page.goto(demo)
  await page.getByLabel('Exercise email').fill(`${account}@oneindang.example`)
  await page.getByLabel('Exercise password').fill(accounts[account] ?? '')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByText(`${account}@oneindang.example`, { exact: true })).toBeVisible()
}

async function staff(browser: Browser, baseURL: string | undefined, account: string) {
  const context = await browser.newContext({ baseURL, viewport: { width: 1365, height: 900 } })
  try {
    const page = await context.newPage()
    await login(page, account)
    await page.getByRole('button', { name: 'Refresh queue' }).click()
    await expect(page.getByText('Queue refreshed.')).toBeVisible()
    return { context, page }
  } catch (error) {
    await context.close()
    throw error
  }
}

async function photo(page: Page, name: string, section?: string) {
  if (!evidence || test.info().repeatEachIndex !== 0) return
  if (section) await page.locator(section).evaluate(element => element.scrollIntoView({ block: 'start', behavior: 'instant' }))
  await page.screenshot({ path: join(evidence, `${name}.png`), animations: 'disabled' })
}

async function asAccount(account: string) {
  const password = accounts[account]
  if (!/^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/.test(url) || !password || !key) throw new Error('OneIndang tests require local exercise accounts')
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data, error } = await client.auth.signInWithPassword({ email: `${account}@oneindang.example`, password })
  if (error || !data.user) throw new Error(`Could not sign into the disposable ${account} account`)
  return { client, user: data.user }
}

function findReference(text: string | null) {
  const id = text?.match(/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/i)?.[0]
  if (!id) throw new Error('No immutable reference in the exercise receipt')
  return id
}

test('council approval: complaints follow confirmed service location and staff/attachment access stays scoped', async ({ page, browser, baseURL }, info) => {
  await login(page, 'resident')
  await expect(page.getByText('Home barangay: Daine I. Changing service location does not change your home.')).toBeVisible()
  const resident = await asAccount('resident')
  const profileBefore = await resident.client.from('profiles').select('barangay,barangay_id,residence_verified_at').eq('id', resident.user.id).single()
  expect(profileBefore.error).toBeNull()
  expect(profileBefore.data).toMatchObject({ barangay: 'daine_1', barangay_id: daineId })
  expect(profileBefore.data?.residence_verified_at).toBeTruthy()
  const daineTitle = `Daine streetlight practice ${info.repeatEachIndex}`
  const bunaTitle = `Buna road concern practice ${info.repeatEachIndex}`
  const location = page.getByLabel('Service location barangay')
  const title = page.getByLabel('Practice complaint title')
  const send = page.getByRole('button', { name: 'File practice complaint' })
  await location.selectOption({ label: 'Daine I' })
  await page.getByLabel('I confirm this barangay').check()
  await title.fill(daineTitle)
  await send.click()
  await expect(page.getByText(/sent to Daine I admin triage/)).toBeVisible()

  await location.selectOption({ label: 'Outside Indang' })
  await expect(send).toBeDisabled()
  await expect(page.getByText(/no queue for this exercise/)).toBeVisible()
  await location.selectOption({ label: 'Buna Lejos I' })
  await expect(page.getByLabel('I confirm this barangay')).not.toBeChecked()
  await page.getByLabel('I confirm this barangay').check()
  await title.fill(bunaTitle)
  await page.getByLabel('Add the public sample photo as a practice attachment').check()
  await send.click()
  const receipt = page.getByText(/sent to Buna Lejos I admin triage.*Sample attachment linked/)
  await expect(receipt).toBeVisible()
  const id = findReference(await receipt.textContent())
  const profileAfter = await resident.client.from('profiles').select('barangay,barangay_id,residence_verified_at').eq('id', resident.user.id).single()
  expect(profileAfter.error).toBeNull()
  expect(profileAfter.data).toEqual(profileBefore.data)
  const complaint = await resident.client.from('complaints').select('home_barangay_id,service_barangay_id').eq('id', id).single()
  expect(complaint.error).toBeNull()
  expect(complaint.data).toEqual({ home_barangay_id: daineId, service_barangay_id: bunaId })
  await photo(page, 'oneindang-complaint-receipt', '#requests')

  await location.selectOption('')
  await title.fill('Unconfirmed formal dispute exercise')
  await page.getByLabel('Formal dispute for venue review').check()
  await page.getByLabel('Add the public sample photo as a practice attachment').uncheck()
  await send.click()
  await expect(page.getByText(/Held for authorized venue review. No barangay was guessed/)).toBeVisible()

  const daine = await staff(browser, baseURL, 'daine-triage')
  try {
    await expect(daine.page.getByText(daineTitle, { exact: true })).toBeVisible()
    await expect(daine.page.getByText(bunaTitle, { exact: true })).toHaveCount(0)
    await daine.page.getByLabel('Check a complaint reference').fill(id)
    await daine.page.getByRole('button', { name: 'Check access' }).click()
    await expect(daine.page.getByText('Complaint unavailable for this account.')).toBeVisible()
    await photo(daine.page, 'oneindang-denied-complaint', '#requests')
  } finally { await daine.context.close() }
  const buna = await staff(browser, baseURL, 'buna-triage')
  try {
    const row = buna.page.getByRole('listitem').filter({ hasText: bunaTitle })
    await expect(row.getByText('pending · confirmed-service-jurisdiction')).toBeVisible()
    await row.getByRole('button', { name: 'Check assigned attachment' }).click()
    await expect(row.getByText('Assigned attachment is readable.')).toBeVisible()
    await photo(buna.page, 'oneindang-assigned-complaint', '#requests')
  } finally { await buna.context.close() }

  for (const account of ['daine-triage', 'daine-secretary', 'neighbor']) {
    const { client } = await asAccount(account)
    const read = await client.from('complaints').select('id').eq('id', id)
    expect(read.error).toBeNull()
    expect(read.data).toEqual([])
    const attachment = await client.storage.from('complaint-photos').download(`${id}-exercise.jpg`)
    expect(attachment.data).toBeNull()
    expect(attachment.error).toBeTruthy()
    const update = await client.from('complaints').update({ status: 'resolved' }).eq('id', id).select('id')
    expect(update.data ?? []).toEqual([])
  }
  const { client } = await asAccount('buna-triage')
  const row = await client.from('complaints').select('status').eq('id', id).single()
  expect(row.data?.status).toBe('pending')
})

test('council approval: secretary receives the verified-residence clearance, historic links stay valid, and practice staff acknowledges separately', async ({ page, context, browser, baseURL }) => {
  await context.grantPermissions(['geolocation'])
  await context.setGeolocation({ latitude: 14.1861, longitude: 120.8812, accuracy: 9 })
  await login(page, 'resident')
  await page.getByRole('button', { name: 'Check GPS availability' }).click()
  await expect(page.getByText(/no accepted boundary data/)).toBeVisible()
  const location = page.getByLabel('Service location barangay')
  const service = page.getByLabel('Exercise service')
  const requestClearance = page.getByRole('button', { name: 'Request practice clearance' })
  await location.selectOption({ label: 'Daine II' })
  await expect(page.getByRole('button', { name: 'File practice complaint' })).toBeDisabled()
  await service.selectOption('clearance')
  await expect(requestClearance).toBeEnabled()
  await service.selectOption('complaint')
  await location.selectOption({ label: 'Outside Indang' })
  await expect(page.getByRole('button', { name: 'File practice complaint' })).toBeDisabled()
  await service.selectOption('clearance')
  await expect(requestClearance).toBeEnabled()
  await requestClearance.click()
  const clearance = page.getByText(/sent to the Daine I secretary using verified residence/)
  await expect(clearance).toBeVisible()
  const reference = (await clearance.textContent())?.split(' ')[1]
  expect(reference).toBeTruthy()
  const secretary = await staff(browser, baseURL, 'daine-secretary')
  try {
    const row = secretary.page.getByRole('listitem').filter({ hasText: reference! })
    await expect(row.getByText('pending · verified-residence')).toBeVisible()
    await photo(secretary.page, 'oneindang-secretary-queue', '#requests')
  } finally { await secretary.context.close() }

  await page.getByLabel('Exercise service').selectOption('practice')
  await page.getByLabel('Practice incident barangay').selectOption({ label: 'Buna Lejos I' })
  await page.getByLabel('I confirm this barangay').check()
  await page.getByRole('button', { name: 'Send practice handoff' }).click()
  const receipt = page.getByText(/Practice receipt .*No alert or dispatch/)
  await expect(receipt).toBeVisible()
  const id = findReference(await receipt.textContent())
  const { client } = await asAccount('buna-triage')
  const refused = await client.rpc('acknowledge_oneindang_practice', { handoff_id: id })
  expect(refused.error).toBeNull()
  expect(refused.data).toBe(false)
  const responder = await staff(browser, baseURL, 'buna-practice')
  try {
    const row = responder.page.getByRole('listitem').filter({ hasText: id })
    await expect(row.getByText(/Manually confirmed · received/)).toBeVisible()
    await row.getByRole('button', { name: 'Acknowledge practice handoff' }).click()
    await expect(row.getByText(/practice acknowledgment/)).toBeVisible()
    await expect(responder.page.getByText('Practice handoff acknowledged. No help was dispatched.')).toBeVisible()
    await photo(responder.page, 'oneindang-practice-acknowledged', '#requests')
  } finally { await responder.context.close() }

  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('heading', { name: 'Sign in to OneIndang' })).toBeVisible()
  await page.getByLabel('Clearance reference').fill('BD1-8F3A29D1')
  await page.getByRole('button', { name: 'Track clearance' }).click()
  await expect(page.getByText('ready · Historic issuer: Barangay Daine 1')).toBeVisible()
  await photo(page, 'oneindang-historic-tracking', '#tracking')
  await page.goto('/verify/8f3a29d1-1234-4567-89ab-cdef01234567')
  await expect(page.getByText(/Historic issuer: Barangay Daine 1/i)).toBeVisible()
  await expect(page.getByText(/Local Employment Application|Approved and ready for claiming/)).toHaveCount(0)
})

test('council approval: responsive branding, GPS fallbacks, and signed-out offline 911', async ({ browser, baseURL, page }) => {
  await page.goto(demo)
  await expect(page).toHaveTitle('OneIndang | Municipal exercise')
  await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute('content', 'OneIndang')
  const manifestLink = page.locator('link[rel="manifest"]')
  await expect(manifestLink).toHaveAttribute('href', '/oneindang-manifest.webmanifest')
  const manifest = await (await page.request.get('/oneindang-manifest.webmanifest')).json()
  expect(manifest.name).toBe('OneIndang')
  expect(manifest.start_url).toBe(demo)
  await expect(page.getByRole('link', { name: 'Call 911' })).toHaveAttribute('href', 'tel:911')
  await expect(page.getByText('Showing 36 of 36 barangays', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: /^View exercise requests for/ })).toHaveCount(2)
  await expect(page.getByText('Emergency guidance is ready for offline use.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeEnabled()
  await photo(page, 'oneindang-portal-desktop')
  const search = page.getByLabel('Search by barangay name or PSGC code')
  await search.fill('Buna Lejos')
  await expect(page.getByText('Showing 2 of 36 barangays', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: /^View exercise requests for Buna Lejos I$/ })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Buna Lejos II' })).toBeVisible()
  await search.clear()
  await login(page, 'resident')
  await page.getByRole('button', { name: 'Check GPS availability' }).click()
  await expect(page.getByText(/GPS was denied or could not get a fix/)).toBeVisible({ timeout: 9000 })
  await page.context().grantPermissions(['geolocation'])
  await page.context().setGeolocation({ latitude: 14.1861, longitude: 120.8812, accuracy: 150 })
  await page.getByRole('button', { name: 'Check GPS availability' }).click()
  await expect(page.getByText(/GPS accuracy is too low/)).toBeVisible()
  await expect(page.getByLabel('Service location barangay')).toHaveValue('')
  await photo(page, 'oneindang-location-fallback', '#requests')

  const mobile = await browser.newContext({ ...devices['iPhone 13'], baseURL })
  try {
    const device = await mobile.newPage()
    await device.goto(demo)
    await expect(device.getByRole('heading', { name: 'OneIndang', exact: true })).toBeVisible()
    await expect(device.getByText('Emergency guidance is ready for offline use.')).toBeVisible()
    await expect(device.getByRole('button', { name: 'Sign in', exact: true })).toBeEnabled()
    await expect(device.getByRole('link', { name: 'Call 911' })).toBeVisible()
    await expect(device.getByRole('heading', { name: 'Sign in to OneIndang' })).toBeVisible()
    expect(await device.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    await photo(device, 'oneindang-portal-mobile')
    await device.evaluate(() => navigator.serviceWorker.ready)
    await expect.poll(() => device.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)
    const cached = await device.evaluate(async () => (await (await caches.open('oneindang-offline-v1')).keys()).map(request => new URL(request.url).pathname).sort())
    expect(cached).toEqual(['/oneindang-icon.svg', '/oneindang-manifest.webmanifest', '/oneindang-offline.html'])
    await mobile.setOffline(true)
    await device.reload({ waitUntil: 'domcontentloaded' })
    await expect(device.getByText('911', { exact: true })).toBeVisible()
    await expect(device.getByText(/not live dispatch/i)).toBeVisible()
    await photo(device, 'oneindang-offline-mobile')
  } finally { await mobile.close() }
})

test('DBA hold: practice handoff grants expose only receipts and permit one acknowledgment by the assigned role', async () => {
  const owner = await asAccount('resident')
  const { client: neighbor, user: neighborUser } = await asAccount('neighbor')
  const { client: noIdentity, user: noIdentityUser } = await asAccount('without-identity')
  const { client: wrongRole } = await asAccount('buna-triage')
  const { client: wrongBarangay } = await asAccount('daine-practice')
  const { client: practice } = await asAccount('buna-practice')
  const anon = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const table = 'oneindang_practice_handoffs'
  const receipt = 'id, created_at, acknowledged_at'
  const add = await owner.client.from(table).insert({ resident_id: owner.user.id }).select(receipt).single()
  expect(add.error).toBeNull()
  expect(add.data?.acknowledged_at).toBeNull()
  const id = add.data!.id
  const own = await owner.client.from(table).select(receipt).eq('id', id).single()
  expect(own.data?.id).toBe(id)
  const noPrivateFields = await owner.client.from(table).select('resident_id, acknowledged_by').eq('id', id)
  expect(noPrivateFields.error?.code).toBe('42501')
  expect(noPrivateFields.data).toBeNull()

  for (const client of [neighbor, noIdentity, wrongRole, wrongBarangay]) {
    const result = await client.from(table).select(receipt).eq('id', id)
    expect(result.error).toBeNull()
    expect(result.data).toEqual([])
    const denied = await client.rpc('acknowledge_oneindang_practice', { handoff_id: id })
    expect(denied.error).toBeNull()
    expect(denied.data).toBe(false)
  }
  const anonymousRead = await anon.from(table).select(receipt).eq('id', id)
  expect(anonymousRead.error?.code).toBe('42501')
  expect(anonymousRead.data).toBeNull()
  const anonymousAck = await anon.rpc('acknowledge_oneindang_practice', { handoff_id: id })
  expect(anonymousAck.error?.code).toBe('42501')
  expect(anonymousAck.data).toBeNull()

  const forgedOwner = await owner.client.from(table).insert({ resident_id: neighborUser.id })
  expect(forgedOwner.error?.code).toBe('42501')
  const missingIdentity = await noIdentity.from(table).insert({ resident_id: noIdentityUser.id })
  expect(missingIdentity.error?.code).toBe('42501')
  const protectedInsert = await owner.client.from(table).insert({ resident_id: owner.user.id, acknowledged_at: '2026-12-09T00:00:00Z' })
  expect(protectedInsert.error?.code).toBe('42501')
  const protectedUpdate = await practice.from(table).update({ acknowledged_at: '2026-12-09T00:00:00Z' }).eq('id', id)
  expect(protectedUpdate.error?.code).toBe('42501')
  const residentAck = await owner.client.rpc('acknowledge_oneindang_practice', { handoff_id: id })
  expect(residentAck.data).toBe(false)
  const ack = await practice.rpc('acknowledge_oneindang_practice', { handoff_id: id })
  expect(ack.error).toBeNull()
  expect(ack.data).toBe(true)
  const acknowledged = await owner.client.from(table).select(receipt).eq('id', id).single()
  expect(acknowledged.data?.acknowledged_at).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  const replay = await practice.rpc('acknowledge_oneindang_practice', { handoff_id: id })
  expect(replay.data).toBe(false)
  const stillAcknowledged = await owner.client.from(table).select(receipt).eq('id', id).single()
  expect(stillAcknowledged.data).toEqual(acknowledged.data)
})
