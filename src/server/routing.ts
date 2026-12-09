// Labels only. The database marker table is the authority for assignment.
const DAINE_I = '11111111-1111-1111-1111-111111111111'
const DAINE_II = '22222222-2222-2222-2222-222222222222'

const VERIFIED_MARKERS: Record<string, string> = {
  daine_1: DAINE_I,
  'daine-1': DAINE_I,
  daine1: DAINE_I,
  'daine 1': DAINE_I,
  'barangay daine 1': DAINE_I,
  bd1: DAINE_I,
  daine_2: DAINE_II,
  'daine-2': DAINE_II,
  daine2: DAINE_II,
  'daine 2': DAINE_II,
  'barangay daine 2': DAINE_II,
  bd2: DAINE_II,
}

export function verifiedBarangayId(marker: string | null | undefined): string | null {
  if (!marker) return null
  return VERIFIED_MARKERS[marker.trim().toLowerCase()] ?? null
}

export function verifiedLegacyMarker(marker: string | null | undefined): string | null {
  const id = verifiedBarangayId(marker)
  if (!id) return null
  return id === DAINE_II ? 'daine_2' : 'daine_1'
}
