const loopback = new Set(['127.0.0.1', 'localhost', '[::1]'])

export function isLoopbackHttp(rawUrl: string | undefined): boolean {
  if (!rawUrl) return false
  try {
    const url = new URL(rawUrl)
    return url.protocol === 'http:' && loopback.has(url.hostname) && !url.username && !url.password
  } catch {
    return false
  }
}

export const oneIndangEnabled = import.meta.env.VITE_ONEINDANG_EXERCISE === '1' &&
  isLoopbackHttp(import.meta.env.VITE_SUPABASE_URL)

export const oneIndangPath = '/oneindang'

export function isOneIndangPath(path: string) {
  return path === oneIndangPath || path.startsWith(`${oneIndangPath}/`)
}
