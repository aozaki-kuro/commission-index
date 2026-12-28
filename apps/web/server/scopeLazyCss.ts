/**
 * Scopes Tailwind v4 `@layer utilities { ... }` rules emitted in lazy/route-only stylesheets
 * (`lazyUi.css`, `notFound.css`) to their explicit root selector(s) using zero-specificity
 * `:where(...)`, so dynamically injected utilities (e.g. `.hidden`, `.flex`, `.md:hidden`) can
 * never override `globals.css`'s responsive utilities (such as desktop sidebars' `lg:block` or
 * mobile nav's `lg:hidden`) while preserving exact Tailwind cascade order and specificity inside
 * every lazy overlay or standalone route container.
 */

// Matches all lazy overlay roots (`alert-dialog-backdrop`, `alert-dialog-viewport`,
// `dialog-backdrop`, `dialog-viewport` which wraps `#search-browse-popover` and
// `#mobile-character-menu`, plus the lazy right-click copyright notice host) in a compact selector.
export const LAZY_UI_SCOPE_SELECTOR = '[data-slot*="dialog-"],[data-commission-image-notice-host]'

export const NOT_FOUND_SCOPE_SELECTOR = '[data-not-found-page]'

const BLOCK_NESTED_AT_RULES = /^@(?:media|supports|container|layer)\b/i

function findMatchingBrace(input: string, openIndex: number): number {
  let depth = 0
  let inSingle = false
  let inDouble = false
  let inComment = false

  for (let i = openIndex; i < input.length; i += 1) {
    const ch = input[i]!
    const next = input[i + 1]

    if (inComment) {
      if (ch === '*' && next === '/') {
        inComment = false
        i += 1
      }
      continue
    }
    if (inSingle) {
      if (ch === '\\') {
        i += 1
      }
      else if (ch === '\'') {
        inSingle = false
      }
      continue
    }
    if (inDouble) {
      if (ch === '\\') {
        i += 1
      }
      else if (ch === '"') {
        inDouble = false
      }
      continue
    }

    if (ch === '/' && next === '*') {
      inComment = true
      i += 1
      continue
    }
    if (ch === '\'') {
      inSingle = true
      continue
    }
    if (ch === '"') {
      inDouble = true
      continue
    }
    if (ch === '\\') {
      i += 1
      continue
    }
    if (ch === '{') {
      depth += 1
    }
    else if (ch === '}') {
      depth -= 1
      if (depth === 0)
        return i
    }
  }
  return -1
}

function splitTopLevelCommas(selectorList: string): string[] {
  const parts: string[] = []
  let start = 0
  let parenDepth = 0
  let bracketDepth = 0
  let inSingle = false
  let inDouble = false

  for (let i = 0; i < selectorList.length; i += 1) {
    const ch = selectorList[i]!
    if (inSingle) {
      if (ch === '\\')
        i += 1
      else if (ch === '\'')
        inSingle = false
      continue
    }
    if (inDouble) {
      if (ch === '\\')
        i += 1
      else if (ch === '"')
        inDouble = false
      continue
    }
    if (ch === '\\') {
      i += 1
      continue
    }
    if (ch === '\'') {
      inSingle = true
      continue
    }
    if (ch === '"') {
      inDouble = true
      continue
    }
    if (ch === '(') {
      parenDepth += 1
    }
    else if (ch === ')') {
      parenDepth = Math.max(0, parenDepth - 1)
    }
    else if (ch === '[') {
      bracketDepth += 1
    }
    else if (ch === ']') {
      bracketDepth = Math.max(0, bracketDepth - 1)
    }
    else if (ch === ',' && parenDepth === 0 && bracketDepth === 0) {
      const part = selectorList.slice(start, i).trim()
      if (part)
        parts.push(part)
      start = i + 1
    }
  }
  const tail = selectorList.slice(start).trim()
  if (tail)
    parts.push(tail)
  return parts
}

/**
 * Finds the index of the first CSS combinator (` `, `>`, `+`, `~`) at top level (outside `(...)`,
 * `[...]`, strings, and escapes) so a selector like `.foo svg` splits into `head=".foo"` and
 * `tail=" svg"` for accurate self + descendant scoping.
 */
function findFirstTopLevelCombinator(selector: string): number {
  let parenDepth = 0
  let bracketDepth = 0
  let inSingle = false
  let inDouble = false

  for (let i = 0; i < selector.length; i += 1) {
    const ch = selector[i]!
    if (inSingle) {
      if (ch === '\\')
        i += 1
      else if (ch === '\'')
        inSingle = false
      continue
    }
    if (inDouble) {
      if (ch === '\\')
        i += 1
      else if (ch === '"')
        inDouble = false
      continue
    }
    if (ch === '\\') {
      i += 1
      continue
    }
    if (ch === '\'') {
      inSingle = true
      continue
    }
    if (ch === '"') {
      inDouble = true
      continue
    }
    if (ch === '(') {
      parenDepth += 1
    }
    else if (ch === ')') {
      parenDepth = Math.max(0, parenDepth - 1)
    }
    else if (ch === '[') {
      bracketDepth += 1
    }
    else if (ch === ']') {
      bracketDepth = Math.max(0, bracketDepth - 1)
    }
    else if (parenDepth === 0 && bracketDepth === 0 && (ch === ' ' || ch === '\t' || ch === '\n' || ch === '>' || ch === '+' || ch === '~')) {
      return i
    }
  }
  return -1
}

