import { randomUUID } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import pg from 'pg'

const { Client } = pg
const root = fileURLToPath(new URL('../../', import.meta.url))
const migrationDir = join(root, 'supabase/migrations')
const DAINE_I = '11111111-1111-1111-1111-111111111111'
const DAINE_II = '22222222-2222-2222-2222-222222222222'

function migrations(exceptLast = false) {
  const files = readdirSync(migrationDir)
    .filter((name) => name.endsWith('.sql'))
    .sort()
  return exceptLast ? files.slice(0, -1) : files
}

async function apply(client, relativePath) {
  let sql = readFileSync(join(root, relativePath), 'utf8')
  // Isolated Postgres has no pg_net package. The harness supplies a no-network stand-in.
  sql = sql.replace(/create extension if not exists pg_net;/i, 'SELECT 1;')
  // Postgres cannot use an enum value added in the same transaction.
  if (relativePath.endsWith('20240130000001_pluggable_barangays_schema.sql')) {
    await client.query(`ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'super_admin'`)
  }
  await client.query(sql)
}

async function applyMigrations(client, files) {
  for (const file of files) {
    try {
      if (file === '20240103000001_promote_admin.sql') {
        await client.query(
          `INSERT INTO auth.users (id, email, raw_user_meta_data)
           VALUES ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'markhersonhuelgas@gmail.com', '{}'::jsonb)
           ON CONFLICT (id) DO NOTHING`
        )
      }
      await apply(client, join('supabase/migrations', file))
    } catch (error) {
      throw new Error(`${file}: ${error.message}`, { cause: error })
    }
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message)
}

async function asUser(client, userId, role, fn, commit = false) {
  await client.query('BEGIN')
  await client.query(`SET LOCAL ROLE ${role}`)
  await client.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [userId || ''])
  try {
    const result = await fn()
    if (commit) await client.query('COMMIT')
    else await client.query('ROLLBACK')
    return result
  } catch (error) {
    await client.query('ROLLBACK')
    throw error
  }
}

