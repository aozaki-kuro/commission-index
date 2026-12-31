import type { WebLocale } from '@config/locales'
import type {
  CommissionViewMode,
  FilterHomeHashOptions,
  HomeScrollSnapshot,
  ParsedHomeLocation,
} from './homeLocation'
import type { ViewSwitchScrollPlan, ViewSwitchTriggerSource } from './viewSwitchScroll'
import {
  ACTIVE_VIEW_PANEL_SELECTOR,
  isEntryVisibleForAnchoring,
} from './hashAnchor'
import {
  buildHomeLocaleSwitchUrl,
  buildHomeSearchUrl,
  buildHomeViewSwitchUrl,
  parseHomeLocation,
} from './homeLocation'
import { resolveViewSwitchScrollPlan } from './viewSwitchScroll'

export type HomeHistoryScrollSnapshot = HomeScrollSnapshot

export const HOME_HISTORY_SCROLL_STATE_FIELD = '__homeNavScroll'
const DEFAULT_SEARCH_DEBOUNCE_MS = 300
const MAX_VIEW_SCROLL_MEMORY_ENTRIES = 32
const CHARACTER_PANEL_SELECTOR = '[data-commission-view-panel="character"]'
const COMMISSION_ENTRY_SELECTOR = '[data-commission-entry="true"]'

export interface NavigationToken {
  readonly seq: number
  readonly isCurrent: () => boolean
}

export type NavigationCommitReason
  = | 'locale'
    | 'view'
    | 'search-input'
    | 'search-clear'
    | 'popstate'
    | 'hash-only'
    | 'bfcache'

export interface NavigationCommitEvent {
  readonly seq: number
  readonly reason: NavigationCommitReason
  readonly location: ParsedHomeLocation
  readonly previousLocation: ParsedHomeLocation
  readonly url: string
  readonly localeChanged: boolean
  readonly viewChanged: boolean
  readonly queryChanged: boolean
  readonly hashChanged: boolean
  readonly preserveUncommittedInput: boolean
  readonly restoreScrollY: number | null
  readonly historyScrollSnapshot: HomeScrollSnapshot | null
}

export interface HomeNavigationTransactionOptions {
  win?: Window
  doc?: Document
  searchDebounceMs?: number
  captureScrollSnapshot?: (win: Window) => HomeScrollSnapshot | null
}

export interface CommitViewSwitchOptions extends FilterHomeHashOptions {
  readonly source?: ViewSwitchTriggerSource
  readonly scrollPlan?: ViewSwitchScrollPlan
}

