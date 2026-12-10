import { createClient } from '@supabase/supabase-js'
import { isLoopbackHttp, oneIndangEnabled } from './config'

export const pilotPlaces = {
  daine_1: { id: '11111111-1111-1111-1111-111111111111', name: 'Daine I' },
  buna_lejos_1: { id: 'c3a1d0e6-78d7-4705-b52f-996f3be10007', name: 'Buna Lejos I' },
} as const
export type PilotPlace = keyof typeof pilotPlaces
export type ExerciseRole = 'resident' | 'triage' | 'secretary' | 'practice'
export type Identity = { role: ExerciseRole; barangay_id: string }

export function placeName(id: string | null) {
  return Object.values(pilotPlaces).find(place => place.id === id)?.name ?? null
}

export function makeExerciseClient() {
  if (!oneIndangEnabled || !isLoopbackHttp(window.location.origin)) {
    throw new Error('The OneIndang exercise is available only on the local demo.')
  }
  const client = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY, {
    auth: { persistSession: false, detectSessionInUrl: false, autoRefreshToken: false, storageKey: 'oneindang-exercise' },
    global: { fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }) },
  })
  return client
}

export type ExerciseClient = ReturnType<typeof makeExerciseClient>

export function getLocationGuidance(onResult: (reason: string) => void) {
  if (!navigator.geolocation) {
    onResult('GPS is unavailable. Choose the barangay manually.')
    return
  }
  navigator.geolocation.getCurrentPosition(
    ({ coords: { accuracy } }) => onResult(accuracy > 50
      ? 'GPS accuracy is too low to choose a barangay. Confirm it manually.'
      : 'Geographic accuracy is unverified. This demo has no accepted boundary data. Confirm the barangay manually.'),
    () => onResult('GPS was denied or could not get a fix. Choose the barangay manually.'),
    { maximumAge: 0, timeout: 7000 },
  )
}

export function statusTime(value: string) {
  return new Intl.DateTimeFormat('en-PH', {
    dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Manila',
  }).format(new Date(value))
}
