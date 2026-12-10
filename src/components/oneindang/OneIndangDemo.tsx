import { useEffect, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { ArrowDown, Building2, MapPin, Phone } from 'lucide-react'
import { Button } from '#/components/ui/button'
import { BarangayDirectory } from './BarangayDirectory'
import { oneIndangPath } from '#/lib/oneindang/config'
import { indangBarangays } from '#/lib/oneindang/directory'
import { getLocationGuidance, makeExerciseClient, pilotPlaces, placeName, statusTime } from '#/lib/oneindang/exercise'
import type { ExerciseClient, Identity, PilotPlace } from '#/lib/oneindang/exercise'

const field = 'min-h-11 w-full rounded-md border border-input bg-background px-3 text-base text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50'
const shell = 'mx-auto w-full max-w-6xl px-5 sm:px-8'
const heading = 'text-2xl font-bold tracking-tight text-foreground sm:text-3xl'
const section = 'scroll-mt-8 border-t border-border py-8 sm:py-12'
const button = 'min-h-11 w-fit'
const localUnavailable = 'This exercise could not be completed. Check the local demo setup and try again.'

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="grid gap-1.5 text-sm font-semibold">{label}{children}</label>
}

function useExerciseAction() {
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  async function run(work: () => Promise<string>) {
    setBusy(true)
    setNotice('')
    try { setNotice(await work()) }
    catch { setNotice(localUnavailable) }
    finally { setBusy(false) }
  }
  return { busy, notice, run }
}

function Notice({ children }: { children: ReactNode }) {
  return <p role="status" className={children ? 'rounded-md border border-border bg-muted p-3 text-sm text-foreground' : 'sr-only'}>{children}</p>
}

