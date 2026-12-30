import { getHomeNavigationTransaction } from './homeNavigationTransaction'

export type HashAnchorState = 'pending' | 'resolved' | 'unknown' | 'failed'

export interface HashAnchorLifecycleSnapshot {
  readonly hash: string
  readonly state: HashAnchorState
  readonly filteredOut: boolean
}

export const INACTIVE_VIEW_PANEL_SELECTOR
  = '[data-commission-view-panel][data-commission-view-active="false"]'
export const ACTIVE_VIEW_PANEL_SELECTOR
  = '[data-commission-view-panel][data-commission-view-active="true"]'
export const ARCHIVED_COLLAPSED_SELECTOR = '[data-archived-sections-container="true"].hidden'
const BACKSLASH_PATTERN = /\\/g
const DOUBLE_QUOTE_PATTERN = /"/g
const LEGACY_COMMISSION_HASH_ID_PATTERN
  = /^(.+)-commission-([\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12})$/i
const LEGACY_DATE_HASH_ID_PATTERN
  = /^.+-\d{4}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])$/
// Absorbs subpixel offsets left by the browser's own jump to the target.
const HASH_TOP_TOLERANCE_PX = 2
// Keep `data-home-cv-bypass` active long enough for programmatic anchor jumps + ResizeObserver
// last-remembered-size recording to settle, then clear cleanly after the next user scroll settles
// (or after a bounded idle fallback if the user stays put without scrolling).
const CV_BYPASS_MIN_SETTLE_MS = 350
const CV_BYPASS_POST_SCROLL_IDLE_MS = 180
const CV_BYPASS_NO_SCROLL_FALLBACK_MS = 2500

interface CvBypassController {
  cleanup: () => void
}

const cvBypassControllers = new WeakMap<Document, CvBypassController>()

type LifecycleListener = (snapshot: HashAnchorLifecycleSnapshot | null) => void

let lifecycleSnapshot: HashAnchorLifecycleSnapshot | null = null
const lifecycleListeners = new Set<LifecycleListener>()

function notifyLifecycleListeners() {
  for (const listener of [...lifecycleListeners]) {
    listener(lifecycleSnapshot)
  }
}

function normalizeHash(hash: string): string {
  if (!hash)
    return ''
  return hash.startsWith('#')
    ? hash
    : `#${hash}`
}

function decodeHashId(value: string) {
  try {
    return decodeURIComponent(value)
  }
  catch {
    return ''
  }
}

export function escapeAttributeSelectorValue(value: string) {
  return value.replace(BACKSLASH_PATTERN, '\\\\').replace(DOUBLE_QUOTE_PATTERN, '\\"')
}

export function isEntryVisibleForAnchoring(entry: HTMLElement): boolean {
  if (entry.classList.contains('hidden'))
    return false
  if (entry.closest(INACTIVE_VIEW_PANEL_SELECTOR))
    return false
  if (entry.closest(ARCHIVED_COLLAPSED_SELECTOR))
    return false
  if (entry.closest('[data-character-section="true"].hidden'))
    return false
  const openingSlot = entry.closest<HTMLElement>('.opening-plate-slot[data-lead-slot]')
  if (openingSlot) {
    const activeSlot = entry.ownerDocument.documentElement.dataset.leadSlot ?? '0'
    if (openingSlot.dataset.leadSlot !== activeSlot)
      return false
  }
  return true
}

const getExactIdSelector = (id: string) => `[id="${escapeAttributeSelectorValue(id)}"]`

function isInsideInactivePanel(element: HTMLElement): boolean {
  return element.closest(INACTIVE_VIEW_PANEL_SELECTOR) !== null
}

function resolveSearchRoots(doc: Document): ParentNode[] {
  const activePanel = doc.querySelector<HTMLElement>(ACTIVE_VIEW_PANEL_SELECTOR)
  return activePanel
    ? [activePanel]
    : [doc]
}

function queryFirstActiveMatch(roots: readonly ParentNode[], selector: string): HTMLElement | null {
  for (const root of roots) {
    const match = root.querySelector<HTMLElement>(selector)
    if (match && !isInsideInactivePanel(match))
      return match
  }
  return null
}

function findLegacyCommissionHashTarget(id: string, doc: Document): HTMLElement | null {
  const match = LEGACY_COMMISSION_HASH_ID_PATTERN.exec(id)
  if (!match)
    return null

  const [, legacySectionId, rawPublicId] = match
  const publicId = rawPublicId.toLowerCase()
  const roots = resolveSearchRoots(doc)
  const exactKeySelector
    = `[data-commission-search-key="${escapeAttributeSelectorValue(`${legacySectionId}::${publicId}`)}"]`
  return (
    queryFirstActiveMatch(roots, exactKeySelector)
    ?? queryFirstActiveMatch(roots, `[data-commission-search-key$="::${escapeAttributeSelectorValue(publicId)}"]`)
    ?? queryFirstActiveMatch(roots, `[data-commission-public-id="${escapeAttributeSelectorValue(publicId)}"]`)
  )
}

