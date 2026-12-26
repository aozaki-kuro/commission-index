import type { SuggestionTokenOperator } from '@lib/search/index'
import { applySuggestionToQuery, normalizeQuery } from '@lib/search/index'

const QUERY_TOKEN_PATTERN = /!?"[^"]+"|\S+/g

export function stripWrappingQuotes(token: string) {
  return token.length >= 2 && token.startsWith('"') && token.endsWith('"')
    ? token.slice(1, -1)
    : token
}

export function extractActivePositiveTerms(rawQuery: string): Set<string> {
  const active = new Set<string>()
  const tokens = rawQuery.match(QUERY_TOKEN_PATTERN) ?? []
  for (const token of tokens) {
    if (token === '|' || token.startsWith('!'))
      continue
    const normalized = stripWrappingQuotes(token).trim().toLowerCase()
    if (normalized)
      active.add(normalized)
  }
  return active
}

export function formatBrowseChipQuery(term: string, scope?: string) {
  return `${scope
    ? applySuggestionToQuery('', scope)
    : ''}${applySuggestionToQuery('', term)}`
}

export function toggleBrowseChipInQuery(rawQuery: string, term: string, scope?: string): string {
  const tokens = rawQuery.match(QUERY_TOKEN_PATTERN) ?? []
  const activeSet = extractActivePositiveTerms(rawQuery)
  const termLower = term.trim().toLowerCase()
  const scopeLower = scope?.trim().toLowerCase()
  const isAlreadyActive = scopeLower
    ? activeSet.has(scopeLower) && activeSet.has(termLower)
    : activeSet.has(termLower)

  if (isAlreadyActive) {
    const remaining = tokens.filter((token) => {
      if (token === '|' || token.startsWith('!'))
        return true
      return stripWrappingQuotes(token).trim().toLowerCase() !== termLower
    })
    return remaining.length > 0
      ? `${remaining.join(' ')} `
      : ''
  }

  const additions: string[] = []
  if (scope && !activeSet.has(scopeLower!)) {
    additions.push(applySuggestionToQuery('', scope).trim())
  }
  if (!activeSet.has(termLower)) {
    additions.push(applySuggestionToQuery('', term).trim())
  }
  const combined = [
    ...tokens,
    ...additions,
  ]
  return combined.length > 0
    ? `${combined.join(' ')} `
    : ''
}

export function resolveOperatorBadge(
  isExclusion: boolean,
  operator: SuggestionTokenOperator,
): string | null {
  if (isExclusion)
    return 'NOT'
  if (operator === 'or')
    return 'OR'
  if (operator === 'and')
    return 'AND'
  return null
}

export function shouldUseTapLikeFocus(
  win: Window = window,
  nav: Navigator = navigator,
): boolean {
  const hasTouchPoints = nav.maxTouchPoints > 0
  const hasCoarsePointer = win.matchMedia?.('(pointer: coarse)').matches ?? false
  return hasTouchPoints || hasCoarsePointer
}

export function isAppleDesktopPlatform(nav: Navigator = navigator): boolean {
  const platform = (nav as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform
    || nav.platform
    || nav.userAgent
    || ''
  return /mac|iphone|ipad|ipod/i.test(platform)
}

export function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof Element))
    return false
  if (target instanceof HTMLElement && target.isContentEditable)
    return true
  return target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]') !== null
}

export function isFocusableVisible(
  el: HTMLElement | null,
  win: Window = window,
): el is HTMLElement {
  if (!el || !el.isConnected || el.hasAttribute('disabled'))
    return false
  if (el.closest('[hidden], .hidden, [inert]'))
    return false
  const cs = win.getComputedStyle?.(el)
  if (cs && (cs.display === 'none' || cs.visibility === 'hidden'))
    return false
  return true
}

export function buildSearchUrl(rawQuery: string, href: string = window.location.href): string {
  const url = new URL(href)
  if (normalizeQuery(rawQuery))
    url.searchParams.set('q', rawQuery)
  else
    url.searchParams.delete('q')
  return url.toString()
}

// Single writer for `?q=`. replaceState (never pushState) keeps one history entry per page, and passing the
// current state through preserves ClientRouter's {index, scrollX, scrollY}.
export function writeSearchQueryToAddress(rawQuery: string, win: Window = window): void {
  const url = new URL(buildSearchUrl(rawQuery, win.location.href))
  if (url.search === win.location.search)
    return
  win.history.replaceState(win.history.state, '', `${url.pathname}${url.search}${url.hash}`)
}
