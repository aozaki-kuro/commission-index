import type { CommissionViewMode, HomeScrollSnapshot } from '@lib/navigation/homeLocation'
import {
  ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT,
  ARCHIVED_CONTAINER_SELECTOR,
  isArchivedCharactersVisible,
  requestArchivedCharactersVisibility,
} from '@features/home/commission/archivedCharactersState'
import { getHashAnchorLifecycle } from '@lib/navigation/hashAnchor'
import { parseHomeLocation } from '@lib/navigation/homeLocation'
import {
  captureHomeScrollSnapshot,
  getHomeNavigationTransaction,
  isValidHomeScrollSnapshot,
  readHomeScrollFromHistoryState,
  withHomeScrollInHistoryState,
} from '@lib/navigation/homeNavigationTransaction'
import { jumpToCommissionSearch } from '@lib/navigation/jumpToCommissionSearch'
import { restoreScrollPosition as restoreWindowScrollPosition } from '@lib/navigation/restoreScrollPosition'

export { captureHomeScrollSnapshot }
export type { HomeScrollSnapshot }

export type HomeScrollRestoreTier
  = | 'hash'
    | 'history'
    | 'reload'
    | 'search-query'
    | 'view-memory'
    | 'none'

export interface HomeScrollRestoreState {
  readonly tier: HomeScrollRestoreTier
  readonly initialSearchEligible: boolean
  readonly userCancelled: boolean
  readonly completed: boolean
}

export interface NotifyInitialSearchQueryReadyOptions {
  query?: string
  win?: Window
  doc?: Document
  awaitListCommit?: boolean
}

export interface RestoreHistoryScrollSnapshotOptions {
  win?: Window
  doc?: Document
  awaitListCommit?: boolean
  restoreScrollPosition?: (win: Window, position: { x: number, y: number }) => void
  requestArchivedVisible?: (win: Window) => void
}

const HOME_SCROLL_STATE_STORAGE_KEY = 'home:scroll-state'
const HOME_SCROLL_RESTORING_ATTRIBUTE = 'data-home-scroll-restoring'
const HOME_SCROLL_RESTORE_FAILSAFE_MS = 1500
const COMMISSION_LIST_COMMITTED_EVENT = 'home:commission-list-committed'
const COMMISSION_LIST_ROOT_ID = '--------Commissions--------'
const ACTIVE_VIEW_PANEL_SELECTOR
  = '[data-commission-view-panel][data-commission-view-active="true"]'
const INACTIVE_VIEW_PANEL_SELECTOR
  = '[data-commission-view-panel][data-commission-view-active="false"]'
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

function isCommissionListHydrated(doc: Document): boolean {
  return doc.getElementById(COMMISSION_LIST_ROOT_ID)?.dataset.commissionListHydrated === 'true'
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
  onCancelled,
  onComplete,
}: {
  win: Window
  revealAfter: boolean
  run: () => void
  onCancelled?: () => void
  onComplete?: () => void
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
    onCancelled?.()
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
          onComplete?.()
        })
      }
      else {
        finishCleanup()
        onComplete?.()
      }
    })
  })

  return cancel
}

interface ScrollRestoreCoordinator {
  tier: HomeScrollRestoreTier
  initialSearchEligible: boolean
  userCancelled: boolean
  completed: boolean
  pendingQuery: string | null
  win: Window | null
  doc: Document | null
  focusInitialSearch: ((win: Window, doc: Document) => void) | null
  cleanupPendingSearch: Cleanup | null
}

const coordinator: ScrollRestoreCoordinator = {
  tier: 'none',
  initialSearchEligible: false,
  userCancelled: false,
  completed: false,
  pendingQuery: null,
  win: null,
  doc: null,
  focusInitialSearch: null,
  cleanupPendingSearch: null,
}

function clearCoordinatorSearchWait() {
  const cleanup = coordinator.cleanupPendingSearch
  coordinator.cleanupPendingSearch = null
  cleanup?.()
}

export function resetHomeScrollRestoreCoordinator(): void {
  clearCoordinatorSearchWait()
  coordinator.tier = 'none'
  coordinator.initialSearchEligible = false
  coordinator.userCancelled = false
  coordinator.completed = false
  coordinator.pendingQuery = null
  coordinator.win = null
  coordinator.doc = null
  coordinator.focusInitialSearch = null
}

export function getHomeScrollRestoreState(): HomeScrollRestoreState {
  return Object.freeze({
    tier: coordinator.tier,
    initialSearchEligible: coordinator.initialSearchEligible,
    userCancelled: coordinator.userCancelled,
    completed: coordinator.completed,
  })
}

/**
 * Coordinates Tier 4 initial `?q=` search focus through the single 5-tier scroll-restore authority.
 * - No-ops when Tiers 1–3 (`hash`, `history`, `reload`) claimed restoration, when the user already
 *   scrolled/interacted, or when Tier 4 already completed.
 * - Waits for `home:commission-list-committed` (when hydrated) and cancels immediately on user input.
 */