export function OneIndangDemo() {
  const [client, setClient] = useState<ExerciseClient | null>(null)
  const [user, setUser] = useState<{ id: string; email: string; identity: Identity } | null>(null)
  const [offlineStatus, setOfflineStatus] = useState('Offline guidance is preparing.')
  const signIn = useExerciseAction()

  useEffect(() => {
    try { setClient(makeExerciseClient()) }
    catch { setOfflineStatus('This exercise is available only on the local demo.'); return }
    if (!('serviceWorker' in navigator)) {
      setOfflineStatus('Offline guidance is not available in this browser.')
      return
    }
    navigator.serviceWorker.register('/oneindang-sw.js', { scope: oneIndangPath })
      .then(() => navigator.serviceWorker.ready)
      .then(() => setOfflineStatus('Emergency guidance is ready for offline use.'))
      .catch(() => setOfflineStatus('Offline guidance could not be prepared.'))
  }, [])

  function logIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    if (!client) return
    void signIn.run(async () => {
      const email = String(data.get('email')).trim().toLowerCase()
      if (!email.endsWith('@oneindang.example')) return 'Use an assigned OneIndang exercise account, not a personal email.'
      const { data: result, error } = await client.auth.signInWithPassword({ email, password: String(data.get('password')) })
      if (error || !result.user) return 'Sign-in failed. Check the assigned exercise account and try again.'
      const { data: identity } = await client.from('oneindang_exercise_identity').select('role, barangay_id').maybeSingle<Identity>()
      if (!identity) {
        await client.auth.signOut({ scope: 'local' })
        return 'This account is not enrolled in the exercise.'
      }
      setUser({ id: result.user.id, email, identity })
      return 'Signed in to the exercise.'
    })
  }

  return <div className="min-h-screen bg-background text-foreground">
    <a href="#oneindang-main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-background focus:p-3">Skip to main content</a>
    <header className="bg-primary text-primary-foreground">
      <div className={`${shell} flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3`}>
        <a href={oneIndangPath} className="flex min-h-11 items-center gap-2 font-bold"><img src="/oneindang-icon.svg" width="32" height="32" alt="" /> OneIndang</a>
        <nav aria-label="OneIndang" className="flex flex-wrap gap-x-5 text-sm">
          <a href="#barangays" className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">Barangays</a>
          <a href="#tracking" className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">Track a clearance</a>
          <a href="#requests" className="inline-flex min-h-11 items-center underline-offset-4 hover:underline">{user ? 'Exercise workspace' : 'Exercise sign-in'}</a>
        </nav>
      </div>
    </header>
    <main id="oneindang-main" className={shell}>
      <aside className="mt-5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-700 bg-red-50 p-4 text-red-950 dark:bg-red-950 dark:text-red-50" aria-label="Real emergency guidance">
        <p className="max-w-[62ch] text-sm leading-relaxed"><strong>Actual emergency?</strong> Call the Philippine national emergency number now. Do not wait for GPS, sign-in, or this exercise.</p>
        <a className="inline-flex min-h-11 items-center gap-2 rounded-md bg-red-800 px-4 font-bold text-white hover:bg-red-900" href="tel:911"><Phone aria-hidden="true" size={17} /> Call 911</a>
      </aside>
      <section className="grid gap-6 py-10 sm:py-14 md:grid-cols-[1.55fr_1fr] md:items-end">
        <div>
          <h1 className="text-4xl font-extrabold tracking-tight text-balance sm:text-6xl">OneIndang</h1>
          <p className="mt-3 max-w-[52ch] text-lg leading-relaxed">A municipal service exercise for Indang, Cavite. Explore the directory and see how practice requests reach the right office.</p>
          <a href="#requests" className="mt-4 inline-flex min-h-11 items-center gap-2 font-semibold underline decoration-2 underline-offset-4">Open the exercise <ArrowDown aria-hidden="true" size={17} /></a>
        </div>
        <div className="border-t border-border pt-4 md:border-l md:border-t-0 md:pl-6 md:pt-0">
          <p className="flex items-center gap-2 font-semibold"><Building2 aria-hidden="true" size={18} /> Council demonstration only</p>
          <p className="mt-2 max-w-[48ch] text-sm leading-relaxed">No barangay is enrolled by this exercise. Do not enter real reports or personal details. No notifications, payments, or help dispatch.</p>
          <p role="status" className="mt-2 text-sm">{offlineStatus}</p>
        </div>
      </section>
      <section id="requests" className={section} aria-labelledby="request-heading">
        <h2 id="request-heading" className={heading}>OneIndang exercise workspace</h2>
        {!user ? <form onSubmit={logIn} className="mt-5 grid max-w-md gap-4">
          <h3 className="text-lg font-bold">Sign in to OneIndang</h3>
          <p className="text-sm">Use the account provided for your exercise role. Real accounts are not accepted here.</p>
          <Field label="Exercise email"><input className={field} name="email" type="email" autoComplete="username" required /></Field>
          <Field label="Exercise password"><input className={field} name="password" type="password" autoComplete="current-password" required /></Field>
          <Button className={button} type="submit" disabled={!client || signIn.busy}>Sign in</Button>
          <Notice>{signIn.notice}</Notice>
        </form> : <div className="mt-4 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
            <p className="text-sm">Signed in as <strong>{user.email}</strong> · {placeName(user.identity.barangay_id)} {user.identity.role === 'resident' ? 'resident' : 'staff'}</p>
            <Button className={button} variant="outline" type="button" disabled={signIn.busy} onClick={() => { void signIn.run(async () => {
              if (client) await client.auth.signOut({ scope: 'local' })
              setUser(null)
              return 'Signed out of the exercise.'
            }) }}>Sign out</Button>
          </div>
          {client && (user.identity.role === 'resident' ? <ResidentRequests client={client} userId={user.id} identity={user.identity} /> : <StaffQueue client={client} identity={user.identity} />)}
        </div>}
      </section>
      <DocumentTracking client={client} />
      <div id="barangays" className={section}><BarangayDirectory /></div>
    </main>
    <footer className={`${shell} border-t border-border py-6 text-sm`}>OneIndang · Indang, Cavite · Isolated municipal exercise</footer>
  </div>
}

