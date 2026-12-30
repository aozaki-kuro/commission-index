import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const stylesDir = path.dirname(fileURLToPath(import.meta.url))
const webSrcDir = path.resolve(stylesDir, '..')
const uiPkgDir = path.resolve(stylesDir, '../../../../packages/ui')
const uiPkgJsonPath = path.join(uiPkgDir, 'package.json')
const globalsCssPath = path.join(stylesDir, 'globals.css')
const lazyUiCssPath = path.join(stylesDir, 'lazyUi.css')

function extractUiSources(css: string): Set<string> {
  return new Set(
    [
      ...css.matchAll(/@source\s+['"]([^'"]*packages\/ui\/src\/[^'"]+)['"];/g),
    ]
      .map(match => match[1]!)
      .filter(Boolean),
  )
}

function collectSourceFiles(dir: string): string[] {
  const results: string[] = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      results.push(...collectSourceFiles(fullPath))
    }
    else if (
      /\.(?:ts|tsx|astro)$/.test(entry.name)
      && !entry.name.includes('.test.')
      && entry.name !== 'testUtils.ts'
    ) {
      results.push(fullPath)
    }
  }
  return results
}

function readUiExports(): Record<string, string> {
  const pkg = JSON.parse(fs.readFileSync(uiPkgJsonPath, 'utf8')) as {
    exports?: Record<string, string>
  }
  return pkg.exports ?? {}
}

function collectWebUiSourcePaths(): Set<string> {
  const uiExports = readUiExports()
  const usedSubpaths = new Set<string>()
  for (const filePath of collectSourceFiles(webSrcDir)) {
    const content = fs.readFileSync(filePath, 'utf8')
    for (const match of content.matchAll(/@commission-index\/ui\/([a-z0-9/_-]+)/g)) {
      const subpath = match[1]
      if (subpath && !subpath.startsWith('styles/')) {
        usedSubpaths.add(subpath)
      }
    }
  }

  const resolvedFiles = new Set<string>()
  const queue: string[] = []

  for (const subpath of usedSubpaths) {
    const exportKey = `./${subpath}`
    const exportedRel = uiExports[exportKey]
    expect(exportedRel, `Unknown @commission-index/ui export "${exportKey}"`).toBeTruthy()
    const candidate = path.resolve(uiPkgDir, exportedRel!)
    expect(fs.existsSync(candidate), `Missing @commission-index/ui export file: ${candidate}`).toBe(true)
    queue.push(candidate)
  }

  // Follow relative imports inside packages/ui/src (e.g. alert-dialog -> button & lib/cn).
  while (queue.length > 0) {
    const current = queue.shift()!
    if (resolvedFiles.has(current))
      continue
    resolvedFiles.add(current)

    const content = fs.readFileSync(current, 'utf8')
    for (const match of content.matchAll(/^\s*import\s(?!type\b)[^;'"]+from\s+['"](\.[^'"]+)['"]/gm)) {
      const spec = match[1]
      if (!spec)
        continue
      const base = path.resolve(path.dirname(current), spec)
      let resolved: string | null = null
      for (const ext of ['', '.ts', '.tsx']) {
        const candidate = `${base}${ext}`
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          resolved = candidate
          break
        }
      }
      expect(resolved, `Unresolved relative import "${spec}" in ${current}`).not.toBeNull()
      queue.push(resolved!)
    }
  }

  return new Set(
    [...resolvedFiles].map(file =>
      path.relative(stylesDir, file).split(path.sep).join('/'),
    ),
  )
}

describe('apps/web/src/styles/globals.css Tailwind @source scope', () => {
  it('scans every @commission-index/ui file used by apps/web across globals.css + lazyUi.css without Admin glob bloat', () => {
    const globalsCss = fs.readFileSync(globalsCssPath, 'utf8')
    const lazyUiCss = fs.readFileSync(lazyUiCssPath, 'utf8')

    // Keep base scan scoped to apps/web/src and exclude unit tests.
    expect(globalsCss).toMatch(/@import\s+['"]tailwindcss['"]\s+source\(['"]\.\.\/['"]\);/)
    expect(globalsCss).toMatch(/@source\s+not\s+['"]\.\.\/\*\*\/\*\.test\.\{ts,tsx\}['"];/)

    // Never re-introduce a wildcard glob over all of packages/ui/src (pulls Admin-only components into <head>).
    expect(globalsCss).not.toMatch(/@source\s+['"][^'"]*packages\/ui\/src\/\*\*/)
    expect(lazyUiCss).not.toMatch(/@source\s+['"][^'"]*packages\/ui\/src\/\*\*/)

    const globalsUiSources = extractUiSources(globalsCss)
    const lazyUiSources = extractUiSources(lazyUiCss)

    // Closed-modal primitives must never enter SSR <head> globals.css.
    for (const lazyOnly of [
      '../../../../packages/ui/src/components/combobox.tsx',
      '../../../../packages/ui/src/components/dialog.tsx',
      '../../../../packages/ui/src/components/toggle.tsx',
    ]) {
      expect(globalsUiSources.has(lazyOnly)).toBe(false)
    }

    // No duplicate @commission-index/ui @source entries across both sheets.
    const overlap = [...globalsUiSources].filter(source => lazyUiSources.has(source))
    expect(overlap).toEqual([])

    const combinedUiSources = new Set([
      ...globalsUiSources,
      ...lazyUiSources,
    ])
    const expectedUiSources = collectWebUiSourcePaths()
    expect([...combinedUiSources].sort()).toEqual([...expectedUiSources].sort())
  })

  it('keeps -webkit-backdrop-filter before backdrop-filter for Vite 8 LightningCSS', () => {
    const globalsCss = fs.readFileSync(globalsCssPath, 'utf8')
    const blocks = globalsCss.match(/\{[^{}]*backdrop-filter[^{}]*\}/g) ?? []
    expect(blocks.length).toBeGreaterThan(0)
    for (const block of blocks) {
      const webkitIdx = block.indexOf('-webkit-backdrop-filter')
      const unprefixedIdx = block.search(/(?<!-)backdrop-filter/)
      if (webkitIdx !== -1 && unprefixedIdx !== -1) {
        expect(webkitIdx).toBeLessThan(unprefixedIdx)
      }
    }
  })
})