export function notifyInitialSearchQueryReady({
  query,
  win,
  doc,
  awaitListCommit,
}: NotifyInitialSearchQueryReadyOptions = {}): boolean {
  if (
    coordinator.tier !== 'search-query'
    || !coordinator.initialSearchEligible
    || coordinator.userCancelled
    || coordinator.completed
  ) {
    return false
  }

  if (
    query !== undefined
    && coordinator.pendingQuery !== null
    && query.trim() !== coordinator.pendingQuery
  ) {
    return false
  }

  const maybeWin = win ?? coordinator.win ?? (typeof window !== 'undefined'
    ? window
    : null)
  if (!maybeWin)
    return false
  const targetWin: Window = maybeWin
  const targetDoc = doc ?? coordinator.doc ?? targetWin.document
  const runFocus = coordinator.focusInitialSearch ?? defaultDeps.focusInitialSearch

  coordinator.initialSearchEligible = false
  clearCoordinatorSearchWait()

  const shouldWaitForCommit = awaitListCommit ?? isCommissionListHydrated(targetDoc)
  let disposed = false
  let rafId: number | null = null
  let detachUserCancel: Cleanup | null = null

  const detachAll = () => {
    if (rafId !== null) {
      targetWin.cancelAnimationFrame(rafId)
      rafId = null
    }
    targetWin.removeEventListener(COMMISSION_LIST_COMMITTED_EVENT, onCommitted)
    detachUserCancel?.()
    detachUserCancel = null
  }

  const cancel = () => {
    if (disposed)
      return
    disposed = true
    coordinator.userCancelled = true
    coordinator.completed = true
    detachAll()
  }

  detachUserCancel = attachUserScrollCancellation(targetWin, cancel)

  const scheduleFocusFrame = () => {
    if (disposed)
      return
    rafId = targetWin.requestAnimationFrame(() => {
      rafId = null
      if (disposed)
        return
      disposed = true
      coordinator.completed = true
      detachAll()
      runFocus(targetWin, targetDoc)
    })
  }

  function onCommitted() {
    targetWin.removeEventListener(COMMISSION_LIST_COMMITTED_EVENT, onCommitted)
    scheduleFocusFrame()
  }

  coordinator.cleanupPendingSearch = () => {
    disposed = true
    detachAll()
  }

  if (shouldWaitForCommit) {
    targetWin.addEventListener(COMMISSION_LIST_COMMITTED_EVENT, onCommitted, { once: true })
  }
  else {
    scheduleFocusFrame()
  }

  return true
}

/**
 * Restores a Back/Forward `HomeScrollSnapshot` on in-place `popstate`:
 * expands archived if `snapshot.archivedVisible`, waits for `home:commission-list-committed` (when hydrated),
 * restores `anchorPublicId` + `anchorOffset` with `x`/`y` fallback, and cancels on user wheel/touch/keydown.
 */
export function restoreHistoryScrollSnapshot(
  snapshot: HomeScrollSnapshot,
  {
    win = window,
    doc = win.document,
    awaitListCommit,
    restoreScrollPosition = defaultDeps.restoreScrollPosition,
    requestArchivedVisible = defaultDeps.requestArchivedVisible,
  }: RestoreHistoryScrollSnapshotOptions = {},
): Cleanup {
  const needsArchivedExpand = snapshot.archivedVisible
    && snapshot.view === 'character'
    && !isArchivedCharactersVisible(doc)
  if (needsArchivedExpand) {
    requestArchivedVisible(win)
  }

  const shouldWaitForCommit = awaitListCommit ?? isCommissionListHydrated(doc)
  let disposed = false
  let rafId: number | null = null
  let detachUserCancel: Cleanup | null = null

  const detachAll = () => {
    if (rafId !== null) {
      win.cancelAnimationFrame(rafId)
      rafId = null
    }
    win.removeEventListener(COMMISSION_LIST_COMMITTED_EVENT, onDomCommitted)
    win.removeEventListener(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, onDomCommitted)
    detachUserCancel?.()
    detachUserCancel = null
  }

  const cancel = () => {
    if (disposed)
      return
    disposed = true
    detachAll()
  }

  detachUserCancel = attachUserScrollCancellation(win, cancel)

  const scheduleApply = () => {
    if (disposed)
      return
    if (rafId !== null) {
      win.cancelAnimationFrame(rafId)
    }
    rafId = win.requestAnimationFrame(() => {
      rafId = null
      if (disposed)
        return
      disposed = true
      detachAll()
      const position = resolveSnapshotScrollPosition(snapshot, win, doc)
      restoreScrollPosition(win, position)
    })
  }

  function onDomCommitted() {
    if (disposed)
      return
    if (snapshot.archivedVisible && snapshot.view === 'character') {
      const archivedContainer = doc.querySelector<HTMLElement>(ARCHIVED_CONTAINER_SELECTOR)
      if (archivedContainer?.classList.contains('hidden')) {
        // View switched to character first; request archived expansion and wait for the follow-up commit.
        requestArchivedVisible(win)
        return
      }
    }
    win.removeEventListener(COMMISSION_LIST_COMMITTED_EVENT, onDomCommitted)
    win.removeEventListener(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, onDomCommitted)
    scheduleApply()
  }

  if (shouldWaitForCommit) {
    win.addEventListener(COMMISSION_LIST_COMMITTED_EVENT, onDomCommitted)
    win.addEventListener(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, onDomCommitted)
  }
  else {
    scheduleApply()
  }

  return cancel
}

