import type { CommissionViewMode, HomeScrollSnapshot } from '@lib/navigation/homeLocation'
import {
  ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT,
  ARCHIVED_CONTAINER_SELECTOR,
  isArchivedCharactersVisible,
  requestArchivedCharactersVisibility,
} from '@features/home/commission/archivedCharactersState'
import {
  COMMISSION_LIST_COMMITTED_EVENT,
  COMMISSION_LIST_ROOT_ID,
} from '@features/home/listing/listingConstants'
import { homeUiStore } from '@features/home/store/homeUiStoreCore'
import {
  ACTIVE_VIEW_PANEL_SELECTOR,
  bypassHomeContentVisibility,
  escapeAttributeSelectorValue,
  getHashAnchorLifecycle,
  isEntryVisibleForAnchoring,
} from '@lib/navigation/hashAnchor'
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

export interface ExpectedHistoryCommitState {
  viewMode?: CommissionViewMode
  archivedVisible?: boolean
  hasActiveSearch?: boolean
  query?: string
}

export interface RestoreHistoryScrollSnapshotOptions {
  win?: Window
  doc?: Document
  awaitListCommit?: boolean
  expectedNavSeq?: number
  expectedState?: ExpectedHistoryCommitState
  commitFallbackTimeoutMs?: number
  restoreScrollPosition?: (win: Window, position: { x: number, y: number }) => void
  requestArchivedVisible?: (win: Window) => void
}

const HOME_SCROLL_STATE_STORAGE_KEY = 'home:scroll-state'
const HOME_SCROLL_RESTORING_ATTRIBUTE = 'data-home-scroll-restoring'
const HOME_SCROLL_PREPAINTED_ATTRIBUTE = 'data-home-scroll-prepainted'
const HOME_VIEW_SWITCH_PREPAINTED_ATTRIBUTE = 'data-home-view-switch-prepainted'
const HOME_SCROLL_RESTORE_TIMED_OUT_ATTRIBUTE = 'data-home-scroll-restore-timed-out'
const HOME_SCROLL_EXPECT_LINK_SELECTOR = 'link[data-home-scroll-expect="true"]'
const HOME_SCROLL_EXPECT_TIMER_FLAG = '__homeScrollRestoreExpectTimer'
const HOME_SCROLL_RESTORE_FAILSAFE_MS = 1500
const ARCHIVED_MOUNT_WAIT_TIMEOUT_MS = 10000
const PREPAINTED_REFINE_TOLERANCE_PX = 2
const DEFAULT_COMMIT_FALLBACK_TIMEOUT_MS = 250
const RELOAD_SEARCH_REALIGN_TIMEOUT_MS = 2500
const PERSIST_DEDUPE_WINDOW_MS = 500
const MODIFIER_ONLY_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta'])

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

function isCommissionListHydrated(doc: Document): boolean {
  return doc.getElementById(COMMISSION_LIST_ROOT_ID)?.dataset.commissionListHydrated === 'true'
}

function isAwaitingLazyArchivedMount(doc: Document): boolean {
  const listRoot = doc.getElementById(COMMISSION_LIST_ROOT_ID)
  if (!listRoot?.dataset.catalogVersion)
    return false
  if (listRoot.dataset.commissionListHydrated === 'failed')
    return false
  const archivedContainer = doc.querySelector<HTMLElement>(ARCHIVED_CONTAINER_SELECTOR)
  return Boolean(archivedContainer && archivedContainer.children.length === 0)
}

function findEntryByPublicId(publicId: string, doc: Document): HTMLElement | null {
  const root: ParentNode = doc.querySelector<HTMLElement>(ACTIVE_VIEW_PANEL_SELECTOR) ?? doc
  const escaped = escapeAttributeSelectorValue(publicId)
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
  if (snapshot.anchorPublicId || snapshot.y > 0) {
    // Bypass offscreen `content-visibility: auto` so freshly mounted plates measure at true height
    // rather than `contain-intrinsic-size` estimates during Back/Forward and reload scroll restore.
    bypassHomeContentVisibility(doc)
  }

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
  const winRecord = win as unknown as Record<string, unknown>
  const timerId = winRecord[HOME_SCROLL_EXPECT_TIMER_FLAG]
  if (timerId !== null && timerId !== undefined) {
    win.clearTimeout(timerId as number)
    winRecord[HOME_SCROLL_EXPECT_TIMER_FLAG] = null
  }
  win.document.head?.querySelector(HOME_SCROLL_EXPECT_LINK_SELECTOR)?.remove()
  win.document.documentElement.removeAttribute(HOME_SCROLL_RESTORING_ATTRIBUTE)
}

