import type { OpenCommissionSearchPanelDetail } from '@lib/navigation/jumpToCommissionSearch'
import { isImeComposingKeyEvent } from '@features/home/search/commissionSearchKeyboard'
import {
  OPEN_COMMISSION_SEARCH_PANEL_EVENT,
  openCommissionSearchPanel,
  resolveSearchPanelMode,
} from '@lib/navigation/jumpToCommissionSearch'

// The controller chunk is loaded lazily and mounted in an idle callback so the search UI
// does not compete with first paint. Teardown must cancel the pending callback: a mount that
// fires after the swap would bind to a detached DOM.
type CancelScheduled = () => void

// Same fallback delay as the home page's deferred mounts (homePageClient.ts): a 1 ms timeout ran the controller
// chunk right after mount, competing with first paint.
export const SEARCH_ISLAND_IDLE_FALLBACK_DELAY_MS = 180

function scheduleIdle(task: () => void): CancelScheduled {
  // Safari lacks requestIdleCallback; the timeout keeps the same deferred contract there.
  if ('requestIdleCallback' in window) {
    const id = window.requestIdleCallback(task)
    return () => window.cancelIdleCallback(id)
  }
  const id = setTimeout(task, SEARCH_ISLAND_IDLE_FALLBACK_DELAY_MS)
  return () => clearTimeout(id)
}

function isEditableElement(target: EventTarget | null) {
  if (!(target instanceof Element))
    return false
  if (target instanceof HTMLElement && target.isContentEditable)
    return true
  return target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]') !== null
}

type ControllerModule = Pick<typeof import('@features/home/search/commissionSearchController'), 'initSearchController'>

interface MountCommissionSearchIslandOptions {
  importController?: () => Promise<ControllerModule>
}

const importControllerChunk = () => import('@features/home/search/commissionSearchController')

