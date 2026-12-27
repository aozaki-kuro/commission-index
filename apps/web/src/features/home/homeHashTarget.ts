import {
  ARCHIVED_CONTAINER_SELECTOR,
  isArchivedCharactersVisible,
  requestArchivedCharactersVisibility,
} from '@features/home/commission/archivedCharactersState'
import { homeUiStore } from '@features/home/store/homeUiStoreCore'
import {
  clearHashIfTargetOffscreen,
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
  let lastViewMode = homeUiStore.getSnapshot().viewMode
  let lastArchivedVisible = homeUiStore.getSnapshot().archivedVisible
  let lastHasActiveSearch = homeUiStore.getSnapshot().hasActiveSearch
  let lastMatchedPublicIds = homeUiStore.getSnapshot().matchedPublicIds

  const scrollToTarget = (hash: string, target: HTMLElement) => {
    setHashAnchorState(hash, 'pending', { filteredOut: false })

    if (
      target.closest(ARCHIVED_CONTAINER_SELECTOR)
      && !isArchivedCharactersVisible(doc)
      && !homeUiStore.getSnapshot().archivedVisible
    ) {
      const listRoot = doc.getElementById('--------Commissions--------')
      if (listRoot?.dataset.commissionListHydrated !== 'true') {
        const panel = doc.querySelector<HTMLElement>('[data-commission-view-panel="character"]')
        const archivedContainer = panel?.querySelector<HTMLElement>(ARCHIVED_CONTAINER_SELECTOR)
        if (panel && archivedContainer) {
          archivedContainer.classList.remove('hidden')
          panel.querySelector('[data-archived-divider="true"]')?.classList.remove('hidden')
          panel.querySelector('[data-archived-sections-placeholder="true"]')?.classList.add('hidden')
          panel.dataset.archivedVisibility = 'visible'
        }
      }
      homeUiStore.setArchivedVisible(true)
      requestArchivedCharactersVisibility(win, 'visible')
    }

    if (isHashTargetHiddenByFilter(target)) {
      // Keep the hash intact (failed + filteredOut) so the filter-hidden notice can guide the user
      // instead of silently dropping the deep link or jumping to the wrong work.
      setHashAnchorState(hash, 'failed', { filteredOut: true })
      return
    }

    if (rafId !== null)
      win.cancelAnimationFrame(rafId)
    rafId = win.requestAnimationFrame(() => {
      rafId = null
      const latestTarget = getHashTarget(hash, doc)
      if (!latestTarget) {
        setHashAnchorState(hash, 'unknown', { filteredOut: false })
        return
      }
      if (isHashTargetHiddenByFilter(latestTarget)) {
        setHashAnchorState(hash, 'failed', { filteredOut: true })
        return
      }
      const scrolled = deps.scrollToHashWithoutWrite(hash, doc)
      setHashAnchorState(hash, scrolled
        ? 'resolved'
        : 'unknown', { filteredOut: false })
    })
  }

  const syncHashTarget = () => {
    const hash = win.location.hash
    if (!hash) {
      resetHashAnchorState()
      return
    }

    setHashAnchorState(hash, 'pending', { filteredOut: false })
    const target = getHashTarget(hash, doc)
    if (!target) {
      setHashAnchorState(hash, 'unknown', { filteredOut: false })
      return
    }
    scrollToTarget(hash, target)
  }

  // Re-clicking a link to the current hash fires no hashchange; resolve and scroll cleanly.
  const onDocumentClick = (event: MouseEvent) => {
    if (
      !isUnmodifiedPrimaryClick(event)
      || !(event.target instanceof Element)
    ) {
      return
    }

    const link = event.target.closest<HTMLAnchorElement>('a[href]')
    if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download'))
      return

    const url = new URL(link.href, win.location.href)
    const { hash, origin, pathname, search } = win.location
    if (!hash || url.hash !== hash || url.origin !== origin || url.pathname !== pathname || url.search !== search)
      return

    const target = getHashTarget(hash, doc)
    if (!target)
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

  // Re-evaluate an active hash whenever view mode, archived visibility, or search filtering commits
  // (e.g., clearing a filter that had hidden the explicit `#hash` target).
  const unsubStore = homeUiStore.subscribe(() => {
    const next = homeUiStore.getSnapshot()
    const changed = next.viewMode !== lastViewMode
      || next.archivedVisible !== lastArchivedVisible
      || next.hasActiveSearch !== lastHasActiveSearch
      || next.matchedPublicIds !== lastMatchedPublicIds

    lastViewMode = next.viewMode
    lastArchivedVisible = next.archivedVisible
    lastHasActiveSearch = next.hasActiveSearch
    lastMatchedPublicIds = next.matchedPublicIds

    if (changed && win.location.hash) {
      syncHashTarget()
    }
  })

  win.addEventListener('hashchange', syncHashTarget)
  win.addEventListener('scroll', onWindowScroll, { passive: true })
  doc.addEventListener('click', onDocumentClick)
  syncHashTarget()

  return () => {
    unsubStore()
    win.removeEventListener('hashchange', syncHashTarget)
    win.removeEventListener('scroll', onWindowScroll)
    doc.removeEventListener('click', onDocumentClick)
    if (rafId !== null) {
      win.cancelAnimationFrame(rafId)
      rafId = null
    }
    if (scrollRafId !== null) {
      win.cancelAnimationFrame(scrollRafId)
      scrollRafId = null
    }
  }
}
