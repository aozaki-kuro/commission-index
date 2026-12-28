import type { HomeLocaleMessages } from '@features/home/i18n/homeLocale'
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from '@commission-index/ui/alert-dialog'
import { Button } from '@commission-index/ui/button'
import { homeUiStore, useHomeUiState } from '@features/home/store/homeUiStore'
import { ANALYTICS_EVENTS } from '@lib/analytics/events'
import { trackRybbitEvent } from '@lib/analytics/track'
import { ensureLazyUiStyle } from '@styles/injectLazyUiStyle'
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import {
  AGE_GATE_ADOPTED_ATTR,
  AGE_GATE_SHIELD_HANDOFF_EVENT,
  AGE_GATE_SHOWN_TRACKED_ATTR,
  AGE_GATE_STATE_EVENT,
  CONFIRMED_AGE_KEY,
  CONFIRMED_IN_MEMORY_FLAG,
  hasValidAgeConfirmation,
  readStoredAgeConfirmation,
  writeStoredAgeConfirmation,
} from './ageGate'

ensureLazyUiStyle()

const useIsomorphicLayoutEffect = typeof window !== 'undefined'
  ? useLayoutEffect
  : useEffect

const AGE_CONFIRM_EVENT = 'age-confirm-changed'
const INITIAL_ATTRIBUTE = 'ageGateInitial'
const LEAVE_DESTINATION_URL = 'https://www.google.com'

interface AgeGateDialogProps {
  messages: HomeLocaleMessages['warning']
}

function getMemoryFlags(): Record<string, unknown> | null {
  if (typeof window === 'undefined')
    return null
  return window as unknown as Record<string, unknown>
}

function checkIsConfirmed(): boolean {
  if (typeof window === 'undefined')
    return true
  const memoryFlags = getMemoryFlags()
  return hasValidAgeConfirmation({
    userAgent: navigator.userAgent,
    storedValue: readStoredAgeConfirmation(() => localStorage),
    now: Date.now(),
    confirmedInMemory: memoryFlags?.[CONFIRMED_IN_MEMORY_FLAG] === true,
  })
}

function publishAgeGateDomState(open: boolean) {
  if (typeof window === 'undefined' || typeof document === 'undefined')
    return
  document.documentElement.dataset.ageGateOpen = open
    ? 'true'
    : 'false'
  window.dispatchEvent(
    new CustomEvent(AGE_GATE_STATE_EVENT, {
      detail: { open },
    }),
  )
}

