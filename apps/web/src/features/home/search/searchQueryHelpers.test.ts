// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  extractActivePositiveTerms,
  formatBrowseChipQuery,
  isEditableElement,
  isFocusableVisible,
  isImeComposingKeyEvent,
  resolveOperatorBadge,
  shouldUseTapLikeFocus,
  stripWrappingQuotes,
  toggleBrowseChipInQuery,
} from './searchQueryHelpers'

describe('searchQueryHelpers', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it.each([
    ['"Kanaut Nishe"', 'Kanaut Nishe'],
    ['""', ''],
    ['Summer', 'Summer'],
    ['"unclosed', '"unclosed'],
    ['unopened"', 'unopened"'],
    ['\'single\'', '\'single\''],
  ])('stripWrappingQuotes(%s) -> %s', (input, expected) => {
    expect(stripWrappingQuotes(input)).toBe(expected)
  })

  it('extracts deduplicated positive terms while skipping OR and exclusions', () => {
    expect([
      ...extractActivePositiveTerms('Lucia "Kanaut Nishe" | Summer !Snow !"Night Sky" lucia'),
    ])
      .toEqual(['lucia', 'kanaut nishe', 'summer'])
    expect(extractActivePositiveTerms('!Snow | !"Night Sky"').size).toBe(0)
  })

  it.each([
    ['Summer', undefined, 'Summer '],
    ['Kanaut Nishe', undefined, '"Kanaut Nishe" '],
    ['Kanaut Nishe', 'Lucia', 'Lucia "Kanaut Nishe" '],
    ['Blue Dress', 'Kanaut Nishe', '"Kanaut Nishe" "Blue Dress" '],
  ])('formatBrowseChipQuery(%s, %s) -> %s', (term, scope, expected) => {
    expect(formatBrowseChipQuery(term, scope)).toBe(expected)
  })

  it.each([
    ['', 'Summer', undefined, 'Summer '],
    [
      'Alpha ',
      'Kanaut Nishe',
      undefined,
      'Alpha "Kanaut Nishe" ',
    ],
    ['Summer ', 'Summer', undefined, ''],
    [
      '!Summer Summer Alpha',
      'Summer',
      undefined,
      '!Summer Alpha ',
    ],
    [
      'Alpha | Summer',
      'Summer',
      undefined,
      'Alpha | ',
    ],
    [
      '',
      'Kanaut Nishe',
      'Lucia',
      'Lucia "Kanaut Nishe" ',
    ],
    [
      'Lucia "Kanaut Nishe" Summer ',
      'Kanaut Nishe',
      'Lucia',
      'Lucia Summer ',
    ],
  ])('toggleBrowseChipInQuery(%s, %s, %s) -> %s', (raw, term, scope, expected) => {
    expect(toggleBrowseChipInQuery(raw, term, scope)).toBe(expected)
  })

  it.each([
    [true, null, 'NOT'],
    [true, 'or', 'NOT'],
    [false, 'or', 'OR'],
    [false, 'and', 'AND'],
    [false, 'exclude', null],
    [false, null, null],
  ] as const)('resolveOperatorBadge(%s, %s) -> %s', (isExcl, op, expected) => {
    expect(resolveOperatorBadge(isExcl, op)).toBe(expected)
  })

  it('detects tap-like focus, IME composition, editable elements, and focusable visibility', () => {
    const fineWin = {
      matchMedia: vi.fn(() => ({ matches: false })),
    } as unknown as Window
    const coarseWin = {
      matchMedia: vi.fn(() => ({ matches: true })),
    } as unknown as Window
    expect(shouldUseTapLikeFocus(fineWin, { maxTouchPoints: 0 } as Navigator)).toBe(false)
    expect(shouldUseTapLikeFocus(fineWin, { maxTouchPoints: 5 } as Navigator)).toBe(true)
    expect(shouldUseTapLikeFocus(coarseWin, { maxTouchPoints: 0 } as Navigator)).toBe(true)

    expect(isImeComposingKeyEvent({ isComposing: true, keyCode: 13 } as KeyboardEvent)).toBe(true)
    expect(isImeComposingKeyEvent({ isComposing: false, keyCode: 229 } as KeyboardEvent)).toBe(true)
    expect(isImeComposingKeyEvent({ isComposing: false, keyCode: 13 } as KeyboardEvent)).toBe(false)

    document.body.innerHTML = `
      <input id="in" /><div id="ce" contenteditable="true"><span id="ce-child">x</span></div>
      <button id="btn">ok</button>
      <div hidden><button id="hid">x</button></div>
      <div inert><button id="inert-btn">x</button></div>
      <button id="inv" style="visibility:hidden">x</button>
    `
    expect(isEditableElement(document.getElementById('in'))).toBe(true)
    expect(isEditableElement(document.getElementById('ce-child'))).toBe(true)
    expect(isEditableElement(document.getElementById('btn'))).toBe(false)

    const btn = document.getElementById('btn')!
    expect(isFocusableVisible(btn)).toBe(true)
    btn.setAttribute('disabled', '')
    expect(isFocusableVisible(btn)).toBe(false)
    expect(isFocusableVisible(document.getElementById('hid'))).toBe(false)
    expect(isFocusableVisible(document.getElementById('inert-btn'))).toBe(false)
    expect(isFocusableVisible(document.getElementById('inv'))).toBe(false)
    expect(isFocusableVisible(document.createElement('button'))).toBe(false)
  })
})
