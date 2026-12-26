import { homeUiStore } from '@features/home/store/homeUiStoreCore'
import { ANALYTICS_EVENTS } from '@lib/analytics/events'
import { trackRybbitEvent } from '@lib/analytics/track'
import {
  AGE_GATE_SHIELD_HANDOFF_EVENT,
  AGE_GATE_SHOWN_TRACKED_ATTR,
  AGE_GATE_STATE_EVENT,
  CONFIRMED_IN_MEMORY_FLAG,
  writeStoredAgeConfirmation,
} from './ageGate'

export { AGE_GATE_STATE_EVENT }

const AGE_CONFIRM_EVENT = 'age-confirm-changed'
const SHIELD_SELECTOR = '[data-age-gate-shield="true"]'
const INITIAL_ATTRIBUTE = 'ageGateInitial'
const LEAVE_DESTINATION_URL = 'https://www.google.com'
const FOCUSABLE_SELECTOR
  = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

// The static shield renders inside <main>, so walk up to <body> and mark every non-shield sibling
// along the ancestor chain (including non-shield body children) `inert`, skipping elements that
// were already `inert` so release never clears an `inert` owned by another overlay.
function markOutsideShieldInert(shield: HTMLElement, doc: Document): HTMLElement[] {
  const marked: HTMLElement[] = []
  for (let node: HTMLElement | null = shield; node && node !== doc.body; node = node.parentElement) {
    const parent: HTMLElement | null = node.parentElement
    if (!parent)
      break
    for (const sibling of Array.from(parent.children)) {
      if (sibling === node || !(sibling instanceof HTMLElement) || sibling.hasAttribute('inert'))
        continue
      sibling.setAttribute('inert', '')
      sibling.dataset.ageGateInert = 'true'
      marked.push(sibling)
    }
  }
  return marked
}

/**
 * Pure vanilla TS pre-hydration modal guard & click handler for the static frame-0 age-gate shield.
 * Locks scroll, marks outside content `inert`, focuses Confirm, traps Tab/Shift+Tab + blocks Escape,
 * and records `age_gate` (`shown`) once before the `client:idle` Base UI `AgeGateDialog` hydrates,
 * releasing ONLY its own isolation on handoff or pre-hydration confirm.
 */
export function mountAgeGatePreHydrationShield(
  win: Window = window,
  doc: Document = document,
): (() => void) | null {
  const shield = doc.querySelector<HTMLElement>(SHIELD_SELECTOR)
  if (!shield)
    return null

  const confirmButton = shield.querySelector<HTMLButtonElement>('[data-age-gate-confirm]')
  const leaveButton = shield.querySelector<HTMLButtonElement>('[data-age-gate-leave]')
  if (!confirmButton || !leaveButton)
    return null

  let isIsolationActive = false
  let markedInert: HTMLElement[] = []
  let addedOverflowHidden = false
  let addedTouchNone = false

  const getFocusableElements = () =>
    Array.from(shield.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
      element => !element.hasAttribute('disabled') && element.getAttribute('aria-hidden') !== 'true',
    )

  const onKeyDown = (event: KeyboardEvent) => {
    if (!isIsolationActive)
      return

    if (event.key === 'Escape') {
      event.preventDefault()
      return
    }

    if (event.key !== 'Tab')
      return

    const focusable = getFocusableElements()
    const first = focusable[0]
    const last = focusable.at(-1)
    if (!first || !last) {
      event.preventDefault()
      return
    }

    const active = doc.activeElement
    if (event.shiftKey) {
      if (active === first || !shield.contains(active)) {
        event.preventDefault()
        last.focus()
      }
      return
    }

    if (active === last || !shield.contains(active)) {
      event.preventDefault()
      first.focus()
    }
  }

  const releasePreHydrationIsolation = () => {
    if (!isIsolationActive)
      return
    isIsolationActive = false
    doc.removeEventListener('keydown', onKeyDown, true)

    for (const element of markedInert) {
      element.removeAttribute('inert')
      delete element.dataset.ageGateInert
    }
    markedInert = []

    const html = doc.documentElement
    if (addedOverflowHidden) {
      html.classList.remove('overflow-hidden')
      addedOverflowHidden = false
    }
    if (addedTouchNone) {
      html.classList.remove('touch-none')
      addedTouchNone = false
    }
  }

  const activatePreHydrationIsolation = () => {
    if (isIsolationActive)
      return
    isIsolationActive = true

    const html = doc.documentElement
    if (html.dataset[AGE_GATE_SHOWN_TRACKED_ATTR] !== 'true') {
      html.dataset[AGE_GATE_SHOWN_TRACKED_ATTR] = 'true'
      trackRybbitEvent(ANALYTICS_EVENTS.ageGate, { action: 'shown' })
    }

    if (!html.classList.contains('overflow-hidden')) {
      html.classList.add('overflow-hidden')
      addedOverflowHidden = true
    }
    if (!html.classList.contains('touch-none')) {
      html.classList.add('touch-none')
      addedTouchNone = true
    }

    markedInert = markOutsideShieldInert(shield, doc)
    doc.addEventListener('keydown', onKeyDown, true)
    confirmButton.focus()
  }

  const onConfirm = () => {
    releasePreHydrationIsolation()
    if (doc.documentElement.dataset[AGE_GATE_SHOWN_TRACKED_ATTR] !== 'true') {
      doc.documentElement.dataset[AGE_GATE_SHOWN_TRACKED_ATTR] = 'true'
      trackRybbitEvent(ANALYTICS_EVENTS.ageGate, { action: 'shown' })
    }
    trackRybbitEvent(ANALYTICS_EVENTS.ageGate, { action: 'confirmed' })
    const persisted = writeStoredAgeConfirmation(() => win.localStorage, String(Date.now()))
    if (!persisted) {
      const memoryFlags = win as unknown as Record<string, unknown>
      memoryFlags[CONFIRMED_IN_MEMORY_FLAG] = true
    }
    delete doc.documentElement.dataset[INITIAL_ATTRIBUTE]
    doc.documentElement.dataset.ageGateOpen = 'false'
    homeUiStore.setAgeGateOpen(false)
    win.dispatchEvent(new CustomEvent(AGE_GATE_STATE_EVENT, {
      detail: { open: false },
    }))
    win.dispatchEvent(new Event(AGE_CONFIRM_EVENT))
  }

  const onLeave = () => {
    win.location.href = LEAVE_DESTINATION_URL
  }

  if (doc.documentElement.dataset[INITIAL_ATTRIBUTE] === 'open') {
    activatePreHydrationIsolation()
  }

  confirmButton.addEventListener('click', onConfirm)
  leaveButton.addEventListener('click', onLeave)
  win.addEventListener(AGE_GATE_SHIELD_HANDOFF_EVENT, releasePreHydrationIsolation)

  return () => {
    releasePreHydrationIsolation()
    confirmButton.removeEventListener('click', onConfirm)
    leaveButton.removeEventListener('click', onLeave)
    win.removeEventListener(AGE_GATE_SHIELD_HANDOFF_EVENT, releasePreHydrationIsolation)
  }
}
