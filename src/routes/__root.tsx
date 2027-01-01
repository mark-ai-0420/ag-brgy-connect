import {
  HeadContent,
  Scripts,
  createRootRouteWithContext,
  Outlet,
  useRouter,
  useRouterState,
} from '@tanstack/react-router'
import { TanStackRouterDevtoolsPanel } from '@tanstack/react-router-devtools'
import { TanStackDevtools } from '@tanstack/react-devtools'
import { useEffect, type ReactNode } from 'react'
import type { QueryClient } from '@tanstack/react-query'

import TanStackQueryDevtools from '../integrations/tanstack-query/devtools'
import appCss from '../styles.css?url'
import { Toaster } from '#/components/ui/sonner'
import { AuthProvider } from '#/hooks/useAuth'
import { TenantProvider } from '#/lib/tenant/TenantContext'
import { BarangayScopeProvider } from '#/hooks/useBarangayScope'
import { NavBar } from '#/components/layout/Navbar'
import { Footer } from '#/components/layout/Footer'
import { EmergencySpeedDial } from '#/components/emergency/EmergencySpeedDial'
import { KaDaineChatbot } from '#/components/chat/KaDaineChatbot'
import { SessionTimeoutModal } from '#/components/auth/SessionTimeoutModal'
import { OfflineIndicator } from '#/components/common/OfflineIndicator'
import { PWAInstallBanner } from '#/components/common/PWAInstallBanner'
import { isOneIndangPath, oneIndangEnabled } from '#/lib/oneindang/config'
import {
  DefaultErrorComponent,
  DefaultNotFoundComponent,
  DefaultPendingComponent,
} from '#/components/common/ErrorBoundary'

interface MyRouterContext {
  queryClient: QueryClient
}

export const Route = createRootRouteWithContext<MyRouterContext>()({
  head: ({ matches }) => {
    const demo = oneIndangEnabled && matches.some(match => isOneIndangPath(match.pathname))
    const title = demo ? 'OneIndang | Municipal exercise' : 'BrgyConnect | Barangay Daine, Indang, Cavite'
    const description = demo ? 'OneIndang municipal exercise for Indang, Cavite. No live intake or dispatch.' :
      'BrgyConnect: Official digital portal of Barangay Daine, Indang, Cavite for community services, document requests, announcements, and local business directory.'
    const icon = demo ? '/oneindang-icon.svg' : '/logo.jpg'
    const siteOrigin = 'https://ag-brgy-connect.vercel.app'
    const rawPath = matches.at(-1)?.pathname || '/'
    const pathname = rawPath.length > 1 && rawPath.endsWith('/') ? rawPath.slice(0, -1) : rawPath
    const canonical = siteOrigin + (pathname === '/' ? '/' : pathname)
    const socialImage = demo ? siteOrigin + '/oneindang-icon.svg' : siteOrigin + '/og-image.png'
    return {
      meta: [
        {
          charSet: 'utf-8',
        },
        {
          name: 'viewport',
          content: 'width=device-width, initial-scale=1',
        },
        {
          title,
        },
        {
          name: 'description',
          content: description,
        },
        {
          name: 'theme-color',
          content: '#0038A8',
        },
        {
          name: 'mobile-web-app-capable',
          content: 'yes',
        },
        {
          name: 'apple-mobile-web-app-capable',
          content: 'yes',
        },
        {
          name: 'apple-mobile-web-app-status-bar-style',
          content: 'black-translucent',
        },
        {
          name: 'apple-mobile-web-app-title',
          content: demo ? 'OneIndang' : 'BrgyConnect',
        },
        {
          property: 'og:title',
          content: title,
        },
        {
          property: 'og:description',
          content: description,
        },
        {
          property: 'og:type',
          content: 'website',
        },
        {
          property: 'og:image',
          content: socialImage,
        },
        {
          property: 'og:image:width',
          content: demo ? '256' : '1200',
        },
        {
          property: 'og:image:height',
          content: demo ? '256' : '630',
        },
        {
          property: 'og:url',
          content: canonical,
        },
        {
          name: 'twitter:card',
          content: 'summary_large_image',
        },
        {
          name: 'twitter:image',
          content: socialImage,
        },
        ...(demo ? [{ name: 'robots', content: 'noindex, nofollow' }] : []),
      ],
      links: [
        ...(!demo ? [{
          rel: 'canonical',
          href: canonical,
        }] : []),
        ...(!demo ? [{
          rel: 'preconnect',
          href: 'https://fonts.googleapis.com',
        },
        {
          rel: 'preconnect',
          href: 'https://fonts.gstatic.com',
          crossOrigin: 'anonymous' as const,
        },
        {
          rel: 'stylesheet',
          // impeccable-disable-next-line overused-font -- user-mandated brand typography
          href: 'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap',
        }] : []),
        {
          rel: 'stylesheet',
          href: appCss,
        },
        {
          rel: 'icon',
          href: icon,
        },
        {
          rel: 'apple-touch-icon',
          href: icon,
        },
        {
          rel: 'manifest',
          href: demo ? '/oneindang-manifest.webmanifest' : '/manifest.json',
        },
      ],
    }
  },
  errorComponent: DefaultErrorComponent,
  notFoundComponent: DefaultNotFoundComponent,
  pendingComponent: DefaultPendingComponent,
  shellComponent: RootDocument,
  component: RootComponent,
})