function ResidentRequests({ client, userId, identity }: { client: ExerciseClient; userId: string; identity: Identity }) {
  const [kind, setKind] = useState<'complaint' | 'clearance' | 'practice'>('complaint')
  const [place, setPlace] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [geo, setGeo] = useState('Geographic accuracy is unverified. Confirm the barangay manually.')
  const send = useExerciseAction()
  const item = indangBarangays.find(entry => entry.psgc === place)
  const marker: PilotPlace | null = place === '0402110012' ? 'daine_1' : place === '0402110007' ? 'buna_lejos_1' : null
  const closed = kind !== 'clearance' && Boolean(place && (!marker || (kind === 'practice' && marker !== 'buna_lejos_1')))

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    void send.run(async () => {
      if (kind === 'clearance') {
        const result = await client.from('document_requests').insert({ requester_id: userId, document_type: 'barangay_clearance', purpose: 'OneIndang exercise clearance for employment', status: 'pending', barangay: null, barangay_id: null }).select('id, queue_barangay_id, control_number').single()
        if (result.error) throw result.error
        const office = placeName(result.data.queue_barangay_id)
        return office ? `Clearance ${result.data.control_number ?? result.data.id} sent to the ${office} secretary using verified residence.` : 'Clearance held for residence verification. No queue assigned.'
      }
      if (closed || (kind === 'practice' && (!confirmed || marker !== 'buna_lejos_1'))) return 'No request was sent. Select an open exercise barangay and confirm it.'
      if (kind === 'practice') {
        const result = await client.from('oneindang_practice_handoffs').insert({ resident_id: userId }).select('id, created_at').single()
        if (result.error) throw result.error
        return `Practice receipt ${result.data.id} · ${statusTime(result.data.created_at)}. The Buna Lejos I practice inbox received it. No alert or dispatch.`
      }
      const formal = data.get('formal') === 'on'
      if (!formal && (!confirmed || !marker)) return 'Confirm the service barangay before submitting.'
      const result = await client.from('complaints').insert({ complainant_id: userId, title: String(data.get('title')).trim(), category: formal ? 'Dispute / Blotter' : 'Street Lights & Infra', description: 'OneIndang council exercise record. No real incident.', barangay: confirmed ? marker : null, barangay_id: null, status: 'pending', priority: 'medium', is_anonymous: false }).select('id, service_barangay_id, routing_status').single()
      if (result.error) throw result.error
      const office = placeName(result.data.service_barangay_id)
      let attachment = ''
      if (data.get('sample') === 'on') {
        const response = await fetch('/seed-images/barangay-hall.jpg', { cache: 'no-store' })
        const objectName = `${result.data.id}-exercise.jpg`
        const upload = response.ok ? await client.storage.from('complaint-photos').upload(objectName, await response.blob(), { contentType: 'image/jpeg', cacheControl: '0' }) : null
        if (upload && !upload.error) {
          const link = await client.from('complaints').update({ photo_url: objectName }).eq('id', result.data.id)
          attachment = link.error ? ' Sample attachment was not linked.' : ' Sample attachment linked.'
        } else attachment = ' Sample attachment could not be uploaded.'
      }
      if (!office) return `Held for authorized venue review. No barangay was guessed. Record ${result.data.id}.${attachment}`
      return `Complaint ${result.data.id} sent to ${office} ${result.data.routing_status === 'venue_review' ? 'venue review' : 'admin triage'}.${attachment}`
    })
  }
  return <form className="grid max-w-xl gap-4" onSubmit={submit}>
    <p>Home barangay: <strong>{placeName(identity.barangay_id)}</strong>. Changing service location does not change your home.</p>
    <Field label="Exercise service"><select className={field} value={kind} onChange={e => { const value = e.target.value; if (value === 'complaint' || value === 'clearance' || value === 'practice') { setKind(value); setConfirmed(false) } }}><option value="complaint">Service complaint</option><option value="clearance">Barangay clearance</option><option value="practice">Emergency handoff practice</option></select></Field>
    {kind === 'clearance' ? <p>A secretary queue is selected from your staff-verified residence, never your current location.</p> : <>
      {kind === 'practice' && <p><strong>Practice only. Not an emergency report.</strong> No dispatcher or responder is contacted. For a real emergency, call 911.</p>}
      <Button variant="outline" className={button} type="button" onClick={() => { setGeo('Waiting for GPS. You can still choose manually.'); getLocationGuidance(setGeo) }}><MapPin aria-hidden="true" /> Check GPS availability</Button>
      <Notice>{geo}</Notice>
      <Field label={kind === 'practice' ? 'Practice incident barangay' : 'Service location barangay'}><select className={field} value={place} onChange={e => { setPlace(e.target.value); setConfirmed(false) }}><option value="">Choose manually or leave uncertain</option>{indangBarangays.map(entry => <option key={entry.psgc} value={entry.psgc}>{entry.name}</option>)}<option value="outside">Outside Indang</option></select></Field>
      {closed ? <Notice>{item?.name ?? 'This location'} has no queue for this exercise. No request will be sent. Use municipal contact channels for non-emergencies; call 911 for a real emergency.</Notice> : marker && <label className="flex min-h-11 items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} /> I confirm this barangay</label>}
    </>}
    {kind === 'complaint' && <>
      <Field label="Practice complaint title"><input className={field} name="title" minLength={3} maxLength={100} required /></Field>
      <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" name="formal" /> Formal dispute for venue review</label>
      <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" name="sample" /> Add the public sample photo as a practice attachment</label>
    </>}
    <Button className={button} type="submit" disabled={send.busy || closed}>{kind === 'practice' ? 'Send practice handoff' : kind === 'clearance' ? 'Request practice clearance' : 'File practice complaint'}</Button>
    <Notice>{send.notice}</Notice>
  </form>
}

