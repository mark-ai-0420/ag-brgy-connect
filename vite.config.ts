import { defineConfig } from 'vite'
import { devtools } from '@tanstack/devtools-vite'

import { tanstackStart } from '@tanstack/react-start/plugin/vite'

import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { nitro } from 'nitro/vite'

// Fixed policy for static files and server-function responses, which are not server-rendered
// documents. It allows no inline scripts. Server-rendered HTML documents get a per-request
// nonce policy from src/start.ts instead. Nitro applies route-rule headers after the app
// responds, so '/**' must not set a CSP or it would overwrite the nonce policy.
const STATIC_CSP =
  "default-src 'self'; script-src 'self' https:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; connect-src 'self' https: wss:; frame-ancestors 'none';"

const exerciseApi = process.env.VITE_SUPABASE_URL
const exerciseOrigin = process.env.VITE_ONEINDANG_EXERCISE === '1' && exerciseApi &&
  /^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?\/?$/.test(exerciseApi) ? new URL(exerciseApi).origin : null

// Vendor chunk names, matching the previous manualChunks rules.
function vendorChunkName(id) {
  if (!id.includes('node_modules')) return null
  if (id.includes('leaflet')) return 'vendor-leaflet'
  if (id.includes('@supabase')) return 'vendor-supabase'
  if (id.includes('lucide-react')) return 'vendor-icons'
  if (id.includes('date-fns')) return 'vendor-date'
  if (id.includes('zod')) return 'vendor-zod'
  if (id.includes('react-dom') || id.includes('/react/') || id.includes('scheduler')) return 'vendor-react'
  if (id.includes('@tanstack/react-router') || id.includes('@tanstack/router-core')) return 'vendor-router'
  return null
}

const config = defineConfig({
  envDir: exerciseOrigin ? false : undefined,
  resolve: { tsconfigPaths: true },
  build: {
    target: 'esnext',
    cssMinify: true,
    sourcemap: 'hidden',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('recharts') || id.includes('d3-')) return 'vendor-charts'
            if (id.includes('leaflet')) return 'vendor-leaflet'
            if (id.includes('@supabase')) return 'vendor-supabase'
            if (id.includes('lucide-react')) return 'vendor-icons'
            if (id.includes('date-fns')) return 'vendor-date'
            if (id.includes('zod')) return 'vendor-zod'
            if (id.includes('react-dom') || id.includes('/react/') || id.includes('scheduler')) return 'vendor-react'
            if (id.includes('@tanstack/react-router') || id.includes('@tanstack/router-core')) return 'vendor-router'
          }
        },
      },
    },
  },
  environments: {
    client: {
      build: {
        rollupOptions: {
          output: {
            // Rolldown's deprecated manualChunks also pulls a group's dependencies into the
            // group chunk, which parked React inside vendor-charts and made every public page
            // download Recharts (~117 KB gzip). Grouping chart modules without their
            // dependencies keeps Recharts in the lazy admin dashboard chunk. Client only:
            // the same setting breaks the SSR bundle's React interop.
            codeSplitting: {
              groups: [
                {
                  name: 'vendor-charts',
                  test: /[\\/]node_modules[\\/](?:recharts|victory-vendor|es-toolkit|decimal.js-light|@reduxjs|redux|redux-thunk|react-redux|reselect|immer|eventemitter3|react-is|internmap|d3-[^\\/]+)[\\/]/,
                  includeDependenciesRecursively: false,
                },
                {
                  name: (id) => vendorChunkName(id),
                },
              ],
            },
          },
        },
      },
    },
  },
  plugins: [
    devtools({
      removeDevtoolsOnBuild: true,
    }),
    nitro({
      preset: process.env.VERCEL ? 'vercel' : undefined,
      rollupConfig: { external: [/^@sentry\//] },
      routeRules: {
        '/**': {
          headers: {
            'X-Content-Type-Options': 'nosniff',
            'Cross-Origin-Opener-Policy': 'same-origin',
            'X-DNS-Prefetch-Control': 'off',
            'X-Frame-Options': 'DENY',
            'X-XSS-Protection': '1; mode=block',
            'Referrer-Policy': 'strict-origin-when-cross-origin',
            'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self)',
            'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
          },
        },
        ...(exerciseOrigin ? { '/oneindang/**': { headers: {
          'Cache-Control': 'no-store',
          'X-Robots-Tag': 'noindex, nofollow',
          'Content-Security-Policy': `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ${exerciseOrigin}; frame-ancestors 'none'`,
        } } } : {}),
        '/_serverFn/**': { headers: { 'Content-Security-Policy': STATIC_CSP } },
        '/assets/**': { headers: { 'cache-control': 'public, max-age=31536000, immutable', 'Content-Security-Policy': STATIC_CSP } },
        '/seed-images/**': { headers: { 'cache-control': 'public, max-age=31536000, immutable', 'Content-Security-Policy': STATIC_CSP } },
        '/logo.jpg': { headers: { 'Content-Security-Policy': STATIC_CSP } },
        '/manifest.json': { headers: { 'Content-Security-Policy': STATIC_CSP } },
        '/og-image.png': { headers: { 'Content-Security-Policy': STATIC_CSP } },
        '/robots.txt': { headers: { 'Content-Security-Policy': STATIC_CSP } },
        '/sitemap.xml': { headers: { 'Content-Security-Policy': STATIC_CSP } },
        '/sw.js': { headers: { 'Content-Security-Policy': STATIC_CSP } },
        '/emergency-offline.html': { headers: { 'Content-Security-Policy': STATIC_CSP } },
        '/oneindang-icon.svg': { headers: { 'Content-Security-Policy': STATIC_CSP } },
        '/oneindang-manifest.webmanifest': { headers: { 'Content-Security-Policy': STATIC_CSP } },
        '/oneindang-offline.html': { headers: { 'Content-Security-Policy': STATIC_CSP } },
        '/oneindang-sw.js': { headers: { 'Content-Security-Policy': STATIC_CSP } },
      },
    }),
    tailwindcss(),
    tanstackStart(),
    viteReact(),
  ],
})

export default config