function findLegacyDateFallbackTarget(id: string, doc: Document): HTMLElement | null {
  if (!LEGACY_DATE_HASH_ID_PATTERN.test(id))
    return null

  const roots = resolveSearchRoots(doc)
  return queryFirstActiveMatch(roots, `[data-legacy-date-anchor="${escapeAttributeSelectorValue(id)}"]`)
}

export function getHashAnchorLifecycle(): HashAnchorLifecycleSnapshot | null {
  return lifecycleSnapshot
}

export function setHashAnchorState(
  hash: string,
  state: HashAnchorState,
  options: { filteredOut?: boolean } = {},
): HashAnchorLifecycleSnapshot {
  const normalizedHash = normalizeHash(hash)
  lifecycleSnapshot = Object.freeze({
    hash: normalizedHash,
    state,
    filteredOut: Boolean(options.filteredOut),
  })
  notifyLifecycleListeners()
  return lifecycleSnapshot
}

export function resetHashAnchorState(): void {
  if (lifecycleSnapshot === null)
    return
  lifecycleSnapshot = null
  notifyLifecycleListeners()
}

export function resetHomeContentVisibilityBypass(doc: Document = document): void {
  cancelScheduledCvBypassClear(doc)
  delete doc.documentElement.dataset.homeCvBypass
}

export function subscribeHashAnchorLifecycle(listener: LifecycleListener): () => void {
  lifecycleListeners.add(listener)
  return () => {
    lifecycleListeners.delete(listener)
  }
}

/**
 * Resolves all 7 supported anchor formats cleanly:
 * 1. `#<sectionId>`
 * 2. `#title-<sectionId>`
 * 3. `#<sectionId>-<shortHash>`
 * 4. `#<sectionId>-commission-<uuid>` (exact + renamed-section fallback via `publicId`)
 * 5. `#<sectionId>-YYYYMMDD` (direct `<span id>` or `[data-legacy-date-anchor]` fallback)
 * 6. `#timeline-year-YYYY`
 * 7. `#title-timeline-year-YYYY`
 *
 * Works natively on single-panel static routes (PR 2+) and preserves active-panel scoping while dual panels exist.
 */
export function getHashTarget(hash: string, doc: Document = document): HTMLElement | null {
  if (!hash || !hash.startsWith('#'))
    return null

  const id = decodeHashId(hash.slice(1))
  if (!id)
    return null

  const directMatch = doc.getElementById(id)
  if (directMatch) {
    if (!isInsideInactivePanel(directMatch))
      return directMatch

    // Backward compatibility while dual panels coexist before PR 2 lands.
    return queryFirstActiveMatch(resolveSearchRoots(doc), getExactIdSelector(id))
  }

  return findLegacyCommissionHashTarget(id, doc) ?? findLegacyDateFallbackTarget(id, doc)
}

/**
 * True when an explicit hash target exists in the active view DOM but is currently hidden by search filtering
 * (as opposed to being inside a collapsed archived container or inactive view panel).
 */
export function isHashTargetHiddenByFilter(target: HTMLElement): boolean {
  if (isInsideInactivePanel(target))
    return false
  if (target.closest('[data-archived-sections-container="true"].hidden'))
    return false
  if (target.classList.contains('hidden'))
    return true
  const entry = target.closest<HTMLElement>('[data-commission-entry="true"]')
  if (entry?.classList.contains('hidden'))
    return true
  if (!entry) {
    const siblingEntry = target.nextElementSibling
    if (
      siblingEntry instanceof HTMLElement
      && siblingEntry.matches('[data-commission-entry="true"]')
      && siblingEntry.classList.contains('hidden')
    ) {
      return true
    }
  }
  const section = target.closest<HTMLElement>('[data-character-section="true"]')
  return Boolean(section?.classList.contains('hidden'))
}

function getHashFromHref(rawHref: string | null): string {
  if (!rawHref)
    return ''
  if (rawHref.startsWith('#'))
    return rawHref
  try {
    return new URL(rawHref, window.location.href).hash
  }
  catch {
    return ''
  }
}

function cancelScheduledCvBypassClear(doc: Document): void {
  const active = cvBypassControllers.get(doc)
  if (!active)
    return
  cvBypassControllers.delete(doc)
  active.cleanup()
}

/**
 * Disables offscreen `content-visibility: auto` before in-page or programmatic `#hash` jumps so
 * skipped cards above the target cannot shrink on the next frame and shift the heading offscreen.
 * Schedules clearing the bypass cleanly after the jump settles and the next user scroll finishes
 * (safe because `contain-intrinsic-size: auto ...` stays attached and caches each plate's height).
 */
