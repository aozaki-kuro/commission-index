import {
  ARCHIVED_CHARACTERS_COLLAPSE_REQUEST_EVENT,
  ARCHIVED_CHARACTERS_COLLAPSED_EVENT,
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
  bypassHomeContentVisibility,
  clearHashIfTargetOffscreen,
  clearLocationHash,
  getHashAnchorLifecycle,
  getHashTarget,
  isHashTargetHiddenByFilter,
  isUnmodifiedPrimaryClick,
  resetHashAnchorState,
  scrollToHashTargetFromHrefWithoutHash,
  setHashAnchorState,
} from '@lib/navigation/hashAnchor'

interface HomeHashTargetDeps {
  scrollToHashWithoutWrite: typeof scrollToHashTargetFromHrefWithoutHash
}

const defaultDeps: HomeHashTargetDeps = {
  scrollToHashWithoutWrite: scrollToHashTargetFromHrefWithoutHash,
}

function isCommissionListHydrated(doc: Document): boolean {
  return doc.getElementById(COMMISSION_LIST_ROOT_ID)?.dataset.commissionListHydrated === 'true'
}

function hasUnmountedArchivedSections(doc: Document): boolean {
  const archivedContainer = doc.querySelector<HTMLElement>(ARCHIVED_CONTAINER_SELECTOR)
  return Boolean(archivedContainer && archivedContainer.children.length === 0)
}

function isAwaitingLazyArchivedHydration(doc: Document): boolean {
  if (!hasUnmountedArchivedSections(doc))
    return false
  const listRoot = doc.getElementById(COMMISSION_LIST_ROOT_ID)
  if (!listRoot?.dataset.catalogVersion)
    return false
  const status = listRoot.dataset.commissionListHydrated
  if (status === 'failed')
    return false
  if (status === 'true')
    return homeUiStore.getSnapshot().archivedVisible
  return true
}

function isTargetInsideCollapsedArchived(target: HTMLElement, doc: Document): boolean {
  const archivedContainer = target.closest<HTMLElement>(ARCHIVED_CONTAINER_SELECTOR)
  if (!archivedContainer)
    return false
  return archivedContainer.classList.contains('hidden') || !isArchivedCharactersVisible(doc)
}