async function freshChecks(client) {
  const registry = await client.query(
    `SELECT id::text, psgc_code, is_active FROM public.barangays WHERE id IN ($1, $2) ORDER BY id`,
    [DAINE_I, DAINE_II]
  )
  const byId = new Map(registry.rows.map((row) => [row.id, row]))
  assert(byId.get(DAINE_I)?.psgc_code === '0402110012', 'Daine I PSGC was not 0402110012')
  assert(byId.get(DAINE_II)?.psgc_code === '0402110033', 'Daine II PSGC was not 0402110033')
  assert(byId.get(DAINE_I)?.is_active === true, 'Daine I rollout flag changed')
  assert(byId.get(DAINE_II)?.is_active === true, 'Daine II rollout flag changed')

  const resident = 'b1000000-0000-0000-0000-000000000001'
  const other = 'b2000000-0000-0000-0000-000000000001'
  await client.query(`SELECT set_config('private.residence_verify', 'on', false)`)
  await client.query(
    `UPDATE public.profiles
     SET barangay = 'daine_1', barangay_id = $2, residence_verified_at = timezone('utc', now())
     WHERE id = $1`,
    [resident, DAINE_I]
  )
  await client.query(`SELECT set_config('private.residence_verify', '', false)`)
  const verified = await client.query(
    `SELECT residence_verified_at FROM public.profiles WHERE id = $1`,
    [resident]
  )
  assert(verified.rows[0].residence_verified_at != null, 'staff verification did not stick')
  const unverified = 'b3000000-0000-0000-0000-000000000003'
  await client.query(
    `INSERT INTO auth.users (id, email, raw_user_meta_data)
     VALUES ($1, 'unverified@example.test', '{}')
     ON CONFLICT (id) DO NOTHING`,
    [unverified]
  )
  await client.query(
    `INSERT INTO public.profiles (id, full_name, barangay, barangay_id)
     VALUES ($1, 'Unverified Resident', 'daine_1', $2)
     ON CONFLICT (id) DO UPDATE
     SET barangay = 'daine_1', barangay_id = $2, residence_verified_at = NULL`,
    [unverified, DAINE_I]
  )
  await client.query(`UPDATE public.profiles SET barangay = 'unknown-place', barangay_id = NULL WHERE id = $1`, [
    other,
  ])

  const device = await client.query(
    `INSERT INTO public.document_requests (requester_id, document_type, purpose, notes, status, barangay, barangay_id, control_number)
     VALUES ($1, 'barangay_clearance', 'private purpose', 'private note', 'pending', 'daine_2', $2, 'RES-DAINE-I')
     RETURNING id::text, barangay, residence_barangay_id::text, routing_status`,
    [resident, DAINE_II]
  )
  assert(device.rows[0].residence_barangay_id === DAINE_I, 'clearance followed the submitted unit instead of residence')
  assert(device.rows[0].barangay === 'daine_1', 'new clearance kept the device marker as issuer')
  assert(device.rows[0].routing_status === 'canonical', 'verified residence was not canonical')

  const signupDefault = await client.query(
    `INSERT INTO public.document_requests (requester_id, document_type, purpose, status, barangay, barangay_id)
     VALUES ($1, 'barangay_clearance', 'signup default', 'pending', 'daine_1', $2)
     RETURNING residence_barangay_id::text, routing_status, barangay`,
    [unverified, DAINE_I]
  )
  assert(signupDefault.rows[0].routing_status === 'held', 'signup default residence was treated as verified')
  assert(signupDefault.rows[0].residence_barangay_id == null, 'signup default residence was assigned')

  const held = await client.query(
    `INSERT INTO public.document_requests (requester_id, document_type, purpose, status, barangay, barangay_id)
     VALUES ($1, 'barangay_clearance', 'held purpose', 'pending', 'daine_1', $2)
     RETURNING residence_barangay_id::text, routing_status, barangay`,
    [other, DAINE_I]
  )
  assert(held.rows[0].routing_status === 'held', 'ambiguous residence was not held')
  assert(held.rows[0].residence_barangay_id == null, 'ambiguous residence was assigned')
  assert(held.rows[0].barangay == null, 'ambiguous clearance kept a device issuer')

  const complaint = await client.query(
    `INSERT INTO public.complaints (complainant_id, title, category, description, barangay, barangay_id, status)
     VALUES ($1, 'Street light', 'Street Lights & Infra', 'Lamp out on the corner', 'daine_1', $2, 'pending')
     RETURNING id::text, service_barangay_id::text, routing_status`,
    [resident, DAINE_II]
  )
  const complaintId = complaint.rows[0].id
  assert(complaint.rows[0].service_barangay_id === DAINE_I, 'ordinary complaint did not follow the verified marker')
  assert(complaint.rows[0].routing_status === 'canonical', 'verified complaint was not canonical')

  const assignment = await client.query(
    `SELECT count(*)::int AS n FROM public.routing_events
     WHERE record_kind = 'complaint' AND record_id = $1 AND event_kind = 'assignment'`,
    [complaintId]
  )
  assert(assignment.rows[0].n === 1, 'assignment event was not created with the complaint')

  await client.query(`UPDATE public.complaints SET status = 'investigating' WHERE id = $1`, [complaintId])
  const statusEvent = await client.query(
    `SELECT rule, from_status, to_status FROM public.routing_events
     WHERE record_kind = 'complaint' AND record_id = $1 AND event_kind = 'status'`,
    [complaintId]
  )
  assert(statusEvent.rows[0]?.rule === 'status-transition', 'status event rule was missing')
  assert(statusEvent.rows[0]?.from_status === 'pending', 'status event did not record the previous status')
  assert(statusEvent.rows[0]?.to_status === 'investigating', 'status event did not record the new status')

  const sensitive = await client.query(
    `SELECT column_name FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'routing_events'
       AND column_name IN ('description', 'title', 'notes', 'photo_url')`
  )
  assert(sensitive.rowCount === 0, 'routing events can store complaint content')

  await client.query('BEGIN')
  await client.query(`SAVEPOINT before_failed_status`)
  let failed = false
  try {
    await client.query(`ALTER TABLE public.routing_events ADD CONSTRAINT routing_test_block CHECK (to_status IS DISTINCT FROM 'resolved')`)
    await client.query(`UPDATE public.complaints SET status = 'resolved' WHERE id = $1`, [complaintId])
  } catch {
    failed = true
    await client.query(`ROLLBACK TO SAVEPOINT before_failed_status`)
  }
  const afterFailure = await client.query(`SELECT status FROM public.complaints WHERE id = $1`, [complaintId])
  await client.query('ROLLBACK')
  assert(failed, 'a rejected status event did not reject the status change')
  assert(afterFailure.rows[0].status === 'investigating', 'status changed even though the event was rejected')

  const dispute = await client.query(
    `INSERT INTO public.complaints (complainant_id, title, category, description, barangay, status)
     VALUES ($1, 'Lot line', 'Dispute / Blotter', 'A private narrative that must not be copied', NULL, 'pending')
     RETURNING id::text, routing_status, service_barangay_id::text`,
    [resident]
  )
  assert(dispute.rows[0].routing_status === 'held', 'unconfirmed formal dispute was not held')
  assert(dispute.rows[0].service_barangay_id == null, 'unconfirmed formal dispute was assigned to a Daine unit')

  const daineIiAdmin = 'a1000000-0000-0000-0000-000000000003'
  await client.query(
    `INSERT INTO public.service_memberships (user_id, barangay_id, service, role)
     VALUES ($1, $2, 'unassigned_review', 'admin')
     ON CONFLICT (user_id, barangay_id, service) DO UPDATE SET role = EXCLUDED.role`,
    [daineIiAdmin, DAINE_II]
  )
  const eventId = await asUser(client, daineIiAdmin, 'authenticated', async () => {
    const transferred = await client.query(
      `SELECT public.transfer_routed_record('complaint', $1, $2, 'venue-review-transfer-v1') AS id`,
      [dispute.rows[0].id, DAINE_II]
    )
    return transferred.rows[0].id
  }, true)
  const transfer = await client.query(
    `SELECT to_barangay_id::text, acknowledged_at, rule FROM public.routing_events WHERE id = $1`,
    [eventId]
  )
  assert(transfer.rows[0].to_barangay_id === DAINE_II, 'transfer did not record the destination')
  assert(transfer.rows[0].acknowledged_at != null, 'transfer was not acknowledged')
  assert(transfer.rows[0].rule === 'venue-review-transfer-v1', 'transfer did not record the versioned rule')

  const daineIAdmin = 'a1000000-0000-0000-0000-000000000002'
  let crossTenantDenied = false
  try {
    await asUser(client, daineIAdmin, 'authenticated', async () => {
      await client.query(
        `SELECT public.transfer_routed_record('complaint', $1, $2, 'venue-review-transfer-v1')`,
        [dispute.rows[0].id, DAINE_II]
      )
    })
  } catch (error) {
    crossTenantDenied = /forbidden/i.test(String(error))
  }
  assert(crossTenantDenied, 'a Daine I reviewer transferred a row into Daine II')

  const visibleToOwner = await asUser(client, resident, 'authenticated', async () => {
    const rows = await client.query(`SELECT id::text FROM public.complaints WHERE id = $1`, [complaintId])
    return rows.rowCount
  })
  assert(visibleToOwner === 1, 'resident could not read their own complaint')

  const hiddenFromOther = await asUser(client, other, 'authenticated', async () => {
    const rows = await client.query(`SELECT id::text FROM public.complaints WHERE id = $1`, [complaintId])
    return rows.rowCount
  })
  assert(hiddenFromOther === 0, 'another resident read the complaint')

  const hiddenFromOtherBarangay = await asUser(client, daineIiAdmin, 'authenticated', async () => {
    const rows = await client.query(`SELECT description FROM public.complaints WHERE id = $1`, [complaintId])
    return rows.rowCount
  })
  assert(hiddenFromOtherBarangay === 0, 'Daine II staff read a Daine I complaint')

  const visibleToTriage = await asUser(client, daineIAdmin, 'authenticated', async () => {
    const rows = await client.query(`SELECT id::text FROM public.complaints WHERE id = $1`, [complaintId])
    return rows.rowCount
  })
  assert(visibleToTriage === 1, 'Daine I triage could not read its canonical complaint')

  const clearanceId = device.rows[0].id
  const secretaryRead = await asUser(client, daineIAdmin, 'authenticated', async () => {
    const rows = await client.query(`SELECT id::text FROM public.document_requests WHERE id = $1`, [clearanceId])
    return rows.rowCount
  })
  assert(secretaryRead === 1, 'Daine I secretary could not read the residence queue')
  const otherSecretary = await asUser(client, daineIiAdmin, 'authenticated', async () => {
    const rows = await client.query(`SELECT purpose FROM public.document_requests WHERE id = $1`, [clearanceId])
    return rows.rowCount
  })
  assert(otherSecretary === 0, 'Daine II secretary read a Daine I clearance')

  const municipal = 'a1000000-0000-0000-0000-000000000001'
  const counts = await asUser(client, municipal, 'authenticated', async () => {
    return client.query(`SELECT * FROM public.municipal_routing_counts()`)
  })
  assert(counts.rows.every((row) => row.description == null && row.notes == null), 'municipal counts returned row text')
  assert(counts.rows.some((row) => Number(row.row_count) > 0), 'municipal counts were empty')

  const lookup = await asUser(client, '', 'anon', async () => {
    return client.query(`SELECT * FROM public.get_verified_document('RES-DAINE-I')`)
  })
  assert(lookup.rows[0]?.barangay_name === 'Barangay Daine 1', 'verified issuer label was wrong')
  assert(lookup.rows[0]?.notes == null, 'public lookup returned notes')
  assert(lookup.rows[0]?.purpose == null, 'public lookup returned purpose')
  assert(lookup.rows[0]?.resident_name == null, 'public lookup returned the resident name')

  const ambiguousDoc = await client.query(
    `INSERT INTO public.document_requests (requester_id, document_type, purpose, notes, status, control_number)
     VALUES ($1, 'other', 'secret purpose', 'secret note', 'pending', 'AMBIG-001')
     RETURNING id::text`,
    [other]
  )
  const ambiguousLookup = await asUser(client, '', 'anon', async () => {
    return client.query(`SELECT barangay_name, notes FROM public.get_verified_document('AMBIG-001')`)
  })
  assert(ambiguousLookup.rows[0]?.barangay_name == null, 'ambiguous issuer was labeled')
  assert(ambiguousLookup.rows[0]?.notes == null, 'ambiguous public lookup returned notes')
  assert(ambiguousDoc.rows[0].id != null, 'ambiguous clearance lost its id')

  const listed = await asUser(client, '', 'anon', async () => {
    return client.query(`SELECT id FROM public.document_requests`)
  })
  assert(listed.rowCount === 0, 'anonymous role listed document rows')

  const partial = await asUser(client, '', 'anon', async () => {
    return client.query(`SELECT id FROM public.get_verified_document('RES')`)
  })
  assert(partial.rowCount === 0, 'public lookup matched a partial code')

  await client.query(
    `INSERT INTO storage.objects (bucket_id, name, owner)
     VALUES ('complaint-photos', $1, $2)`,
    [`${complaintId}-photo.jpg`, resident]
  )
  const staffPhoto = await asUser(client, 'a1000000-0000-0000-0000-000000000002', 'authenticated', async () => {
    const rows = await client.query(
      `SELECT name FROM storage.objects WHERE name = $1`,
      [`${complaintId}-photo.jpg`]
    )
    return rows.rowCount
  })
  assert(staffPhoto === 1, 'assigned Daine I reviewer could not read the complaint photo')
  const ownerPhoto = await asUser(client, resident, 'authenticated', async () => {
    const rows = await client.query(
      `SELECT name FROM storage.objects WHERE name = $1`,
      [`${complaintId}-photo.jpg`]
    )
    return rows.rowCount
  })
  assert(ownerPhoto === 1, 'owner could not read the complaint photo')
  const otherPhoto = await asUser(client, daineIiAdmin, 'authenticated', async () => {
    const rows = await client.query(
      `SELECT name FROM storage.objects WHERE name = $1`,
      [`${complaintId}-photo.jpg`]
    )
    return rows.rowCount
  })
  assert(otherPhoto === 0, 'other barangay staff read the complaint photo')
  const anonPhoto = await asUser(client, '', 'anon', async () => {
    const rows = await client.query(
      `SELECT name FROM storage.objects WHERE bucket_id = 'complaint-photos'`
    )
    return rows.rowCount
  })
  assert(anonPhoto === 0, 'anonymous role read complaint photos')
  const bucket = await client.query(`SELECT public FROM storage.buckets WHERE id = 'complaint-photos'`)
  assert(bucket.rows[0].public === false, 'complaint photo bucket is public')

  const beforeRestore = await client.query(
    `SELECT id::text, barangay, control_number FROM public.document_requests WHERE control_number = 'RES-DAINE-I'`
  )
  await client.query(`SELECT private.restore_routing_assignment('clearance', $1)`, [beforeRestore.rows[0].id])
  const restored = await client.query(
    `SELECT barangay, control_number, routing_status, residence_barangay_id::text
     FROM public.document_requests WHERE id = $1`,
    [beforeRestore.rows[0].id]
  )
  assert(restored.rows[0].barangay === beforeRestore.rows[0].barangay, 'restore changed the issuer text')
  assert(restored.rows[0].control_number === 'RES-DAINE-I', 'restore changed the control number')
  assert(restored.rows[0].routing_status === 'unreconciled', 'restore did not clear the assignment')
  await client.query(`SELECT private.reconcile_daine_routing()`)
  const again = await client.query(
    `SELECT residence_barangay_id::text, routing_status, barangay FROM public.document_requests WHERE id = $1`,
    [beforeRestore.rows[0].id]
  )
  assert(again.rows[0].routing_status === 'canonical', 'reconcile did not assign the verified residence again')
  assert(again.rows[0].residence_barangay_id === DAINE_I, 'reconcile assigned the wrong barangay')
  assert(again.rows[0].barangay === beforeRestore.rows[0].barangay, 'reconcile changed the issuer text')

  const intakeStillThere = await client.query(
    `SELECT count(*)::int AS n FROM public.routing_events
     WHERE record_kind = 'clearance' AND record_id = $1 AND event_kind = 'assignment' AND rule NOT LIKE 'backfill:%'`,
    [beforeRestore.rows[0].id]
  )
  assert(intakeStillThere.rows[0].n >= 1, 'restore deleted the intake assignment')
  await client.query(`SELECT private.restore_routing_assignment('complaint', $1)`, [complaintId])
  const restoreEvents = await client.query(
    `SELECT record_kind FROM public.routing_events WHERE event_kind = 'restore' AND rule = 'restore-assignment-v1' AND record_id IN ($1, $2) ORDER BY record_kind`,
    [complaintId, beforeRestore.rows[0].id]
  )
  assert(restoreEvents.rowCount === 2, 'restore did not record both request kinds')

  const residentWrite = await asUser(client, resident, 'authenticated', async () => {
    await client.query(`UPDATE public.complaints SET status = 'resolved', admin_notes = 'resident note' WHERE id = $1`, [complaintId])
    const row = await client.query(`SELECT status, admin_notes FROM public.complaints WHERE id = $1`, [complaintId])
    return row.rows[0]
  }, true)
  assert(residentWrite.status === 'pending' || residentWrite.status === 'investigating', 'resident changed a staff status')
  assert(residentWrite.admin_notes == null || residentWrite.admin_notes !== 'resident note', 'resident wrote staff notes')

  await client.query(`UPDATE public.user_roles SET role = 'resident' WHERE user_id = $1`, ['a1000000-0000-0000-0000-000000000002'])
  const demoted = await client.query(
    `SELECT count(*)::int AS n FROM public.service_memberships WHERE user_id = $1 AND service <> 'unassigned_review'`,
    ['a1000000-0000-0000-0000-000000000002']
  )
  assert(demoted.rows[0].n === 0, 'demotion left queue memberships in place')
  await client.query(`UPDATE public.user_roles SET role = 'admin', barangay = 'daine_1' WHERE user_id = $1`, [
    'a1000000-0000-0000-0000-000000000002',
  ])

  const broadDelete = await client.query(
    `SELECT count(*)::int AS n FROM pg_policies
     WHERE tablename = 'document_requests' AND policyname = 'Admins/Moderators can delete document requests'`
  )
  assert(broadDelete.rows[0].n === 0, 'staff-wide clearance delete policy remains')
  const definer = await client.query(
    `SELECT prosecdef FROM pg_proc WHERE proname = 'transfer_routed_record'`
  )
  assert(definer.rows[0].prosecdef === true, 'transfer is not security definer')
}

