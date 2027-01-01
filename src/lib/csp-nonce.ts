import { AsyncLocalStorage } from 'node:async_hooks'

// Holds the CSP nonce for the current server request. Only imported on the server
// (src/start.ts and the router factory's server branch).
export const cspNonceStorage = new AsyncLocalStorage<string>()

export function createCspNonce(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary)
}

export function getCspNonce(): string | undefined {
  return cspNonceStorage.getStore()
}
