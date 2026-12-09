// Labels only. The database marker table is the authority for assignment.
export const DAINE_I = '11111111-1111-1111-1111-111111111111'
export const DAINE_II = '22222222-2222-2222-2222-222222222222'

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

export const TRANSFER_RULE = 'venue-review-transfer-v1'

export function queueLabel(status: string | null | undefined, barangayId: string | null | undefined): string {
  if (status === 'held' || !barangayId) return 'Held for review'
  if (status === 'venue_review' && barangayId === DAINE_I) return 'Daine I venue review'
  if (status === 'venue_review' && barangayId === DAINE_II) return 'Daine II venue review'
  if (barangayId === DAINE_I) return 'Daine I queue'
  if (barangayId === DAINE_II) return 'Daine II queue'
  return 'Assigned queue'
}

export function historicIssuerLabel(marker: string | null | undefined, verifiedName: string | null | undefined): string {
  if (verifiedName) return `Historic issuer: ${verifiedName}`
  if (marker) return 'Historic marker not verified'
  return 'Issuer not verified'
}

export function blotterDocket(serviceBarangayId: string | null | undefined, id: string): string {
  const prefix = serviceBarangayId === DAINE_II ? 'D2' : serviceBarangayId === DAINE_I ? 'D1' : 'HELD'
  return `BLOTTER-${prefix}-${id.slice(0, 8).toUpperCase()}`
}

export function summonsLetterhead(serviceBarangayId: string | null | undefined): string {
  if (serviceBarangayId === DAINE_II) return 'BARANGAY DAINE 2'
  if (serviceBarangayId === DAINE_I) return 'BARANGAY DAINE 1'
  return 'BARANGAY HELD FOR REVIEW'
}

export function complaintPhotoObjectName(stored: string | null | undefined): string | null {
  if (!stored) return null
  try {
    const marker = 'complaint-photos/'
    const index = stored.indexOf(marker)
    if (index >= 0) {
      return decodeURIComponent(stored.slice(index + marker.length).split('?')[0])
    }
    if (!stored.includes('://')) return stored
    return null
  } catch {
    return null
  }
}