function RootComponent() {
  const pathname = useRouterState({ select: (s) => s.location.pathname })
  const demo = oneIndangEnabled && isOneIndangPath(pathname)
  const shouldSuppressFloating =
    pathname.startsWith('/auth') ||
    pathname.startsWith('/admin') ||
    (pathname.startsWith('/directory/') && pathname !== '/directory')

  useEffect(() => {
    if (!oneIndangEnabled && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        // SW registration failed silently
      })
    }
  }, [])

  if (demo) return <Outlet />

  return (
    <AuthProvider>
      <TenantProvider>
        <BarangayScopeProvider>
          <a
            href="#main-content"
            className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-[9999] focus:px-4 focus:py-2 focus:bg-primary focus:text-primary-foreground focus:rounded-md focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-ring min-h-[48px] min-w-[48px]"
          >
            Skip to main content
          </a>
          <OfflineIndicator />
          <NavBar />
          <main id="main-content" tabIndex={-1} className="flex-1 pb-28 md:pb-0 focus:outline-none">
            <Outlet />
          </main>
          <Footer />
          {!shouldSuppressFloating && <EmergencySpeedDial />}
          <div className="pointer-events-none fixed inset-x-4 bottom-20 z-50 flex max-h-(--dock-height) flex-col items-end gap-3 [--dock-height:calc(100dvh-6rem)] md:left-auto md:right-6 md:bottom-6 md:[--dock-height:calc(100dvh-4rem)] short-wide:left-4 short-wide:flex-row short-wide:items-start short-wide:justify-end">
            <PWAInstallBanner />
            {!shouldSuppressFloating && <KaDaineChatbot />}
          </div>
          <SessionTimeoutModal />
        </BarangayScopeProvider>
      </TenantProvider>
    </AuthProvider>
  )
}

function RootDocument({ children }: { children: ReactNode }) {
  const nonce = useRouter().options.ssr?.nonce
  return (
    <html lang="en" className="h-full" suppressHydrationWarning>
      <head>
        <HeadContent />
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  var theme = localStorage.getItem('theme');
                  var isDark = theme === 'dark' || (!theme && window.matchMedia('(prefers-color-scheme: dark)').matches);
                  if (isDark) {
                    document.documentElement.classList.add('dark');
                  } else {
                    document.documentElement.classList.remove('dark');
                  }
                } catch (e) {}
              })();
            `,
          }}
        />
      </head>
      <body className="h-full flex flex-col antialiased" suppressHydrationWarning>
        {children}
        
        <Toaster richColors position="top-right" />
        {process.env.NODE_ENV === 'development' && !oneIndangEnabled && (
          <TanStackDevtools
            config={{
              position: 'top-left',
            }}
            plugins={[
              {
                name: 'Tanstack Router',
                render: <TanStackRouterDevtoolsPanel />,
              },
              TanStackQueryDevtools,
            ]}
          />
        )}
        <Scripts />
      </body>
    </html>
  )
}
