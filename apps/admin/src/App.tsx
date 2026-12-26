import type { ErrorInfo, ReactNode } from 'react'
import type { AdminSectionKey } from './app/sections'
import { Alert, AlertDescription, AlertTitle } from '@commission-index/ui/alert'
import { Button } from '@commission-index/ui/button'
import { Component, startTransition, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { aliasesPageLoader, editPageLoader, overviewPageLoader, suggestionPageLoader } from './app/routePreload'
import { adminSections, getAdminSectionForPath, normalizeAdminPath } from './app/sections'
import { AdminInternalLink } from './components/AdminInternalLink'
import { AdminPageShell, AdminRootLayout } from './components/AdminLayout'
import { FloatingNotice } from './components/FloatingNotice'
import { FloatingRebuildButton } from './components/FloatingRebuildButton'
import { useLazyComponent } from './lib/lazyComponent'
import { fetchLiveBuildInfo } from './lib/liveBuildInfo'
import { getWindowScrollTop } from './lib/navigation'
import { getPublicSiteUrl } from './lib/publicSiteUrl'

const LEGACY_CREATE_PATH = '/create'
const MERGED_EDIT_PATH = '/edit'

const focusOutlineClass
  = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:focus-visible:outline-gray-400'

function resolveAdminRoutePath(pathname: string, syncHistory = false) {
  const normalized = normalizeAdminPath(pathname)
  if (normalized === LEGACY_CREATE_PATH) {
    if (syncHistory) {
      window.history.replaceState(null, '', MERGED_EDIT_PATH)
    }
    return MERGED_EDIT_PATH
  }
  return normalized
}

function RouteLoadingNotice() {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(setVisible, 200, true)
    return () => window.clearTimeout(timer)
  }, [])
  return visible
    ? <FloatingNotice>Loading page…</FloatingNotice>
    : null
}

function RouteContentReady({ onReady }: { onReady: () => void }) {
  useLayoutEffect(onReady, [onReady])
  return null
}

function ActiveAdminRoute({
  sectionKey,
  onReady,
}: {
  sectionKey: AdminSectionKey
  onReady: () => void
}) {
  const overviewState = useLazyComponent(overviewPageLoader, sectionKey === 'overview')
  const editState = useLazyComponent(editPageLoader, sectionKey === 'edit')
  const aliasesState = useLazyComponent(aliasesPageLoader, sectionKey === 'aliases')
  const suggestionState = useLazyComponent(suggestionPageLoader, sectionKey === 'suggestion')

  if (sectionKey === 'overview') {
    if (overviewState.error) {
      throw overviewState.error
    }
    const OverviewPage = overviewPageLoader.cache.Component
    if (!overviewState.isLoaded || !OverviewPage) {
      return <RouteLoadingNotice />
    }
    return (
      <>
        <OverviewPage />
        <RouteContentReady onReady={onReady} />
      </>
    )
  }

  if (sectionKey === 'edit') {
    if (editState.error) {
      throw editState.error
    }
    const EditPage = editPageLoader.cache.Component
    if (!editState.isLoaded || !EditPage) {
      return <RouteLoadingNotice />
    }
    return <EditPage onReady={onReady} />
  }

  if (sectionKey === 'aliases') {
    if (aliasesState.error) {
      throw aliasesState.error
    }
    const AliasesPage = aliasesPageLoader.cache.Component
    if (!aliasesState.isLoaded || !AliasesPage) {
      return <RouteLoadingNotice />
    }
    return (
      <>
        <AliasesPage />
        <RouteContentReady onReady={onReady} />
      </>
    )
  }

  if (suggestionState.error) {
    throw suggestionState.error
  }
  const SuggestionPage = suggestionPageLoader.cache.Component
  if (!suggestionState.isLoaded || !SuggestionPage) {
    return <RouteLoadingNotice />
  }
  return (
    <>
      <SuggestionPage />
      <RouteContentReady onReady={onReady} />
    </>
  )
}

interface RouteLoadBoundaryProps {
  children: ReactNode
}

interface RouteLoadBoundaryState {
  error: Error | null
}

export class RouteLoadBoundary extends Component<RouteLoadBoundaryProps, RouteLoadBoundaryState> {
  state: RouteLoadBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): RouteLoadBoundaryState {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Admin route failed to render.', error, info.componentStack)
  }

  render() {
    if (this.state.error) {
      return (
        <Alert
          variant="destructive"
          className="flex-col items-start gap-4 rounded-2xl border-red-200 bg-card p-6 text-gray-900 dark:border-red-900 dark:bg-card dark:text-gray-100"
        >
          <div className="space-y-1">
            <AlertTitle role="heading" aria-level={2} className="text-sm font-semibold text-gray-900 dark:text-gray-100">
              This page could not be loaded.
            </AlertTitle>
            <AlertDescription className="text-sm text-gray-600 opacity-100 dark:text-gray-300">
              Reload the admin app to retry the page module.
            </AlertDescription>
          </div>
          <Button
            type="button"
            variant="secondary"
            onClick={() => window.location.reload()}
          >
            Reload admin
          </Button>
        </Alert>
      )
    }

    return this.props.children
  }
}