export function mountCommissionSearchIsland({
  importController = importControllerChunk,
}: MountCommissionSearchIslandOptions = {}): () => void {
  let disposed = false
  let loading = false
  let pendingKeyword: string | undefined
  let pendingScope: string | undefined
  let pendingOpen: OpenCommissionSearchPanelDetail | undefined
  let teardownController: (() => void) | undefined
  let cancelIdle: CancelScheduled | undefined
  let hasLoggedLoadFailure = false
  const keywordList = document.getElementById('search-keyword-list')
  const searchRoot = document.getElementById('commission-search')
  const browsePopover = document.getElementById('search-browse-popover')

  function removeEarlyListeners() {
    keywordList?.removeEventListener('click', onEarlyChipClick)
    searchRoot?.removeEventListener('focusin', onEarlyInteraction)
    searchRoot?.removeEventListener('input', onEarlyInteraction)
    browsePopover?.removeEventListener('beforetoggle', onEarlyInteraction)
    browsePopover?.removeEventListener('toggle', onEarlyPopoverToggle)
    browsePopover?.removeEventListener('click', onEarlyBrowseClick)
    window.removeEventListener(OPEN_COMMISSION_SEARCH_PANEL_EVENT, onEarlyOpenPanel)
  }

  function loadController() {
    if (loading)
      return
    loading = true
    // Rejection handler, not a trailing catch: a throw inside initSearchController is not a load failure, and
    // retrying it would init a half-bound root a second time.
    void importController().then(({ initSearchController }) => {
      removeEarlyListeners()
      // Teardown can run while the chunk is still loading; mounting now would target a dead DOM.
      if (disposed)
        return
      const root = document.getElementById('commission-search')
      if (!root)
        return
      const options: {
        pendingKeyword?: string
        pendingScope?: string
        pendingOpen?: OpenCommissionSearchPanelDetail
      } = {}
      if (pendingKeyword !== undefined)
        options.pendingKeyword = pendingKeyword
      if (pendingScope !== undefined)
        options.pendingScope = pendingScope
      if (pendingOpen !== undefined)
        options.pendingOpen = pendingOpen
      teardownController = initSearchController(root, options)
    }, (error: unknown) => {
      loading = false
      // A retry triggered by focus/input must not replay a chip tapped before the failure.
      pendingKeyword = undefined
      pendingScope = undefined
      pendingOpen = undefined
      if (disposed)
        return
      if (!hasLoggedLoadFailure) {
        hasLoggedLoadFailure = true
        console.error('[search] controller chunk failed to load', error)
      }
    })
  }

  // Load as soon as the user focuses, types, or opens the unified search panel so early input does not wait for idle.
  function onEarlyInteraction() {
    cancelIdle?.()
    loadController()
  }

  // The featured chips are server-rendered and visible before the controller exists. A tap in that window is
  // queued and loads the controller at once instead of waiting for idle time.
  function onEarlyChipClick(event: MouseEvent) {
    const chip = event.target instanceof Element
      ? event.target.closest<HTMLElement>('[data-keyword]')
      : null
    if (!chip?.dataset.keyword)
      return
    pendingKeyword = chip.dataset.keyword
    pendingScope = undefined
    cancelIdle?.()
    loadController()
  }

  function onEarlyBrowseClick(event: MouseEvent) {
    const termEl = event.target instanceof Element
      ? event.target.closest<HTMLElement>('[data-browse-term]')
      : null
    const term = termEl?.dataset.browseTerm
    if (!term)
      return
    pendingKeyword = term
    pendingScope = termEl.dataset.browseScope
    try {
      browsePopover?.hidePopover?.()
    }
    catch {
      // Ignore environments where Popover API is unavailable or the popover is already closed.
    }
    cancelIdle?.()
    loadController()
  }

  function focusDesktopEarlyInput() {
    const isDesktop = window.matchMedia?.('(min-width: 48rem)').matches ?? false
    const isTouch = navigator.maxTouchPoints > 0 || (window.matchMedia?.('(pointer: coarse)').matches ?? false)
    if (!isDesktop || isTouch)
      return
    const input = searchRoot?.querySelector<HTMLInputElement>('#commission-search-input')
    if (input && document.activeElement !== input)
      input.focus({ preventScroll: true })
  }

  function onEarlyPopoverToggle(event: Event) {
    const newState = (event as ToggleEvent).newState
    if (newState === 'closed') {
      pendingOpen = undefined
    }
    else if (newState === 'open') {
      focusDesktopEarlyInput()
      pendingOpen = pendingOpen ?? { mode: 'anchored' }
    }
  }

  function onEarlyOpenPanel(event: Event) {
    const detail = (event as CustomEvent<OpenCommissionSearchPanelDetail>).detail ?? {}
    event.preventDefault()
    if (browsePopover && typeof browsePopover.showPopover === 'function') {
      const alreadyOpen = browsePopover.matches(':popover-open')
      if (detail.toggle && alreadyOpen) {
        browsePopover.hidePopover()
        pendingOpen = undefined
        cancelIdle?.()
        loadController()
        return
      }
      const mode = resolveSearchPanelMode(detail.mode, searchRoot)
      if (mode === 'spotlight')
        browsePopover.setAttribute('data-search-panel-mode', 'spotlight')
      else
        browsePopover.removeAttribute('data-search-panel-mode')
      if (!alreadyOpen)
        browsePopover.showPopover()
      if (detail.focusInput !== false)
        focusDesktopEarlyInput()
    }
    // Never replay `toggle: true` during controller handoff after we already opened the popover.
    pendingOpen = { ...detail, toggle: false }
    cancelIdle?.()
    loadController()
  }

  // Global keyboard shortcuts (Cmd/Ctrl+K to toggle, `/` outside inputs to open) live on the island mount so they
  // work from frame 1 and stay active across the whole page lifecycle without double-binding.
  function onGlobalKeyDown(event: KeyboardEvent) {
    if (event.defaultPrevented || isImeComposingKeyEvent(event))
      return
    if (document.documentElement.dataset.ageGateOpen === 'true')
      return

    const isModK = (event.metaKey || event.ctrlKey)
      && !event.altKey
      && !event.shiftKey
      && event.key.toLowerCase() === 'k'
    if (isModK) {
      event.preventDefault()
      openCommissionSearchPanel({ mode: 'auto', toggle: true })
      return
    }

    const isSlash = event.key === '/'
      && !event.metaKey
      && !event.ctrlKey
      && !event.altKey
      && !isEditableElement(event.target)
    if (isSlash) {
      event.preventDefault()
      openCommissionSearchPanel({ mode: 'auto' })
    }
  }

  keywordList?.addEventListener('click', onEarlyChipClick)
  searchRoot?.addEventListener('focusin', onEarlyInteraction)
  searchRoot?.addEventListener('input', onEarlyInteraction)
  browsePopover?.addEventListener('beforetoggle', onEarlyInteraction)
  browsePopover?.addEventListener('toggle', onEarlyPopoverToggle)
  browsePopover?.addEventListener('click', onEarlyBrowseClick)
  window.addEventListener(OPEN_COMMISSION_SEARCH_PANEL_EVENT, onEarlyOpenPanel)
  document.addEventListener('keydown', onGlobalKeyDown)

  // A tap that landed before this mount (the chips paint while the document is still parsing) was stored on the list
  // by the inline script in CommissionSearchIsland.astro. An initial `?q=` also hydrates immediately to show the active bar.
  const caughtKeyword = keywordList?.dataset.pendingKeyword
  const hasInitialUrlQuery = Boolean(new URLSearchParams(window.location.search).get('q')?.trim())
  if (caughtKeyword) {
    delete keywordList.dataset.pendingKeyword
    pendingKeyword = caughtKeyword
    loadController()
  }
  else if (hasInitialUrlQuery) {
    loadController()
  }
  else {
    cancelIdle = scheduleIdle(loadController)
  }

  return () => {
    disposed = true
    pendingKeyword = undefined
    pendingScope = undefined
    pendingOpen = undefined
    removeEarlyListeners()
    document.removeEventListener('keydown', onGlobalKeyDown)
    cancelIdle?.()
    teardownController?.()
    teardownController = undefined
  }
}
