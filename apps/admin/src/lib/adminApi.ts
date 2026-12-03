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
const TRAILING_SLASH_PATTERN = /\/+$/
const adminJsonCache = new Map<string, unknown>()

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
}

function trimTrailingSlash(value: string) {
  return value.replace(TRAILING_SLASH_PATTERN, '')
}

export function readCachedAdminJson<TPayload>(cacheKey: string) {
  return (adminJsonCache.get(cacheKey) as TPayload | undefined) ?? null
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

export async function fetchAdminJsonWithRetry<TPayload>(
  pathname: string,
  options: FetchAdminJsonOptions = {},
): Promise<TPayload> {
  const signal = options.signal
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
        throw new Error(`Failed to load ${pathname}: ${response.status}`)
      }

      const payload = (await response.json()) as TPayload
      writeCachedAdminJson(pathname, payload)

      return payload
    }
    catch (error) {
      if (signal?.aborted) {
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
async function fetchAdminAnalytics<T>(pathname: string, signal?: AbortSignal): Promise<T> {
  let lastError: unknown = null

  for (let attempt = 1; attempt <= ANALYTICS_ATTEMPTS; attempt += 1) {
    const { controller, cleanup } = createAbortController(signal)
    const timeoutId = setTimeout(() => controller.abort(), DEFAULT_REQUEST_TIMEOUT_MS)

    try {
      const response = await fetch(getAdminApiUrl(pathname), { signal: controller.signal, cache: 'no-store' })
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

export function fetchAdminInterest(signal?: AbortSignal) {
  return fetchAdminAnalytics<AdminInterestPayload>('/api/admin/interest', signal)
}

export function fetchAdminLinkClicks(signal?: AbortSignal) {
  return fetchAdminAnalytics<AdminLinkClicksPayload>('/api/admin/link-clicks', signal)
}

export async function fetchAdminOverviewPayload(
  options: FetchAdminJsonOptions = {},
): Promise<AdminOverviewPayload> {
  const [health, bootstrap, aliases, suggestion] = await Promise.all([
    fetchAdminJsonWithRetry<AdminHealthPayload>('/api/admin/health', options),
    fetchAdminJsonWithRetry<AdminBootstrapData>('/api/admin/bootstrap', options),
    fetchAdminJsonWithRetry<AdminAliasesData>('/api/admin/aliases/bootstrap', options),
    fetchAdminJsonWithRetry<HomeSuggestionAdminData>('/api/admin/suggestion', options),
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