function scopeSingleSelector(selector: string, scopeRoots: string): string {
  const trimmed = selector.trim()
  if (!trimmed)
    return trimmed

  const scopePrefix = `:where(${scopeRoots})`
  const combIdx = findFirstTopLevelCombinator(trimmed)
  if (combIdx === -1) {
    // Simple/compound selector (e.g. `.hidden`, `.hover\:bg-black:hover`, `:where(.space-y-0\.5 > :not(:last-child))`)
    if (trimmed.startsWith(':where(')) {
      return `${scopePrefix} ${trimmed}`
    }
    // Preserve pseudo-elements (`::before`, `::after`, `::placeholder`, `::backdrop`) outside `:is(...)`.
    const pseudoElIdx = trimmed.indexOf('::')
    if (pseudoElIdx !== -1) {
      const basePart = trimmed.slice(0, pseudoElIdx)
      const pseudoPart = trimmed.slice(pseudoElIdx)
      return basePart
        ? `${scopePrefix}:is(${basePart})${pseudoPart},${scopePrefix} ${trimmed}`
        : `${scopePrefix}${pseudoPart},${scopePrefix} ${trimmed}`
    }
    return `${scopePrefix}:is(${trimmed}),${scopePrefix} ${trimmed}`
  }

  const head = trimmed.slice(0, combIdx).trim()
  const tail = trimmed.slice(combIdx)
  if (!head || head.startsWith(':where(')) {
    return `${scopePrefix} ${trimmed}`
  }
  return `${scopePrefix}:is(${head})${tail},${scopePrefix} ${trimmed}`
}

function scopeRuleBlock(blockBody: string, scopeRoots: string): string {
  let out = ''
  let i = 0

  while (i < blockBody.length) {
    // Preserve leading whitespace and CSS comments verbatim.
    while (i < blockBody.length) {
      const ch = blockBody[i]!
      if (/\s/.test(ch)) {
        out += ch
        i += 1
        continue
      }
      if (ch === '/' && blockBody[i + 1] === '*') {
        const endComment = blockBody.indexOf('*/', i + 2)
        if (endComment === -1) {
          out += blockBody.slice(i)
          return out
        }
        out += blockBody.slice(i, endComment + 2)
        i = endComment + 2
        continue
      }
      break
    }

    if (i >= blockBody.length)
      break

    // Find next `{` or `;` at top level (outside strings/parens/brackets/comments).
    const preludeStart = i
    let inSingle = false
    let inDouble = false
    let inComment = false
    let delimIdx = -1
    let delimChar = ''

    for (let j = i; j < blockBody.length; j += 1) {
      const ch = blockBody[j]!
      const next = blockBody[j + 1]
      if (inComment) {
        if (ch === '*' && next === '/') {
          inComment = false
          j += 1
        }
        continue
      }
      if (inSingle) {
        if (ch === '\\')
          j += 1
        else if (ch === '\'')
          inSingle = false
        continue
      }
      if (inDouble) {
        if (ch === '\\')
          j += 1
        else if (ch === '"')
          inDouble = false
        continue
      }
      if (ch === '/' && next === '*') {
        inComment = true
        j += 1
        continue
      }
      if (ch === '\'') {
        inSingle = true
        continue
      }
      if (ch === '"') {
        inDouble = true
        continue
      }
      if (ch === '\\') {
        j += 1
        continue
      }
      if (ch === '{' || ch === ';') {
        delimIdx = j
        delimChar = ch
        break
      }
    }

    if (delimIdx === -1) {
      out += blockBody.slice(preludeStart)
      break
    }

    if (delimChar === ';') {
      out += blockBody.slice(preludeStart, delimIdx + 1)
      i = delimIdx + 1
      continue
    }

    const closeIdx = findMatchingBrace(blockBody, delimIdx)
    if (closeIdx === -1) {
      out += blockBody.slice(preludeStart)
      break
    }

    const prelude = blockBody.slice(preludeStart, delimIdx).trim()
    const inner = blockBody.slice(delimIdx + 1, closeIdx)

    if (prelude.startsWith('@')) {
      if (BLOCK_NESTED_AT_RULES.test(prelude)) {
        out += `${prelude}{${scopeRuleBlock(inner, scopeRoots)}}`
      }
      else {
        // Leave `@keyframes`, `@property`, `@font-face`, etc. untouched.
        out += `${prelude}{${inner}}`
      }
    }
    else {
      const scopedSelectors = splitTopLevelCommas(prelude)
        .map(sel => scopeSingleSelector(sel, scopeRoots))
        .join(',')
      out += `${scopedSelectors}{${inner}}`
    }

    i = closeIdx + 1
  }

  return out
}

/**
 * Rewrites every style rule inside `@layer utilities { ... }` so it matches ONLY `scopeRoots` and
 * their descendants while keeping `@layer properties`, `@property`, and `@keyframes` global.
 */
export function scopeUtilitiesLayerCss(css: string, scopeRoots: string): string {
  const marker = /@layer\s+utilities\s*\{/g
  let out = ''
  let cursor = 0

  while (true) {
    marker.lastIndex = cursor
    const match = marker.exec(css)
    if (!match)
      break

    const openBraceIdx = match.index + match[0].length - 1
    const closeBraceIdx = findMatchingBrace(css, openBraceIdx)
    if (closeBraceIdx === -1)
      break

    out += css.slice(cursor, openBraceIdx + 1)
    const inner = css.slice(openBraceIdx + 1, closeBraceIdx)
    out += scopeRuleBlock(inner, scopeRoots)
    out += '}'
    cursor = closeBraceIdx + 1
  }

  out += css.slice(cursor)
  return out
}
