import type {
  AdminAliasesData,
  AdminBootstrapData,
  AliasSuggestionKind,
  AliasSuggestionResponse,
  HomeSuggestionAdminData,
} from '@commission-index/domain'

const DEFAULT_ATTEMPTS = 4
const DEFAULT_BASE_DELAY_MS = 250
const DEFAULT_REQUEST_TIMEOUT_MS = 8000
const SUGGESTION_TIMEOUT_MS = 60_000
const PRELOAD_TTL_MS = 10_000
const TRAILING_SLASH_PATTERN = /\/+$/
const adminJsonCache = new Map<string, unknown>()
const preloadedPromises = new Map<string, { promise: Promise<unknown>, expiresAt: number }>()

interface AdminHealthPayload {
  status: string
  message?: string
}

export interface AdminOverviewPayload {
  aliases: AdminAliasesData
  bootstrap: AdminBootstrapData
  health: AdminHealthPayload
  suggestion: HomeSuggestionAdminData
}

interface FetchAdminJsonOptions {
  signal?: AbortSignal
  preferPreloaded?: boolean
}

interface FetchAdminOverviewOptions extends FetchAdminJsonOptions {
  onBootstrapError?: (error: unknown) => void
  onPartial?: (partial: Partial<AdminOverviewPayload>) => void
}

interface FetchAdminAnalyticsOptions {
  signal?: AbortSignal
  preferPreloaded?: boolean
  bypassCache?: boolean
}

function trimTrailingSlash(value: string) {
  return value.replace(TRAILING_SLASH_PATTERN, '')
}

export function readCachedAdminJson<TPayload>(cacheKey: string): TPayload | null {
  const direct = adminJsonCache.get(cacheKey) as TPayload | undefined
  if (direct !== undefined) {
    return direct
  }

  if (cacheKey === '/api/admin/overview') {
    const health = adminJsonCache.get('/api/admin/health') as AdminHealthPayload | undefined
    const bootstrap = adminJsonCache.get('/api/admin/bootstrap') as AdminBootstrapData | undefined
    const aliases = adminJsonCache.get('/api/admin/aliases/bootstrap') as AdminAliasesData | undefined
    const suggestion = adminJsonCache.get('/api/admin/suggestion') as HomeSuggestionAdminData | undefined
    if (health && bootstrap && aliases && suggestion) {
      return {
        health,
        bootstrap,
        aliases,
        suggestion,
      } as TPayload
    }
  }

  return null
}

export function writeCachedAdminJson<TPayload>(cacheKey: string, payload: TPayload) {
  adminJsonCache.set(cacheKey, payload)
}

export function getAdminApiBaseUrl() {
  const configuredBaseUrl = import.meta.env.ADMIN_API_BASE_URL?.trim()

  if (configuredBaseUrl) {
    return trimTrailingSlash(configuredBaseUrl)
  }

  if (import.meta.env.DEV) {
    return 'http://127.0.0.1:8787'
  }

  return ''
}

export function getAdminApiUrl(pathname: string) {
  const normalizedPath = pathname.startsWith('/')
    ? pathname
    : `/${pathname}`
  const baseUrl = getAdminApiBaseUrl()

  return baseUrl
    ? `${baseUrl}${normalizedPath}`
    : normalizedPath
}

function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    let timeout: ReturnType<typeof setTimeout> | null = null

    const onAbort = () => {
      if (timeout !== null) {
        clearTimeout(timeout)
      }
      signal?.removeEventListener('abort', onAbort)
      reject(new DOMException('Aborted', 'AbortError'))
    }

    timeout = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true })
    }
  })
}

function createAbortController(signal?: AbortSignal) {
  const controller = new AbortController()

  if (!signal) {
    return {
      controller,
      cleanup: () => {},
    }
  }

  if (signal.aborted) {
    controller.abort(signal.reason)
    return {
      controller,
      cleanup: () => {},
    }
  }

  const onAbort = () => {
    controller.abort(signal.reason)
  }

  signal.addEventListener('abort', onAbort, { once: true })

  return {
    controller,
    cleanup: () => {
      signal.removeEventListener('abort', onAbort)
    },
  }
}

function raceWithAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) {
    return promise
  }
  if (signal.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'))
  }

  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(new DOMException('Aborted', 'AbortError'))
    }
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (error) => {
        signal.removeEventListener('abort', onAbort)
        reject(error)
      },
    )
  })
}

function consumePreloadedPromise<TPayload>(pathname: string, signal?: AbortSignal): Promise<TPayload> | null {
  const entry = preloadedPromises.get(pathname)
  if (!entry) {
    return null
  }
  preloadedPromises.delete(pathname)
  if (Date.now() > entry.expiresAt) {
    return null
  }
  return raceWithAbort(entry.promise as Promise<TPayload>, signal)
}

