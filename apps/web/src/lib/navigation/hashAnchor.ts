const INACTIVE_VIEW_PANEL_SELECTOR
  = '[data-commission-view-panel][data-commission-view-active="false"]'
const ACTIVE_VIEW_PANEL_SELECTOR
  = '[data-commission-view-panel][data-commission-view-active="true"]'
const BACKSLASH_PATTERN = /\\/g
const DOUBLE_QUOTE_PATTERN = /"/g
const LEGACY_COMMISSION_HASH_ID_PATTERN = /^(.+)-commission-([\da-f]{8}-[\da-f]{4}-[1-8][\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12})$/
// Absorbs subpixel offsets left by the browser's own jump to the target.
const HASH_TOP_TOLERANCE_PX = 2

function decodeHashId(value: string) {
  try {
    return decodeURIComponent(value)
  }
  catch {
    return ''
  }
}

function escapeAttributeSelectorValue(value: string) {
  return value.replace(BACKSLASH_PATTERN, '\\\\').replace(DOUBLE_QUOTE_PATTERN, '\\"')
}

const getExactIdSelector = (id: string) => `[id="${escapeAttributeSelectorValue(id)}"]`

function findLegacyCommissionHashTarget(id: string): HTMLElement | null {
  const match = LEGACY_COMMISSION_HASH_ID_PATTERN.exec(id)
  if (!match)
    return null

  const [, legacySectionId, publicId] = match
  const activePanel = document.querySelector<HTMLElement>(ACTIVE_VIEW_PANEL_SELECTOR)
  const root: ParentNode = activePanel ?? document
  const exactKeySelector = `[data-commission-search-key="${escapeAttributeSelectorValue(`${legacySectionId}::${publicId}`)}"]`
  const target = root.querySelector<HTMLElement>(exactKeySelector)
    ?? root.querySelector<HTMLElement>(`[data-commission-search-key$="::${publicId}"]`)
  return target && !target.closest(INACTIVE_VIEW_PANEL_SELECTOR)
    ? target
    : null
}

export function getHashTarget(hash: string): HTMLElement | null {
  if (!hash || !hash.startsWith('#'))
    return null

  const id = decodeHashId(hash.slice(1))
  if (!id)
    return null

  const directMatch = document.getElementById(id)
  if (!directMatch)
    return findLegacyCommissionHashTarget(id)

  if (!directMatch.closest(INACTIVE_VIEW_PANEL_SELECTOR)) {
    return directMatch
  }

  const activePanel = document.querySelector<HTMLElement>(ACTIVE_VIEW_PANEL_SELECTOR)
  return activePanel?.querySelector<HTMLElement>(getExactIdSelector(id)) ?? null
}

export function getHashFromHref(rawHref: string | null): string {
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

export function scrollToHashTargetFromHrefWithoutHash(rawHref: string | null): boolean {
  const hash = getHashFromHref(rawHref)
  if (!hash.startsWith('#'))
    return false

  const target = getHashTarget(hash)
  if (!target)
    return false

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

export function clearLocationHash() {
  const { pathname, search, hash } = window.location
  if (!hash)
    return

  history.replaceState(history.state, '', `${pathname}${search}`)
}

export function clearHashIfTargetOffscreen() {
  const hash = window.location.hash
  if (!hash)
    return

  const element = getHashTarget(hash)
  if (!element) {
    clearLocationHash()
    return
  }

  // A reload jumps back to the target's top edge, so the hash is stale once that edge leaves the viewport. Character
  // sections span many screens; waiting for the whole target to leave kept the hash for the rest of the section.
  const rect = element.getBoundingClientRect()
  const isOffscreen = rect.bottom <= 0 || rect.top >= window.innerHeight || rect.top < -HASH_TOP_TOLERANCE_PX
  if (isOffscreen)
    clearLocationHash()
}
