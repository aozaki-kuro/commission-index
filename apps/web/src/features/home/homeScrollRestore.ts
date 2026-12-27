import type { CommissionViewMode, HomeScrollSnapshot } from '@lib/navigation/homeLocation'
import {
  isArchivedCharactersVisible,
  requestArchivedCharactersVisibility,
} from '@features/home/commission/archivedCharactersState'
import { getHashAnchorLifecycle } from '@lib/navigation/hashAnchor'
import { parseHomeLocation } from '@lib/navigation/homeLocation'
import {
  getHomeNavigationTransaction,
  isValidHomeScrollSnapshot,
  readHomeScrollFromHistoryState,
  withHomeScrollInHistoryState,
} from '@lib/navigation/homeNavigationTransaction'
import { jumpToCommissionSearch } from '@lib/navigation/jumpToCommissionSearch'
import { restoreScrollPosition as restoreWindowScrollPosition } from '@lib/navigation/restoreScrollPosition'

export type { HomeScrollSnapshot }

export type HomeScrollRestoreTier
  = | 'hash'
    | 'history'
    | 'reload'
    | 'search-query'
    | 'view-memory'
    | 'none'

const HOME_SCROLL_STATE_STORAGE_KEY = 'home:scroll-state'
const HOME_SCROLL_RESTORING_ATTRIBUTE = 'data-home-scroll-restoring'
const HOME_SCROLL_RESTORE_FAILSAFE_MS = 1500
const ACTIVE_VIEW_PANEL_SELECTOR
  = '[data-commission-view-panel][data-commission-view-active="true"]'
const INACTIVE_VIEW_PANEL_SELECTOR
  = '[data-commission-view-panel][data-commission-view-active="false"]'
const COMMISSION_ENTRY_SELECTOR = '[data-commission-entry="true"]'
const ARCHIVED_COLLAPSED_SELECTOR = '[data-archived-sections-container="true"].hidden'
const MODIFIER_ONLY_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta'])
const BACKSLASH_PATTERN = /\\/g
const DOUBLE_QUOTE_PATTERN = /"/g

type Cleanup = () => void

export interface HomeScrollRestoreDeps {
  readNavigationType: (win: Window) => string
  restoreScrollPosition: (win: Window, position: { x: number, y: number }) => void
  isExplicitHashResolvable: (win: Window, doc: Document) => boolean
  readHistoryScrollSnapshot: (win: Window) => HomeScrollSnapshot | null
  focusInitialSearch: (win: Window, doc: Document) => void
  readSavedViewScrollY: (viewMode: CommissionViewMode, query: string) => number | undefined
  requestArchivedVisible: (win: Window) => void
  onRestoreTierSelected?: (tier: HomeScrollRestoreTier) => void
}

export interface MountHomeScrollRestoreOptions {
  deps?: Partial<HomeScrollRestoreDeps>
  win?: Window
  doc?: Document
}

