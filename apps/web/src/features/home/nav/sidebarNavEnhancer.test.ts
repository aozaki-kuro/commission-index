// @vitest-environment jsdom
import {
  ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT,
  ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT,
} from '@features/home/commission/archivedCharactersState'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSidebarNavEnhancer } from './sidebarNavEnhancer'

function mountFixture() {
  document.body.innerHTML = `
    <div id="home-controls"></div>
    <nav id="character-list">
      <div data-sidebar-nav-panel="character">
        <a href="#alpha" data-sidebar-character-link="true" data-sidebar-title-id="title-alpha">Alpha</a>
        <details data-sidebar-archived-details="true">
          <summary>Archived</summary>
          <a href="#archived-char" data-sidebar-character-link="true" data-sidebar-character-status="archived" data-sidebar-title-id="title-archived-char">Archived</a>
        </details>
      </div>
      <button type="button" data-sidebar-back-to-top-button="true">Top</button>
    </nav>
    <div data-commission-view-panel="character" data-archived-visibility="hidden" data-commission-view-active="true">
      <section id="alpha"><h2 id="title-alpha">Alpha</h2></section>
      <div data-archived-sections-container="true" class="hidden">
        <section id="archived-char"><h2 id="title-archived-char">Archived</h2></section>
      </div>
    </div>
  `
}

describe('sidebarNavEnhancer', () => {
  beforeEach(() => {
    mountFixture()
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0)
      return 1
    })
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
      matches: query === '(min-width: 64rem)',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })))
  })

  it('toggles back-to-top button availability across scroll threshold and scrolls to top', () => {
    vi.stubGlobal('scrollY', 0)
    const scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const cleanup = mountSidebarNavEnhancer()
    const button = document.querySelector<HTMLButtonElement>('[data-sidebar-back-to-top-button="true"]')!

    expect(button.disabled).toBe(true)
    expect(button.tabIndex).toBe(-1)

    window.scrollY = 400
    window.dispatchEvent(new Event('scroll'))
    expect(button.disabled).toBe(false)
    expect(button.tabIndex).toBe(0)

    button.click()
    expect(scrollToSpy).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' })
    cleanup()
  })

  it('syncs sidebar archived details open state with archived visibility events', () => {
    const cleanup = mountSidebarNavEnhancer()
    const details = document.querySelector<HTMLDetailsElement>('[data-sidebar-archived-details="true"]')!
    expect(details.open).toBe(false)

    window.dispatchEvent(new CustomEvent(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, {
      detail: { visibility: 'visible' },
    }))
    expect(details.open).toBe(true)

    window.dispatchEvent(new CustomEvent(ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT, {
      detail: { visibility: 'hidden' },
    }))
    expect(details.open).toBe(false)
    cleanup()
  })

  it('requests archived visibility when clicking an archived character link', () => {
    const showSpy = vi.fn()
    window.addEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, showSpy)
    const cleanup = mountSidebarNavEnhancer()

    const link = document.querySelector<HTMLAnchorElement>('[data-sidebar-character-status="archived"]')!
    link.click()

    expect(showSpy).toHaveBeenCalledOnce()
    window.removeEventListener(ARCHIVED_CHARACTERS_SHOW_REQUEST_EVENT, showSpy)
    cleanup()
  })
})
