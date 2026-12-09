import { randomUUID } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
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
  let failureMessage = ''
  try {
    await client.query(`ALTER TABLE public.routing_events ADD CONSTRAINT routing_test_block CHECK (to_status IS DISTINCT FROM 'resolved')`)
    await client.query(`UPDATE public.complaints SET status = 'resolved' WHERE id = $1`, [complaintId])
  } catch (error) {
    failed = true
    failureMessage = String(error)
    await client.query(`ROLLBACK TO SAVEPOINT before_failed_status`)
  }
  const afterFailure = await client.query(`SELECT status FROM public.complaints WHERE id = $1`, [complaintId])
  await client.query('ROLLBACK')
  assert(failed && failureMessage.includes('routing_test_block'), 'a rejected status event did not reject the status change')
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
    `SELECT id::text, barangay, control_number, queue_barangay_id::text, routing_rule, routing_status
     FROM public.document_requests WHERE control_number = 'RES-DAINE-I'`
  )
  await client.query(`SELECT private.restore_routing_assignment('clearance', $1)`, [beforeRestore.rows[0].id])
  const untouched = await client.query(
    `SELECT routing_status FROM public.document_requests WHERE id = $1`,
    [beforeRestore.rows[0].id]
  )
  assert(untouched.rows[0].routing_status === 'canonical', 'restore changed a row that had no backfill assignment')
  const noFalseRestore = await client.query(
    `SELECT count(*)::int AS n FROM public.routing_events
     WHERE record_id = $1 AND event_kind = 'restore'`,
    [beforeRestore.rows[0].id]
  )
  assert(noFalseRestore.rows[0].n === 0, 'restore logged an event for an intake row')
  await client.query(
    `INSERT INTO public.routing_events (record_kind, record_id, event_kind, to_barangay_id, rule)
     VALUES ('clearance', $1, 'assignment', $2, $3)`,
    [beforeRestore.rows[0].id, beforeRestore.rows[0].queue_barangay_id, `backfill:${beforeRestore.rows[0].routing_rule}`]
  )
  await client.query(`SELECT private.restore_routing_assignment('clearance', $1)`, [beforeRestore.rows[0].id])
  const notRestored = await client.query(
    `SELECT routing_status, issuer_barangay_id::text FROM public.document_requests WHERE id = $1`,
    [beforeRestore.rows[0].id]
  )
  assert(notRestored.rows[0].routing_status === 'canonical', 'restore undid a live intake that also had a non-backfill assignment')
  assert(notRestored.rows[0].issuer_barangay_id != null, 'restore cleared the historic issuer')
  const backfillOnly = await client.query(
    `INSERT INTO public.complaints (complainant_id, title, category, description, barangay, status)
     VALUES ($1, 'Venue backfill', 'Boundary / Property', 'Boundary line', 'daine_1', 'pending')
     RETURNING id::text, routing_status, routing_rule, service_barangay_id::text`,
    [resident]
  )
  assert(backfillOnly.rows[0].routing_status === 'venue_review', 'formal dispute was not sent to venue review')
  await client.query(
    `DELETE FROM public.routing_events WHERE record_id = $1 AND event_kind = 'assignment'`,
    [backfillOnly.rows[0].id]
  )
  await client.query(
    `INSERT INTO public.routing_events (record_kind, record_id, event_kind, to_barangay_id, rule)
     VALUES ('complaint', $1, 'assignment', $2, $3)`,
    [backfillOnly.rows[0].id, backfillOnly.rows[0].service_barangay_id, `backfill:${backfillOnly.rows[0].routing_rule}`]
  )
  await client.query(`SELECT private.restore_routing_assignment('complaint', $1)`, [backfillOnly.rows[0].id])
  const restoredVenue = await client.query(
    `SELECT routing_status FROM public.complaints WHERE id = $1`,
    [backfillOnly.rows[0].id]
  )
  assert(restoredVenue.rows[0].routing_status === 'unreconciled', 'restore left an unchanged venue-review backfill')
  const venueRestore = await client.query(
    `SELECT count(*)::int AS n FROM public.routing_events WHERE record_id = $1 AND event_kind = 'restore'`,
    [backfillOnly.rows[0].id]
  )
  assert(venueRestore.rows[0].n === 1, 'restore did not record the venue-review undo')
  await client.query(`SELECT private.reconcile_daine_routing()`)
  const reconciledBackfill = await client.query(
    `SELECT routing_status, service_barangay_id::text, barangay FROM public.complaints WHERE id = $1`,
    [backfillOnly.rows[0].id]
  )
  assert(reconciledBackfill.rows[0].routing_status === 'venue_review', 'reconcile did not return the restored dispute to venue review')
  assert(reconciledBackfill.rows[0].service_barangay_id === DAINE_I, 'reconcile assigned the restored dispute to the wrong barangay')
  assert(reconciledBackfill.rows[0].barangay === 'daine_1', 'reconcile changed the restored dispute marker')
  const again = await client.query(
    `SELECT residence_barangay_id::text, routing_status, barangay FROM public.document_requests WHERE id = $1`,
    [beforeRestore.rows[0].id]
  )
  assert(again.rows[0].routing_status === 'canonical', 'reconcile changed a live intake that was not restored')
  assert(again.rows[0].residence_barangay_id === DAINE_I, 'reconcile changed the live intake residence')
  assert(again.rows[0].barangay === beforeRestore.rows[0].barangay, 'reconcile changed the issuer text')
  const intakeStillThere = await client.query(
    `SELECT count(*)::int AS n FROM public.routing_events
     WHERE record_kind = 'clearance' AND record_id = $1 AND event_kind = 'assignment' AND rule NOT LIKE 'backfill:%'`,
    [beforeRestore.rows[0].id]
  )
  assert(intakeStillThere.rows[0].n >= 1, 'restore deleted the intake assignment')
  await client.query(`SELECT private.restore_routing_assignment('complaint', $1)`, [complaintId])
  const complaintRestore = await client.query(
    `SELECT count(*)::int AS n FROM public.routing_events
     WHERE record_id = $1 AND event_kind = 'restore'`,
    [complaintId]
  )
  assert(complaintRestore.rows[0].n === 0, 'restore logged an event for a complaint that was not an unchanged backfill')

  const pendingWrite = await client.query(
    `INSERT INTO public.complaints (complainant_id, title, category, description, barangay, status)
     VALUES ($1, 'Pending edit', 'Others', 'Resident text', 'daine_1', 'pending')
     RETURNING id::text`,
    [resident]
  )
  const residentWrite = await asUser(client, resident, 'authenticated', async () => {
    const updated = await client.query(
      `UPDATE public.complaints SET status = 'resolved', admin_notes = 'resident note' WHERE id = $1`,
      [pendingWrite.rows[0].id]
    )
    return updated.rowCount
  }, true)
  const residentRow = await client.query(
    `SELECT status, admin_notes FROM public.complaints WHERE id = $1`,
    [pendingWrite.rows[0].id]
  )
  assert(residentWrite === 1, 'resident pending update did not reach the write guard')
  assert(residentRow.rows[0].status === 'pending', 'resident changed a staff status')
  assert(residentRow.rows[0].admin_notes == null, 'resident wrote staff notes')

  const heldRelease = await client.query(
    `INSERT INTO public.document_requests (requester_id, document_type, purpose, status)
     VALUES ($1, 'barangay_clearance', 'release purpose', 'pending')
     RETURNING id::text, routing_status`,
    [unverified]
  )
  assert(heldRelease.rows[0].routing_status === 'held', 'unverified clearance was not held')
  let transferBypass = false
  try {
    await asUser(client, daineIAdmin, 'authenticated', async () => {
      await client.query(
        `SELECT public.transfer_routed_record('clearance', $1, $2, 'venue-review-transfer-v1')`,
        [heldRelease.rows[0].id, DAINE_I]
      )
    })
  } catch (error) {
    transferBypass = /verify residence before release/i.test(String(error))
  }
  assert(transferBypass, 'a held clearance was released by transfer')
  await asUser(client, daineIAdmin, 'authenticated', async () => {
    await client.query(`SELECT public.refresh_clearance_routing($1)`, [heldRelease.rows[0].id])
  }, true)
  const released = await client.query(
    `SELECT routing_status, queue_barangay_id::text FROM public.document_requests WHERE id = $1`,
    [heldRelease.rows[0].id]
  )
  assert(released.rows[0].routing_status === 'canonical', 'held clearance was not released after residence verification')
  assert(released.rows[0].queue_barangay_id === DAINE_I, 'released clearance did not follow verified residence')
  const releasedIssuer = await client.query(
    `SELECT barangay, issuer_barangay_id::text FROM public.document_requests WHERE id = $1`,
    [heldRelease.rows[0].id]
  )
  assert(releasedIssuer.rows[0].barangay === 'daine_1', 'release left a null issuer marker')
  assert(releasedIssuer.rows[0].issuer_barangay_id === DAINE_I, 'release left a null issuer')
  const releaseLookup = await client.query(
    `SELECT issuer_verified, barangay_name FROM public.get_verified_document($1)`,
    [heldRelease.rows[0].id]
  )
  assert(releaseLookup.rows[0].issuer_verified === true, 'released clearance was not publicly verified')
  assert(releaseLookup.rows[0].barangay_name === 'Barangay Daine 1', 'released clearance did not name the verified issuer')
  const releaseHold = await client.query(
    `SELECT count(*)::int AS n FROM public.routing_holds WHERE record_id = $1`,
    [heldRelease.rows[0].id]
  )
  assert(releaseHold.rows[0].n === 0, 'release left the hold in place')
  const releaseEvent = await client.query(
    `SELECT count(*)::int AS n FROM public.routing_events
     WHERE record_id = $1 AND event_kind = 'assignment' AND rule = 'verified-residence'`,
    [heldRelease.rows[0].id]
  )
  assert(releaseEvent.rows[0].n >= 1, 'release did not record the assignment')
  let secondRelease = false
  try {
    await asUser(client, daineIAdmin, 'authenticated', async () => {
      await client.query(`SELECT public.refresh_clearance_routing($1)`, [heldRelease.rows[0].id])
    })
  } catch (error) {
    secondRelease = /only a held clearance can be released/i.test(String(error))
  }
  assert(secondRelease, 'refresh moved a clearance that was no longer held')

  const stampBefore = await client.query(
    `SELECT residence_verified_at FROM public.profiles WHERE id = $1`,
    [resident]
  )
  await client.query(`UPDATE public.profiles SET phone = '09170000000', barangay = 'daine-1' WHERE id = $1`, [resident])
  const stampAfter = await client.query(
    `SELECT residence_verified_at, barangay FROM public.profiles WHERE id = $1`,
    [resident]
  )
  assert(stampAfter.rows[0].residence_verified_at != null, 'an unchanged residence lost its verification')
  assert(
    String(stampAfter.rows[0].residence_verified_at) === String(stampBefore.rows[0].residence_verified_at),
    'an unchanged residence rewrote the verification stamp'
  )
  let wrongSecretary = false
  try {
    await asUser(client, daineIiAdmin, 'authenticated', async () => {
      await client.query(`SELECT public.verify_resident_residence($1)`, [resident])
    })
  } catch (error) {
    wrongSecretary = /forbidden/i.test(String(error))
  }
  assert(wrongSecretary, 'a secretary verified a residence outside their barangay')
  await asUser(client, daineIAdmin, 'authenticated', async () => {
    await client.query(`SELECT public.verify_resident_residence($1)`, [resident])
  }, true)
  const verifiedByRpc = await client.query(
    `SELECT barangay, residence_verified_at FROM public.profiles WHERE id = $1`,
    [resident]
  )
  assert(verifiedByRpc.rows[0].barangay === 'daine-1', 'verification changed the residence marker')
  assert(verifiedByRpc.rows[0].residence_verified_at != null, 'authorized verification did not stamp the locked marker')
  await client.query(`SELECT set_config('private.residence_verify', 'on', false)`)
  await client.query(`UPDATE public.profiles SET barangay = 'daine_1' WHERE id = $1`, [resident])
  await client.query(`SELECT set_config('private.residence_verify', '', false)`)

  const roleBefore = await client.query(
    `SELECT role::text FROM public.user_roles WHERE user_id = $1`,
    [municipal]
  )
  const roleWrite = await asUser(client, daineIAdmin, 'authenticated', async () => {
    const updated = await client.query(
      `UPDATE public.user_roles SET role = 'resident' WHERE user_id = $1`,
      [municipal]
    )
    return updated.rowCount
  }, true)
  const roleAfter = await client.query(
    `SELECT role::text FROM public.user_roles WHERE user_id = $1`,
    [municipal]
  )
  assert(roleWrite === 0, 'a barangay admin changed another role')
  assert(roleAfter.rows[0].role === roleBefore.rows[0].role, 'a barangay admin changed another role')
  let grantDenied = false
  try {
    await asUser(client, daineIAdmin, 'authenticated', async () => {
      await client.query(`SELECT public.grant_unassigned_review($1)`, [daineIiAdmin])
    })
  } catch (error) {
    grantDenied = /forbidden/i.test(String(error))
  }
  assert(grantDenied, 'a barangay admin granted unassigned review')
  const superAdmin = 'a9000000-0000-0000-0000-000000000099'
  await client.query(
    `INSERT INTO auth.users (id, email, raw_user_meta_data)
     VALUES ($1, 'routing-super@example.test', '{}')
     ON CONFLICT (id) DO NOTHING`,
    [superAdmin]
  )
  await client.query(
    `INSERT INTO public.profiles (id, full_name)
     VALUES ($1, 'Routing Super')
     ON CONFLICT (id) DO NOTHING`,
    [superAdmin]
  )
  await client.query(
    `INSERT INTO public.user_roles (user_id, role, barangay)
     VALUES ($1, 'super_admin', 'both')
     ON CONFLICT (user_id) DO UPDATE SET role = 'super_admin', barangay = 'both'`,
    [superAdmin]
  )
  await asUser(client, superAdmin, 'authenticated', async () => {
    await client.query(`SELECT public.revoke_unassigned_review($1)`, [daineIiAdmin])
  }, true)
  const revoked = await client.query(
    `SELECT count(*)::int AS n FROM public.service_memberships
     WHERE user_id = $1 AND service = 'unassigned_review'`,
    [daineIiAdmin]
  )
  assert(revoked.rows[0].n === 0, 'unassigned review was not revoked without a role change')
  const roleUnchanged = await client.query(
    `SELECT role::text FROM public.user_roles WHERE user_id = $1`,
    [daineIiAdmin]
  )
  assert(roleUnchanged.rows[0].role === 'admin', 'revoking unassigned review changed the role')

  let photoRebound = false
  try {
    await asUser(client, resident, 'authenticated', async () => {
      await client.query(
        `UPDATE storage.objects SET name = $1 WHERE name = $2`,
        [`${dispute.rows[0].id}-photo.jpg`, `${complaintId}-photo.jpg`]
      )
    }, true)
  } catch (error) {
    photoRebound = /forbidden/i.test(String(error))
  }
  assert(photoRebound, 'a complaint photo was renamed onto another complaint')
  let photoMoved = false
  try {
    await client.query(
      `UPDATE storage.objects SET bucket_id = 'business-photos' WHERE name = $1`,
      [`${complaintId}-photo.jpg`]
    )
  } catch (error) {
    photoMoved = /forbidden/i.test(String(error))
  }
  assert(photoMoved, 'a complaint photo moved into the public business-photos bucket')
  const photoBucket = await client.query(
    `SELECT bucket_id FROM storage.objects WHERE name = $1`,
    [`${complaintId}-photo.jpg`]
  )
  assert(photoBucket.rows[0].bucket_id === 'complaint-photos', 'the complaint photo left its private bucket')
  const photoName = await client.query(
    `SELECT name FROM storage.objects WHERE name = $1`,
    [`${complaintId}-photo.jpg`]
  )
  assert(photoName.rowCount === 1, 'the original complaint photo name was lost')

  let residentCounts = false
  try {
    await asUser(client, resident, 'authenticated', async () => {
      await client.query(`SELECT * FROM public.municipal_routing_counts()`)
    })
  } catch (error) {
    residentCounts = /forbidden/i.test(String(error))
  }
  assert(residentCounts, 'a resident read municipal counts')
  await client.query(`UPDATE public.barangays SET name = 'Renamed registry' WHERE id = $1`, [DAINE_I])
  const projected = await client.query(
    `SELECT barangay, barangay_name, issuer_verified FROM public.get_verified_document('RES-DAINE-I')`
  )
  assert(projected.rows[0].issuer_verified === true, 'verified historic issuer was not marked')
  assert(projected.rows[0].barangay_name === 'Barangay Daine 1', 'public issuer used the mutable registry name')
  assert(projected.rows[0].barangay === 'daine_1', 'public issuer was not the verified marker')
  const privateMarker = await client.query(
    `SELECT barangay, barangay_name FROM public.get_verified_document('AMBIG-001')`
  )
  assert(privateMarker.rows[0].barangay == null, 'public lookup returned an unverified marker')
  assert(privateMarker.rows[0].barangay_name == null, 'public lookup named an unverified issuer')
  await client.query(`UPDATE public.barangays SET name = 'Barangay Daine 1' WHERE id = $1`, [DAINE_I])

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

  const forgedInsert = await asUser(client, resident, 'authenticated', async () => {
    const inserted = await client.query(
      `INSERT INTO public.document_requests (requester_id, document_type, purpose, notes, status)
       VALUES ($1, 'barangay_clearance', 'resident purpose', 'staff note', 'ready')
       RETURNING status, notes`,
      [resident]
    )
    return inserted.rows[0]
  }, true)
  assert(forgedInsert.status === 'pending', 'resident insert kept an official status')
  assert(forgedInsert.notes == null, 'resident insert kept staff notes')

  const beforeReady = await client.query(
    `SELECT status FROM public.document_requests WHERE control_number = 'RES-DAINE-I'`
  )
  await asUser(client, daineIiAdmin, 'authenticated', async () => {
    await client.query(
      `UPDATE public.document_requests SET status = 'ready', notes = 'wrong queue' WHERE control_number = 'RES-DAINE-I'`
    )
  }, true)
  const afterReady = await client.query(
    `SELECT status, notes FROM public.document_requests WHERE control_number = 'RES-DAINE-I'`
  )
  assert(afterReady.rows[0].status === beforeReady.rows[0].status, 'a secretary outside the queue changed clearance status')
  assert(afterReady.rows[0].notes !== 'wrong queue', 'a secretary outside the queue wrote clearance notes')
  const forgedNotice = await client.query(
    `SELECT count(*)::int AS n FROM public.notifications WHERE message ILIKE '%ready for pickup%'`
  )
  assert(forgedNotice.rows[0].n === 0, 'a forged ready status sent a pickup notification')

  const handoff = await client.query(
    `INSERT INTO public.complaints (complainant_id, title, category, description, barangay, status)
     VALUES ($1, 'Handoff', 'Others', 'Move this queue', 'daine_1', 'pending')
     RETURNING id::text, service_barangay_id::text`,
    [resident]
  )
  await asUser(client, daineIAdmin, 'authenticated', async () => {
    await client.query(
      `SELECT public.transfer_routed_record('complaint', $1, $2, 'venue-review-transfer-v1')`,
      [handoff.rows[0].id, DAINE_II]
    )
  }, true)
  const handed = await client.query(
    `SELECT service_barangay_id::text FROM public.complaints WHERE id = $1`,
    [handoff.rows[0].id]
  )
  assert(handed.rows[0].service_barangay_id === DAINE_II, 'an authorized handoff did not change barangay')

  const terminal = await client.query(
    `INSERT INTO public.complaints (complainant_id, title, category, description, barangay, status)
     VALUES ($1, 'Closed', 'Others', 'Already closed', 'daine_1', 'resolved')
     RETURNING id::text`,
    [resident]
  )
  let terminalDenied = false
  try {
    await asUser(client, daineIAdmin, 'authenticated', async () => {
      await client.query(
        `SELECT public.transfer_routed_record('complaint', $1, $2, 'venue-review-transfer-v1')`,
        [terminal.rows[0].id, DAINE_II]
      )
    })
  } catch (error) {
    terminalDenied = /terminal status cannot change/i.test(String(error))
  }
  assert(terminalDenied, 'a resolved complaint was transferred')

  const secretaryHolds = await asUser(client, daineIAdmin, 'authenticated', async () => {
    const rows = await client.query(
      `SELECT record_kind, resident_name FROM public.list_routing_holds()`
    )
    return rows.rows
  })
  assert(secretaryHolds.some((row) => row.record_kind === 'clearance' && row.resident_name), 'secretary did not see a named clearance hold')
  const otherHolds = await asUser(client, daineIiAdmin, 'authenticated', async () => {
    const rows = await client.query(
      `SELECT h.record_id::text
       FROM public.list_routing_holds() h
       JOIN public.document_requests d ON d.id = h.record_id
       JOIN public.profiles p ON p.id = d.requester_id
       WHERE h.record_kind = 'clearance'
         AND lower(btrim(p.barangay)) IN ('daine_1', 'daine-1', 'bd1')`
    )
    return rows.rowCount
  })
  assert(otherHolds === 0, 'another barangay secretary listed a Daine I clearance hold')

  await client.query('BEGIN')
  let reassigned = false
  try {
    await client.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [daineIAdmin])
    await client.query(
      `UPDATE public.user_roles SET user_id = $1 WHERE user_id = $2`,
      [daineIAdmin, municipal]
    )
    await client.query('ROLLBACK')
  } catch (error) {
    await client.query('ROLLBACK')
    reassigned = /forbidden/i.test(String(error))
  }
  assert(reassigned, 'a barangay admin reassigned a role row')

  await asUser(client, 'a9000000-0000-0000-0000-000000000099', 'authenticated', async () => {
    await client.query(`SELECT public.grant_unassigned_review($1)`, [daineIiAdmin])
  }, true)
  const granted = await client.query(
    `SELECT count(*)::int AS n FROM public.service_memberships WHERE user_id = $1 AND service = 'unassigned_review'`,
    [daineIiAdmin]
  )
  assert(granted.rows[0].n === 1, 'super admin did not grant unassigned review')
  await asUser(client, 'a9000000-0000-0000-0000-000000000099', 'authenticated', async () => {
    await client.query(`SELECT public.revoke_unassigned_review($1)`, [daineIiAdmin])
  }, true)

  const legacySync = await client.query(
    `SELECT count(*)::int AS n FROM pg_trigger
     WHERE tgname IN ('tr_sync_tenant_complaints', 'tr_sync_tenant_doc_requests') AND NOT tgisinternal`
  )
  assert(legacySync.rows[0].n === 0, 'legacy tenant sync still runs after routing')
  const noticeOrder = await client.query(
    `SELECT tgname FROM pg_trigger
     WHERE tgrelid = 'public.document_requests'::regclass
       AND NOT tgisinternal
       AND tgname IN ('tr_guard_clearance_columns', 'tr_notify_document_status')
     ORDER BY tgname`
  )
  assert(noticeOrder.rows.map((row) => row.tgname).join(',') === 'tr_guard_clearance_columns,tr_notify_document_status', 'status notice does not follow the clearance guard')

  const routingModule = await import(pathToFileURL(join(root, 'src/server/routing.ts')).href)
  assert(routingModule.complaintPhotoObjectName('complaint-photos/%E0%A4%A') == null, 'malformed photo path was decoded')
  assert(routingModule.blotterDocket(null, complaintId) .startsWith('BLOTTER-HELD-'), 'unassigned docket fell back to Daine I')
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
  const historicPrivate = await client.query(
    `SELECT barangay, barangay_name FROM public.get_verified_document('KEEP-CTRL')`
  )
  assert(historicPrivate.rows[0].barangay == null, 'forward public lookup returned an unverified marker')
  assert(historicPrivate.rows[0].barangay_name == null, 'forward public lookup named an unverified issuer')
  await client.query(`UPDATE public.profiles SET barangay = 'daine_1' WHERE id = $1`, [ambiguousUser])
  const daineISecretary = 'a1000000-0000-0000-0000-000000000002'
  const daineIiSecretary = 'a1000000-0000-0000-0000-000000000003'
  let otherRelease = ''
  try {
    await asUser(client, daineIiSecretary, 'authenticated', async () => {
      await client.query(`SELECT public.refresh_clearance_routing($1)`, [clearance.rows[0].id])
    }, true)
  } catch (error) {
    otherRelease = error.message
  }
  assert(otherRelease.includes('forbidden'), 'another secretary released a historic held clearance')
  await asUser(client, daineISecretary, 'authenticated', async () => {
    await client.query(`SELECT public.refresh_clearance_routing($1)`, [clearance.rows[0].id])
  }, true)
  const releasedHistoric = await client.query(
    `SELECT barangay, control_number, routing_status, queue_barangay_id::text,
            residence_barangay_id::text, issuer_barangay_id::text
     FROM public.document_requests WHERE id = $1`,
    [clearance.rows[0].id]
  )
  assert(releasedHistoric.rows[0].routing_status === 'canonical', 'historic held clearance was not released')
  assert(releasedHistoric.rows[0].queue_barangay_id === DAINE_I, 'historic release used the wrong secretary queue')
  assert(releasedHistoric.rows[0].residence_barangay_id === DAINE_I, 'historic release did not follow verified residence')
  assert(releasedHistoric.rows[0].barangay === 'Historic Issuer', 'historic release rewrote the stored issuer text')
  assert(releasedHistoric.rows[0].control_number === 'KEEP-CTRL', 'historic release changed the control number')
  assert(releasedHistoric.rows[0].issuer_barangay_id == null, 'historic release invented an issuer id')
  const historicHold = await client.query(
    `SELECT count(*)::int AS n FROM public.routing_holds WHERE record_id = $1`,
    [clearance.rows[0].id]
  )
  assert(historicHold.rows[0].n === 0, 'historic release left the hold')
  const stillPrivate = await client.query(
    `SELECT barangay, barangay_name, issuer_verified FROM public.get_verified_document('KEEP-CTRL')`
  )
  assert(stillPrivate.rows[0].issuer_verified === false, 'historic release verified the old issuer text')
  assert(stillPrivate.rows[0].barangay_name == null, 'historic release published the old issuer text')
  await client.query(`SELECT private.restore_routing_assignment('complaint', $1)`, [verified.rows[0].id])
  const restoredForward = await client.query(
    `SELECT barangay, routing_status FROM public.complaints WHERE id = $1`,
    [verified.rows[0].id]
  )
  assert(restoredForward.rows[0].barangay === 'daine_2', 'forward restore changed the historic marker')
  assert(restoredForward.rows[0].routing_status === 'unreconciled', 'forward restore left the backfill assignment')
  const forwardRestore = await client.query(
    `SELECT count(*)::int AS n FROM public.routing_events
     WHERE record_id = $1 AND event_kind = 'restore' AND rule = 'restore-assignment-v1'`,
    [verified.rows[0].id]
  )
  assert(forwardRestore.rows[0].n === 1, 'forward restore did not record the backfill undo')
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