export function App() {
  const [currentPath, setCurrentPath] = useState(() => resolveAdminRoutePath(window.location.pathname, true))
  const scrollPositionByPathRef = useRef(new Map<string, number>())
  const currentPathRef = useRef(currentPath)
  const pendingScrollRef = useRef<{ path: string, top: number } | null>(null)
  const currentSection = getAdminSectionForPath(currentPath)
  const publicSiteUrl = getPublicSiteUrl()

  const handlePageReady = useCallback(() => {
    const pending = pendingScrollRef.current
    if (!pending || pending.path !== currentPath) {
      return
    }
    pendingScrollRef.current = null
    window.scrollTo({ behavior: 'auto', top: pending.top })
  }, [currentPath])

  useEffect(() => {
    currentPathRef.current = currentPath
  }, [currentPath])

  useEffect(() => {
    void fetchLiveBuildInfo().catch(() => {})
  }, [])

  useEffect(() => {
    const pageTitle = currentSection ? currentSection.title : 'Not Found'
    document.title = `${pageTitle} | Commission Admin`
  }, [currentSection])

  const navigateTo = useCallback((nextPath: string, historyMode: 'push' | 'replace' = 'push') => {
    const previousPath = currentPathRef.current
    const normalizedPath = resolveAdminRoutePath(nextPath)
    if (normalizedPath === previousPath) {
      return
    }

    scrollPositionByPathRef.current.set(previousPath, getWindowScrollTop())
    pendingScrollRef.current = {
      path: normalizedPath,
      top: scrollPositionByPathRef.current.get(normalizedPath) ?? 0,
    }

    if (historyMode === 'push') {
      window.history.pushState(null, '', normalizedPath)
    }
    else {
      window.history.replaceState(null, '', normalizedPath)
    }

    startTransition(() => {
      setCurrentPath(normalizedPath)
    })
  }, [])

  useEffect(() => {
    // Edit 按数据锚点恢复；其余页面刷新时仍交给浏览器恢复原位置。
    const previous = window.history.scrollRestoration
    window.history.scrollRestoration = currentSection?.key === 'edit'
      ? 'manual'
      : 'auto'
    return () => {
      window.history.scrollRestoration = previous
    }
  }, [currentSection?.key])

  useEffect(() => {
    const handlePopState = () => {
      scrollPositionByPathRef.current.set(currentPathRef.current, getWindowScrollTop())

      const normalizedPath = resolveAdminRoutePath(window.location.pathname, true)
      pendingScrollRef.current = {
        path: normalizedPath,
        top: scrollPositionByPathRef.current.get(normalizedPath) ?? 0,
      }
      startTransition(() => {
        setCurrentPath(normalizedPath)
      })
    }

    const cancelRestore = () => {
      pendingScrollRef.current = null
    }
    const cancelOnScrollKey = (event: KeyboardEvent) => {
      if ([
        'ArrowDown',
        'ArrowUp',
        'PageDown',
        'PageUp',
        'Home',
        'End',
        ' ',
      ].includes(event.key)) {
        cancelRestore()
      }
    }
    window.addEventListener('popstate', handlePopState)
    window.addEventListener('wheel', cancelRestore, { passive: true })
    window.addEventListener('touchmove', cancelRestore, { passive: true })
    window.addEventListener('keydown', cancelOnScrollKey)

    return () => {
      window.removeEventListener('popstate', handlePopState)
      window.removeEventListener('wheel', cancelRestore)
      window.removeEventListener('touchmove', cancelRestore)
      window.removeEventListener('keydown', cancelOnScrollKey)
    }
  }, [])

  if (!currentSection) {
    return (
      <AdminRootLayout>
        <RouteContentReady onReady={handlePageReady} />
        <div className="
          mx-auto max-w-[1600px] space-y-6 px-4 pt-6 pb-10
          sm:px-8
          lg:px-10
        "
        >
          <header className="space-y-2">
            <h1 className="
              text-[1.75rem]/9 font-medium tracking-tight text-gray-900
              dark:text-gray-100
            "
            >
              Not Found
            </h1>
            <p className="
              text-sm text-gray-600
              dark:text-gray-300
            "
            >
              This route is not part of the standalone admin shell.
            </p>
          </header>

          <section className="space-y-6 rounded-xl border border-gray-200 bg-card p-4 text-sm sm:p-6 dark:border-gray-800">
            <h2 className="
              text-sm font-semibold text-gray-900
              dark:text-gray-100
            "
            >
              Available routes
            </h2>
            <div className="
              grid gap-3
              sm:grid-cols-2
            "
            >
              {adminSections.map(section => (
                <AdminInternalLink
                  key={section.key}
                  href={section.path}
                  onNavigate={navigateTo}
                  className={`inline-flex min-h-10 pointer-coarse:min-h-11 items-center justify-between gap-4 rounded-lg border border-gray-300/90 bg-card px-4 py-2.5 text-sm font-medium text-gray-800 no-underline transition-colors hover:border-gray-400 hover:bg-gray-900/4 hover:text-gray-950 ${focusOutlineClass} dark:border-gray-700 dark:text-gray-200 dark:hover:border-gray-600 dark:hover:bg-white/6 dark:hover:text-white`}
                >
                  {section.title}
                  <span aria-hidden="true">→</span>
                </AdminInternalLink>
              ))}
            </div>
            <a
              href={publicSiteUrl}
              className={`inline-flex items-center gap-2 rounded-sm text-xs text-gray-600 hover:text-gray-900 ${focusOutlineClass} dark:text-gray-300 dark:hover:text-gray-100`}
            >
              Open public site
              <span aria-hidden="true">↗</span>
            </a>
          </section>
        </div>
      </AdminRootLayout>
    )
  }

  return (
    <AdminRootLayout>
      <AdminPageShell
        current={currentSection.key}
        title={currentSection.title}
        description={currentSection.description}
        onNavigate={navigateTo}
        publicSiteUrl={publicSiteUrl}
      >
        <RouteLoadBoundary key={currentPath}>
          <ActiveAdminRoute sectionKey={currentSection.key} onReady={handlePageReady} />
        </RouteLoadBoundary>
      </AdminPageShell>
      {currentSection.key !== 'overview' && <FloatingRebuildButton />}
    </AdminRootLayout>
  )
}
