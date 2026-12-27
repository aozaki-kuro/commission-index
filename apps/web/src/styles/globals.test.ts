import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const stylesDir = path.dirname(fileURLToPath(import.meta.url))
const webSrcDir = path.resolve(stylesDir, '..')
const uiPkgDir = path.resolve(stylesDir, '../../../../packages/ui')
const uiPkgJsonPath = path.join(uiPkgDir, 'package.json')
const globalsCssPath = path.join(stylesDir, 'globals.css')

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
  it('scans every @commission-index/ui file used by apps/web without broad Admin glob bloat', () => {
    const css = fs.readFileSync(globalsCssPath, 'utf8')

    // Keep base scan scoped to apps/web/src and exclude unit tests.
    expect(css).toMatch(/@import\s+['"]tailwindcss['"]\s+source\(['"]\.\.\/['"]\);/)
    expect(css).toMatch(/@source\s+not\s+['"]\.\.\/\*\*\/\*\.test\.\{ts,tsx\}['"];/)

    // Never re-introduce a wildcard glob over all of packages/ui/src (pulls Admin-only components into <head>).
    expect(css).not.toMatch(/@source\s+['"][^'"]*packages\/ui\/src\/\*\*/)

    const declaredUiSources = new Set(
      [
        ...css.matchAll(/@source\s+['"]([^'"]*packages\/ui\/src\/[^'"]+)['"];/g),
      ]
        .map(match => match[1]!)
        .filter(Boolean),
    )

    const expectedUiSources = collectWebUiSourcePaths()
    expect([...declaredUiSources].sort()).toEqual([...expectedUiSources].sort())
  })
})