async function forwardChecks(client) {
  const resident = 'b1000000-0000-0000-0000-000000000001'
  const ambiguousUser = 'c3000000-0000-0000-0000-000000000009'
  await client.query(
    `INSERT INTO auth.users (id, email, raw_user_meta_data)
     VALUES ($1, 'ambiguous@example.test', '{}')`,
    [ambiguousUser]
  )
  await client.query(`UPDATE public.profiles SET barangay = 'unknown-place', barangay_id = $2 WHERE id = $1`, [
    ambiguousUser,
    DAINE_I,
  ])
  const verified = await client.query(
    `INSERT INTO public.complaints (complainant_id, title, category, description, barangay, barangay_id)
     VALUES ($1, 'Verified noise', 'Noise Complaint', 'Verified text', 'daine_2', $2)
     RETURNING id::text, barangay`,
    [resident, DAINE_I]
  )
  const ambiguous = await client.query(
    `INSERT INTO public.complaints (complainant_id, title, category, description, barangay, barangay_id)
     VALUES ($1, 'Unknown place', 'Others', 'No marker', 'somewhere-else', $2)
     RETURNING id::text, barangay`,
    [resident, DAINE_I]
  )
  const issued = await client.query(
    `INSERT INTO public.document_requests (requester_id, document_type, purpose, status, barangay, barangay_id, control_number)
     VALUES ($1, 'barangay_clearance', 'issued purpose', 'ready', 'daine_1', $2, 'ISSUED-KEEP')
     RETURNING id::text, barangay, control_number`,
    [resident, DAINE_I]
  )
  const clearance = await client.query(
    `INSERT INTO public.document_requests (requester_id, document_type, purpose, status, barangay, barangay_id, control_number)
     VALUES ($1, 'barangay_clearance', 'old purpose', 'pending', 'Historic Issuer', $2, 'KEEP-CTRL')
     RETURNING id::text, barangay, control_number`,
    [ambiguousUser, DAINE_I]
  )

  await apply(client, 'supabase/migrations/20240201000001_canonical_daine_routing.sql')

  const verifiedAfter = await client.query(
    `SELECT barangay, service_barangay_id::text, routing_status FROM public.complaints WHERE id = $1`,
    [verified.rows[0].id]
  )
  assert(verifiedAfter.rows[0].barangay === 'daine_2', 'forward migration changed a verified marker')
  assert(verifiedAfter.rows[0].service_barangay_id === DAINE_II, 'verified marker was not reconciled to Daine II')
  assert(verifiedAfter.rows[0].routing_status === 'canonical', 'verified complaint was not canonical')

  const ambiguousAfter = await client.query(
    `SELECT barangay, barangay_id::text, service_barangay_id::text, routing_status FROM public.complaints WHERE id = $1`,
    [ambiguous.rows[0].id]
  )
  assert(ambiguousAfter.rows[0].barangay === 'somewhere-else', 'forward migration changed an ambiguous marker')
  assert(ambiguousAfter.rows[0].service_barangay_id == null, 'ambiguous complaint was assigned')
  assert(ambiguousAfter.rows[0].barangay_id == null, 'ambiguous complaint kept the Daine fallback id')
  assert(ambiguousAfter.rows[0].routing_status === 'held', 'ambiguous complaint was not held')

  const clearanceAfter = await client.query(
    `SELECT id::text, barangay, control_number, residence_barangay_id::text, routing_status
     FROM public.document_requests WHERE id = $1`,
    [clearance.rows[0].id]
  )
  assert(clearanceAfter.rows[0].id === clearance.rows[0].id, 'request id changed')
  assert(clearanceAfter.rows[0].barangay === 'Historic Issuer', 'historic issuer text changed')
  assert(clearanceAfter.rows[0].control_number === 'KEEP-CTRL', 'control number changed')
  assert(clearanceAfter.rows[0].residence_barangay_id == null, 'ambiguous residence was assigned to Daine')
  assert(clearanceAfter.rows[0].routing_status === 'held', 'ambiguous clearance was not held')

  const issuedAfter = await client.query(
    `SELECT barangay, control_number, residence_barangay_id::text, routing_status
     FROM public.document_requests WHERE id = $1`,
    [issued.rows[0].id]
  )
  assert(issuedAfter.rows[0].barangay === 'daine_1', 'issued legacy issuer text changed')
  assert(issuedAfter.rows[0].control_number === 'ISSUED-KEEP', 'issued control number changed')
  assert(issuedAfter.rows[0].residence_barangay_id == null, 'issued clearance used an unverified profile as residence')
  const issuedLookup = await client.query(`SELECT barangay_name, issuer_verified, purpose FROM public.get_verified_document('ISSUED-KEEP')`)
  assert(issuedLookup.rows[0].issuer_verified === true, 'verified historic marker was not distinguished')
  assert(issuedLookup.rows[0].barangay_name === 'Barangay Daine 1', 'historic issuer name was missing')
  assert(issuedLookup.rows[0].purpose == null, 'issued public lookup returned purpose')
}

