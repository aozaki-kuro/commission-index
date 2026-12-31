import type { GeneratedFactSourceContent } from '@commission-index/domain'
import type { isValidHomeDisplayCatalog as IsValidHomeDisplayCatalog } from '../src/lib/home/listingDisplayModel'
import fs from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { JSDOM } from 'jsdom'
import { validateGeneratedFactSourceSnapshot } from '../data/generatedFactSource'
import { DEFAULT_WEB_LOCALE, WEB_LOCALES } from '../src/config/locales'
import {
  decodeDeferredImageSrc,
  decodeDeferredImageSrcSet,
} from '../src/features/home/commission/commissionImageKey'

const FORBIDDEN_MODULEPRELOAD_RE
  = /(?:^|\/)(?:vendor-react|vendor-ui|vendor-search|homelocale|mountcommissionlisthydration|searchspotlightisland)(?:[.\-_]|$)/i

const normWs = (v: string | null | undefined) => (v ?? '').replace(/\s+/g, ' ').trim()
const exists = (p: string) => fs.access(p).then(() => true, () => false)
const readJson = async (p: string) => JSON.parse(await fs.readFile(p, 'utf8')) as unknown
const hasRel = (el: Element, token: string) => (el.getAttribute('rel') ?? '').toLowerCase().split(/\s+/).includes(token)
const parseSrcSet = (v: string | null | undefined) => (v ?? '').split(',').map(p => p.trim().split(/\s+/, 1)[0] ?? '').filter(Boolean)