export function mountHomeHashTarget({
  win = window,
  doc = document,
  deps: depsOverrides,
}: {
  win?: Window
  doc?: Document
  deps?: Partial<HomeHashTargetDeps>
} = {}) {
  const deps = {
    ...defaultDeps,
    ...depsOverrides,
  }
  let rafId: number | null = null
  let scrollRafId: number | null = null
  let awaitingDomCommit = false
  let pendingArchivedHash: string | null = null
  let dismissedArchivedHash: string | null = null
  let lastViewMode = homeUiStore.getSnapshot().viewMode
  let lastArchivedVisible = homeUiStore.getSnapshot().archivedVisible
  let lastHasActiveSearch = homeUiStore.getSnapshot().hasActiveSearch
  let lastMatchedPublicIds = homeUiStore.getSnapshot().matchedPublicIds
  let lastListHydrationStatus = homeUiStore.getSnapshot().listHydrationStatus

  const cancelPendingScroll = () => {
    if (rafId !== null) {
      win.cancelAnimationFrame(rafId)
      rafId = null
    }
  }

  const consumeArchivedHashOnUserCollapse = () => {
    cancelPendingScroll()
    awaitingDomCommit = false
    const currentHash = win.location.hash
    if (!currentHash) {
      pendingArchivedHash = null
      return
    }
    const target = getHashTarget(currentHash, doc)
    const targetsArchived = pendingArchivedHash === currentHash
      || Boolean(target?.closest<HTMLElement>(ARCHIVED_CONTAINER_SELECTOR))
      || currentHash === '#archived-sec'
    pendingArchivedHash = null
    if (!targetsArchived)
      return

    // User explicitly collapsed archived `<details>`: clear the archived hash via replaceState
    // and mark it consumed so subsequent commits/store updates never force archived back open.
    dismissedArchivedHash = currentHash
    clearLocationHash(win)
    resetHashAnchorState()
  }

  const expandArchivedForTarget = (hash: string) => {
    if (!isCommissionListHydrated(doc) && !hasUnmountedArchivedSections(doc)) {
      const panel = doc.querySelector<HTMLElement>('[data-commission-view-panel="character"]')
      const archivedContainer = panel?.querySelector<HTMLElement>(ARCHIVED_CONTAINER_SELECTOR)
      if (panel && archivedContainer) {
        const archivedDetails = archivedContainer.closest<HTMLDetailsElement>('details')
        if (archivedDetails) {
          archivedDetails.open = true
        }
        archivedContainer.classList.remove('hidden')
        panel.querySelector('[data-archived-divider="true"]')?.classList.remove('hidden')
        panel.querySelector('[data-archived-sections-placeholder="true"]')?.classList.add('hidden')
        panel.dataset.archivedVisibility = 'visible'
      }
      homeUiStore.setArchivedVisible(true)
      requestArchivedCharactersVisibility(win, 'visible')
      return false
    }

    // Wait for React's post-commit DOM event before scrolling so the archived container is guaranteed mounted & unhidden.
    pendingArchivedHash = hash
    awaitingDomCommit = true
    homeUiStore.setArchivedVisible(true)
    requestArchivedCharactersVisibility(win, 'visible')
    return true
  }

  const scrollToTarget = (hash: string, target: HTMLElement, options?: { sync?: boolean }) => {
    if (dismissedArchivedHash === hash)
      return
    cancelPendingScroll()
    setHashAnchorState(hash, 'pending', { filteredOut: false })

    if (isTargetInsideCollapsedArchived(target, doc)) {
      const waitingForReactCommit = expandArchivedForTarget(hash)
      if (waitingForReactCommit)
        return
    }

    if (isHashTargetHiddenByFilter(target)) {
      pendingArchivedHash = null
      // Keep the hash intact (failed + filteredOut) so the filter-hidden notice can guide the user
      // instead of silently dropping the deep link or jumping to the wrong work.
      setHashAnchorState(hash, 'failed', { filteredOut: true })
      return
    }

    const resolveNow = () => {
      if (win.location.hash !== hash)
        return
      const latestTarget = getHashTarget(hash, doc)
      if (!latestTarget) {
        setHashAnchorState(hash, 'unknown', { filteredOut: false })
        return
      }
      if (isTargetInsideCollapsedArchived(latestTarget, doc)) {
        expandArchivedForTarget(hash)
        return
      }
      if (isHashTargetHiddenByFilter(latestTarget)) {
        setHashAnchorState(hash, 'failed', { filteredOut: true })
        return
      }
      const scrolled = deps.scrollToHashWithoutWrite(hash, doc)
      pendingArchivedHash = null
      setHashAnchorState(hash, scrolled
        ? 'resolved'
        : 'unknown', { filteredOut: false })
    }

    // When invoked from React's post-commit `useLayoutEffect` (`home:commission-list-committed`),
    // scroll synchronously before paint to avoid a 1-frame flash at the previous view's scrollY.
    if (options?.sync) {
      resolveNow()
      return
    }

    rafId = win.requestAnimationFrame(() => {
      rafId = null
      resolveNow()
    })
  }

  const syncHashTarget = (options?: { sync?: boolean }) => {
    cancelPendingScroll()
    const hash = win.location.hash
    if (!hash) {
      awaitingDomCommit = false
      pendingArchivedHash = null
      resetHashAnchorState()
      return
    }
    if (dismissedArchivedHash === hash) {
      awaitingDomCommit = false
      pendingArchivedHash = null
      return
    }

    setHashAnchorState(hash, 'pending', { filteredOut: false })
    const target = getHashTarget(hash, doc)
    if (!target) {
      if (isAwaitingLazyArchivedHydration(doc)) {
        awaitingDomCommit = true
        return
      }
      if (!awaitingDomCommit) {
        setHashAnchorState(hash, 'unknown', { filteredOut: false })
      }
      return
    }
    scrollToTarget(hash, target, options)
  }

  // Bypass offscreen `content-visibility: auto` synchronously before any same-page `#hash` jump,
  // and re-scroll cleanly when re-clicking the current hash (which fires no hashchange).
  const onDocumentClick = (event: MouseEvent) => {
    if (
      !isUnmodifiedPrimaryClick(event)
      || !(event.target instanceof Element)
    ) {
      return
    }

    const link = event.target.closest<HTMLAnchorElement>('a[href]')
    if (
      !link
      || (link.target && link.target !== '_self')
      || link.hasAttribute('download')
      || link.getAttribute('aria-disabled') === 'true'
    ) {
      return
    }

    const url = new URL(link.href, win.location.href)
    const { hash, origin, pathname, search } = win.location
    if (
      !url.hash
      || url.hash === '#'
      || url.origin !== origin
      || url.pathname !== pathname
      || url.search !== search
    ) {
      return
    }

    const target = getHashTarget(url.hash, doc)
    if (!target)
      return

    bypassHomeContentVisibility(doc)

    if (!hash || url.hash !== hash)
      return

    event.preventDefault()
    scrollToTarget(hash, target)
  }

  // Offscreen hash cleanup runs across both mobile and desktop viewports while strictly respecting
  // the 4-state hash lifecycle (`pending` and `failed` hashes are never stripped).
  const onWindowScroll = () => {
    if (!win.location.hash || scrollRafId !== null)
      return
    scrollRafId = win.requestAnimationFrame(() => {
      scrollRafId = null
      clearHashIfTargetOffscreen(win, doc)
    })
  }

  const onListDomCommitted = () => {
    const hash = win.location.hash
    if (!hash) {
      awaitingDomCommit = false
      pendingArchivedHash = null
      return
    }

    const lifecycle = getHashAnchorLifecycle()
    const shouldReevaluate
      = awaitingDomCommit
        || pendingArchivedHash === hash
        || lifecycle?.hash !== hash
        || lifecycle.state === 'pending'
        || lifecycle.filteredOut

    if (!shouldReevaluate)
      return

    awaitingDomCommit = false
    syncHashTarget({ sync: true })
  }

  // Re-evaluate an active hash whenever view mode, archived visibility, or search filtering changes.
  // When the React list is hydrated, wait for `home:commission-list-committed` instead of reading stale pre-commit DOM.
  const unsubStore = homeUiStore.subscribe(() => {
    const next = homeUiStore.getSnapshot()
    const hydrationFailed = next.listHydrationStatus === 'failed' && lastListHydrationStatus !== 'failed'
    const collapsedByUser = lastArchivedVisible && !next.archivedVisible && next.viewMode === lastViewMode
    const changed = next.viewMode !== lastViewMode
      || next.archivedVisible !== lastArchivedVisible
      || next.hasActiveSearch !== lastHasActiveSearch
      || next.matchedPublicIds !== lastMatchedPublicIds

    lastViewMode = next.viewMode
    lastArchivedVisible = next.archivedVisible
    lastHasActiveSearch = next.hasActiveSearch
    lastMatchedPublicIds = next.matchedPublicIds
    lastListHydrationStatus = next.listHydrationStatus

    if (collapsedByUser) {
      consumeArchivedHashOnUserCollapse()
      return
    }

    if (hydrationFailed && win.location.hash && awaitingDomCommit) {
      awaitingDomCommit = false
      pendingArchivedHash = null
      syncHashTarget()
      return
    }

    if (!changed || !win.location.hash)
      return

    if (isCommissionListHydrated(doc)) {
      cancelPendingScroll()
      awaitingDomCommit = true
      setHashAnchorState(win.location.hash, 'pending', { filteredOut: false })
      return
    }

    syncHashTarget()
  })

  const onHashChange = () => {
    dismissedArchivedHash = null
    syncHashTarget()
  }

  win.addEventListener('hashchange', onHashChange)
  win.addEventListener('scroll', onWindowScroll, { passive: true })
  win.addEventListener(COMMISSION_LIST_COMMITTED_EVENT, onListDomCommitted)
  win.addEventListener(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, onListDomCommitted)
  win.addEventListener(ARCHIVED_CHARACTERS_COLLAPSED_EVENT, consumeArchivedHashOnUserCollapse)
  win.addEventListener(ARCHIVED_CHARACTERS_COLLAPSE_REQUEST_EVENT, consumeArchivedHashOnUserCollapse)
  doc.addEventListener('click', onDocumentClick)
  syncHashTarget()

  return () => {
    unsubStore()
    win.removeEventListener('hashchange', onHashChange)
    win.removeEventListener('scroll', onWindowScroll)
    win.removeEventListener(COMMISSION_LIST_COMMITTED_EVENT, onListDomCommitted)
    win.removeEventListener(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, onListDomCommitted)
    win.removeEventListener(ARCHIVED_CHARACTERS_COLLAPSED_EVENT, consumeArchivedHashOnUserCollapse)
    win.removeEventListener(ARCHIVED_CHARACTERS_COLLAPSE_REQUEST_EVENT, consumeArchivedHashOnUserCollapse)
    doc.removeEventListener('click', onDocumentClick)
    cancelPendingScroll()
    if (scrollRafId !== null) {
      win.cancelAnimationFrame(scrollRafId)
      scrollRafId = null
    }
  }
}
