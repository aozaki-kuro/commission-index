export type ViewSwitchTriggerSource = 'inline-tabs' | 'sidebar' | 'mobile-menu' | 'unknown'

export interface ViewSwitchScrollPlan {
  readonly mode: 'preserve' | 'list-entry'
  readonly targetY: number | null
  readonly capturedScrollY: number
}

export interface ViewSwitchScrollIntent {
  readonly pathname: string
  readonly search: string
  readonly mode: 'preserve' | 'list-entry'
  readonly y: number
  readonly createdAt: number
}

export const VIEW_SWITCH_SCROLL_INTENT_STORAGE_KEY = 'home:view-switch-scroll-intent'
export const VIEW_SWITCH_LIST_ENTRY_TOP_GAP_PX = 24
export const VIEW_SWITCH_INTENT_MAX_AGE_MS = 10_000

const COMMISSION_LIST_ROOT_ID = '--------Commissions--------'
const COMMISSION_SEARCH_ROOT_ID = 'commission-search'

function hasLayoutGeometry(rect: DOMRect | undefined): rect is DOMRect {
  return Boolean(rect && (rect.height > 0 || rect.top !== 0 || rect.bottom !== 0))
}

function clampScrollY(value: number): number {
  return Number.isFinite(value)
    ? Math.max(0, Math.round(value))
    : 0
}

/**
 * Computes the scrollY that lands cleanly at the top of the search / listing entry with a small
 * breathing gap, skipping the Introduction prose when switching views from deep inside the list.
 */
export function resolveListEntryScrollY(
  win: Window = window,
  doc: Document = win.document,
): number {
  const currentScrollY = Number.isFinite(win.scrollY)
    ? win.scrollY
    : 0
  const searchEl = doc.getElementById(COMMISSION_SEARCH_ROOT_ID)
  const searchRect = searchEl?.getBoundingClientRect()
  if (hasLayoutGeometry(searchRect)) {
    return clampScrollY(currentScrollY + searchRect.top - VIEW_SWITCH_LIST_ENTRY_TOP_GAP_PX)
  }

  const listRoot = doc.getElementById(COMMISSION_LIST_ROOT_ID)
  const listRect = listRoot?.getBoundingClientRect()
  if (hasLayoutGeometry(listRect)) {
    return clampScrollY(currentScrollY + listRect.top - VIEW_SWITCH_LIST_ENTRY_TOP_GAP_PX)
  }

  return 0
}

/**
 * Resolves the scroll policy for an active Date <-> Character view switch:
 * - Triggered from inline tabs (`MobileViewModeTabs`): always preserve `scrollY` (0px drift).
 * - Shared chrome still visible (`#--------Commissions--------` top >= 0): preserve `scrollY` (0px drift).
 * - Scrolled deep into the listing (`#--------Commissions--------` top < 0): land at the search/listing entry.
 */
export function resolveViewSwitchScrollPlan({
  win = window,
  doc = win.document,
  source = 'unknown',
}: {
  win?: Window
  doc?: Document
  source?: ViewSwitchTriggerSource
} = {}): ViewSwitchScrollPlan {
  const capturedScrollY = clampScrollY(win.scrollY)

  if (source === 'inline-tabs') {
    return Object.freeze({
      mode: 'preserve',
      targetY: null,
      capturedScrollY,
    })
  }

  const listRoot = doc.getElementById(COMMISSION_LIST_ROOT_ID)
  const listRect = listRoot?.getBoundingClientRect()

  if (hasLayoutGeometry(listRect)) {
    if (listRect.top >= 0) {
      return Object.freeze({
        mode: 'preserve',
        targetY: null,
        capturedScrollY,
      })
    }

    return Object.freeze({
      mode: 'list-entry',
      targetY: resolveListEntryScrollY(win, doc),
      capturedScrollY,
    })
  }

  if (capturedScrollY <= 0) {
    return Object.freeze({
      mode: 'preserve',
      targetY: null,
      capturedScrollY: 0,
    })
  }

  return Object.freeze({
    mode: 'list-entry',
    targetY: resolveListEntryScrollY(win, doc),
    capturedScrollY,
  })
}

export function clearPreHydrationViewSwitchIntent(win: Window = window): void {
  try {
    win.sessionStorage.removeItem(VIEW_SWITCH_SCROLL_INTENT_STORAGE_KEY)
  }
  catch {
    // Storage may be blocked; treat as a no-op.
  }
}

/**
 * Stores a short-lived, one-shot view-switch scroll intent before falling back to native `<a href>`
 * MPA navigation (pre-hydration or catalog 404), so the destination SSR page restores the intended
 * scroll position synchronously before first paint.
 */
export function persistPreHydrationViewSwitchIntent({
  targetHref,
  plan,
  win = window,
}: {
  targetHref: string
  plan: ViewSwitchScrollPlan
  win?: Window
}): boolean {
  let targetUrl: URL
  try {
    targetUrl = new URL(targetHref, win.location.href)
  }
  catch {
    return false
  }

  if (targetUrl.origin !== win.location.origin) {
    return false
  }

  // Explicit work-level `#hash` always owns positioning on the destination route.
  if (targetUrl.hash && targetUrl.hash !== '#') {
    clearPreHydrationViewSwitchIntent(win)
    return false
  }

  const y = plan.mode === 'list-entry'
    ? (plan.targetY ?? 0)
    : plan.capturedScrollY

  const hasSearchQuery = Boolean(targetUrl.searchParams.get('q')?.trim())
  if (plan.mode === 'preserve' && y <= 0 && !hasSearchQuery) {
    clearPreHydrationViewSwitchIntent(win)
    return false
  }

  const intent: ViewSwitchScrollIntent = {
    pathname: targetUrl.pathname,
    search: targetUrl.search,
    mode: plan.mode,
    y: clampScrollY(y),
    createdAt: Date.now(),
  }

  try {
    win.sessionStorage.setItem(VIEW_SWITCH_SCROLL_INTENT_STORAGE_KEY, JSON.stringify(intent))
    return true
  }
  catch {
    return false
  }
}