function resolveDistAsset(distDir: string, urlPath: string): string | null {
  const clean = urlPath.split(/[?#]/, 1)[0] ?? ''
  if (!clean.startsWith('/'))
    return null
  try {
    const norm = path.posix.normalize(decodeURIComponent(clean))
    const root = path.resolve(distDir)
    const file = path.resolve(root, norm.slice(1))
    if (norm.startsWith('/') && !norm.includes('..') && (file === root || file.startsWith(`${root}${path.sep}`)))
      return file
  }
  catch {}
  return null
}

async function loadCatalogValidator(webRoot: string): Promise<typeof IsValidHomeDisplayCatalog> {
  try {
    return (await import('../src/lib/home/listingDisplayModel')).isValidHomeDisplayCatalog
  }
  catch {
    const { tsImport } = await import('tsx/esm/api')
    const mod = await tsImport('../src/lib/home/listingDisplayModel', {
      parentURL: import.meta.url,
      tsconfig: path.join(webRoot, 'tsconfig.json'),
    }) as { isValidHomeDisplayCatalog: typeof IsValidHomeDisplayCatalog }
    return mod.isValidHomeDisplayCatalog
  }
}

function checkSetEqual(actual: ReadonlySet<string>, expected: ReadonlySet<string>, onFail: (msg: string) => void, label: string) {
  const missing = [...expected].filter(id => !actual.has(id)).length
  const extra = [...actual].filter(id => !expected.has(id)).length
  if (missing || extra)
    onFail(`${label}: got ${actual.size}, expected ${expected.size} (missing=${missing}, extra=${extra})`)
}

async function main() {
  const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const argv = process.argv.slice(2)
  let distDir = path.join(webRoot, 'dist')
  let factSourceDir = path.resolve(webRoot, process.env.FACT_SOURCE_DIR?.trim() || 'generated')
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--dist' && argv[i + 1])
      distDir = path.resolve(argv[++i]!)
    else if (argv[i] === '--fact-source' && argv[i + 1])
      factSourceDir = path.resolve(argv[++i]!)
  }

  const failures: string[] = []
  const fail = (code: string, loc: string, msg: string) => failures.push(`[${code}] (${loc}) ${msg}`)
  if (!(await exists(distDir))) {
    process.stderr.write(`[DIST_MISSING] (${distDir}) Build output directory does not exist.\n`)
    process.exit(1)
  }

  let factBase = path.join(factSourceDir, 'fact-source')
  if (await exists(path.join(factSourceDir, 'content.json')))
    factBase = factSourceDir
  const factContent = await readJson(path.join(factBase, 'content.json'))
  validateGeneratedFactSourceSnapshot(factContent, await readJson(path.join(factBase, 'source-images-manifest.json')))
  const characters = (factContent as GeneratedFactSourceContent).characters
  const visible = characters.flatMap(c => c.commissions).filter(c => c.Hidden !== true)
  const activeVisible = characters
    .filter(c => c.status === 'active')
    .flatMap(c => c.commissions)
    .filter(c => c.Hidden !== true)
  const expectedPublicIds = new Set(visible.map(c => c.publicId))
  const expectedActivePublicIds = new Set(activeVisible.map(c => c.publicId))
  const expectedDatedIds = new Set(visible.filter(c => Boolean(c.commissionDate)).map(c => c.publicId))
  const routes = WEB_LOCALES.flatMap((locale) => {
    const dir = locale === DEFAULT_WEB_LOCALE
      ? ''
      : `${locale}/`
    return [
      { route: `/${dir}`, file: `${dir}index.html`, viewMode: 'character' as const },
      { route: `/${dir}timeline/`, file: `${dir}timeline/index.html`, viewMode: 'timeline' as const },
    ]
  })

  const referencedImages = new Set<string>()
  const collectImage = (u: string | null | undefined) => {
    const t = u?.trim()
    if (t?.startsWith('/'))
      referencedImages.add(t)
  }
  const versionAttrs = {
    search: new Set<string>(),
    catalog: new Set<string>(),
    schema: new Set<string>(),
  }
  let missingVersionAttr = false

  for (const { route, file, viewMode } of routes) {
    const htmlPath = path.join(distDir, file)
    if (!(await exists(htmlPath))) {
      fail('MISSING_ROUTE', route, `Missing ${file}`)
      continue
    }

    const dom = new JSDOM(await fs.readFile(htmlPath, 'utf8'))
    const { document } = dom.window

    const panels = document.querySelectorAll('[data-commission-view-panel]')
    if (panels.length !== 1 || panels[0]!.getAttribute('data-commission-view-panel') !== viewMode || panels[0]!.getAttribute('data-commission-view-active') === 'false')
      fail('PANEL', route, `Expected 1 active "${viewMode}" panel, found ${panels.length}`)

    const seenIds = new Set<string>()
    const dupIds = new Set<string>()
    for (const el of document.querySelectorAll('[id]')) {
      const id = el.getAttribute('id') ?? ''
      if (!id)
        fail('EMPTY_ID', route, `<${el.tagName.toLowerCase()}> has empty id`)
      else if (seenIds.has(id))
        dupIds.add(id)
      else
        seenIds.add(id)
    }
    if (dupIds.size > 0)
      fail('DUPLICATE_ID', route, `Duplicate DOM id(s): ${[...dupIds].slice(0, 10).join(', ')}`)

    const routeIds = new Set<string>()
    for (const entry of document.querySelectorAll('[data-commission-entry="true"]')) {
      const pid = entry.getAttribute('data-commission-public-id')?.trim()
      if (!pid)
        fail('MISSING_PUBLIC_ID', route, 'Commission entry missing data-commission-public-id')
      else if (routeIds.has(pid))
        fail('DUPLICATE_PUBLIC_ID', route, `Duplicate data-commission-public-id "${pid}"`)
      else
        routeIds.add(pid)
    }
    const targetIds = viewMode === 'timeline'
      ? expectedDatedIds
      : expectedActivePublicIds
    checkSetEqual(routeIds, targetIds, m => fail('COMMISSION_SET', route, m), 'Rendered commissions')

    for (const img of document.querySelectorAll('img')) {
      collectImage(img.getAttribute('src'))
      parseSrcSet(img.getAttribute('srcset')).forEach(collectImage)
      const deferredSrcKey = img.getAttribute('data-img-k')?.trim()
      if (deferredSrcKey) {
        if (/\/|\.webp\b|https?:/i.test(deferredSrcKey))
          fail('DEFERRED_IMG_KEY_LEAK', route, `Deferred image key looks like a raw URL/extension: ${deferredSrcKey}`)
        collectImage(decodeDeferredImageSrc(deferredSrcKey))
      }
      const deferredSrcSetKey = img.getAttribute('data-img-s')?.trim()
      if (deferredSrcSetKey) {
        if (/\/|\.webp\b|https?:/i.test(deferredSrcSetKey))
          fail('DEFERRED_IMG_SRCSET_LEAK', route, `Deferred image srcset key looks like a raw URL/extension: ${deferredSrcSetKey}`)
        parseSrcSet(decodeDeferredImageSrcSet(deferredSrcSetKey)).forEach(collectImage)
      }
    }
    for (const src of document.querySelectorAll('source'))
      parseSrcSet(src.getAttribute('srcset')).forEach(collectImage)

    const commissionImgs = Array.from(document.querySelectorAll('[data-commission-image] img'))
    const priorityImgs = Array.from(document.querySelectorAll('img')).filter(i => i.getAttribute('fetchpriority')?.toLowerCase() === 'high')
    const imgPreloads = Array.from(document.querySelectorAll('link')).filter(l => hasRel(l, 'preload') && l.getAttribute('as')?.toLowerCase() === 'image')

    // Default-locked SSR invariant: unconfirmed static HTML must never emit raw `<img src>` /
    // `<img srcset>` on commission plates or unconditional `<link rel="preload" as="image">` tags.
    for (const img of commissionImgs) {
      if (img.hasAttribute('src') || img.hasAttribute('srcset')) {
        fail('DEFAULT_LOCKED_IMG_LEAK', route, 'Commission <img> in static SSR HTML must omit raw src/srcset until confirmed')
        break
      }
      if (!img.getAttribute('data-img-k')?.trim()) {
        fail('DEFERRED_IMG_KEY_MISSING', route, 'Commission <img> in static SSR HTML missing data-img-k')
        break
      }
    }
    if (imgPreloads.length > 0) {
      fail('UNCONDITIONAL_IMG_PRELOAD', route, `Expected 0 static <link rel="preload" as="image"> in default-locked SSR HTML, found ${imgPreloads.length}`)
    }

    if (commissionImgs.length > 0) {
      if (priorityImgs.length !== 1) {
        fail('LCP_PRIORITY_COUNT', route, `Expected 1 priority img, found ${priorityImgs.length}`)
      }
      else {
        const img = priorityImgs[0]!
        if (img.getAttribute('loading')?.toLowerCase() === 'lazy')
          fail('LCP_IMG_LAZY', route, 'Priority image must not be loading="lazy"')
        const headScripts = Array.from(document.head.querySelectorAll('script')).map(s => s.textContent ?? '').join('\n')
        const imgKey = img.getAttribute('data-img-k')?.trim() ?? ''
        const imgSrcSetKey = img.getAttribute('data-img-s')?.trim() ?? ''
        const imgSizes = normWs(img.getAttribute('sizes'))
        if (!imgKey || !headScripts.includes(imgKey) || (imgSrcSetKey && !headScripts.includes(imgSrcSetKey)) || (imgSizes && !headScripts.includes(imgSizes)))
          fail('LCP_PRELOAD_SCRIPT_MISMATCH', route, 'head-start dynamic preload script keys/sizes do not match priority <img>')
      }
    }
    else if (priorityImgs.length > 0) {
      fail('LCP_PRELOAD_UNEXPECTED', route, 'Found priority img with 0 commission images')
    }

    for (const link of document.querySelectorAll('link')) {
      if (!hasRel(link, 'modulepreload'))
        continue
      const href = link.getAttribute('href')?.trim() ?? ''
      if (href && FORBIDDEN_MODULEPRELOAD_RE.test(href))
        fail('FORBIDDEN_MODULEPRELOAD', route, `Forbidden module in <link rel="modulepreload">: ${href}`)
      if (href.startsWith('/')) {
        const asset = resolveDistAsset(distDir, href)
        if (!asset || !(await exists(asset)))
          fail('MISSING_MODULEPRELOAD', route, `Modulepreload asset missing: ${href}`)
      }
    }

    for (const [key, attr] of [
      ['search', 'data-search-index-version'],
      ['catalog', 'data-catalog-version'],
      ['schema', 'data-catalog-schema-version'],
    ] as const) {
      const value = document.querySelector(`[${attr}]`)?.getAttribute(attr)?.trim()
      if (value)
        versionAttrs[key].add(value)
      else
        missingVersionAttr = true
    }
    dom.window.close()
  }

  if (missingVersionAttr || versionAttrs.search.size !== 1 || versionAttrs.catalog.size !== 1 || versionAttrs.schema.size !== 1)
    fail('VERSION_ATTRS', 'html', 'Missing or inconsistent search/catalog version attributes across routes')
  const only = (s: Set<string>) => (s.size === 1
    ? [...s][0]
    : undefined)
  const [searchVersion, catalogVersion, catalogSchema] = [
    only(versionAttrs.search),
    only(versionAttrs.catalog),
    only(versionAttrs.schema),
  ]

  if (searchVersion) {
    const ptrPath = path.join(distDir, 'search/home-search-version-v2.json')
    if (!(await exists(ptrPath)) || (await readJson(ptrPath) as { v?: unknown }).v !== searchVersion)
      fail('SEARCH_POINTER', 'search/home-search-version-v2.json', `Missing or mismatched v2 version pointer for "${searchVersion}"`)
    const searchRel = `search/home-search-entries-v2.${searchVersion}.json`
    const searchPath = path.join(distDir, searchRel)
    if (!(await exists(searchPath))) {
      fail('SEARCH_MISSING', searchRel, `Missing /${searchRel}`)
    }
    else {
      const parsed = await readJson(searchPath) as { entries?: unknown, characters?: unknown }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !Array.isArray(parsed.entries) || !Array.isArray(parsed.characters))
        fail('SEARCH_SHAPE', searchRel, 'Search index v2 must be a `{ entries, characters }` JSON object')
      else
        checkSetEqual(new Set(parsed.entries.filter(e => e && typeof e === 'object' && typeof (e as { publicId?: unknown }).publicId === 'string').map(e => (e as { publicId: string }).publicId)), expectedPublicIds, m => fail('SEARCH_SET', searchRel, m), 'Search index v2')
    }

    // Legacy v1 array endpoint must remain valid for stale `origin/master` tabs recovering across deploys.
    const legacyPtrPath = path.join(distDir, 'search/home-search-version.json')
    if (!(await exists(legacyPtrPath))) {
      fail('SEARCH_LEGACY_POINTER', 'search/home-search-version.json', 'Missing legacy v1 search version pointer')
    }
    else {
      const legacyVersion = (await readJson(legacyPtrPath) as { v?: unknown }).v
      if (typeof legacyVersion !== 'string' || !legacyVersion) {
        fail('SEARCH_LEGACY_POINTER', 'search/home-search-version.json', 'Invalid legacy v1 search version pointer')
      }
      else {
        const legacyRel = `search/home-search-entries.${legacyVersion}.json`
        const legacyPath = path.join(distDir, legacyRel)
        if (!(await exists(legacyPath))) {
          fail('SEARCH_LEGACY_MISSING', legacyRel, `Missing /${legacyRel}`)
        }
        else {
          const legacyParsed = await readJson(legacyPath)
          if (!Array.isArray(legacyParsed))
            fail('SEARCH_LEGACY_SHAPE', legacyRel, 'Legacy v1 search index must be a JSON array')
          else
            checkSetEqual(new Set(legacyParsed.filter(e => e && typeof e === 'object' && typeof (e as { publicId?: unknown }).publicId === 'string').map(e => (e as { publicId: string }).publicId)), expectedPublicIds, m => fail('SEARCH_LEGACY_SET', legacyRel, m), 'Legacy search index')
        }
      }
    }
  }

  if (catalogVersion) {
    const catalogRel = `catalog/home-display-catalog.${catalogVersion}.json`
    const catalogPath = path.join(distDir, catalogRel)
    if (!(await exists(catalogPath))) {
      fail('CATALOG_MISSING', catalogRel, `Missing /${catalogRel}`)
    }
    else {
      const isValidHomeDisplayCatalog = await loadCatalogValidator(webRoot)
      const parsed = await readJson(catalogPath)
      if (!isValidHomeDisplayCatalog(parsed, catalogVersion)) {
        fail('CATALOG_INVALID', catalogRel, `/${catalogRel} failed isValidHomeDisplayCatalog`)
      }
      else {
        if (catalogSchema && String(parsed.schemaVersion) !== catalogSchema)
          fail('CATALOG_SCHEMA_MISMATCH', catalogRel, `schemaVersion ${parsed.schemaVersion} !== HTML ${catalogSchema}`)
        checkSetEqual(new Set(parsed.commissions.map(c => c.publicId)), expectedPublicIds, m => fail('CATALOG_SET', catalogRel, m), 'Display catalog')
        for (const item of parsed.commissions) {
          if (item.image) {
            collectImage(item.image.src)
            parseSrcSet(item.image.srcSet).forEach(collectImage)
          }
        }
      }
    }
  }

  for (const imageUrl of referencedImages) {
    const asset = resolveDistAsset(distDir, imageUrl)
    if (!asset || !(await exists(asset)) || (await fs.stat(asset)).size <= 0)
      fail('MISSING_IMAGE', imageUrl, `Referenced image missing or empty in dist: ${imageUrl}`)
  }

  if (failures.length > 0) {
    process.stderr.write(`Dist invariant verification FAILED (${failures.length} issue(s)):\n${failures.map(f => `  ${f}`).join('\n')}\n`)
    process.exit(1)
  }
  process.stdout.write(`Dist invariant verification PASS (${routes.length} routes, ${expectedPublicIds.size} visible / ${expectedDatedIds.size} dated, ${referencedImages.size} images, search=${searchVersion}, catalog=${catalogVersion})\n`)
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error
    ? error.stack ?? error.message
    : String(error)}\n`)
  process.exit(1)
})
