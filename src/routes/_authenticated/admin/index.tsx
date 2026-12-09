import { createFileRoute, Link } from '@tanstack/react-router'
import { createServerFn } from '@tanstack/react-start'
import { createSupabaseServerClient } from '#/lib/supabase.server'
import { getAuthSession, assertAdminScope, assertAdmin } from '#/server/auth'

export const getAdminStats = createServerFn({ method: 'GET' }).handler(async () => {
  const { user, role, admin_scope } = await getAuthSession()
  if (!user) throw new Error('Unauthorized')
  assertAdmin(role)
  const adminScope = assertAdminScope(admin_scope)
  const supabase = createSupabaseServerClient()

  let businessesQuery = supabase.from('businesses').select('*', { count: 'exact', head: true })
  let pendingBusinessesQuery = supabase.from('businesses').select('*', { count: 'exact', head: true }).eq('status', 'pending')
  let announcementsQuery = supabase.from('announcements').select('*', { count: 'exact', head: true })
  let eventsQuery = supabase.from('events').select('*', { count: 'exact', head: true })
  let docRequestsQuery = supabase.from('document_requests').select('*', { count: 'exact', head: true })
  let pendingDocRequestsQuery = supabase.from('document_requests').select('*', { count: 'exact', head: true }).eq('status', 'pending')
  let complaintsQuery = supabase.from('complaints').select('*', { count: 'exact', head: true })
  let pendingComplaintsQuery = supabase.from('complaints').select('*', { count: 'exact', head: true }).eq('status', 'pending')

  if (adminScope !== 'both') {
    businessesQuery = businessesQuery.eq('barangay', adminScope)
    pendingBusinessesQuery = pendingBusinessesQuery.eq('barangay', adminScope)
    announcementsQuery = announcementsQuery.in('scope', [adminScope, 'both'])
    eventsQuery = eventsQuery.in('scope', [adminScope, 'both'])
  }
  
  const [businesses, pendingBusinesses, announcements, events, docRequests, pendingDocRequests, complaints, pendingComplaints] = await Promise.all([
    businessesQuery,
    pendingBusinessesQuery,
    announcementsQuery,
    eventsQuery,
    adminScope === 'both' ? Promise.resolve({ count: 0 }) : docRequestsQuery,
    adminScope === 'both' ? Promise.resolve({ count: 0 }) : pendingDocRequestsQuery,
    adminScope === 'both' ? Promise.resolve({ count: 0 }) : complaintsQuery,
    adminScope === 'both' ? Promise.resolve({ count: 0 }) : pendingComplaintsQuery,
  ])

  let documentTotal = docRequests.count ?? 0
  let documentPending = pendingDocRequests.count ?? 0
  let complaintTotal = complaints.count ?? 0
  let complaintPending = pendingComplaints.count ?? 0

  let countsUnavailable = false
  if (adminScope === 'both') {
    const { data, error } = await supabase.rpc('municipal_routing_counts')
    if (error || !Array.isArray(data)) {
      countsUnavailable = true
    }
    const rows = countsUnavailable ? [] : data
    const sum = (kind: string, status?: string) =>
      rows
        .filter((row: { record_kind?: string; status?: string }) => row.record_kind === kind && (status == null || row.status === status))
        .reduce((total: number, row: { row_count?: number }) => total + Number(row.row_count ?? 0), 0)
    if (!countsUnavailable) {
      documentTotal = sum('clearance')
      documentPending = sum('clearance', 'pending')
      complaintTotal = sum('complaint')
      complaintPending = sum('complaint', 'pending')
    }
  }
  
  return {
    totalBusinesses: businesses.count ?? 0,
    pendingBusinesses: pendingBusinesses.count ?? 0,
    totalAnnouncements: announcements.count ?? 0,
    totalEvents: events.count ?? 0,
    totalDocRequests: countsUnavailable ? null : documentTotal,
    pendingDocRequests: countsUnavailable ? null : documentPending,
    totalComplaints: countsUnavailable ? null : complaintTotal,
    pendingComplaints: countsUnavailable ? null : complaintPending,
    countsUnavailable,
    adminScope,
  }
})

const getDocRequestsByStatus = createServerFn({ method: 'GET' }).handler(async () => {
  const { user, role, admin_scope } = await getAuthSession()
  if (!user) throw new Error('Unauthorized')
  assertAdmin(role)
  const adminScope = assertAdminScope(admin_scope)

  const supabase = createSupabaseServerClient()
  const statuses = ['pending', 'in_review', 'ready', 'completed', 'rejected']
  if (adminScope === 'both') {
    const { data, error } = await supabase.rpc('municipal_routing_counts')
    if (error || !Array.isArray(data)) {
      return statuses.map((status) => ({ status, count: null, unavailable: true }))
    }
    return statuses.map((status) => ({
      status,
      count: data
        .filter((row: { record_kind?: string; status?: string; row_count?: number }) => row.record_kind === 'clearance' && row.status === status)
        .reduce((sum: number, row: { row_count?: number }) => sum + Number(row.row_count ?? 0), 0),
    }))
  }

  const results = await Promise.all(
    statuses.map(async (status) => {
      const q = supabase
        .from('document_requests')
        .select('*', { count: 'exact', head: true })
        .eq('status', status)
      const { count } = await q
      return { status, count: count ?? 0 }
    })
  )
  return results
})

const getRecentActivity = createServerFn({ method: 'GET' }).handler(async () => {
  const { user, role, admin_scope } = await getAuthSession()
  if (!user) throw new Error('Unauthorized')
  assertAdmin(role)
  const adminScope = assertAdminScope(admin_scope)

  const supabase = createSupabaseServerClient()
  if (adminScope === 'both') {
    return []
  }

  let query = supabase
    .from('document_requests')
    .select('id, document_type, status, created_at, profiles(full_name)')
    .order('created_at', { ascending: false })
    .limit(10)
    
  const { data, error } = await query
  if (error) throw error
  return data
})

export const Route = createFileRoute('/_authenticated/admin/')({
  loader: async () => {
    const [stats, docRequestsByStatus, recentActivity] = await Promise.all([
      getAdminStats(),
      getDocRequestsByStatus(),
      getRecentActivity(),
    ])
    return { stats, docRequestsByStatus, recentActivity }
  },
})
