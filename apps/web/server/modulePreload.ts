import path from 'node:path'

const ASTRO_MODULE_PREFIX = '/_astro/'
const MODULE_SCRIPT_TAG_PATTERN = /<script\b[^>]*>/gi
const MODULE_TYPE_ATTR_PATTERN = /\btype=["']module["']/i
const SCRIPT_SRC_ATTR_PATTERN = /\bsrc=["'](\/_astro\/[^"']+\.js)["']/i
const EXISTING_MODULEPRELOAD_TAG_PATTERN = /<link\b[^>]+?\brel=["']modulepreload["'][^>]*>/gi
const LINK_HREF_ATTR_PATTERN = /\bhref=["']([^"']+)["']/i

// Match only static ESM `import`/`export ... from` and side-effect `import "..."` declarations so
// dynamic `import(...)` chunks and Vite's `__vite__mapDeps` tables are never preloaded.
const SIDE_EFFECT_IMPORT_PATTERN = /(?:^|[;}\n\r])\s*import\s*["'](\.\.?\/[^"']+\.js)["']/g
const STATIC_FROM_IMPORT_PATTERN = /(?:^|[;}\n\r])\s*(?:import|export)(?=[\s{*])[^;(\n\r"'`]+?\bfrom\s*["'](\.\.?\/[^"']+\.js)["']/g

/** Extract relative `.js` specifiers from static ES module import/export declarations in source order. */
export function collectStaticModuleImports(code: string): string[] {
  const matches: { index: number, specifier: string }[] = []

  for (const match of code.matchAll(SIDE_EFFECT_IMPORT_PATTERN)) {
    const specifier = match[1]
    if (specifier && match.index !== undefined) {
      matches.push({ index: match.index, specifier })
    }
  }

  for (const match of code.matchAll(STATIC_FROM_IMPORT_PATTERN)) {
    const specifier = match[1]
    if (specifier && match.index !== undefined) {
      matches.push({ index: match.index, specifier })
    }
  }

  matches.sort((a, b) => a.index - b.index)

  const seen = new Set<string>()
  const result: string[] = []
  for (const { specifier } of matches) {
    if (!seen.has(specifier)) {
      seen.add(specifier)
      result.push(specifier)
    }
  }
  return result
}

/**
 * Inject `<link rel="modulepreload">` tags into built HTML for entry `/_astro/*.js` module scripts and
 * their transitive static imports so the preload scanner fetches the module graph without waterfall RTTs.
 */
export function injectModulePreloadsIntoHtml(
  html: string,
  getStaticImports: (assetUrlPath: string) => readonly string[],
): string {
  const entryScripts: string[] = []
  for (const match of html.matchAll(MODULE_SCRIPT_TAG_PATTERN)) {
    const tag = match[0]
    if (!MODULE_TYPE_ATTR_PATTERN.test(tag)) {
      continue
    }
    const srcMatch = tag.match(SCRIPT_SRC_ATTR_PATTERN)
    const src = srcMatch?.[1]
    if (src && !entryScripts.includes(src)) {
      entryScripts.push(src)
    }
  }

  if (entryScripts.length === 0) {
    return html
  }

  const existingPreloads = new Set<string>()
  for (const match of html.matchAll(EXISTING_MODULEPRELOAD_TAG_PATTERN)) {
    const hrefMatch = match[0].match(LINK_HREF_ATTR_PATTERN)
    if (hrefMatch?.[1]) {
      existingPreloads.add(hrefMatch[1])
    }
  }

  const visited = new Set<string>()
  const queue: string[] = []
  for (const entry of entryScripts) {
    if (!visited.has(entry)) {
      visited.add(entry)
      queue.push(entry)
    }
  }

  for (let i = 0; i < queue.length; i++) {
    const current = queue[i]
    if (!current) {
      continue
    }
    const currentDir = path.posix.dirname(current)
    for (const specifier of getStaticImports(current)) {
      const resolved = path.posix.normalize(path.posix.join(currentDir, specifier))
      if (!resolved.startsWith(ASTRO_MODULE_PREFIX) || !resolved.endsWith('.js')) {
        continue
      }
      if (!visited.has(resolved)) {
        visited.add(resolved)
        queue.push(resolved)
      }
    }
  }

  const preloadUrls = queue.filter(url => !existingPreloads.has(url))
  if (preloadUrls.length === 0) {
    return html
  }

  const headCloseIndex = html.indexOf('</head>')
  if (headCloseIndex === -1) {
    return html
  }

  const preloadTags = preloadUrls.map(href => `<link rel="modulepreload" href="${href}">`).join('')
  return `${html.slice(0, headCloseIndex)}${preloadTags}${html.slice(headCloseIndex)}`
}
