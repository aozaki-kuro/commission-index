import type { ComponentType } from 'react'
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'

export interface LazyComponentLoader<TProps extends object = Record<string, never>> {
  cache: { Component: ComponentType<TProps> | null }
  load: () => Promise<ComponentType<TProps>>
  resetForTest: (nextImporter?: () => Promise<ComponentType<TProps>>) => void
  subscribe: (listener: () => void) => () => void
}

/**
 * Lightweight, non-Suspense lazy component loader backed by `useSyncExternalStore`.
 *
 * Unlike `React.lazy` + `<Suspense>`, calling `load()` on hover/focus populates `cache.Component`
 * directly so the first open renders synchronously with zero suspension, and an un-prefetched click
 * mounts the moment `import()` resolves without hitting React 19's 300ms Suspense reveal throttle.
 * Subscribing via `useSyncExternalStore` also closes the render-to-effect race window if a preload
 * resolves between render and commit. Failed fetches are never cached so retries always re-fetch.
 */
export function createLazyComponentLoader<TProps extends object = Record<string, never>>(
  defaultImporter: () => Promise<ComponentType<TProps>>,
): LazyComponentLoader<TProps> {
  const cache: { Component: ComponentType<TProps> | null } = { Component: null }
  const listeners = new Set<() => void>()
  let importer = defaultImporter
  let pending: Promise<ComponentType<TProps>> | null = null

  const notify = () => {
    for (const listener of listeners) {
      listener()
    }
  }

  const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }

  const load = (): Promise<ComponentType<TProps>> => {
    if (cache.Component) {
      return Promise.resolve(cache.Component)
    }
    if (!pending) {
      const request = importer().then(
        (Component) => {
          if (pending === request) {
            cache.Component = Component
            notify()
          }
          return Component
        },
        (error: unknown) => {
          if (pending === request) {
            pending = null
          }
          throw error
        },
      )
      pending = request
    }
    return pending
  }

  const resetForTest = (nextImporter: () => Promise<ComponentType<TProps>> = defaultImporter) => {
    importer = nextImporter
    pending = null
    cache.Component = null
    notify()
  }

  return { cache, load, resetForTest, subscribe }
}

/**
 * Triggers `loader.load()` whenever `enabled` is true and re-renders via `useSyncExternalStore`
 * as soon as `cache.Component` populates. Failed loads surface `error` and remain retryable via
 * `retry()` or by toggling `enabled` off and back on.
 */
export function useLazyComponent<TProps extends object>(
  loader: LazyComponentLoader<TProps>,
  enabled: boolean,
  triggerKey: number | string = 0,
) {
  const isLoaded = useSyncExternalStore(
    loader.subscribe,
    () => loader.cache.Component !== null,
    () => loader.cache.Component !== null,
  )
  const [attempt, setAttempt] = useState(0)
  const [errorState, setErrorState] = useState<{
    loader: LazyComponentLoader<TProps>
    attempt: number
    triggerKey: number | string
    error: unknown
  } | null>(null)

  useEffect(() => {
    if (!enabled || loader.cache.Component !== null) {
      return
    }
    let active = true
    void loader.load().then(
      () => {
        if (active) {
          setErrorState(null)
        }
      },
      (caughtError: unknown) => {
        if (active) {
          setErrorState({
            loader,
            attempt,
            triggerKey,
            error: caughtError,
          })
        }
      },
    )
    return () => {
      active = false
    }
  }, [attempt, enabled, loader, triggerKey])

  const retry = useCallback(() => {
    setErrorState(null)
    setAttempt(value => value + 1)
  }, [])

  const clearError = useCallback(() => {
    setErrorState(null)
  }, [])

  return {
    isLoaded,
    error: enabled
      && !isLoaded
      && errorState?.loader === loader
      && errorState.attempt === attempt
      && errorState.triggerKey === triggerKey
      ? errorState.error
      : null,
    retry,
    clearError,
  }
}