function StaffQueue({ client, identity }: { client: ExerciseClient; identity: Identity }) {
  const [rows, setRows] = useState<{ id: string; label: string; extra: string; photo?: string; acknowledged?: boolean }[]>([])
  const [checkedId, setCheckedId] = useState('')
  const action = useExerciseAction()
  const office = placeName(identity.barangay_id)
  const queue = identity.role === 'triage' ? 'admin triage' : identity.role === 'secretary' ? 'secretary queue' : 'practice inbox'
  async function load() {
    if (identity.role === 'triage') {
      const { data, error } = await client.from('complaints').select('id, title, photo_url, routing_rule, status').eq('service_barangay_id', identity.barangay_id).order('created_at', { ascending: false })
      if (error) throw error
      setRows(data.map(row => ({ id: row.id, label: row.title, extra: `${row.status} · ${row.routing_rule}`, photo: row.photo_url ?? undefined })))
    } else if (identity.role === 'secretary') {
      const { data, error } = await client.from('document_requests').select('id, control_number, routing_rule, status').eq('queue_barangay_id', identity.barangay_id).order('created_at', { ascending: false })
      if (error) throw error
      setRows(data.map(row => ({ id: row.id, label: row.control_number ?? row.id, extra: `${row.status} · ${row.routing_rule}` })))
    } else {
      const { data, error } = await client.from('oneindang_practice_handoffs').select('id, created_at, acknowledged_at').order('created_at', { ascending: false })
      if (error) throw error
      setRows(data.map(row => ({ id: row.id, label: 'Buna Lejos I practice handoff', extra: `Manually confirmed · received ${statusTime(row.created_at)}${row.acknowledged_at ? ` · practice acknowledgment ${statusTime(row.acknowledged_at)}` : ''}`, acknowledged: Boolean(row.acknowledged_at) })))
    }
  }
  return <section className="space-y-4" aria-label={`${office} ${queue}`}>
    <h3 className="text-xl font-bold">{office} {queue}</h3>
    {identity.role === 'practice' && <p>Practice only. Acknowledgment does not dispatch help.</p>}
    <Button variant="outline" className={button} disabled={action.busy} onClick={() => { void action.run(async () => { await load(); return 'Queue refreshed.' }) }}>Refresh queue</Button>
    {rows.length === 0 && <p className="text-sm">Refresh to check for assigned practice records.</p>}
    <ul className="divide-y divide-border border-y border-border">
      {rows.map(row => <li key={row.id} className="space-y-2 py-4">
        <p className="font-semibold">{row.label}</p><p className="break-all text-sm">{row.id}</p><p className="text-sm">{row.extra}</p>
        {row.photo && <Button variant="outline" className={button} onClick={() => { const photo = row.photo; if (!photo) return; void action.run(async () => {
          const { data, error } = await client.storage.from('complaint-photos').download(photo)
          if (error || !data?.size) return 'Attachment is not available for this account.'
          setCheckedId(row.id)
          return 'Practice attachment read from private storage.'
        }) }}>Check assigned attachment</Button>}
        {checkedId === row.id && <p className="text-sm">Assigned attachment is readable.</p>}
        {identity.role === 'practice' && !row.acknowledged && <Button className={button} disabled={action.busy} onClick={() => { void action.run(async () => {
          const { data, error } = await client.rpc('acknowledge_oneindang_practice', { handoff_id: row.id })
          if (error || !data) return 'Practice handoff was not acknowledged.'
          await load()
          return 'Practice handoff acknowledged. No help was dispatched.'
        }) }}>Acknowledge practice handoff</Button>}
      </li>)}
    </ul>
    {identity.role === 'triage' && <form className="grid max-w-md gap-3" onSubmit={e => {
      e.preventDefault()
      const id = String(new FormData(e.currentTarget).get('record')).trim()
      void action.run(async () => {
        const { data, error } = await client.from('complaints').select('id').eq('id', id).maybeSingle()
        return data && !error ? 'This complaint is available to your account.' : 'Complaint unavailable for this account.'
      })
    }}><Field label="Check a complaint reference"><input className={field} name="record" required /></Field><Button className={button} variant="outline" disabled={action.busy}>Check access</Button></form>}
    <Notice>{action.notice}</Notice>
  </section>
}

function DocumentTracking({ client }: { client: ExerciseClient | null }) {
  const track = useExerciseAction()
  return <section id="tracking" className={section} aria-labelledby="tracking-heading">
    <h2 id="tracking-heading" className={heading}>Track a clearance in OneIndang</h2>
    <p className="mt-2 max-w-[62ch]">The public result shows the recorded issuer and status, not the resident’s details. Existing verification links are unchanged.</p>
    <form className="mt-4 grid max-w-md gap-3" onSubmit={e => {
      e.preventDefault()
      const code = String(new FormData(e.currentTarget).get('code')).trim()
      if (!client) return
      void track.run(async () => {
        const { data, error } = await client.rpc('get_verified_document', { lookup_code: code }).maybeSingle<{ status: string; barangay_name: string | null }>()
        if (error || !data) return 'No public clearance result matched that reference.'
        return `${data.status} · ${data.barangay_name ? `Historic issuer: ${data.barangay_name}` : 'Issuer not verified'}`
      })
    }}><Field label="Clearance reference"><input className={field} name="code" maxLength={80} required /></Field><Button className={button} disabled={!client || track.busy}>Track clearance</Button><Notice>{track.notice}</Notice></form>
  </section>
}
