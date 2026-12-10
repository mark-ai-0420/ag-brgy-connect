import { createFileRoute, notFound } from '@tanstack/react-router'
import { OneIndangDemo } from '#/components/oneindang/OneIndangDemo'
import { isLoopbackHttp, oneIndangEnabled } from '#/lib/oneindang/config'

export const Route = createFileRoute('/oneindang/')({
  beforeLoad: () => {
    if (!oneIndangEnabled || (typeof window !== 'undefined' && !isLoopbackHttp(window.location.origin))) throw notFound()
  },
  component: OneIndangDemo,
})