export interface HomeNavigationTransaction {
  getSequence: () => number
  beginAsync: () => NavigationToken
  captureToken: () => NavigationToken
  invalidate: () => number
  commitLocaleSwitch: (
    nextLocale: WebLocale,
    options?: FilterHomeHashOptions,
  ) => NavigationCommitEvent
  commitViewSwitch: (
    nextViewMode: CommissionViewMode,
    options?: CommitViewSwitchOptions,
  ) => NavigationCommitEvent
  scheduleSearchQuery: (rawQuery: string) => void
  flushPendingSearchQuery: () => boolean
  cancelPendingSearchQuery: () => boolean
  clearSearchQuery: () => NavigationCommitEvent
  hasPendingSearchQuery: () => boolean
  notifyHashCleared: (clearedHash?: string) => NavigationCommitEvent
  saveViewScrollY: (viewMode: CommissionViewMode, y: number, query?: string) => void
  getSavedViewScrollY: (viewMode: CommissionViewMode, query?: string) => number | undefined
  subscribe: (listener: (event: NavigationCommitEvent) => void) => () => void
  mount: () => () => void
  dispose: () => void
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function extractEntryPublicId(entry: HTMLElement): string | null {
  const direct = entry.dataset.commissionPublicId?.trim()
  if (direct)
    return direct

  const searchKey = entry.dataset.commissionSearchKey
  if (!searchKey)
    return null
  const sepIndex = searchKey.indexOf('::')
  if (sepIndex === -1)
    return null
  const publicId = searchKey.slice(sepIndex + 2).trim()
  return publicId || null
}

function findViewportAnchor(doc: Document, win: Window): {
  anchorPublicId: string | null
  anchorOffset: number | null
  anchorInArchived: boolean
} {
  const activePanel = doc.querySelector<HTMLElement>(ACTIVE_VIEW_PANEL_SELECTOR)
  const root: ParentNode = activePanel ?? doc
  const viewportHeight = win.innerHeight || doc.documentElement?.clientHeight || 0
  const archivedContainer = activePanel?.querySelector<HTMLElement>('[data-archived-sections-container="true"]') ?? null
  const archivedCollapsed = Boolean(archivedContainer?.classList.contains('hidden'))

  const tryEntry = (entry: HTMLElement, inArchived: boolean) => {
    const rect = entry.getBoundingClientRect()
    if (rect.height <= 0 || rect.bottom <= 0)
      return null
    const publicId = extractEntryPublicId(entry)
    if (!publicId)
      return null
    const intersectsViewport = viewportHeight > 0
      ? rect.top < viewportHeight
      : rect.top <= 0
    return {
      anchorPublicId: publicId,
      anchorOffset: Math.round(rect.top),
      anchorInArchived: intersectsViewport && inArchived,
    }
  }

  // Fast path: walk visible sections directly instead of running 4× ancestor `.closest()` per card,
  // skipping sections that lie completely above the viewport fold.
  const sections = root.querySelectorAll<HTMLElement>('section[data-character-section="true"]:not(.hidden)')
  if (sections.length > 0) {
    for (const section of sections) {
      const inArchived = Boolean(archivedContainer && archivedContainer.contains(section))
      if (inArchived && archivedCollapsed)
        continue
      const sectionRect = section.getBoundingClientRect()
      if (sectionRect.height > 0 && sectionRect.bottom <= 0)
        continue
      for (const entry of section.querySelectorAll<HTMLElement>(COMMISSION_ENTRY_SELECTOR)) {
        if (entry.classList.contains('hidden'))
          continue
        const hit = tryEntry(entry, inArchived)
        if (hit)
          return hit
      }
    }
    return { anchorPublicId: null, anchorOffset: null, anchorInArchived: false }
  }

  const entries = root.querySelectorAll<HTMLElement>(COMMISSION_ENTRY_SELECTOR)
  for (const entry of entries) {
    if (!isEntryVisibleForAnchoring(entry))
      continue
    const hit = tryEntry(
      entry,
      Boolean(archivedContainer
        ? archivedContainer.contains(entry)
        : entry.closest('[data-archived-sections-container="true"]')),
    )
    if (hit)
      return hit
  }

  return { anchorPublicId: null, anchorOffset: null, anchorInArchived: false }
}

function isViewportInsideArchivedContainer(archivedContainer: HTMLElement | null): boolean {
  if (!archivedContainer || archivedContainer.classList.contains('hidden'))
    return false
  const rect = archivedContainer.getBoundingClientRect()
  return rect.height > 0 && rect.top <= 0 && rect.bottom > 0
}

function isFocusInsideArchivedContainer(doc: Document, archivedContainer: HTMLElement | null): boolean {
  if (!archivedContainer || archivedContainer.classList.contains('hidden'))
    return false
  const active = doc.activeElement
  return active instanceof Element && archivedContainer.contains(active)
}

/**
 * Captures the current scroll snapshot (route, query, archived visibility, nearest visible artwork anchor
 * + viewport offset, and absolute `x`/`y`) for reload and per-entry Back/Forward history restoration.
 * Only records `archivedVisible: true` when archived is expanded AND either the viewport scroll position /
 * captured anchor or keyboard focus is genuinely inside `[data-archived-sections-container="true"]`,
 * so reloading at scroll-top, an active room, or below in the footer resets to collapsed.
 */
export function captureHomeScrollSnapshot(
  win: Window = window,
  doc: Document = win.document,
): HomeScrollSnapshot {
  const parsed = parseHomeLocation(win.location.href)
  const characterPanel = doc.querySelector<HTMLElement>(CHARACTER_PANEL_SELECTOR)
  const archivedContainer = characterPanel?.querySelector<HTMLElement>('[data-archived-sections-container="true"]') ?? null
  const domArchivedVisible = parsed.viewMode === 'character'
    && characterPanel?.dataset.archivedVisibility === 'visible'
  const { anchorPublicId, anchorOffset, anchorInArchived } = findViewportAnchor(doc, win)
  const focusInArchived = domArchivedVisible && isFocusInsideArchivedContainer(doc, archivedContainer)
  const viewportInArchived = domArchivedVisible && (
    anchorInArchived
    || (!anchorPublicId && isViewportInsideArchivedContainer(archivedContainer))
  )
  const archivedVisible = domArchivedVisible && (viewportInArchived || focusInArchived)
  return {
    pathname: win.location.pathname,
    search: win.location.search,
    view: parsed.viewMode,
    locale: parsed.locale,
    query: parsed.query,
    archivedVisible,
    anchorPublicId,
    anchorOffset,
    x: win.scrollX,
    y: win.scrollY,
  }
}

export function isValidHomeScrollSnapshot(value: unknown): value is HomeScrollSnapshot {
  if (!isPlainRecord(value))
    return false

  return (
    typeof value.pathname === 'string'
    && typeof value.search === 'string'
    && (value.view === 'character' || value.view === 'timeline')
    && typeof value.locale === 'string'
    && typeof value.query === 'string'
    && typeof value.archivedVisible === 'boolean'
    && (value.anchorPublicId === null || typeof value.anchorPublicId === 'string')
    && (value.anchorOffset === null || (typeof value.anchorOffset === 'number' && Number.isFinite(value.anchorOffset)))
    && typeof value.x === 'number'
    && Number.isFinite(value.x)
    && typeof value.y === 'number'
    && Number.isFinite(value.y)
  )
}

export function readHomeScrollFromHistoryState(state: unknown): HomeScrollSnapshot | null {
  if (!isPlainRecord(state))
    return null
  const candidate = state[HOME_HISTORY_SCROLL_STATE_FIELD]
  return isValidHomeScrollSnapshot(candidate)
    ? candidate
    : null
}

export function withHomeScrollInHistoryState(
  state: unknown,
  snapshot: HomeScrollSnapshot,
): Record<string, unknown> {
  const base = isPlainRecord(state)
    ? state
    : {}
  return {
    ...base,
    [HOME_HISTORY_SCROLL_STATE_FIELD]: snapshot,
  }
}

function withoutHomeScrollInHistoryState(state: unknown): unknown {
  if (!isPlainRecord(state) || !(HOME_HISTORY_SCROLL_STATE_FIELD in state))
    return state
  const next = { ...state }
  delete next[HOME_HISTORY_SCROLL_STATE_FIELD]
  return Object.keys(next).length === 0
    ? null
    : next
}

function snapshotMatchesWindowLocation(
  snapshot: HomeScrollSnapshot | null,
  win: Window,
  parsedLocation: ParsedHomeLocation,
): snapshot is HomeScrollSnapshot {
  if (!snapshot)
    return false
  return (
    snapshot.pathname === win.location.pathname
    && snapshot.search === win.location.search
    && snapshot.view === parsedLocation.viewMode
    && snapshot.locale === parsedLocation.locale
    && snapshot.query === parsedLocation.query
  )
}

function getRelativeHref(win: Window): string {
  return `${win.location.pathname}${win.location.search}${win.location.hash}`
}

function getScrollMemoryKey(viewMode: CommissionViewMode, query = ''): string {
  return `${viewMode}::${query.trim()}`
}

function createLocationSnapshot(win: Window): ParsedHomeLocation {
  return parseHomeLocation(win.location.href)
}

function safeReplaceState(win: Window, state: unknown, url: string): void {
  try {
    win.history.replaceState(state, '', url)
  }
  catch {
    // Ignore restricted history APIs (e.g. opaque origins).
  }
}

function safePushState(win: Window, state: unknown, url: string): void {
  try {
    win.history.pushState(state, '', url)
  }
  catch {
    // Ignore restricted history APIs.
  }
}

export function createHomeNavigationTransaction({
  win = typeof window !== 'undefined'
    ? window
    : undefined,
  doc,
  searchDebounceMs = DEFAULT_SEARCH_DEBOUNCE_MS,
  captureScrollSnapshot,
}: HomeNavigationTransactionOptions = {}): HomeNavigationTransaction {
  const resolveWindow = (): Window => {
    if (win)
      return win
    if (typeof window !== 'undefined')
      return window
    throw new Error('HomeNavigationTransaction requires a Window instance.')
  }

  const resolveSnapshotCapture = (resolvedWin: Window): HomeScrollSnapshot | null => {
    if (captureScrollSnapshot)
      return captureScrollSnapshot(resolvedWin)
    return captureHomeScrollSnapshot(resolvedWin, doc ?? resolvedWin.document)
  }

  let sequence = 0
  let lastLocation: ParsedHomeLocation | null = win
    ? createLocationSnapshot(win)
    : null
  let pendingSearchTimer: ReturnType<typeof setTimeout> | null = null
  let pendingSearchQuery: string | null = null
  let mounted = false
  let unmountListeners: (() => void) | null = null

  const listeners = new Set<(event: NavigationCommitEvent) => void>()
  const viewScrollMemory = new Map<string, number>()

  const getLastLocation = (resolvedWin: Window): ParsedHomeLocation => {
    if (!lastLocation)
      lastLocation = createLocationSnapshot(resolvedWin)
    return lastLocation
  }

  const notify = (event: NavigationCommitEvent) => {
    for (const listener of [...listeners]) {
      listener(event)
    }
  }

  const cancelPendingSearchTimer = () => {
    if (pendingSearchTimer !== null) {
      clearTimeout(pendingSearchTimer)
      pendingSearchTimer = null
    }
    pendingSearchQuery = null
  }

  const saveViewScrollY = (viewMode: CommissionViewMode, y: number, query = '') => {
    const key = getScrollMemoryKey(viewMode, query)
    const clampedY = Number.isFinite(y)
      ? Math.max(0, y)
      : 0
    if (viewScrollMemory.has(key))
      viewScrollMemory.delete(key)
    viewScrollMemory.set(key, clampedY)
    while (viewScrollMemory.size > MAX_VIEW_SCROLL_MEMORY_ENTRIES) {
      const oldestKey = viewScrollMemory.keys().next().value
      if (oldestKey === undefined)
        break
      viewScrollMemory.delete(oldestKey)
    }
  }

  const getSavedViewScrollY = (viewMode: CommissionViewMode, query = ''): number | undefined => {
    return viewScrollMemory.get(getScrollMemoryKey(viewMode, query))
  }

  const stampCurrentHistorySnapshot = (resolvedWin: Window) => {
    if (resolvedWin.location.hash)
      return
    const snapshot = resolveSnapshotCapture(resolvedWin)
    if (!snapshot)
      return
    safeReplaceState(
      resolvedWin,
      withHomeScrollInHistoryState(resolvedWin.history.state, snapshot),
      getRelativeHref(resolvedWin),
    )
  }

  const buildEvent = ({
    reason,
    previousLocation,
    location,
    url,
    preserveUncommittedInput,
    restoreScrollY,
    historyScrollSnapshot,
  }: {
    reason: NavigationCommitReason
    previousLocation: ParsedHomeLocation
    location: ParsedHomeLocation
    url: string
    preserveUncommittedInput: boolean
    restoreScrollY: number | null
    historyScrollSnapshot: HomeScrollSnapshot | null
  }): NavigationCommitEvent => Object.freeze({
    seq: sequence,
    reason,
    location,
    previousLocation,
    url,
    localeChanged: location.locale !== previousLocation.locale,
    viewChanged: location.viewMode !== previousLocation.viewMode,
    queryChanged: location.query !== previousLocation.query,
    hashChanged: location.hash !== previousLocation.hash,
    preserveUncommittedInput,
    restoreScrollY,
    historyScrollSnapshot,
  })

  const commitSearchQueryNow = (
    resolvedWin: Window,
    rawQuery: string,
    reason: 'search-input' | 'search-clear',
  ): NavigationCommitEvent => {
    const previousLocation = getLastLocation(resolvedWin)
    const currentUrl = getRelativeHref(resolvedWin)
    const nextUrl = buildHomeSearchUrl(resolvedWin.location.href, rawQuery)

    if (nextUrl !== currentUrl) {
      // Strip any stale per-entry scroll snapshot whenever `?q=` changes so an old snapshot
      // from a different query never leaks onto this history entry.
      safeReplaceState(
        resolvedWin,
        withoutHomeScrollInHistoryState(resolvedWin.history.state),
        nextUrl,
      )
    }

    const nextLocation = createLocationSnapshot(resolvedWin)
    lastLocation = nextLocation
    const event = buildEvent({
      reason,
      previousLocation,
      location: nextLocation,
      url: getRelativeHref(resolvedWin),
      preserveUncommittedInput: false,
      restoreScrollY: null,
      historyScrollSnapshot: null,
    })
    notify(event)
    return event
  }

  const flushPendingSearchQuery = (): boolean => {
    if (pendingSearchTimer === null && pendingSearchQuery === null)
      return false
    const rawQuery = pendingSearchQuery ?? ''
    cancelPendingSearchTimer()
    const resolvedWin = resolveWindow()
    commitSearchQueryNow(resolvedWin, rawQuery, 'search-input')
    return true
  }

  const cancelPendingSearchQuery = (): boolean => {
    if (pendingSearchTimer === null && pendingSearchQuery === null)
      return false
    cancelPendingSearchTimer()
    return true
  }

  const scheduleSearchQuery = (rawQuery: string) => {
    const resolvedWin = resolveWindow()
    if (pendingSearchTimer !== null) {
      clearTimeout(pendingSearchTimer)
      pendingSearchTimer = null
    }
    pendingSearchQuery = rawQuery

    const delay = Math.max(0, searchDebounceMs)
    if (delay === 0) {
      pendingSearchQuery = null
      commitSearchQueryNow(resolvedWin, rawQuery, 'search-input')
      return
    }

    pendingSearchTimer = setTimeout(() => {
      pendingSearchTimer = null
      const queryToCommit = pendingSearchQuery ?? ''
      pendingSearchQuery = null
      commitSearchQueryNow(resolvedWin, queryToCommit, 'search-input')
    }, delay)
  }

  const clearSearchQuery = (): NavigationCommitEvent => {
    cancelPendingSearchTimer()
    const resolvedWin = resolveWindow()
    return commitSearchQueryNow(resolvedWin, '', 'search-clear')
  }

  const commitLocaleSwitch = (
    nextLocale: WebLocale,
    options?: FilterHomeHashOptions,
  ): NavigationCommitEvent => {
    const resolvedWin = resolveWindow()
    flushPendingSearchQuery()

    const previousLocation = createLocationSnapshot(resolvedWin)
    const currentUrl = getRelativeHref(resolvedWin)
    const nextUrl = buildHomeLocaleSwitchUrl(resolvedWin.location.href, nextLocale, options)

    sequence += 1

    if (nextUrl !== currentUrl) {
      stampCurrentHistorySnapshot(resolvedWin)
      safePushState(
        resolvedWin,
        withoutHomeScrollInHistoryState(resolvedWin.history.state),
        nextUrl,
      )
    }

    const nextLocation = createLocationSnapshot(resolvedWin)
    lastLocation = nextLocation
    const event = buildEvent({
      reason: 'locale',
      previousLocation,
      location: nextLocation,
      url: getRelativeHref(resolvedWin),
      preserveUncommittedInput: false,
      restoreScrollY: null,
      historyScrollSnapshot: null,
    })
    notify(event)
    return event
  }

  const commitViewSwitch = (
    nextViewMode: CommissionViewMode,
    options?: CommitViewSwitchOptions,
  ): NavigationCommitEvent => {
    const resolvedWin = resolveWindow()
    const resolvedDoc = doc ?? resolvedWin.document
    // Flush any pending search debounce onto the leaving history entry before pushing the new view entry.
    flushPendingSearchQuery()

    const previousLocation = createLocationSnapshot(resolvedWin)
    const scrollPlan = options?.scrollPlan ?? resolveViewSwitchScrollPlan({
      win: resolvedWin,
      doc: resolvedDoc,
      source: options?.source,
    })
    saveViewScrollY(previousLocation.viewMode, resolvedWin.scrollY, previousLocation.query)

    const currentUrl = getRelativeHref(resolvedWin)
    const nextUrl = buildHomeViewSwitchUrl(resolvedWin.location.href, nextViewMode, options)

    sequence += 1

    if (nextUrl !== currentUrl) {
      stampCurrentHistorySnapshot(resolvedWin)
      safePushState(
        resolvedWin,
        withoutHomeScrollInHistoryState(resolvedWin.history.state),
        nextUrl,
      )
    }

    const nextLocation = createLocationSnapshot(resolvedWin)
    lastLocation = nextLocation
    const restoreScrollY = nextLocation.hash
      ? null
      : scrollPlan.mode === 'list-entry'
        ? scrollPlan.targetY
        : null

    const event = buildEvent({
      reason: 'view',
      previousLocation,
      location: nextLocation,
      url: getRelativeHref(resolvedWin),
      preserveUncommittedInput: false,
      restoreScrollY,
      historyScrollSnapshot: null,
    })
    notify(event)
    return event
  }

  const handlePopState = (popEvent: PopStateEvent) => {
    const resolvedWin = resolveWindow()
    const previousLocation = getLastLocation(resolvedWin)
    const nextLocation = createLocationSnapshot(resolvedWin)

    const localeChanged = nextLocation.locale !== previousLocation.locale
    const viewChanged = nextLocation.viewMode !== previousLocation.viewMode
    const queryChanged = nextLocation.query !== previousLocation.query
    const hashChanged = nextLocation.hash !== previousLocation.hash
    const pathnameChanged = nextLocation.pathname !== previousLocation.pathname
    const isHashOnly = !localeChanged && !viewChanged && !queryChanged && !pathnameChanged && hashChanged

    if (isHashOnly) {
      // Hash-only navigation preserves any uncommitted search input in progress.
      lastLocation = nextLocation
      notify(buildEvent({
        reason: 'hash-only',
        previousLocation,
        location: nextLocation,
        url: getRelativeHref(resolvedWin),
        preserveUncommittedInput: true,
        restoreScrollY: null,
        historyScrollSnapshot: null,
      }))
      return
    }

    // URL wins over uncommitted input when popstate changes query/route; never push/replace history on popstate.
    if (queryChanged || viewChanged || localeChanged) {
      cancelPendingSearchTimer()
    }

    sequence += 1
    const rawSnapshot = readHomeScrollFromHistoryState(
      popEvent.state ?? resolvedWin.history.state,
    )
    const historyScrollSnapshot = snapshotMatchesWindowLocation(rawSnapshot, resolvedWin, nextLocation)
      ? rawSnapshot
      : null
    const restoreScrollY = nextLocation.hash
      ? null
      : (historyScrollSnapshot?.y ?? getSavedViewScrollY(nextLocation.viewMode, nextLocation.query) ?? null)

    lastLocation = nextLocation
    notify(buildEvent({
      reason: 'popstate',
      previousLocation,
      location: nextLocation,
      url: getRelativeHref(resolvedWin),
      preserveUncommittedInput: !queryChanged && !viewChanged && !localeChanged,
      restoreScrollY,
      historyScrollSnapshot,
    }))
  }

  const handleHashChange = () => {
    const resolvedWin = resolveWindow()
    const previousLocation = getLastLocation(resolvedWin)
    const nextLocation = createLocationSnapshot(resolvedWin)
    if (
      nextLocation.hash === previousLocation.hash
      && nextLocation.pathname === previousLocation.pathname
      && nextLocation.query === previousLocation.query
    ) {
      return
    }

    const isHashOnly
      = nextLocation.locale === previousLocation.locale
        && nextLocation.viewMode === previousLocation.viewMode
        && nextLocation.query === previousLocation.query
        && nextLocation.pathname === previousLocation.pathname

    if (!isHashOnly)
      return

    lastLocation = nextLocation
    notify(buildEvent({
      reason: 'hash-only',
      previousLocation,
      location: nextLocation,
      url: getRelativeHref(resolvedWin),
      preserveUncommittedInput: true,
      restoreScrollY: null,
      historyScrollSnapshot: null,
    }))
  }

  const handlePageHide = (event: PageTransitionEvent) => {
    const resolvedWin = resolveWindow()
    const current = createLocationSnapshot(resolvedWin)
    saveViewScrollY(current.viewMode, resolvedWin.scrollY, current.query)
    if (!event.persisted) {
      // Flush pending search query on full unload so reload snapshots match the typed query.
      flushPendingSearchQuery()
    }
    // Never detach listeners when `event.persisted === true` so BFCache restores keep working without re-mounting.
  }

  const handlePageShow = (event: PageTransitionEvent) => {
    if (!event.persisted)
      return
    const resolvedWin = resolveWindow()
    const previousLocation = getLastLocation(resolvedWin)
    const nextLocation = createLocationSnapshot(resolvedWin)
    lastLocation = nextLocation
    // BFCache restore: never overwrite browser scroll or duplicate mounts/analytics.
    notify(buildEvent({
      reason: 'bfcache',
      previousLocation,
      location: nextLocation,
      url: getRelativeHref(resolvedWin),
      preserveUncommittedInput: true,
      restoreScrollY: null,
      historyScrollSnapshot: null,
    }))
  }

  const mount = () => {
    const resolvedWin = resolveWindow()
    if (mounted && unmountListeners) {
      return unmountListeners
    }
    mounted = true
    lastLocation = createLocationSnapshot(resolvedWin)

    resolvedWin.addEventListener('popstate', handlePopState)
    resolvedWin.addEventListener('hashchange', handleHashChange)
    resolvedWin.addEventListener('pagehide', handlePageHide)
    resolvedWin.addEventListener('pageshow', handlePageShow)

    const cleanup = () => {
      if (!mounted)
        return
      mounted = false
      cancelPendingSearchTimer()
      resolvedWin.removeEventListener('popstate', handlePopState)
      resolvedWin.removeEventListener('hashchange', handleHashChange)
      resolvedWin.removeEventListener('pagehide', handlePageHide)
      resolvedWin.removeEventListener('pageshow', handlePageShow)
      unmountListeners = null
    }
    unmountListeners = cleanup
    return cleanup
  }

  const dispose = () => {
    unmountListeners?.()
    cancelPendingSearchTimer()
    listeners.clear()
    viewScrollMemory.clear()
  }

  const beginAsync = (): NavigationToken => {
    sequence += 1
    const seq = sequence
    return Object.freeze({
      seq,
      isCurrent: () => seq === sequence,
    })
  }

  const captureToken = (): NavigationToken => {
    const seq = sequence
    return Object.freeze({
      seq,
      isCurrent: () => seq === sequence,
    })
  }

  const invalidate = (): number => {
    sequence += 1
    return sequence
  }

  const notifyHashCleared = (clearedHash?: string): NavigationCommitEvent => {
    const resolvedWin = resolveWindow()
    const currentPrevious = getLastLocation(resolvedWin)
    const previousLocation = clearedHash && currentPrevious.hash !== clearedHash
      ? parseHomeLocation(`${resolvedWin.location.pathname}${resolvedWin.location.search}${clearedHash}`)
      : currentPrevious
    const nextLocation = createLocationSnapshot(resolvedWin)
    lastLocation = nextLocation

    const event = buildEvent({
      reason: 'hash-only',
      previousLocation,
      location: nextLocation,
      url: getRelativeHref(resolvedWin),
      preserveUncommittedInput: true,
      restoreScrollY: null,
      historyScrollSnapshot: null,
    })
    notify(event)
    return event
  }

  return {
    getSequence: () => sequence,
    beginAsync,
    captureToken,
    invalidate,
    commitLocaleSwitch,
    commitViewSwitch,
    scheduleSearchQuery,
    flushPendingSearchQuery,
    cancelPendingSearchQuery,
    clearSearchQuery,
    hasPendingSearchQuery: () => pendingSearchTimer !== null || pendingSearchQuery !== null,
    notifyHashCleared,
    saveViewScrollY,
    getSavedViewScrollY,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    mount,
    dispose,
  }
}

let defaultTransaction: HomeNavigationTransaction | null = null

export function getHomeNavigationTransaction(): HomeNavigationTransaction {
  if (!defaultTransaction) {
    defaultTransaction = createHomeNavigationTransaction()
  }
  return defaultTransaction
}

export function resetHomeNavigationTransaction(): void {
  defaultTransaction?.dispose()
  defaultTransaction = null
}