export function AgeGateDialog({ messages }: AgeGateDialogProps) {
  const open = useHomeUiState(state => state.ageGateOpen)
  const storeMessages = useHomeUiState(state => state.localeMessages)
  const activeMessages = storeMessages?.warning ?? messages
  const confirmButtonRef = useRef<HTMLButtonElement | null>(null)
  const hasTrackedShownRef = useRef(false)
  const hasDispatchedHandoffRef = useRef(false)
  const lastPublishedOpenRef = useRef<boolean | null>(null)

  const dispatchShieldHandoffOnce = useCallback(() => {
    if (hasDispatchedHandoffRef.current || typeof window === 'undefined')
      return
    hasDispatchedHandoffRef.current = true
    window.dispatchEvent(new Event(AGE_GATE_SHIELD_HANDOFF_EVENT))
  }, [])

  const publishOpenState = useCallback((nextOpen: boolean) => {
    if (lastPublishedOpenRef.current === nextOpen)
      return
    lastPublishedOpenRef.current = nextOpen
    publishAgeGateDomState(nextOpen)
  }, [])

  const syncOpenState = useCallback(() => {
    const shouldBeOpen = !checkIsConfirmed()
    if (shouldBeOpen && !hasTrackedShownRef.current) {
      hasTrackedShownRef.current = true
      const alreadyTrackedByShield = typeof document !== 'undefined'
        && document.documentElement.dataset[AGE_GATE_SHOWN_TRACKED_ATTR] === 'true'
      if (!alreadyTrackedByShield) {
        if (typeof document !== 'undefined')
          document.documentElement.dataset[AGE_GATE_SHOWN_TRACKED_ATTR] = 'true'
        trackRybbitEvent(ANALYTICS_EVENTS.ageGate, { action: 'shown' })
      }
    }
    homeUiStore.setAgeGateOpen(shouldBeOpen)
    publishOpenState(shouldBeOpen)
    if (!shouldBeOpen && typeof document !== 'undefined') {
      delete document.documentElement.dataset[INITIAL_ATTRIBUTE]
      delete document.documentElement.dataset[AGE_GATE_ADOPTED_ATTR]
    }
  }, [publishOpenState])

  // Mount: adopt frame-0 state, release shield isolation when already confirmed, and subscribe to storage / confirm events.
  useEffect(() => {
    dispatchShieldHandoffOnce()
    syncOpenState()

    const onStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== CONFIRMED_AGE_KEY)
        return
      syncOpenState()
    }

    const onConfirmEvent = () => {
      syncOpenState()
    }

    window.addEventListener('storage', onStorage)
    window.addEventListener(AGE_CONFIRM_EVENT, onConfirmEvent)

    return () => {
      window.removeEventListener('storage', onStorage)
      window.removeEventListener(AGE_CONFIRM_EVENT, onConfirmEvent)
      delete document.documentElement.dataset.ageGateOpen
      delete document.documentElement.dataset[INITIAL_ATTRIBUTE]
      delete document.documentElement.dataset[AGE_GATE_ADOPTED_ATTR]
      delete document.documentElement.dataset[AGE_GATE_SHOWN_TRACKED_ATTR]
    }
  }, [dispatchShieldHandoffOnce, syncOpenState])

  // Once the Base UI AlertDialog portal commits while open, swap out the static frame-0 shield
  // atomically before first paint while keeping `data-age-gate-adopted="true"` so Base UI's
  // initial `data-starting-style` enter transition stays neutralized (zero double-popup), leaving
  // exit transitions (`data-ending-style`) and later dynamic re-opens intact.
  useIsomorphicLayoutEffect(() => {
    if (typeof document === 'undefined')
      return

    if (!open) {
      delete document.documentElement.dataset[AGE_GATE_ADOPTED_ATTR]
      return
    }

    if (document.documentElement.dataset[INITIAL_ATTRIBUTE] === 'open') {
      document.documentElement.dataset[AGE_GATE_ADOPTED_ATTR] = 'true'
      delete document.documentElement.dataset[INITIAL_ATTRIBUTE]
      dispatchShieldHandoffOnce()
    }

    confirmButtonRef.current?.focus()

    // Base UI AlertDialog ignores outside press, and we also suppress Escape so visitors must
    // choose Confirm or Leave explicitly.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
      }
    }
    document.addEventListener('keydown', onKeyDown, true)
    return () => {
      document.removeEventListener('keydown', onKeyDown, true)
    }
  }, [dispatchShieldHandoffOnce, open])

  const handleOpenChange = useCallback((nextOpen: boolean) => {
    // Only explicit confirmation closes the age gate; block Esc / backdrop dismissal.
    if (!nextOpen)
      return
    homeUiStore.setAgeGateOpen(true)
    publishOpenState(true)
  }, [publishOpenState])

  const handleConfirm = useCallback(() => {
    trackRybbitEvent(ANALYTICS_EVENTS.ageGate, { action: 'confirmed' })
    const persisted = writeStoredAgeConfirmation(() => localStorage, String(Date.now()))
    if (!persisted) {
      const memoryFlags = getMemoryFlags()
      if (memoryFlags)
        memoryFlags[CONFIRMED_IN_MEMORY_FLAG] = true
    }
    homeUiStore.setAgeGateOpen(false)
    publishOpenState(false)
    window.dispatchEvent(new Event(AGE_CONFIRM_EVENT))
  }, [publishOpenState])

  const handleLeave = useCallback(() => {
    window.location.href = LEAVE_DESTINATION_URL
  }, [])

  return (
    <AlertDialog open={open} onOpenChange={handleOpenChange}>
      <AlertDialogContent
        data-age-gate-root=""
        data-age-gate-panel=""
        data-state={open ? 'open' : 'closed'}
        initialFocus={confirmButtonRef}
        backdropClassName="z-90 bg-gray-100 backdrop-blur-none dark:bg-gray-950"
        viewportClassName="z-90"
        className="text-center"
      >
        <AlertDialogMedia className="mb-2">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 64 64"
            width={88}
            height={88}
            aria-hidden="true"
            className="select-none"
          >
            <path fill="#9D3757" d="M32 9L52 24L44 47H20L12 24L32 9Z" />
            <path fill="#C15779" d="M32 9L44 24H20L32 9Z" />
            <path fill="#F7EEF1" d="M20 24H44L32 39L20 24Z" />
          </svg>
        </AlertDialogMedia>

        <AlertDialogHeader className="items-center text-center">
          <AlertDialogTitle
            id="age-gate-title"
            className="text-center text-lg/6 font-bold text-gray-900 select-none dark:text-gray-100"
          >
            {activeMessages.title}
          </AlertDialogTitle>
          <AlertDialogDescription
            id="age-gate-description"
            className="text-center text-sm text-gray-500 select-none dark:text-gray-400"
          >
            <span className="sr-only">{activeMessages.srDescription}</span>
            {activeMessages.contentLine1}
            <br />
            {activeMessages.contentLine2}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <AlertDialogFooter className="mt-5 flex-row flex-wrap justify-center gap-3 sm:justify-center">
          <Button
            ref={confirmButtonRef}
            type="button"
            variant="default"
            size="default"
            data-age-gate-confirm=""
            onClick={handleConfirm}
          >
            {activeMessages.confirmAge}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="default"
            data-age-gate-leave=""
            onClick={handleLeave}
          >
            {activeMessages.leaveNow}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
