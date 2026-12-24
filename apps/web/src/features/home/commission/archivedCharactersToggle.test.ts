// @vitest-environment jsdom
import { revealArchivedHomeNavTarget } from '@features/home/nav/homeNavTargetClient'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ARCHIVED_CHARACTERS_COLLAPSE_REQUEST_EVENT,
  ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT,
  ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT,
  persistArchivedCharactersVisibility,
} from './archivedCharactersState'
import { mountArchivedCharactersToggle } from './archivedCharactersToggle'

function mountFixture(initialVisibility: 'hidden' | 'visible' = 'hidden') {
  const hiddenClass = initialVisibility === 'hidden'
    ? 'hidden'
    : ''
  const shownClass = initialVisibility === 'hidden'
    ? ''
    : 'hidden'
  document.body.innerHTML = `
    <div data-commission-view-panel="character" data-archived-visibility="${initialVisibility}">
      <div data-archived-divider="true" class="${hiddenClass}"></div>
      <div data-archived-sections-container="true" class="${hiddenClass}">
        <section data-character-section="true" data-character-status="archived"></section>
      </div>
      <div data-archived-sections-placeholder="true" class="${shownClass}">
        <button type="button" data-load-archived-characters="true">Load</button>
      </div>
    </div>
    <details data-sidebar-archived-details="true"${initialVisibility === 'visible'
      ? ' open'
      : ''}></details>
  `
}

describe('archivedCharactersToggle', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    sessionStorage.clear()
  })

  it('toggles visibility on load click and show/collapse events while syncing sidebar details', () => {
    mountFixture('hidden')
    const events: string[] = []
    const onStateChange = (e: Event) => {
      events.push((e as CustomEvent<{ visibility: string }>).detail.visibility)
    }
    window.addEventListener(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, onStateChange)

    const cleanup = mountArchivedCharactersToggle()
    document.querySelector<HTMLButtonElement>('[data-load-archived-characters="true"]')!.click()

    const panel = document.querySelector<HTMLElement>('[data-commission-view-panel="character"]')!
    const container = document.querySelector<HTMLElement>('[data-archived-sections-container="true"]')!
    const placeholder = document.querySelector<HTMLElement>('[data-archived-sections-placeholder="true"]')!
    const details = document.querySelector<HTMLDetailsElement>('[data-sidebar-archived-details="true"]')!

    expect(panel.dataset.archivedVisibility).toBe('visible')
    expect(container.classList.contains('hidden')).toBe(false)
    expect(placeholder.classList.contains('hidden')).toBe(true)
    expect(details.open).toBe(true)

    window.dispatchEvent(new Event(ARCHIVED_CHARACTERS_COLLAPSE_REQUEST_EVENT))
    expect(panel.dataset.archivedVisibility).toBe('hidden')
    expect(container.classList.contains('hidden')).toBe(true)
    expect(details.open).toBe(false)
    expect(events).toEqual(['visible', 'hidden'])

    cleanup()
    window.removeEventListener(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, onStateChange)
    window.dispatchEvent(new Event(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT))
    expect(panel.dataset.archivedVisibility).toBe('hidden')
  })

  it('restores saved visibility for the same pathname on mount', () => {
    persistArchivedCharactersVisibility(window, 'visible')
    mountFixture('hidden')

    const cleanup = mountArchivedCharactersToggle()
    expect(document.querySelector<HTMLElement>('[data-commission-view-panel="character"]')?.dataset.archivedVisibility).toBe('visible')
    cleanup()
  })

  it('revealArchivedHomeNavTarget ignores hidden transitions and fires onVisible once when visible', () => {
    const onVisible = vi.fn()
    const requestArchivedVisibility = vi.fn()

    revealArchivedHomeNavTarget({ onVisible, requestArchivedVisibility, win: window })
    expect(requestArchivedVisibility).toHaveBeenCalledWith(window, 'visible')

    window.dispatchEvent(new CustomEvent(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, {
      detail: { visibility: 'hidden' },
    }))
    expect(onVisible).not.toHaveBeenCalled()

    window.dispatchEvent(new CustomEvent(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, {
      detail: { visibility: 'visible' },
    }))
    window.dispatchEvent(new CustomEvent(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, {
      detail: { visibility: 'visible' },
    }))
    expect(onVisible).toHaveBeenCalledOnce()
  })
})