function registerPreload(pathname: string, factory: () => Promise<unknown>) {
  const existing = preloadedPromises.get(pathname)
  if (existing && Date.now() <= existing.expiresAt) {
    return
  }

  const promise = factory()
  promise.catch(() => {})
  preloadedPromises.set(pathname, {
    promise,
    expiresAt: Date.now() + PRELOAD_TTL_MS,
  })
}

export function preloadAdminJson<TPayload>(pathname: string) {
  registerPreload(pathname, () => fetchAdminJsonWithRetry<TPayload>(pathname))
}

export function clearAdminPreloadsForTest() {
  preloadedPromises.clear()
}

class NonRetryableHttpError extends Error {}

export async function fetchAdminJsonWithRetry<TPayload>(
  pathname: string,
  options: FetchAdminJsonOptions = {},
): Promise<TPayload> {
  const signal = options.signal
  if (options.preferPreloaded) {
    const preloaded = consumePreloadedPromise<TPayload>(pathname, signal)
    if (preloaded) {
      return preloaded
    }
  }

  const url = getAdminApiUrl(pathname)

  let lastError: unknown = null

  for (let attempt = 1; attempt <= DEFAULT_ATTEMPTS; attempt += 1) {
    const { controller, cleanup } = createAbortController(signal)
    let didTimeout = false
    const timeoutId = setTimeout(() => {
      didTimeout = true
      controller.abort()
    }, DEFAULT_REQUEST_TIMEOUT_MS)

    try {
      const response = await fetch(url, {
        signal: controller.signal,
        cache: 'no-store',
      })

      if (!response.ok) {
        const message = `Failed to load ${pathname}: ${response.status}`
        if (response.status >= 400 && response.status < 500 && response.status !== 429) {
          throw new NonRetryableHttpError(message)
        }
        throw new Error(message)
      }

      const payload = (await response.json()) as TPayload
      writeCachedAdminJson(pathname, payload)

      return payload
    }
    catch (error) {
      if (signal?.aborted || error instanceof NonRetryableHttpError) {
        throw error
      }

      lastError = didTimeout
        ? new Error(`Failed to load ${pathname}: request timeout (${DEFAULT_REQUEST_TIMEOUT_MS}ms)`)
        : error

      if (attempt < DEFAULT_ATTEMPTS) {
        await sleep(DEFAULT_BASE_DELAY_MS * attempt, signal)
      }
    }
    finally {
      clearTimeout(timeoutId)
      cleanup()
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error(`Failed to load ${pathname}.`)
}

export async function triggerRebuildDeploy(): Promise<{ status: string, message: string, dispatchedAt: string }> {
  const url = getAdminApiUrl('/api/admin/rebuild')
  const response = await fetch(url, {
    method: 'POST',
    cache: 'no-store',
  })
  // An HTML 5xx page or a login interstitial is not JSON; do not let the parse error mask the status.
  const data = await response.json().catch(() => null) as { status: string, message: string, dispatchedAt: string } | null
  if (!response.ok) {
    throw new Error(data?.message || `Rebuild request failed (HTTP ${response.status}).`)
  }
  if (!data)
    throw new Error('Rebuild request returned an unreadable response.')
  return data
}

interface AdminInterestPayload {
  since: string
  counts: Record<string, number>
}

interface AdminLinkClicksPayload {
  since: string
  until: string
  clicks: Array<{ url: string, count: number }>
}

/** The worker has no analytics key; retrying cannot heal it. */
export class AdminAnalyticsNotConfiguredError extends Error {}

const ANALYTICS_ATTEMPTS = 2

// Rybbit-backed reads: a 503 (no key) fails at once; anything else gets one retry. Success is cached for first paint.
async function fetchAdminAnalytics<T>(
  pathname: string,
  signalOrOptions?: AbortSignal | FetchAdminAnalyticsOptions,
): Promise<T> {
  const options: FetchAdminAnalyticsOptions = signalOrOptions instanceof AbortSignal || signalOrOptions === undefined
    ? { signal: signalOrOptions }
    : signalOrOptions
  const { signal, preferPreloaded = false, bypassCache = false } = options

  if (preferPreloaded) {
    const preloaded = consumePreloadedPromise<T>(pathname, signal)
    if (preloaded) {
      return preloaded
    }
  }

  let lastError: unknown = null

  for (let attempt = 1; attempt <= ANALYTICS_ATTEMPTS; attempt += 1) {
    const { controller, cleanup } = createAbortController(signal)
    const timeoutId = setTimeout(() => controller.abort(), DEFAULT_REQUEST_TIMEOUT_MS)

    try {
      const response = await fetch(getAdminApiUrl(pathname), {
        signal: controller.signal,
        ...(bypassCache || attempt > 1
          ? { cache: 'no-store' as const }
          : {}),
      })
      if (response.status === 503) {
        throw new AdminAnalyticsNotConfiguredError('Visitor analytics is not connected.')
      }
      if (!response.ok) {
        const data = await response.json().catch(() => null) as { message?: string } | null
        throw new Error(data?.message || `Failed to load ${pathname}: ${response.status}`)
      }
      const payload = (await response.json()) as T
      writeCachedAdminJson(pathname, payload)
      return payload
    }
    catch (error) {
      if (signal?.aborted || error instanceof AdminAnalyticsNotConfiguredError) {
        throw error
      }
      lastError = error
      if (attempt < ANALYTICS_ATTEMPTS) {
        await sleep(DEFAULT_BASE_DELAY_MS * attempt, signal)
      }
    }
    finally {
      clearTimeout(timeoutId)
      cleanup()
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error(`Failed to load ${pathname}.`)
}

export function preloadAdminAnalytics(pathname: '/api/admin/interest' | '/api/admin/link-clicks') {
  registerPreload(pathname, () => fetchAdminAnalytics(pathname, { bypassCache: false }))
}

export function fetchAdminInterest(signalOrOptions?: AbortSignal | FetchAdminAnalyticsOptions) {
  return fetchAdminAnalytics<AdminInterestPayload>('/api/admin/interest', signalOrOptions)
}

export function fetchAdminLinkClicks(signalOrOptions?: AbortSignal | FetchAdminAnalyticsOptions) {
  return fetchAdminAnalytics<AdminLinkClicksPayload>('/api/admin/link-clicks', signalOrOptions)
}

export async function fetchAdminOverviewPayload(
  options: FetchAdminOverviewOptions = {},
): Promise<AdminOverviewPayload> {
  const { onBootstrapError, onPartial, ...fetchOptions } = options
  const healthPromise = fetchAdminJsonWithRetry<AdminHealthPayload>('/api/admin/health', fetchOptions)
  const bootstrapPromise = fetchAdminJsonWithRetry<AdminBootstrapData>('/api/admin/bootstrap', fetchOptions)
  const aliasesPromise = fetchAdminJsonWithRetry<AdminAliasesData>('/api/admin/aliases/bootstrap', fetchOptions)
  const suggestionPromise = fetchAdminJsonWithRetry<HomeSuggestionAdminData>('/api/admin/suggestion', fetchOptions)

  if (onPartial) {
    void healthPromise.then(health => onPartial({ health }), () => {})
    void aliasesPromise.then(aliases => onPartial({ aliases }), () => {})
    void suggestionPromise.then(suggestion => onPartial({ suggestion }), () => {})
  }
  if (onPartial || onBootstrapError) {
    void bootstrapPromise.then(
      bootstrap => onPartial?.({ bootstrap }),
      error => onBootstrapError?.(error),
    )
  }

  try {
    const [health, bootstrap, aliases, suggestion] = await Promise.all([
      healthPromise,
      bootstrapPromise,
      aliasesPromise,
      suggestionPromise,
    ])

    const payload = {
      aliases,
      bootstrap,
      health,
      suggestion,
    }

    writeCachedAdminJson('/api/admin/overview', payload)

    return payload
  }
  catch (error) {
    // Wait for /api/admin/bootstrap to settle so an earlier failure in health/aliases/suggestion
    // does not prematurely mark bootstrap failed while it is still succeeding.
    await bootstrapPromise.catch(() => {})
    throw error
  }
}

export async function suggestAdminAliases(
  kind: AliasSuggestionKind,
  items: string[],
  signal?: AbortSignal,
): Promise<AliasSuggestionResponse> {
  const { controller, cleanup } = createAbortController(signal)
  let didTimeout = false
  const timeoutId = setTimeout(() => {
    didTimeout = true
    controller.abort()
  }, SUGGESTION_TIMEOUT_MS)

  try {
    const response = await fetch(getAdminApiUrl('/api/admin/aliases/suggest'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ kind, items }),
      signal: controller.signal,
      cache: 'no-store',
    })

    const data = await response.json().catch(() => null) as (AliasSuggestionResponse & { message?: string }) | { message?: string } | null
    if (!response.ok) {
      throw new Error(data && 'message' in data && data.message
        ? data.message
        : `Failed to suggest ${kind} aliases (HTTP ${response.status}).`)
    }
    if (!data || !('suggestions' in data) || !Array.isArray(data.suggestions)) {
      throw new Error('Alias suggestion endpoint returned an unreadable response.')
    }
    return data
  }
  catch (error) {
    if (signal?.aborted) {
      throw error
    }
    if (didTimeout) {
      throw new Error('Alias suggestion request timed out.')
    }
    throw error instanceof Error
      ? error
      : new Error('Failed to suggest aliases.')
  }
  finally {
    clearTimeout(timeoutId)
    cleanup()
  }
}