export function bypassHomeContentVisibility(doc: Document = document): void {
  if (doc.documentElement.dataset.homeCvBypass !== 'true') {
    doc.documentElement.dataset.homeCvBypass = 'true'
  }

  cancelScheduledCvBypassClear(doc)

  const win = doc.defaultView
  if (!win)
    return

  let settled = false
  let minSettleTimer: ReturnType<typeof setTimeout> | null = null
  let postScrollTimer: ReturnType<typeof setTimeout> | null = null
  let fallbackTimer: ReturnType<typeof setTimeout> | null = null
  let listenersAttached = false

  const detachListeners = () => {
    if (!listenersAttached)
      return
    listenersAttached = false
    win.removeEventListener('wheel', onUserScroll)
    win.removeEventListener('touchmove', onUserScroll)
    win.removeEventListener('scroll', onUserScroll)
  }

  const cleanup = () => {
    if (minSettleTimer !== null) {
      clearTimeout(minSettleTimer)
      minSettleTimer = null
    }
    if (postScrollTimer !== null) {
      clearTimeout(postScrollTimer)
      postScrollTimer = null
    }
    if (fallbackTimer !== null) {
      clearTimeout(fallbackTimer)
      fallbackTimer = null
    }
    detachListeners()
  }

  const controller: CvBypassController = { cleanup }
  cvBypassControllers.set(doc, controller)

  const clearBypass = () => {
    if (cvBypassControllers.get(doc) !== controller)
      return
    cvBypassControllers.delete(doc)
    cleanup()
    delete doc.documentElement.dataset.homeCvBypass
  }

  function onUserScroll() {
    if (!settled)
      return
    if (fallbackTimer !== null) {
      clearTimeout(fallbackTimer)
      fallbackTimer = null
    }
    if (postScrollTimer !== null) {
      clearTimeout(postScrollTimer)
    }
    postScrollTimer = setTimeout(() => {
      postScrollTimer = null
      clearBypass()
    }, CV_BYPASS_POST_SCROLL_IDLE_MS)
  }

  minSettleTimer = setTimeout(() => {
    minSettleTimer = null
    if (cvBypassControllers.get(doc) !== controller)
      return
    settled = true
    listenersAttached = true
    win.addEventListener('wheel', onUserScroll, { passive: true })
    win.addEventListener('touchmove', onUserScroll, { passive: true })
    win.addEventListener('scroll', onUserScroll, { passive: true })
    fallbackTimer = setTimeout(() => {
      fallbackTimer = null
      clearBypass()
    }, CV_BYPASS_NO_SCROLL_FALLBACK_MS)
  }, CV_BYPASS_MIN_SETTLE_MS)
}

export function scrollToHashTargetFromHrefWithoutHash(
  rawHref: string | null,
  doc: Document = document,
): boolean {
  const hash = getHashFromHref(rawHref)
  if (!hash.startsWith('#'))
    return false

  const target = getHashTarget(hash, doc)
  if (!target)
    return false

  bypassHomeContentVisibility(doc)
  target.scrollIntoView()
  return true
}

// False for clicks the browser must handle itself (new tab/window, middle button, or already handled).
export function isUnmodifiedPrimaryClick(event: MouseEvent) {
  return !(
    event.defaultPrevented
    || event.button !== 0
    || event.metaKey
    || event.ctrlKey
    || event.shiftKey
    || event.altKey
  )
}

export function clearLocationHash(win: Window = window) {
  const { pathname, search, hash } = win.location
  if (!hash)
    return

  win.history.replaceState(win.history.state, '', `${pathname}${search}`)
  if (lifecycleSnapshot?.hash === hash) {
    resetHashAnchorState()
  }
  if (typeof window !== 'undefined' && win === window) {
    getHomeNavigationTransaction().notifyHashCleared(hash)
  }
}

/**
 * Enforces the 4-state hash cleanup lifecycle:
 * - `pending`: NEVER clears (target is still resolving/expanding/scrolling).
 * - `failed`: NEVER clears (keeps link intact for user retry or "clear filter to view").
 * - `unknown`: clears immediately.
 * - `resolved` (or untracked direct call): clears once target's top edge leaves the viewport beyond tolerance
 *   (or if target no longer exists).
 */
export function clearHashIfTargetOffscreen(
  win: Window = window,
  doc: Document = document,
): boolean {
  const hash = win.location.hash
  if (!hash)
    return false

  const activeLifecycle = lifecycleSnapshot?.hash === hash
    ? lifecycleSnapshot
    : null

  if (activeLifecycle?.state === 'pending' || activeLifecycle?.state === 'failed') {
    return false
  }

  if (activeLifecycle?.state === 'unknown') {
    clearLocationHash(win)
    return true
  }

  const element = getHashTarget(hash, doc)
  if (!element) {
    setHashAnchorState(hash, 'unknown')
    clearLocationHash(win)
    return true
  }

  // If the target exists in the active view but is hidden by search filtering, mark failed and preserve the hash.
  if (isHashTargetHiddenByFilter(element)) {
    setHashAnchorState(hash, 'failed', { filteredOut: true })
    return false
  }

  // A reload jumps back to the target's top edge, so the hash is stale once that edge leaves the viewport. Character
  // sections span many screens; waiting for the whole target to leave kept the hash for the rest of the section.
  const rect = element.getBoundingClientRect()
  const isOffscreen
    = rect.bottom <= 0 || rect.top >= win.innerHeight || rect.top < -HASH_TOP_TOLERANCE_PX
  if (isOffscreen) {
    clearLocationHash(win)
    return true
  }

  return false
}