function escapeAttributeValue(value: string): string {
  return value.replace(BACKSLASH_PATTERN, '\\\\').replace(DOUBLE_QUOTE_PATTERN, '\\"')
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

function isEntryVisibleForAnchoring(entry: HTMLElement): boolean {
  if (entry.classList.contains('hidden'))
    return false
  if (entry.closest(INACTIVE_VIEW_PANEL_SELECTOR))
    return false
  if (entry.closest(ARCHIVED_COLLAPSED_SELECTOR))
    return false
  if (entry.closest('[data-character-section="true"].hidden'))
    return false
  return true
}

function findViewportAnchor(doc: Document): { anchorPublicId: string | null, anchorOffset: number | null } {
  const root: ParentNode = doc.querySelector<HTMLElement>(ACTIVE_VIEW_PANEL_SELECTOR) ?? doc
  const entries = root.querySelectorAll<HTMLElement>(COMMISSION_ENTRY_SELECTOR)

  for (const entry of entries) {
    if (!isEntryVisibleForAnchoring(entry))
      continue
    const rect = entry.getBoundingClientRect()
    if (rect.height <= 0 || rect.bottom <= 0)
      continue
    const publicId = extractEntryPublicId(entry)
    if (publicId) {
      return {
        anchorPublicId: publicId,
        anchorOffset: Math.round(rect.top),
      }
    }
  }

  return { anchorPublicId: null, anchorOffset: null }
}

function findEntryByPublicId(publicId: string, doc: Document): HTMLElement | null {
  const root: ParentNode = doc.querySelector<HTMLElement>(ACTIVE_VIEW_PANEL_SELECTOR) ?? doc
  const escaped = escapeAttributeValue(publicId)
  const target
    = root.querySelector<HTMLElement>(`[data-commission-public-id="${escaped}"]`)
      ?? root.querySelector<HTMLElement>(`[data-commission-search-key$="::${escaped}"]`)
  if (!target || !isEntryVisibleForAnchoring(target))
    return null
  return target
}

function resolveSnapshotScrollPosition(
  snapshot: HomeScrollSnapshot,
  win: Window,
  doc: Document,
): { x: number, y: number } {
  if (snapshot.anchorPublicId && typeof snapshot.anchorOffset === 'number') {
    const anchorEl = findEntryByPublicId(snapshot.anchorPublicId, doc)
    if (anchorEl) {
      const rect = anchorEl.getBoundingClientRect()
      if (rect.height > 0) {
        const y = Math.max(0, Math.round(win.scrollY + rect.top - snapshot.anchorOffset))
        return { x: snapshot.x, y }
      }
    }
  }

  return { x: snapshot.x, y: snapshot.y }
}

export function captureHomeScrollSnapshot(
  win: Window = window,
  doc: Document = win.document,
): HomeScrollSnapshot {
  const parsed = parseHomeLocation(win.location.href)
  const { anchorPublicId, anchorOffset } = findViewportAnchor(doc)
  return {
    pathname: win.location.pathname,
    search: win.location.search,
    view: parsed.viewMode,
    locale: parsed.locale,
    query: parsed.query,
    archivedVisible: isArchivedCharactersVisible(doc),
    anchorPublicId,
    anchorOffset,
    x: win.scrollX,
    y: win.scrollY,
  }
}

export function readHistoryScrollSnapshot(win: Window = window): HomeScrollSnapshot | null {
  try {
    return readHomeScrollFromHistoryState(win.history.state)
  }
  catch {
    return null
  }
}

export function writeHistoryScrollSnapshot(
  win: Window = window,
  doc: Document = win.document,
): HomeScrollSnapshot | null {
  if (win.location.hash)
    return null

  const snapshot = captureHomeScrollSnapshot(win, doc)
  try {
    const nextState = withHomeScrollInHistoryState(win.history.state, snapshot)
    win.history.replaceState(
      nextState,
      '',
      `${win.location.pathname}${win.location.search}${win.location.hash}`,
    )
    return snapshot
  }
  catch {
    return null
  }
}

function defaultIsExplicitHashResolvable(win: Window): boolean {
  const hash = win.location.hash
  if (!hash)
    return false

  const lifecycle = getHashAnchorLifecycle()
  if (lifecycle && lifecycle.hash === hash) {
    return lifecycle.state !== 'unknown'
  }

  // An explicit hash not confirmed `unknown` yields to hash navigation (Tier 1).
  return true
}

const defaultDeps: HomeScrollRestoreDeps = {
  readNavigationType: (win) => {
    const navigationEntry = win.performance.getEntriesByType('navigation')[0]
    return navigationEntry && 'type' in navigationEntry
      ? String(navigationEntry.type)
      : ''
  },
  restoreScrollPosition: restoreWindowScrollPosition,
  isExplicitHashResolvable: defaultIsExplicitHashResolvable,
  readHistoryScrollSnapshot,
  focusInitialSearch: (_win, doc) => {
    if (!doc.getElementById('commission-search'))
      return
    jumpToCommissionSearch({ focusMode: 'none' })
  },
  readSavedViewScrollY: (viewMode, query) =>
    getHomeNavigationTransaction().getSavedViewScrollY(viewMode, query),
  requestArchivedVisible: (win) => {
    requestArchivedCharactersVisibility(win, 'visible')
  },
}

// Site storage can be blocked (the `sessionStorage` getter itself throws a SecurityError). This is a critical mount,
// so every access degrades to "nothing saved" instead of tearing down the home runtime.
function readSavedState(win: Window): HomeScrollSnapshot | null {
  try {
    const rawState = win.sessionStorage.getItem(HOME_SCROLL_STATE_STORAGE_KEY)
    if (!rawState)
      return null

    const parsedRaw = JSON.parse(rawState) as Partial<HomeScrollSnapshot>
    if (
      typeof parsedRaw.pathname !== 'string'
      || typeof parsedRaw.search !== 'string'
      || typeof parsedRaw.x !== 'number'
      || !Number.isFinite(parsedRaw.x)
      || typeof parsedRaw.y !== 'number'
      || !Number.isFinite(parsedRaw.y)
    ) {
      return null
    }

    if (isValidHomeScrollSnapshot(parsedRaw)) {
      return parsedRaw
    }

    // Upgrade minimal `{ pathname, search, x, y }` snapshots written by older builds or tests.
    const parsedLocation = parseHomeLocation(`${parsedRaw.pathname}${parsedRaw.search}`)
    return {
      pathname: parsedRaw.pathname,
      search: parsedRaw.search,
      view: parsedRaw.view === 'timeline' || parsedRaw.view === 'character'
        ? parsedRaw.view
        : parsedLocation.viewMode,
      locale: parsedRaw.locale ?? parsedLocation.locale,
      query: typeof parsedRaw.query === 'string'
        ? parsedRaw.query
        : parsedLocation.query,
      archivedVisible: Boolean(parsedRaw.archivedVisible),
      anchorPublicId: typeof parsedRaw.anchorPublicId === 'string'
        ? parsedRaw.anchorPublicId
        : null,
      anchorOffset: typeof parsedRaw.anchorOffset === 'number' && Number.isFinite(parsedRaw.anchorOffset)
        ? parsedRaw.anchorOffset
        : null,
      x: parsedRaw.x,
      y: parsedRaw.y,
    }
  }
  catch {
    return null
  }
}

function clearSavedState(win: Window) {
  try {
    win.sessionStorage.removeItem(HOME_SCROLL_STATE_STORAGE_KEY)
  }
  catch {
    // Storage blocked: nothing was saved either.
  }
}

export function revealRestoringShell(win: Window) {
  win.document.documentElement.removeAttribute(HOME_SCROLL_RESTORING_ATTRIBUTE)
}

function persistScrollState(win: Window, doc: Document) {
  if (win.location.hash) {
    clearSavedState(win)
    return
  }

  const snapshot = captureHomeScrollSnapshot(win, doc)

  try {
    win.sessionStorage.setItem(HOME_SCROLL_STATE_STORAGE_KEY, JSON.stringify(snapshot))
  }
  catch {
    // Storage blocked or full: the next reload just starts at the top.
  }

  // Stamp the same snapshot onto `history.state` so Back/Forward can restore at Tier 2.
  try {
    const nextState = withHomeScrollInHistoryState(win.history.state, snapshot)
    win.history.replaceState(
      nextState,
      '',
      `${win.location.pathname}${win.location.search}${win.location.hash}`,
    )
  }
  catch {
    // Ignore restricted history APIs.
  }
}

function matchesLocation(snapshot: HomeScrollSnapshot | null, win: Window): snapshot is HomeScrollSnapshot {
  if (!snapshot)
    return false
  if (snapshot.pathname !== win.location.pathname || snapshot.search !== win.location.search)
    return false
  const current = parseHomeLocation(win.location.href)
  return (
    snapshot.view === current.viewMode
    && snapshot.locale === current.locale
    && snapshot.query === current.query
  )
}

function attachUserScrollCancellation(win: Window, onUserInput: () => void): Cleanup {
  const onPointerOrWheel = () => {
    onUserInput()
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (MODIFIER_ONLY_KEYS.has(event.key))
      return
    onUserInput()
  }

  const passiveCapture: AddEventListenerOptions = { capture: true, passive: true }
  win.addEventListener('wheel', onPointerOrWheel, passiveCapture)
  win.addEventListener('touchstart', onPointerOrWheel, passiveCapture)
  win.addEventListener('touchmove', onPointerOrWheel, passiveCapture)
  win.addEventListener('keydown', onKeyDown, true)

  return () => {
    win.removeEventListener('wheel', onPointerOrWheel, passiveCapture)
    win.removeEventListener('touchstart', onPointerOrWheel, passiveCapture)
    win.removeEventListener('touchmove', onPointerOrWheel, passiveCapture)
    win.removeEventListener('keydown', onKeyDown, true)
  }
}

function scheduleManagedRestore({
  win,
  revealAfter,
  run,
}: {
  win: Window
  revealAfter: boolean
  run: () => void
}): Cleanup {
  let disposed = false
  let rafId: number | null = null
  let failsafeTimer: ReturnType<typeof setTimeout> | null = null
  let detachUserCancel: Cleanup | null = null

  const finishCleanup = () => {
    if (rafId !== null) {
      win.cancelAnimationFrame(rafId)
      rafId = null
    }
    if (failsafeTimer !== null) {
      clearTimeout(failsafeTimer)
      failsafeTimer = null
    }
    detachUserCancel?.()
    detachUserCancel = null
  }

  const cancel = () => {
    if (disposed)
      return
    disposed = true
    finishCleanup()
    revealRestoringShell(win)
  }

  detachUserCancel = attachUserScrollCancellation(win, cancel)

  if (revealAfter) {
    failsafeTimer = setTimeout(() => {
      failsafeTimer = null
      revealRestoringShell(win)
    }, HOME_SCROLL_RESTORE_FAILSAFE_MS)
  }

  const queue = (task: () => void) => {
    rafId = win.requestAnimationFrame(() => {
      rafId = null
      if (!disposed)
        task()
    })
  }

  queue(() => {
    queue(() => {
      run()
      if (revealAfter) {
        queue(() => {
          finishCleanup()
          revealRestoringShell(win)
        })
      }
      else {
        finishCleanup()
      }
    })
  })

  return cancel
}

/**
 * Mounts the 5-tier scroll restoration controller:
 * 1. Explicit resolvable `#hash` (yields to hash navigation)
 * 2. Back/Forward history entry snapshot (`history.state`)
 * 3. Same `pathname` + `search` reload snapshot (`sessionStorage`, with archived & anchor offset support)
 * 4. Initial `?q=` search bar focus
 * 5. Target view's last saved scroll position or top
 *
 * Any user wheel/touch/keydown input cancels pending auto-restoration immediately and reveals the shell.
 */
export function mountHomeScrollRestore({
  win = window,
  doc = win.document,
  deps: depsOverrides,
}: MountHomeScrollRestoreOptions = {}): Cleanup {
  const deps: HomeScrollRestoreDeps = {
    ...defaultDeps,
    ...depsOverrides,
  }
  const persistNow = () => {
    persistScrollState(win, doc)
  }
  const onPageShow = (event: PageTransitionEvent) => {
    if (event.persisted) {
      // BFCache restore: never overwrite browser scroll; ensure shell is visible.
      revealRestoringShell(win)
    }
  }

  win.addEventListener('pagehide', persistNow)
  win.addEventListener('beforeunload', persistNow)
  win.addEventListener('pageshow', onPageShow)

  const detachBaseListeners = () => {
    win.removeEventListener('pagehide', persistNow)
    win.removeEventListener('beforeunload', persistNow)
    win.removeEventListener('pageshow', onPageShow)
  }

  const savedReloadState = readSavedState(win)
  const navigationType = deps.readNavigationType(win)
  const currentLocation = parseHomeLocation(win.location.href)

  // Tier 1: Explicit resolvable `#hash` always wins over saved scroll snapshots.
  if (win.location.hash && deps.isExplicitHashResolvable(win, doc)) {
    if (savedReloadState) {
      clearSavedState(win)
    }
    revealRestoringShell(win)
    deps.onRestoreTierSelected?.('hash')
    return detachBaseListeners
  }

  // Tier 2: Back/Forward history snapshot.
  const historySnapshot = navigationType === 'back_forward'
    ? deps.readHistoryScrollSnapshot(win)
    : null
  if (matchesLocation(historySnapshot, win)) {
    if (historySnapshot.archivedVisible && historySnapshot.view === 'character' && !isArchivedCharactersVisible(doc)) {
      deps.requestArchivedVisible(win)
    }
    deps.onRestoreTierSelected?.('history')
    const cancelRestore = scheduleManagedRestore({
      win,
      revealAfter: true,
      run: () => {
        const position = resolveSnapshotScrollPosition(historySnapshot, win, doc)
        deps.restoreScrollPosition(win, position)
      },
    })
    return () => {
      cancelRestore()
      detachBaseListeners()
    }
  }

  // Tier 3: Reload snapshot matching pathname + search + view/locale/query.
  if (navigationType === 'reload' && matchesLocation(savedReloadState, win)) {
    clearSavedState(win)
    if (savedReloadState.archivedVisible && savedReloadState.view === 'character' && !isArchivedCharactersVisible(doc)) {
      deps.requestArchivedVisible(win)
    }
    deps.onRestoreTierSelected?.('reload')
    const cancelRestore = scheduleManagedRestore({
      win,
      revealAfter: true,
      run: () => {
        const position = resolveSnapshotScrollPosition(savedReloadState, win, doc)
        deps.restoreScrollPosition(win, position)
      },
    })
    return () => {
      cancelRestore()
      detachBaseListeners()
    }
  }

  // Tier 4: Initial `?q=` search focus (non-back_forward).
  if (currentLocation.query.trim().length > 0 && navigationType !== 'back_forward') {
    revealRestoringShell(win)
    deps.onRestoreTierSelected?.('search-query')
    const cancelRestore = scheduleManagedRestore({
      win,
      revealAfter: false,
      run: () => {
        deps.focusInitialSearch(win, doc)
      },
    })
    return () => {
      cancelRestore()
      detachBaseListeners()
    }
  }

  // Tier 5: Target view's last saved scroll position or top.
  const savedViewY = deps.readSavedViewScrollY(currentLocation.viewMode, currentLocation.query)
  if (typeof savedViewY === 'number' && savedViewY > 0) {
    deps.onRestoreTierSelected?.('view-memory')
    const cancelRestore = scheduleManagedRestore({
      win,
      revealAfter: true,
      run: () => {
        deps.restoreScrollPosition(win, { x: win.scrollX, y: savedViewY })
      },
    })
    return () => {
      cancelRestore()
      detachBaseListeners()
    }
  }

  revealRestoringShell(win)
  deps.onRestoreTierSelected?.('none')
  return detachBaseListeners
}
