import type { HomeLocaleMessages } from '@features/home/i18n/homeLocale'
import type { MouseEvent, ReactNode, SyntheticEvent } from 'react'
import { prefersReducedMotion } from '@lib/utils/prefersReducedMotion'
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'

export interface ArchivedDisclosureProps {
  readonly archivedVisible: boolean
  readonly showDisclosure: boolean
  readonly hideSummary?: boolean
  readonly showTopDivider?: boolean
  readonly archivedCharacterCount: number
  readonly archivedCommissionCount: number
  readonly controls: HomeLocaleMessages['controls']
  readonly onToggleArchived: (nextVisible: boolean) => void
  readonly children: ReactNode
}

const useIsomorphicLayoutEffect = typeof window !== 'undefined'
  ? useLayoutEffect
  : useEffect

const ARCHIVED_EXPAND_MS = 280
const ARCHIVED_COLLAPSE_MS = 160
const APPLE_ENTER_EASING = 'cubic-bezier(0.32, 0.72, 0, 1)'
const APPLE_EXIT_EASING = 'cubic-bezier(0.4, 0, 0.2, 1)'

function ArchivedDisclosureBase({
  archivedVisible,
  showDisclosure,
  hideSummary = false,
  showTopDivider = true,
  archivedCharacterCount,
  archivedCommissionCount,
  controls,
  onToggleArchived,
  children,
}: ArchivedDisclosureProps) {
  const detailsRef = useRef<HTMLDetailsElement | null>(null)
  const summaryRef = useRef<HTMLElement | null>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const activeAnimRef = useRef<Animation | null>(null)
  const pendingUserExpandRef = useRef(false)
  const pendingTailCollapseRef = useRef(false)
  const [isCollapsing, setIsCollapsing] = useState(false)
  const collapsing = archivedVisible && isCollapsing
  const visuallyExpanded = archivedVisible && !collapsing

  const stopActiveAnimation = () => {
    const anim = activeAnimRef.current
    activeAnimRef.current = null
    if (anim) {
      try {
        anim.cancel()
      }
      catch {
        // Ignore already-settled animations.
      }
    }
  }

  // Only animate expand on explicit user click of `<summary>` (never on initial load, hash deep
  // link, reload restore, or view-switch remount). On collapse, cancel held WAAPI `fill: 'forwards'`
  // strictly after React commits `.hidden` / unmount, and when collapsed from `.archived-tail`,
  // synchronously re-center `#archived-sec` and return focus to `<summary>`.
  useIsomorphicLayoutEffect(() => {
    if (!archivedVisible) {
      pendingUserExpandRef.current = false
      stopActiveAnimation()
      if (pendingTailCollapseRef.current) {
        pendingTailCollapseRef.current = false
        detailsRef.current?.scrollIntoView?.({ behavior: 'auto', block: 'center' })
        summaryRef.current?.focus?.({ preventScroll: true })
      }
      return
    }

    pendingTailCollapseRef.current = false

    if (!pendingUserExpandRef.current)
      return
    pendingUserExpandRef.current = false

    const container = containerRef.current
    if (
      typeof window === 'undefined'
      || prefersReducedMotion(window)
      || !container
      || typeof container.animate !== 'function'
    ) {
      return
    }

    stopActiveAnimation()
    const anim = container.animate(
      [
        { opacity: 0, transform: 'translateY(8px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ],
      {
        duration: ARCHIVED_EXPAND_MS,
        easing: APPLE_ENTER_EASING,
      },
    )
    activeAnimRef.current = anim
    void anim.finished.then(
      () => {
        if (activeAnimRef.current === anim) {
          activeAnimRef.current = null
        }
      },
      () => {
        // Cancelled mid-flight.
      },
    )
  }, [archivedVisible])

  useEffect(() => () => {
    stopActiveAnimation()
  }, [])

  const handleSummaryClick = (event: MouseEvent<HTMLElement>) => {
    event.preventDefault()
    pendingTailCollapseRef.current = false

    const container = containerRef.current
    const canAnimate = typeof window !== 'undefined'
      && !prefersReducedMotion(window)
      && container !== null
      && typeof container.animate === 'function'

    // Re-clicking mid-collapse reads the live visual state and smoothly reverses back to open.
    if (collapsing) {
      const computed = container && typeof window !== 'undefined'
        ? window.getComputedStyle(container)
        : null
      const startOpacity = computed
        ? Math.max(0, Math.min(1, Number.parseFloat(computed.opacity) || 0))
        : 0
      const startTransform = computed && computed.transform !== 'none'
        ? computed.transform
        : 'translateY(-4px)'

      stopActiveAnimation()
      setIsCollapsing(false)

      if (canAnimate && container) {
        const anim = container.animate(
          [
            { opacity: startOpacity, transform: startTransform },
            { opacity: 1, transform: 'translateY(0)' },
          ],
          {
            duration: ARCHIVED_EXPAND_MS,
            easing: APPLE_ENTER_EASING,
          },
        )
        activeAnimRef.current = anim
        void anim.finished.then(
          () => {
            if (activeAnimRef.current === anim) {
              activeAnimRef.current = null
            }
          },
          () => {
            // Cancelled mid-flight.
          },
        )
      }
      return
    }

    if (!archivedVisible) {
      setIsCollapsing(false)
      pendingUserExpandRef.current = true
      onToggleArchived(true)
      return
    }

    if (!canAnimate || !container) {
      onToggleArchived(false)
      return
    }

    const computed = window.getComputedStyle(container)
    const parsedOpacity = Number.parseFloat(computed.opacity)
    const startOpacity = Number.isFinite(parsedOpacity)
      ? Math.max(0, Math.min(1, parsedOpacity))
      : 1
    const startTransform = computed.transform !== 'none'
      ? computed.transform
      : 'translateY(0)'

    stopActiveAnimation()
    setIsCollapsing(true)
    const anim = container.animate(
      [
        { opacity: startOpacity, transform: startTransform },
        { opacity: 0, transform: 'translateY(-6px)' },
      ],
      {
        duration: ARCHIVED_COLLAPSE_MS,
        easing: APPLE_EXIT_EASING,
        fill: 'forwards',
      },
    )
    activeAnimRef.current = anim
    void anim.finished.then(
      () => {
        if (activeAnimRef.current !== anim)
          return
        setIsCollapsing(false)
        // Keep `fill: 'forwards'` active until `useIsomorphicLayoutEffect` cancels it right after
        // React commits `archivedVisible = false` (unmount + `.hidden`), preventing a 1-frame snap-back.
        onToggleArchived(false)
      },
      () => {
        // Cancelled mid-flight.
      },
    )
  }

  const handleTailCollapse = () => {
    stopActiveAnimation()
    setIsCollapsing(false)
    pendingUserExpandRef.current = false
    pendingTailCollapseRef.current = true
    onToggleArchived(false)
  }

  const handleToggle = (event: SyntheticEvent<HTMLDetailsElement>) => {
    if (event.currentTarget.dataset.resettingPreHydration === 'true')
      return
    const nextOpen = event.currentTarget.open
    if (nextOpen !== archivedVisible) {
      stopActiveAnimation()
      setIsCollapsing(false)
      pendingUserExpandRef.current = false
      pendingTailCollapseRef.current = false
      onToggleArchived(nextOpen)
    }
  }

  const showTailCollapse = archivedVisible && Boolean(children) && !hideSummary

  return (
    <details
      ref={detailsRef}
      id="archived-sec"
      data-archived-details="true"
      data-archived-collapsing={collapsing ? 'true' : undefined}
      data-hide-summary={hideSummary
        ? 'true'
        : undefined}
      data-no-top-border={!showTopDivider
        ? 'true'
        : undefined}
      className={showDisclosure ? 'archived-sec' : 'archived-sec hidden'}
      open={archivedVisible}
      onToggle={handleToggle}
    >
      <summary
        ref={summaryRef}
        className="archived-folio-summary"
        data-load-archived-characters="true"
        onClick={handleSummaryClick}
      >
        <span className="archived-folio-title">
          {controls.archivedFolioTitle}
        </span>
        <span className="archived-folio-counts num">
          <span>{controls.formatArchivedCharacterCount(archivedCharacterCount)}</span>
          <span>{controls.formatArchivedWorkCount(archivedCommissionCount)}</span>
        </span>
        <span
          className="archived-folio-action"
          data-expanded={visuallyExpanded ? 'true' : 'false'}
        >
          <span>
            {visuallyExpanded
              ? controls.archivedFolioCollapse
              : controls.archivedFolioExpand}
          </span>
          <span className="disclosure-cue" aria-hidden="true" />
        </span>
      </summary>
      <p className="archived-loading" role="status" aria-live="polite">
        {controls.archivedFolioLoading}
      </p>
      <div
        ref={containerRef}
        data-archived-sections-container="true"
        className={archivedVisible ? '' : 'hidden'}
      >
        {children}
        {showTailCollapse
          ? (
              <div className="archived-tail">
                <button
                  type="button"
                  className="archived-tail-btn"
                  data-collapse-archived-tail="true"
                  onClick={handleTailCollapse}
                >
                  <span>{controls.archivedFolioCollapse}</span>
                  <span className="disclosure-cue" aria-hidden="true" />
                </button>
              </div>
            )
          : null}
      </div>
    </details>
  )
}

export const ArchivedDisclosure = memo(ArchivedDisclosureBase)
