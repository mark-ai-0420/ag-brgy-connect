import { createMiddleware, createStart } from '@tanstack/react-start'
import { setResponseHeader } from '@tanstack/react-start/server'
import { cspNonceStorage, createCspNonce } from './lib/csp-nonce'

// Per-request CSP nonce. TanStack Start renders every page on demand, so a fresh
// nonce per response costs nothing extra and, unlike build-time hashes, stays
// valid when loader data embedded in the hydration scripts changes.
const cspNonceMiddleware = createMiddleware({ type: 'request' }).server(
  async ({ next, pathname }) => {
    const nonce = createCspNonce()
    return cspNonceStorage.run(nonce, async () => {
      const result = await next()
      const response = (result as { response?: unknown }).response
      const contentType =
        response instanceof Response ? (response.headers.get('content-type') ?? '') : ''
      const applyCsp = (value: string) => {
        setResponseHeader('Content-Security-Policy', value)
        if (response instanceof Response) response.headers.set('Content-Security-Policy', value)
      }
      const isExercise =
        process.env.VITE_ONEINDANG_EXERCISE === '1' && pathname.startsWith('/oneindang')
      if (!isExercise && !import.meta.env.DEV) {
        // Decide by response type, not by the request's Accept header, so every HTML
        // document gets the nonce policy whatever Accept the client sent.
        applyCsp(contentType.includes('text/html') ? cspWithNonce(nonce) : DEFAULT_CSP)
      }
      return result
    })
  },
)

function cspWithNonce(nonce: string) {
  return (
    [
      "default-src 'self'",
      `script-src 'self' 'nonce-${nonce}' 'unsafe-eval' https:`,
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: blob: https:",
      "connect-src 'self' https: wss:",
      "frame-ancestors 'none'",
    ].join('; ') + ';'
  )
}

// Non-document responses (assets, data, server functions) get the strict default policy,
// which allows no inline scripts.
const DEFAULT_CSP =
  "default-src 'self'; script-src 'self' https:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; connect-src 'self' https: wss:; frame-ancestors 'none';"

export const startInstance = createStart(() => ({
  requestMiddleware: [cspNonceMiddleware],
}))
