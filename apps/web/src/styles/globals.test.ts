import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const stylesDir = path.dirname(fileURLToPath(import.meta.url))
const webSrcDir = path.resolve(stylesDir, '..')
const globalsCssPath = path.join(stylesDir, 'globals.css')
const notFoundCssPath = path.join(webSrcDir, 'components/shared/notFound.css')
const baseLayoutPath = path.join(webSrcDir, 'layouts/BaseLayout.astro')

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

describe('apps/web critical CSS boundaries', () => {
  it('keeps globals.css free of Tailwind/Admin UI bloat and isolated from /404', () => {
    const globalsCss = fs.readFileSync(globalsCssPath, 'utf8')
    const notFoundCss = fs.readFileSync(notFoundCssPath, 'utf8')
    const baseLayout = fs.readFileSync(baseLayoutPath, 'utf8')

    // Home globals.css is pure Afterlight semantic CSS (zero Tailwind v4 scan or @commission-index/ui theme leak).
    expect(globalsCss).not.toMatch(/@import\s+['"]tailwindcss/)
    expect(globalsCss).not.toMatch(/@import\s+['"]@commission-index\/ui/)
    expect(globalsCss).not.toMatch(/@source\s+['"][^'"]*packages\/ui\/src/)

    // Preserves essential Preflight / utility primitives required by Home templates.
    expect(globalsCss).toContain('[hidden]:where(:not([hidden=\'until-found\']))')
    expect(globalsCss).toContain('.hidden {')
    expect(globalsCss).toContain('.sr-only {')
    expect(globalsCss).toContain('-webkit-tap-highlight-color: transparent;')
    expect(globalsCss).toContain('::-webkit-search-decoration')

    // BaseLayout stays free of Home globals.css and preloads Home fonts only when loadHomeFonts is true.
    expect(baseLayout).not.toContain('@styles/globals.css')
    expect(baseLayout).toContain('--font-zen-kaku-gothic-new')

    // /404 Tailwind stylesheet scans ONLY NotFoundPage.astro and preserves typography, selection, scrollbar & desktop gutter parity.
    expect(notFoundCss).toMatch(/@source\s+['"]\.\/NotFoundPage\.astro['"];/)
    expect(notFoundCss).not.toMatch(/@source\s+['"][^'"]*packages\/ui\/src\/\*\*/)
    expect(notFoundCss).toContain('--font-sans:')
    expect(notFoundCss).toContain('--text-sm: 0.8125rem;')
    expect(notFoundCss).toContain('--text-base: 0.9375rem;')
    expect(notFoundCss).toContain('scrollbar-color: var(--thumb) transparent;')
    expect(notFoundCss).toContain('::selection')
    expect(notFoundCss).toContain('padding-bottom: calc(4rem + var(--safe-b));')
    expect(notFoundCss).toContain('padding-inline-start: 3.75rem;')
    expect(notFoundCss).toContain('max-inline-size: calc(48rem + 2 * var(--gutter));')

    // Guard against re-introducing @commission-index/ui component imports without explicit CSS scoping.
    const uiComponentImports: string[] = []
    for (const filePath of collectSourceFiles(webSrcDir)) {
      const content = fs.readFileSync(filePath, 'utf8')
      for (const match of content.matchAll(/@commission-index\/ui\/([a-z0-9/_-]+)/g)) {
        const subpath = match[1]
        if (subpath && !subpath.startsWith('styles/')) {
          uiComponentImports.push(`${path.relative(webSrcDir, filePath)} -> ${subpath}`)
        }
      }
    }
    expect(uiComponentImports).toEqual([])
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