function consumeTimedOutMarker(win: Window): boolean {
  const root = win.document.documentElement
  const didTimeOut = root.getAttribute(HOME_SCROLL_RESTORE_TIMED_OUT_ATTRIBUTE) === 'true'
  if (didTimeOut) {
    root.removeAttribute(HOME_SCROLL_RESTORE_TIMED_OUT_ATTRIBUTE)
  }
  return didTimeOut
}

function consumePrepaintedMarker(win: Window): boolean {
  const root = win.document.documentElement
  const wasPrepainted = root.getAttribute(HOME_SCROLL_PREPAINTED_ATTRIBUTE) === 'true'
  if (wasPrepainted) {
    root.removeAttribute(HOME_SCROLL_PREPAINTED_ATTRIBUTE)
  }
  return wasPrepainted
}

function consumeViewSwitchPrepaintedMarker(win: Window): boolean {
  const root = win.document.documentElement
  const wasPrepainted = root.getAttribute(HOME_VIEW_SWITCH_PREPAINTED_ATTRIBUTE) === 'true'
  if (wasPrepainted) {
    root.removeAttribute(HOME_VIEW_SWITCH_PREPAINTED_ATTRIBUTE)
  }
  return wasPrepainted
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

  rafId = win.requestAnimationFrame(() => {
    rafId = null
    if (disposed)
      return
    run()
    finishCleanup()
    if (revealAfter) {
      revealRestoringShell(win)
    }
    onComplete?.()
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

interface CommissionListCommittedDetailLike {
  viewMode?: CommissionViewMode
  archivedVisible?: boolean
  hasActiveSearch?: boolean
}

function doesCurrentDomSatisfyExpectedState(
  doc: Document,
  snapshot: HomeScrollSnapshot,
  expectedState: ExpectedHistoryCommitState,
): boolean {
  const targetView = expectedState.viewMode ?? snapshot.view
  const activePanel = doc.querySelector<HTMLElement>(ACTIVE_VIEW_PANEL_SELECTOR)
  if (activePanel) {
    const activePanelMode = activePanel.dataset.commissionViewPanel
    if (activePanelMode && activePanelMode !== targetView)
      return false
  }

  const targetArchivedVisible = expectedState.archivedVisible
    ?? (targetView === 'character'
      ? snapshot.archivedVisible
      : undefined)
  if (targetView === 'character' && targetArchivedVisible !== undefined) {
    const archivedContainer = doc.querySelector<HTMLElement>(ARCHIVED_CONTAINER_SELECTOR)
    const domArchivedVisible = archivedContainer
      ? !archivedContainer.classList.contains('hidden')
      && isArchivedCharactersVisible(doc)
      && (!targetArchivedVisible || archivedContainer.children.length > 0)
      : isArchivedCharactersVisible(doc)
    if (domArchivedVisible !== targetArchivedVisible)
      return false
  }

  if (expectedState.hasActiveSearch !== undefined) {
    const listRoot = doc.getElementById(COMMISSION_LIST_ROOT_ID)
    const domSearchActive = listRoot?.dataset.searchActive
    if (domSearchActive !== undefined) {
      if ((domSearchActive === 'true') !== expectedState.hasActiveSearch)
        return false
    }
    else if (homeUiStore.getSnapshot().hasActiveSearch !== expectedState.hasActiveSearch) {
      return false
    }
  }

  if (expectedState.query !== undefined) {
    if (homeUiStore.getSnapshot().searchQuery.trim() !== expectedState.query.trim())
      return false
  }

  return true
}

function doesCommitEventMatchExpectedState(
  event: Event,
  doc: Document,
  snapshot: HomeScrollSnapshot,
  expectedState?: ExpectedHistoryCommitState,
): boolean {
  if (!expectedState)
    return true

  const detail = (event as CustomEvent<CommissionListCommittedDetailLike | undefined>).detail
  if (detail && typeof detail === 'object') {
    if (expectedState.viewMode !== undefined && detail.viewMode !== undefined && detail.viewMode !== expectedState.viewMode) {
      return false
    }
    if (
      expectedState.archivedVisible !== undefined
      && detail.archivedVisible !== undefined
      && detail.archivedVisible !== expectedState.archivedVisible
    ) {
      return false
    }
    if (
      expectedState.hasActiveSearch !== undefined
      && detail.hasActiveSearch !== undefined
      && detail.hasActiveSearch !== expectedState.hasActiveSearch
    ) {
      return false
    }
  }

  return doesCurrentDomSatisfyExpectedState(doc, snapshot, expectedState)
}

/**
 * Restores a Back/Forward `HomeScrollSnapshot` on in-place `popstate`:
 * expands archived if `snapshot.archivedVisible`, waits for the matching `home:commission-list-committed`
 * (ignoring unrelated commits, with a bounded timeout fallback so unchanged match sets never stall),
 * aborts if `expectedNavSeq` is superseded, restores `anchorPublicId` + `anchorOffset` with `x`/`y`
 * fallback, and cancels on user wheel/touch/keydown.
 */
export function restoreHistoryScrollSnapshot(
  snapshot: HomeScrollSnapshot,
  {
    win = window,
    doc = win.document,
    awaitListCommit,
    expectedNavSeq,
    expectedState,
    commitFallbackTimeoutMs = DEFAULT_COMMIT_FALLBACK_TIMEOUT_MS,
    restoreScrollPosition = defaultDeps.restoreScrollPosition,
    requestArchivedVisible = defaultDeps.requestArchivedVisible,
  }: RestoreHistoryScrollSnapshotOptions = {},
): Cleanup {
  const isNavSeqStillCurrent = () =>
    expectedNavSeq === undefined || getHomeNavigationTransaction().getSequence() === expectedNavSeq

  if (!isNavSeqStillCurrent()) {
    return () => {}
  }

  if (snapshot.anchorPublicId || snapshot.y > 0) {
    bypassHomeContentVisibility(doc)
  }

  const needsArchivedExpand = snapshot.archivedVisible
    && snapshot.view === 'character'
    && !isArchivedCharactersVisible(doc)
  if (needsArchivedExpand) {
    requestArchivedVisible(win)
  }

  const alreadySatisfied = !needsArchivedExpand
    && expectedState !== undefined
    && doesCurrentDomSatisfyExpectedState(doc, snapshot, expectedState)
  const shouldWaitForCommit = !alreadySatisfied && (awaitListCommit ?? isCommissionListHydrated(doc))

  let disposed = false
  let rafId: number | null = null
  let fallbackTimer: ReturnType<typeof setTimeout> | null = null
  let detachUserCancel: Cleanup | null = null

  const detachAll = () => {
    if (rafId !== null) {
      win.cancelAnimationFrame(rafId)
      rafId = null
    }
    if (fallbackTimer !== null) {
      clearTimeout(fallbackTimer)
      fallbackTimer = null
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
    if (disposed || !isNavSeqStillCurrent()) {
      cancel()
      return
    }
    if (fallbackTimer !== null) {
      clearTimeout(fallbackTimer)
      fallbackTimer = null
    }
    if (rafId !== null) {
      win.cancelAnimationFrame(rafId)
    }
    rafId = win.requestAnimationFrame(() => {
      rafId = null
      if (disposed || !isNavSeqStillCurrent()) {
        cancel()
        return
      }
      disposed = true
      detachAll()
      const position = resolveSnapshotScrollPosition(snapshot, win, doc)
      restoreScrollPosition(win, position)
    })
  }

  function onDomCommitted(event: Event) {
    if (disposed)
      return
    if (!isNavSeqStillCurrent()) {
      cancel()
      return
    }
    if (snapshot.archivedVisible && snapshot.view === 'character') {
      const archivedContainer = doc.querySelector<HTMLElement>(ARCHIVED_CONTAINER_SELECTOR)
      if (
        archivedContainer
        && (archivedContainer.classList.contains('hidden') || archivedContainer.children.length === 0)
      ) {
        // View switched to character first or lazy archived sections are still loading; wait for the mount commit.
        requestArchivedVisible(win)
        return
      }
    }
    if (!doesCommitEventMatchExpectedState(event, doc, snapshot, expectedState)) {
      return
    }
    win.removeEventListener(COMMISSION_LIST_COMMITTED_EVENT, onDomCommitted)
    win.removeEventListener(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, onDomCommitted)
    scheduleApply()
  }

  if (shouldWaitForCommit) {
    win.addEventListener(COMMISSION_LIST_COMMITTED_EVENT, onDomCommitted)
    win.addEventListener(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, onDomCommitted)
    if (commitFallbackTimeoutMs > 0) {
      fallbackTimer = setTimeout(() => {
        fallbackTimer = null
        if (disposed || !isNavSeqStillCurrent()) {
          cancel()
          return
        }
        win.removeEventListener(COMMISSION_LIST_COMMITTED_EVENT, onDomCommitted)
        win.removeEventListener(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, onDomCommitted)
        scheduleApply()
      }, commitFallbackTimeoutMs)
    }
  }
  else {
    scheduleApply()
  }

  return cancel
}

function scheduleArchivedMountRestore({
  win,
  doc,
  snapshot,
  revealAfter,
  restoreScrollPosition,
  onCancelled,
  onComplete,
}: {
  win: Window
  doc: Document
  snapshot: HomeScrollSnapshot
  revealAfter: boolean
  restoreScrollPosition: (win: Window, position: { x: number, y: number }) => void
  onCancelled?: () => void
  onComplete?: () => void
}): Cleanup {
  let disposed = false
  let rafId: number | null = null
  let revealFailsafeTimer: ReturnType<typeof setTimeout> | null = null
  let waitTimeoutTimer: ReturnType<typeof setTimeout> | null = null
  let detachUserCancel: Cleanup | null = null
  let unsubStore: Cleanup | null = null

  const detachAll = () => {
    if (rafId !== null) {
      win.cancelAnimationFrame(rafId)
      rafId = null
    }
    if (revealFailsafeTimer !== null) {
      clearTimeout(revealFailsafeTimer)
      revealFailsafeTimer = null
    }
    if (waitTimeoutTimer !== null) {
      clearTimeout(waitTimeoutTimer)
      waitTimeoutTimer = null
    }
    win.removeEventListener(COMMISSION_LIST_COMMITTED_EVENT, onCommitted)
    win.removeEventListener(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, onCommitted)
    unsubStore?.()
    unsubStore = null
    detachUserCancel?.()
    detachUserCancel = null
  }

  const cancel = () => {
    if (disposed)
      return
    disposed = true
    detachAll()
    if (revealAfter) {
      revealRestoringShell(win)
    }
    onCancelled?.()
  }

  const finish = () => {
    if (disposed)
      return
    disposed = true
    detachAll()
    const position = resolveSnapshotScrollPosition(snapshot, win, doc)
    restoreScrollPosition(win, position)
    if (revealAfter) {
      revealRestoringShell(win)
    }
    onComplete?.()
  }

  function onCommitted(event: Event) {
    if (disposed)
      return
    if (event.type === ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT) {
      const detail = (event as CustomEvent<{ visibility?: string } | undefined>).detail
      if (detail?.visibility !== 'visible')
        return
    }
    else {
      const detail = (event as CustomEvent<CommissionListCommittedDetailLike | undefined>).detail
      if (detail?.viewMode && detail.viewMode !== 'character')
        return
      if (detail?.archivedVisible === false)
        return
    }
    const archivedContainer = doc.querySelector<HTMLElement>(ARCHIVED_CONTAINER_SELECTOR)
    if (archivedContainer && (archivedContainer.classList.contains('hidden') || archivedContainer.children.length === 0)) {
      return
    }
    win.removeEventListener(COMMISSION_LIST_COMMITTED_EVENT, onCommitted)
    win.removeEventListener(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, onCommitted)
    unsubStore?.()
    unsubStore = null
    rafId = win.requestAnimationFrame(() => {
      rafId = null
      finish()
    })
  }

  detachUserCancel = attachUserScrollCancellation(win, cancel)
  win.addEventListener(COMMISSION_LIST_COMMITTED_EVENT, onCommitted)
  win.addEventListener(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, onCommitted)
  unsubStore = homeUiStore.subscribe(() => {
    if (disposed)
      return
    if (homeUiStore.getSnapshot().listHydrationStatus === 'failed') {
      cancel()
    }
  })

  // Reveal the shell after the short visual budget while keeping the user-cancellable commit
  // listener alive so slow catalog loads still land on the archived anchor once mounted.
  if (revealAfter) {
    revealFailsafeTimer = setTimeout(() => {
      revealFailsafeTimer = null
      revealRestoringShell(win)
    }, HOME_SCROLL_RESTORE_FAILSAFE_MS)
  }

  // Upper-bound leak guard so a never-answering expand cannot leave listeners behind.
  waitTimeoutTimer = setTimeout(() => {
    waitTimeoutTimer = null
    cancel()
  }, ARCHIVED_MOUNT_WAIT_TIMEOUT_MS)

  return cancel
}

function scheduleReloadSearchRealign({
  win,
  doc,
  snapshot,
  restoreScrollPosition,
}: {
  win: Window
  doc: Document
  snapshot: HomeScrollSnapshot
  restoreScrollPosition: (win: Window, position: { x: number, y: number }) => void
}): Cleanup {
  let disposed = false
  let rafId: number | null = null
  let timeoutId: ReturnType<typeof setTimeout> | null = null
  let detachUserCancel: Cleanup | null = null

  const detachAll = () => {
    if (rafId !== null) {
      win.cancelAnimationFrame(rafId)
      rafId = null
    }
    if (timeoutId !== null) {
      clearTimeout(timeoutId)
      timeoutId = null
    }
    win.removeEventListener(COMMISSION_LIST_COMMITTED_EVENT, onCommitted)
    detachUserCancel?.()
    detachUserCancel = null
  }

  const cancel = () => {
    if (disposed)
      return
    disposed = true
    detachAll()
  }

  detachUserCancel = attachUserScrollCancellation(win, () => {
    coordinator.userCancelled = true
    cancel()
  })

  function onCommitted(event: Event) {
    if (disposed || coordinator.userCancelled)
      return
    const detail = (event as CustomEvent<CommissionListCommittedDetailLike | undefined>).detail
    if (detail?.hasActiveSearch !== true)
      return

    win.removeEventListener(COMMISSION_LIST_COMMITTED_EVENT, onCommitted)
    if (timeoutId !== null) {
      clearTimeout(timeoutId)
      timeoutId = null
    }

    rafId = win.requestAnimationFrame(() => {
      rafId = null
      if (disposed || coordinator.userCancelled) {
        cancel()
        return
      }
      disposed = true
      detachAll()
      if (!matchesLocation(snapshot, win))
        return
      const position = resolveSnapshotScrollPosition(snapshot, win, doc)
      restoreScrollPosition(win, position)
    })
  }

  win.addEventListener(COMMISSION_LIST_COMMITTED_EVENT, onCommitted)
  timeoutId = setTimeout(() => {
    timeoutId = null
    cancel()
  }, RELOAD_SEARCH_REALIGN_TIMEOUT_MS)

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

  let lastPersistKey = ''
  let lastPersistAt = 0

  const persistNow = () => {
    const now = Date.now()
    const key = `${win.location.href}|${win.scrollX}|${win.scrollY}`
    // Avoid scanning entries and writing storage/history twice when `beforeunload` fires right before `pagehide`.
    if (key === lastPersistKey && now - lastPersistAt < PERSIST_DEDUPE_WINDOW_MS)
      return
    lastPersistKey = key
    lastPersistAt = now
    persistScrollState(win, doc)
  }
  const onPageShow = (event: PageTransitionEvent) => {
    lastPersistKey = ''
    lastPersistAt = 0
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

  const wasPrepainted = consumePrepaintedMarker(win)
  const wasViewSwitchPrepainted = consumeViewSwitchPrepaintedMarker(win)
  const wasTimedOut = consumeTimedOutMarker(win)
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
    const needsArchivedWait = historySnapshot.archivedVisible
      && historySnapshot.view === 'character'
      && isAwaitingLazyArchivedMount(doc)
    if (historySnapshot.archivedVisible && historySnapshot.view === 'character' && (!isArchivedCharactersVisible(doc) || needsArchivedWait)) {
      deps.requestArchivedVisible(win)
    }
    deps.onRestoreTierSelected?.('history')
    const cancelRestore = needsArchivedWait
      ? scheduleArchivedMountRestore({
          win,
          doc,
          snapshot: historySnapshot,
          revealAfter: true,
          restoreScrollPosition: deps.restoreScrollPosition,
          onCancelled: () => {
            coordinator.userCancelled = true
            coordinator.completed = true
          },
          onComplete: () => {
            coordinator.completed = true
          },
        })
      : scheduleManagedRestore({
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

  // If the <head> render-blocking `rel="expect"` guard timed out (for either reload restore or
  // pre-hydration view-switch scroll intent) and already unveiled the page, cancel all late forced
  // scrolling across Tiers 3-5 so the viewport never jumps after the visitor starts reading.
  if (wasTimedOut) {
    const isMatchingReload = navigationType === 'reload' && matchesLocation(savedReloadState, win)
    if (isMatchingReload) {
      clearSavedState(win)
    }
    coordinator.tier = isMatchingReload
      ? 'reload'
      : 'none'
    coordinator.userCancelled = true
    coordinator.completed = true
    revealRestoringShell(win)
    deps.onRestoreTierSelected?.(coordinator.tier)
    return detachBaseListeners
  }

  // Tier 3: Reload snapshot matching pathname + search + view/locale/query.
  if (navigationType === 'reload' && matchesLocation(savedReloadState, win)) {
    coordinator.tier = 'reload'
    clearSavedState(win)

    // Reloading at the top of the page with collapsed archived needs no deferred scroll or hide pause.
    if (savedReloadState.y <= 0 && savedReloadState.x <= 0 && !savedReloadState.archivedVisible) {
      coordinator.completed = true
      revealRestoringShell(win)
      deps.onRestoreTierSelected?.('reload')
      return detachBaseListeners
    }

    const needsArchivedWait = savedReloadState.archivedVisible
      && savedReloadState.view === 'character'
      && isAwaitingLazyArchivedMount(doc)
    if (savedReloadState.archivedVisible && savedReloadState.view === 'character' && (!isArchivedCharactersVisible(doc) || needsArchivedWait)) {
      deps.requestArchivedVisible(win)
    }
    deps.onRestoreTierSelected?.('reload')

    // When the inline body script already pre-painted at the saved position, keep the shell visible
    // immediately and perform at most a single-rAF precision refinement if layout shifted > 2px.
    let cancelSearchRealign: Cleanup | null = null
    const maybeScheduleSearchRealign = () => {
      if (coordinator.userCancelled)
        return
      if (savedReloadState.query.trim().length === 0)
        return
      if (doc.getElementById(COMMISSION_LIST_ROOT_ID)?.dataset.searchActive === 'true')
        return
      cancelSearchRealign = scheduleReloadSearchRealign({
        win,
        doc,
        snapshot: savedReloadState,
        restoreScrollPosition: deps.restoreScrollPosition,
      })
    }

    if (wasPrepainted) {
      revealRestoringShell(win)
      const cancelRefine = scheduleManagedRestore({
        win,
        revealAfter: false,
        onCancelled: () => {
          coordinator.userCancelled = true
          coordinator.completed = true
        },
        onComplete: () => {
          coordinator.completed = true
          maybeScheduleSearchRealign()
        },
        run: () => {
          const position = resolveSnapshotScrollPosition(savedReloadState, win, doc)
          const driftedY = Math.abs(win.scrollY - position.y) > PREPAINTED_REFINE_TOLERANCE_PX
          const driftedX = Math.abs(win.scrollX - position.x) > PREPAINTED_REFINE_TOLERANCE_PX
          if (driftedY || driftedX) {
            deps.restoreScrollPosition(win, position)
          }
        },
      })
      return () => {
        cancelRefine()
        cancelSearchRealign?.()
        detachBaseListeners()
      }
    }

    const cancelRestore = needsArchivedWait
      ? scheduleArchivedMountRestore({
          win,
          doc,
          snapshot: savedReloadState,
          revealAfter: true,
          restoreScrollPosition: deps.restoreScrollPosition,
          onCancelled: () => {
            coordinator.userCancelled = true
            coordinator.completed = true
          },
          onComplete: () => {
            coordinator.completed = true
            maybeScheduleSearchRealign()
          },
        })
      : scheduleManagedRestore({
          win,
          revealAfter: true,
          onCancelled: () => {
            coordinator.userCancelled = true
            coordinator.completed = true
          },
          onComplete: () => {
            coordinator.completed = true
            maybeScheduleSearchRealign()
          },
          run: () => {
            const position = resolveSnapshotScrollPosition(savedReloadState, win, doc)
            deps.restoreScrollPosition(win, position)
          },
        })
    return () => {
      cancelRestore()
      cancelSearchRealign?.()
      detachBaseListeners()
    }
  }

  // Tier 4: Initial `?q=` search focus (non-back_forward, and skipped when a pre-hydration view-switch
  // intent already positioned the viewport synchronously before first paint).
  if (
    !wasViewSwitchPrepainted
    && currentLocation.query.trim().length > 0
    && navigationType !== 'back_forward'
  ) {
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