async function prepare(databaseUrl, name) {
  const admin = new Client({ connectionString: databaseUrl })
  await admin.connect()
  await admin.query(`DROP DATABASE IF EXISTS ${name}`)
  await admin.query(`CREATE DATABASE ${name}`)
  await admin.end()
  const url = new URL(databaseUrl)
  url.pathname = `/${name}`
  const client = new Client({ connectionString: url.toString() })
  await client.connect()
  await apply(client, 'tests/routing/harness.sql')
  await client.query(`GRANT CREATE ON SCHEMA public TO CURRENT_USER`)
  return client
}

async function finishGrants(client) {
  await client.query(`
    GRANT USAGE ON SCHEMA public, storage TO anon, authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
    GRANT SELECT ON ALL TABLES IN SCHEMA public TO anon;
    GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO anon, authenticated;
    ALTER TABLE public.complaints FORCE ROW LEVEL SECURITY;
    ALTER TABLE public.document_requests FORCE ROW LEVEL SECURITY;
    ALTER TABLE storage.objects FORCE ROW LEVEL SECURITY;
  `)
}

const databaseUrl = process.env.ROUTING_DATABASE_URL
if (!databaseUrl) {
  console.error('ROUTING_DATABASE_URL is required')
  process.exit(1)
}
const databaseHost = new URL(databaseUrl).hostname
if (databaseHost !== '127.0.0.1' && databaseHost !== 'localhost') {
  console.error('routing checks require a local disposable database')
  process.exit(1)
}

const mode = process.argv[2] || 'all'
const stamp = randomUUID().replace(/-/g, '')
const owned = []

async function dropOwned() {
  const admin = new Client({ connectionString: databaseUrl })
  await admin.connect()
  for (const name of owned) {
    if (!name.startsWith(`routing_${stamp}_`)) continue
    await admin.query(`DROP DATABASE IF EXISTS ${name}`)
  }
  await admin.end()
}

try {
  const freshName = `routing_${stamp}_fresh`
  owned.push(freshName)
  const fresh = await prepare(databaseUrl, freshName)
  try {
    await applyMigrations(fresh, migrations(false))
    await finishGrants(fresh)
    if (mode !== 'forward') await freshChecks(fresh)
    console.log('fresh migration checks passed')
  } finally {
    await fresh.end()
  }

  if (mode !== 'fresh') {
    const forwardName = `routing_${stamp}_forward`
    owned.push(forwardName)
    const forward = await prepare(databaseUrl, forwardName)
    try {
      await applyMigrations(forward, migrations(true))
      await forwardChecks(forward)
      console.log('forward migration checks passed')
    } finally {
      await forward.end()
    }
  }
} finally {
  await dropOwned()
}
