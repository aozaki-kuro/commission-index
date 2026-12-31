import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const stylesDir = path.dirname(fileURLToPath(import.meta.url))
const webSrcDir = path.resolve(stylesDir, '..')
const webRootDir = path.resolve(webSrcDir, '..')
const globalsCssPath = path.join(stylesDir, 'globals.css')
const notFoundCssPath = path.join(webSrcDir, 'components/shared/notFound.css')
const baseLayoutPath = path.join(webSrcDir, 'layouts/BaseLayout.astro')
const astroConfigPath = path.join(webRootDir, 'astro.config.ts')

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
  it('keeps apps/web completely free of Tailwind, Base UI, and Admin UI imports', () => {
    const globalsCss = fs.readFileSync(globalsCssPath, 'utf8')
    const notFoundCss = fs.readFileSync(notFoundCssPath, 'utf8')
    const baseLayout = fs.readFileSync(baseLayoutPath, 'utf8')
    const astroConfig = fs.readFileSync(astroConfigPath, 'utf8')

    // Both Home and /404 stylesheets are pure Afterlight semantic CSS (zero Tailwind v4 or @commission-index/ui).
    for (const css of [globalsCss, notFoundCss]) {
      expect(css).not.toMatch(/@import\s+['"]tailwindcss/)
      expect(css).not.toMatch(/@import\s+['"]@commission-index\/ui/)
      expect(css).not.toMatch(/@source\s+/)
    }
    expect(astroConfig).not.toContain('@tailwindcss/vite')

    // Preserves essential Preflight / utility primitives required by Home templates.
    expect(globalsCss).toContain('[hidden]:where(:not([hidden=\'until-found\']))')
    expect(globalsCss).toContain('.hidden {')
    expect(globalsCss).toContain('.sr-only {')
    expect(globalsCss).toContain('-webkit-tap-highlight-color: transparent;')
    expect(globalsCss).toContain('::-webkit-search-decoration')

    // BaseLayout stays free of Home globals.css and preloads Home fonts only when loadHomeFonts is true.
    expect(baseLayout).not.toContain('@styles/globals.css')
    expect(baseLayout).toContain('--font-zen-kaku-gothic-new')

    // /404 preserves Afterlight typography, selection, scrollbar & desktop spine gutter parity.
    expect(notFoundCss).toContain('--font-sans:')
    expect(notFoundCss).toContain('--text-sm: 0.8125rem;')
    expect(notFoundCss).toContain('--text-base: 0.9375rem;')
    expect(notFoundCss).toContain('scrollbar-color: var(--thumb) transparent;')
    expect(notFoundCss).toContain('::selection')
    expect(notFoundCss).toContain('padding-bottom: calc(4rem + var(--safe-b));')
    expect(notFoundCss).toContain('padding-inline-start: 3.75rem;')
    expect(notFoundCss).toContain('max-inline-size: calc(48rem + 2 * var(--gutter));')

    // Guard against re-introducing @commission-index/ui, @base-ui/react, or @tabler/icons-react in apps/web.
    const forbiddenImports: string[] = []
    for (const filePath of collectSourceFiles(webSrcDir)) {
      const content = fs.readFileSync(filePath, 'utf8')
      for (const match of content.matchAll(/(?:from|import)\s+['"](@commission-index\/ui[^'"]*|@base-ui\/[^'"]*|@tabler\/icons-react)['"]/g)) {
        forbiddenImports.push(`${path.relative(webSrcDir, filePath)} -> ${match[1]}`)
      }
    }
    expect(forbiddenImports).toEqual([])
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
