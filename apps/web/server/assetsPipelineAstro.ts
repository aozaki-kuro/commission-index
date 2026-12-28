import type { AstroIntegration, ViteUserConfig } from 'astro'
import fs from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import {
  collectHiddenCommissionIds,
  getGeneratedFactSourceContent,
  getGeneratedSourceImageManifest,
} from '../data/generatedFactSource'
import { collectStaticModuleImports, injectModulePreloadsIntoHtml } from './modulePreload'
import { LAZY_UI_SCOPE_SELECTOR, NOT_FOUND_SCOPE_SELECTOR, scopeUtilitiesLayerCss } from './scopeLazyCss'

const GENERATED_SOURCE_IMAGE_PATH_PATTERN = /(?:^|\/)(generated\/source-images\/.+\.(?:jpe?g|png))$/
const GENERATED_FACT_SOURCE_PATH_PATTERN = /(?:^|\/)generated\/fact-source\/.+\.json$/

function normalizeImageSuffix(filePath: string) {
  return filePath.split(path.sep).join('/').normalize('NFC').toLowerCase()
}

function isSourceImagePath(filePath: string) {
  const normalized = normalizeImageSuffix(filePath)
  return (
    GENERATED_SOURCE_IMAGE_PATH_PATTERN.test(normalized)
    || GENERATED_FACT_SOURCE_PATH_PATTERN.test(normalized)
  )
}

// `vite` is not a direct dependency of this workspace; derive the plugin type from Astro's config type.
type VitePlugin = Extract<NonNullable<ViteUserConfig['plugins']>[number], { name: string }>

const HIDDEN_SOURCE_IMAGE_STUB_ID = '\0hidden-source-image'

/**
 * Astro's `astro:assets:esm` load hook emits every image that enters the module graph, and only images that
 * later pass through `getImage` get their original deleted. The registry's eager glob imports every generated
 * file, so originals of hidden commissions (never rendered, never `getImage`d) would ship. Resolving imports
 * outside the visible-manifest allowlist to an empty stub keeps them out of the graph at the source.
 */
function hiddenSourceImagePlugin(): { plugin: VitePlugin, invalidate: () => void } {
  let cachedVisibleSuffixes: Set<string> | null = null

  function getVisibleSuffixes() {
    if (!cachedVisibleSuffixes) {
      const hiddenIds = collectHiddenCommissionIds(getGeneratedFactSourceContent())
      const visibleFiles = getGeneratedSourceImageManifest().files.filter(file => !hiddenIds.has(file.commissionId))
      cachedVisibleSuffixes = new Set(visibleFiles.map(file => normalizeImageSuffix(`generated/${file.relativePath}`)))
    }
    return cachedVisibleSuffixes
  }

  return {
    invalidate() {
      cachedVisibleSuffixes = null
    },
    plugin: {
      name: 'hidden-source-image-stub',
      enforce: 'pre',
      resolveId(source) {
        const normalized = normalizeImageSuffix(source)
        const match = normalized.match(GENERATED_SOURCE_IMAGE_PATH_PATTERN)
        if (!match) {
          return null
        }
        return getVisibleSuffixes().has(match[1])
          ? null
          : HIDDEN_SOURCE_IMAGE_STUB_ID
      },
      load(id) {
        return id === HIDDEN_SOURCE_IMAGE_STUB_ID
          ? 'export default undefined'
          : null
      },
    },
  }
}

async function collectFilesByExtension(rootDir: string, extension: string): Promise<string[]> {
  const matchedFiles: string[] = []
  const queue = [rootDir]

  for (let i = 0; i < queue.length; i++) {
    const currentDir = queue[i]
    if (!currentDir) {
      continue
    }
    const entries = await fs.readdir(currentDir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name)
      if (entry.isDirectory()) {
        queue.push(fullPath)
      }
      else if (entry.isFile() && entry.name.endsWith(extension)) {
        matchedFiles.push(fullPath)
      }
    }
  }

  return matchedFiles
}

function scopeLazyCssPlugin(): VitePlugin {
  return {
    name: 'scope-lazy-css-utilities',
    transform(code, id) {
      const normalized = id.replaceAll('\\', '/').split('?', 1)[0] ?? ''
      let scopeSelector: string | null = null
      if (normalized.endsWith('/apps/web/src/styles/lazyUi.css')) {
        scopeSelector = LAZY_UI_SCOPE_SELECTOR
      }
      else if (normalized.endsWith('/apps/web/src/components/shared/notFound.css')) {
        scopeSelector = NOT_FOUND_SCOPE_SELECTOR
      }
      if (!scopeSelector || !code.includes('@layer utilities'))
        return null

      const scoped = scopeUtilitiesLayerCss(code, scopeSelector)
      if (scoped === code)
        return null
      return { code: scoped, map: null }
    },
  }
}

export function assetsPipelineIntegration(): AstroIntegration {
  const hiddenImages = hiddenSourceImagePlugin()
  const scopeLazyCss = scopeLazyCssPlugin()

  return {
    name: 'assets-pipeline',
    hooks: {
      'astro:config:setup': ({ addClientDirective, updateConfig }) => {
        addClientDirective({
          name: 'home',
          entrypoint: fileURLToPath(new URL('../src/lib/astro/homeClientDirective.ts', import.meta.url)),
        })
        updateConfig({
          vite: {
            plugins: [
              hiddenImages.plugin,
              scopeLazyCss,
            ],
          },
        })
      },
      'astro:server:setup': async ({ server, logger }) => {
        const triggerReload = (filePath: string) => {
          if (!isSourceImagePath(filePath))
            return

          const relativePath = path.relative(process.cwd(), filePath)
          logger.info(`[assets/dev-watch] generated fact source changed: ${relativePath}`)
          logger.info('[assets/dev-watch] trigger full reload')
          hiddenImages.invalidate()
          // Drop cached resolveId results so a Hidden flip re-runs the stub decision on the next load.
          server.moduleGraph.invalidateAll()
          server.ws.send({ type: 'full-reload' })
        }

        server.watcher.on('add', triggerReload)
        server.watcher.on('change', triggerReload)
        server.watcher.on('unlink', triggerReload)
      },
      'astro:build:done': async ({ dir }) => {
        const outDir = fileURLToPath(dir)
        const htmlFiles = await collectFilesByExtension(outDir, '.html')
        if (htmlFiles.length === 0) {
          return
        }

        const jsFiles = await collectFilesByExtension(path.join(outDir, '_astro'), '.js')
        const importsByAsset = new Map<string, string[]>()
        await Promise.all(
          jsFiles.map(async (filePath) => {
            const assetUrlPath = `/${path.relative(outDir, filePath).split(path.sep).join('/')}`
            const code = await fs.readFile(filePath, 'utf8')
            importsByAsset.set(assetUrlPath, collectStaticModuleImports(code))
          }),
        )

        await Promise.all(
          htmlFiles.map(async (htmlPath) => {
            const html = await fs.readFile(htmlPath, 'utf8')
            const updated = injectModulePreloadsIntoHtml(html, assetUrlPath => importsByAsset.get(assetUrlPath) ?? [])
            if (updated !== html) {
              await fs.writeFile(htmlPath, updated, 'utf8')
            }
          }),
        )
      },
    },
  }
}