/**
 * Mounts the 5-tier scroll restoration controller:
 * 1. Explicit resolvable `#hash` (yields to hash navigation)
 * 2. Back/Forward history entry snapshot (`history.state`)
 * 3. Same `pathname` + `search` reload snapshot (`sessionStorage`, with archived & anchor offset support)
 * 4. Initial `?q=` search bar focus (coordinated via `notifyInitialSearchQueryReady` after filtered list commits)
 * 5. Target view's last saved scroll position or top
 *
 * Any user wheel/touch/keydown input cancels pending auto-restoration immediately and reveals the shell.
 */
export function mountHomeScrollRestore({
  win = window,
  doc = win.document,
  deps: depsOverrides,
}: MountHomeScrollRestoreOptions = {}): Cleanup {
  resetHomeScrollRestoreCoordinator()

  const deps: HomeScrollRestoreDeps = {
    ...defaultDeps,
    ...depsOverrides,
  }
  coordinator.win = win
  coordinator.doc = doc
  coordinator.focusInitialSearch = deps.focusInitialSearch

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

  // Tier 1: Explicit resolvable `#hash` always wins over saved scroll snapshots and initial `?q=`.
  if (win.location.hash && deps.isExplicitHashResolvable(win, doc)) {
    if (savedReloadState) {
      clearSavedState(win)
    }
    coordinator.tier = 'hash'
    coordinator.completed = true
    revealRestoringShell(win)
    deps.onRestoreTierSelected?.('hash')
    return detachBaseListeners
  }

  // Tier 2: Back/Forward history snapshot.
  const historySnapshot = navigationType === 'back_forward'
    ? deps.readHistoryScrollSnapshot(win)
    : null
  if (matchesLocation(historySnapshot, win)) {
    coordinator.tier = 'history'
    if (historySnapshot.archivedVisible && historySnapshot.view === 'character' && !isArchivedCharactersVisible(doc)) {
      deps.requestArchivedVisible(win)
    }
    deps.onRestoreTierSelected?.('history')
    const cancelRestore = scheduleManagedRestore({
      win,
      revealAfter: true,
      onCancelled: () => {
        coordinator.userCancelled = true
        coordinator.completed = true
      },
      onComplete: () => {
        coordinator.completed = true
      },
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
    coordinator.tier = 'reload'
    clearSavedState(win)
    if (savedReloadState.archivedVisible && savedReloadState.view === 'character' && !isArchivedCharactersVisible(doc)) {
      deps.requestArchivedVisible(win)
    }
    deps.onRestoreTierSelected?.('reload')
    const cancelRestore = scheduleManagedRestore({
      win,
      revealAfter: true,
      onCancelled: () => {
        coordinator.userCancelled = true
        coordinator.completed = true
      },
      onComplete: () => {
        coordinator.completed = true
      },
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
  // Wait for SearchSpotlightIsland to report `notifyInitialSearchQueryReady` after filtering commits,
  // while immediately cancelling if the user scrolls/interacts beforehand.
  if (currentLocation.query.trim().length > 0 && navigationType !== 'back_forward') {
    coordinator.tier = 'search-query'
    coordinator.initialSearchEligible = true
    coordinator.pendingQuery = currentLocation.query.trim()
    revealRestoringShell(win)
    deps.onRestoreTierSelected?.('search-query')

    const detachPreSearchCancel = attachUserScrollCancellation(win, () => {
      coordinator.userCancelled = true
      coordinator.initialSearchEligible = false
      coordinator.completed = true
      clearCoordinatorSearchWait()
    })
    coordinator.cleanupPendingSearch = detachPreSearchCancel

    return () => {
      clearCoordinatorSearchWait()
      detachBaseListeners()
    }
  }

  // Tier 5: Target view's last saved scroll position or top.
  const savedViewY = deps.readSavedViewScrollY(currentLocation.viewMode, currentLocation.query)
  if (typeof savedViewY === 'number' && savedViewY > 0) {
    coordinator.tier = 'view-memory'
    deps.onRestoreTierSelected?.('view-memory')
    const cancelRestore = scheduleManagedRestore({
      win,
      revealAfter: true,
      onCancelled: () => {
        coordinator.userCancelled = true
        coordinator.completed = true
      },
      onComplete: () => {
        coordinator.completed = true
      },
      run: () => {
        deps.restoreScrollPosition(win, { x: win.scrollX, y: savedViewY })
      },
    })
    return () => {
      cancelRestore()
      detachBaseListeners()
    }
  }

  coordinator.tier = 'none'
  coordinator.completed = true
  revealRestoringShell(win)
  deps.onRestoreTierSelected?.('none')
  return detachBaseListeners
}
