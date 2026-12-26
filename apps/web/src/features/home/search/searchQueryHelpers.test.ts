// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  buildSearchUrl,
  extractActivePositiveTerms,
  formatBrowseChipQuery,
  isAppleDesktopPlatform,
  isEditableElement,
  isFocusableVisible,
  resolveOperatorBadge,
  shouldUseTapLikeFocus,
  stripWrappingQuotes,
  toggleBrowseChipInQuery,
  writeSearchQueryToAddress,
} from './searchQueryHelpers'

describe('searchQueryHelpers', () => {
  afterEach(() => {
    document.body.innerHTML = ''
    window.history.replaceState(null, '', '/')
  })

  describe('stripWrappingQuotes', () => {
    it('strips matching outer double quotes only', () => {
      expect(stripWrappingQuotes('"Kanaut Nishe"')).toBe('Kanaut Nishe')
      expect(stripWrappingQuotes('""')).toBe('')
      expect(stripWrappingQuotes('Summer')).toBe('Summer')
      expect(stripWrappingQuotes('"unclosed')).toBe('"unclosed')
      expect(stripWrappingQuotes('unopened"')).toBe('unopened"')
      expect(stripWrappingQuotes('"')).toBe('"')
      expect(stripWrappingQuotes('\'single\'')).toBe('\'single\'')
    })
  })

  describe('extractActivePositiveTerms', () => {
    it('extracts normalized positive terms while skipping OR separators and exclusions', () => {
      const terms = extractActivePositiveTerms('Lucia "Kanaut Nishe" | Summer !Snow !"Night Sky"')
      expect(Array.from(terms)).toEqual([
        'lucia',
        'kanaut nishe',
        'summer',
      ])
    })

    it('returns an empty set for blank or exclusion-only queries', () => {
      expect(extractActivePositiveTerms('').size).toBe(0)
      expect(extractActivePositiveTerms('   ').size).toBe(0)
      expect(extractActivePositiveTerms('!Snow | !"Night Sky"').size).toBe(0)
    })

    it('deduplicates repeated terms case-insensitively', () => {
      const terms = extractActivePositiveTerms('Alpha alpha "ALPHA"')
      expect(Array.from(terms)).toEqual(['alpha'])
    })
  })

  describe('formatBrowseChipQuery', () => {
    it('formats standalone single-word and multi-word terms with trailing space', () => {
      expect(formatBrowseChipQuery('Summer')).toBe('Summer ')
      expect(formatBrowseChipQuery('Kanaut Nishe')).toBe('"Kanaut Nishe" ')
    })

    it('formats co-character scoped queries with character prefix and quotes when needed', () => {
      expect(formatBrowseChipQuery('Kanaut Nishe', 'Lucia')).toBe('Lucia "Kanaut Nishe" ')
      expect(formatBrowseChipQuery('Blue Dress', 'Kanaut Nishe')).toBe('"Kanaut Nishe" "Blue Dress" ')
      expect(formatBrowseChipQuery('Beta', 'Alpha')).toBe('Alpha Beta ')
    })
  })

  describe('toggleBrowseChipInQuery', () => {
    it('adds terms to empty or existing queries for multi-tag AND stacking', () => {
      expect(toggleBrowseChipInQuery('', 'Summer')).toBe('Summer ')
      expect(toggleBrowseChipInQuery('Alpha ', 'Summer')).toBe('Alpha Summer ')
      expect(toggleBrowseChipInQuery('Alpha ', 'Kanaut Nishe')).toBe('Alpha "Kanaut Nishe" ')
    })

    it('removes active terms case-insensitively while preserving OR and exclusion tokens', () => {
      expect(toggleBrowseChipInQuery('Summer ', 'Summer')).toBe('')
      expect(toggleBrowseChipInQuery('Alpha Summer ', 'SUMMER')).toBe('Alpha ')
      expect(toggleBrowseChipInQuery('!Summer Summer Alpha', 'Summer')).toBe('!Summer Alpha ')
      expect(toggleBrowseChipInQuery('Alpha | Summer', 'Summer')).toBe('Alpha | ')
    })

    it('stacks and toggles co-character scoped links cleanly', () => {
      expect(toggleBrowseChipInQuery('', 'Kanaut Nishe', 'Lucia')).toBe('Lucia "Kanaut Nishe" ')
      expect(toggleBrowseChipInQuery('Lucia ', 'Kanaut Nishe', 'Lucia')).toBe('Lucia "Kanaut Nishe" ')
      expect(toggleBrowseChipInQuery('"Kanaut Nishe" ', 'Kanaut Nishe', 'Lucia')).toBe('"Kanaut Nishe" Lucia ')
      expect(toggleBrowseChipInQuery('Lucia "Kanaut Nishe" ', 'Kanaut Nishe', 'Lucia')).toBe('Lucia ')
      expect(toggleBrowseChipInQuery('Lucia "Kanaut Nishe" Summer ', 'Kanaut Nishe', 'Lucia')).toBe('Lucia Summer ')
    })
  })

  describe('resolveOperatorBadge', () => {
    it('maps exclusion and logical operators to badge labels', () => {
      expect(resolveOperatorBadge(true, null)).toBe('NOT')
      expect(resolveOperatorBadge(true, 'exclude')).toBe('NOT')
      expect(resolveOperatorBadge(true, 'or')).toBe('NOT')
      expect(resolveOperatorBadge(true, 'and')).toBe('NOT')
      expect(resolveOperatorBadge(false, 'or')).toBe('OR')
      expect(resolveOperatorBadge(false, 'and')).toBe('AND')
      expect(resolveOperatorBadge(false, 'exclude')).toBeNull()
      expect(resolveOperatorBadge(false, null)).toBeNull()
    })
  })

  describe('platform & focus environment detection', () => {
    it('detects tap-like focus from touch points or coarse pointer media query', () => {
      const fineWin = {
        matchMedia: vi.fn(() => ({ matches: false })),
      } as unknown as Window
      const coarseWin = {
        matchMedia: vi.fn(() => ({ matches: true })),
      } as unknown as Window
      const desktopNav = { maxTouchPoints: 0 } as Navigator
      const touchNav = { maxTouchPoints: 5 } as Navigator

      expect(shouldUseTapLikeFocus(fineWin, desktopNav)).toBe(false)
      expect(shouldUseTapLikeFocus(fineWin, touchNav)).toBe(true)
      expect(shouldUseTapLikeFocus(coarseWin, desktopNav)).toBe(true)
    })

    it('detects Apple platforms via userAgentData first, falling back to navigator.platform and userAgent when empty', () => {
      expect(isAppleDesktopPlatform({
        userAgentData: { platform: 'macOS' },
        platform: 'Win32',
      } as unknown as Navigator)).toBe(true)
      expect(isAppleDesktopPlatform({
        userAgentData: { platform: 'Windows' },
        platform: 'MacIntel',
      } as unknown as Navigator)).toBe(false)
      expect(isAppleDesktopPlatform({
        userAgentData: { platform: '' },
        platform: 'MacIntel',
      } as unknown as Navigator)).toBe(true)
      expect(isAppleDesktopPlatform({
        userAgentData: { platform: '' },
        platform: '',
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
      } as unknown as Navigator)).toBe(true)
      expect(isAppleDesktopPlatform({ platform: 'MacIntel' } as Navigator)).toBe(true)
      expect(isAppleDesktopPlatform({ platform: 'iPad' } as Navigator)).toBe(true)
      expect(isAppleDesktopPlatform({ platform: 'Linux x86_64' } as Navigator)).toBe(false)
      expect(isAppleDesktopPlatform({
        platform: '',
        userAgent: '',
      } as Navigator)).toBe(false)
    })
  })

  describe('isEditableElement', () => {
    it('recognizes form controls and contenteditable descendants', () => {
      const container = document.createElement('div')
      container.innerHTML = `
        <input id="in" type="text" />
        <textarea id="ta"></textarea>
        <select id="sel"></select>
        <div id="ce" contenteditable="true"><span id="ce-child">text</span></div>
        <div id="ce-empty" contenteditable=""></div>
        <button id="btn" type="button">Action</button>
      `
      document.body.appendChild(container)

      expect(isEditableElement(document.getElementById('in'))).toBe(true)
      expect(isEditableElement(document.getElementById('ta'))).toBe(true)
      expect(isEditableElement(document.getElementById('sel'))).toBe(true)
      expect(isEditableElement(document.getElementById('ce'))).toBe(true)
      expect(isEditableElement(document.getElementById('ce-child'))).toBe(true)
      expect(isEditableElement(document.getElementById('ce-empty'))).toBe(true)
      expect(isEditableElement(document.getElementById('btn'))).toBe(false)
      expect(isEditableElement(null)).toBe(false)
    })
  })

  describe('isFocusableVisible', () => {
    it('returns true only for connected, enabled, visible elements', () => {
      const detached = document.createElement('button')
      expect(isFocusableVisible(null)).toBe(false)
      expect(isFocusableVisible(detached)).toBe(false)

      const visibleBtn = document.createElement('button')
      document.body.appendChild(visibleBtn)
      expect(isFocusableVisible(visibleBtn)).toBe(true)

      visibleBtn.setAttribute('disabled', '')
      expect(isFocusableVisible(visibleBtn)).toBe(false)
      visibleBtn.removeAttribute('disabled')

      const hiddenWrapper = document.createElement('div')
      hiddenWrapper.hidden = true
      const hiddenChild = document.createElement('button')
      hiddenWrapper.appendChild(hiddenChild)
      document.body.appendChild(hiddenWrapper)
      expect(isFocusableVisible(hiddenChild)).toBe(false)

      const inertWrapper = document.createElement('div')
      inertWrapper.setAttribute('inert', '')
      const inertChild = document.createElement('button')
      inertWrapper.appendChild(inertChild)
      document.body.appendChild(inertWrapper)
      expect(isFocusableVisible(inertChild)).toBe(false)

      const invisibleBtn = document.createElement('button')
      invisibleBtn.style.visibility = 'hidden'
      document.body.appendChild(invisibleBtn)
      expect(isFocusableVisible(invisibleBtn)).toBe(false)
    })
  })

  describe('buildSearchUrl & writeSearchQueryToAddress', () => {
    it('adds, updates, and removes ?q= while preserving other params and hash', () => {
      expect(buildSearchUrl('Summer', 'https://crystallize.cc/?view=timeline#alpha')).toBe(
        'https://crystallize.cc/?view=timeline&q=Summer#alpha',
      )
      expect(buildSearchUrl('   ', 'https://crystallize.cc/?view=timeline&q=Summer#alpha')).toBe(
        'https://crystallize.cc/?view=timeline#alpha',
      )
    })

    it('uses replaceState preserving existing history.state and skips unchanged queries', () => {
      const clientRouterState = { index: 2, scrollX: 0, scrollY: 420 }
      window.history.replaceState(clientRouterState, '', '/?view=timeline#alpha')
      const replaceSpy = vi.spyOn(window.history, 'replaceState')

      writeSearchQueryToAddress('Summer', window)
      expect(replaceSpy).toHaveBeenCalledTimes(1)
      expect(replaceSpy).toHaveBeenCalledWith(clientRouterState, '', '/?view=timeline&q=Summer#alpha')
      expect(window.location.search).toBe('?view=timeline&q=Summer')

      // Writing the exact same query is a no-op.
      writeSearchQueryToAddress('Summer', window)
      expect(replaceSpy).toHaveBeenCalledTimes(1)

      // Clearing removes ?q= while keeping view=timeline and hash.
      writeSearchQueryToAddress('', window)
      expect(replaceSpy).toHaveBeenCalledTimes(2)
      expect(replaceSpy).toHaveBeenLastCalledWith(clientRouterState, '', '/?view=timeline#alpha')
    })
  })
})
