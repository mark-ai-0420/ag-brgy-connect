import { createRouter as createTanStackRouter } from '@tanstack/react-router'
import { createIsomorphicFn } from '@tanstack/react-start'
import { routeTree } from './routeTree.gen'
import { DefaultErrorComponent, DefaultNotFoundComponent, DefaultPendingComponent } from './components/common/ErrorBoundary'

import { setupRouterSsrQueryIntegration } from '@tanstack/react-router-ssr-query'
import {
  getContext,
} from './integrations/tanstack-query/root-provider'

export async function getRouter() {
  const context = getContext()

  const router = createTanStackRouter({
    routeTree,
    context,
    scrollRestoration: true,
    defaultPreload: 'intent',
    defaultPreloadDelay: 50,
    defaultPreloadStaleTime: 10_000,
    defaultStaleTime: 5 * 60 * 1000,
    defaultGcTime: 10 * 60 * 1000,
    defaultErrorComponent: DefaultErrorComponent,
    defaultNotFoundComponent: DefaultNotFoundComponent,
    defaultPendingComponent: DefaultPendingComponent,
  })

  setupRouterSsrQueryIntegration({ router, queryClient: context.queryClient })

  // Server only: stamp this request's CSP nonce onto every script TanStack renders
  // (hydration stream, route scripts, head scripts).
  const nonce = await readCspNonce()
  if (nonce) router.options.ssr = { ...router.options.ssr, nonce }

  return router
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}

const readCspNonce = createIsomorphicFn()
  .server(async () => {
    if (import.meta.env.DEV) return undefined
    const { getCspNonce } = await import('./lib/csp-nonce')
    return getCspNonce()
  })
  .client(() => {
    // Hydration: reuse the nonce the server put on its scripts so client-side
    // navigations that inject scripts keep working under the nonce policy.
    return (
      document.querySelector<HTMLScriptElement>('script[nonce]')?.nonce ||
      document.querySelector<HTMLMetaElement>('meta[property="csp-nonce"]')?.content ||
      undefined
    )
  })
