import type {
  Commission,
  GeneratedFactSourceContent,
  GeneratedSourceImageManifest,
} from '@commission-index/domain'
import type { HOME_DISPLAY_CATALOG_SCHEMA_VERSION } from '../src/lib/home/listingDisplayModel'
import { Buffer } from 'node:buffer'
import fs from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { brotliCompressSync, gzipSync, constants as zlibConstants } from 'node:zlib'
import { JSDOM } from 'jsdom'
import { validateGeneratedFactSourceSnapshot } from '../data/generatedFactSource'
import { collectStaticModuleImports } from '../server/modulePreload'
import { DEFAULT_WEB_LOCALE, WEB_LOCALES } from '../src/config/locales'
import { contentHash } from '../src/lib/utils/contentHash'

// Type-locked to `@lib/home/listingDisplayModel` without runtime-importing `@features/*` aliases so
// `node --import tsx apps/web/scripts/verifyDistInvariants.ts` runs cleanly from repo root or apps/web.
const SUPPORTED_CATALOG_SCHEMA_VERSION: typeof HOME_DISPLAY_CATALOG_SCHEMA_VERSION = 1

export type HomeRouteViewMode = 'character' | 'timeline'

export interface ExpectedHomeRoute {
  route: string
  relativeHtmlPath: string
  locale: string
  viewMode: HomeRouteViewMode
}

export interface CloudflareHeaderRule {
  pattern: string
  headers: Record<string, string>
}

export interface ForbiddenLeakPattern {
  label: string
  pattern: RegExp
}

export interface VerifyDistInvariantsOptions {
  /** Path to built `apps/web/dist` directory. */
  distDir: string
  /** Optional path to fact-source directory (`fact-source/` or its parent dir containing `fact-source/`). */
  factSourceDir?: string
  /** Optional path to `_headers` file (defaults to `<distDir>/_headers`). */
  headersPath?: string
  /**
   * Display catalog enforcement mode:
   * - `'required'` (default): requires `data-catalog-version` and `/catalog/home-display-catalog.<v>.json`.
   * - `'auto'`: checks catalog consistency when HTML declares `data-catalog-version` or `dist/catalog/` exists.
   * - `'skip'`: skips display catalog checks.
   */
  catalogMode?: 'required' | 'auto' | 'skip'
  /** Additional or custom forbidden leak patterns for public text outputs. */
  forbiddenLeakPatterns?: readonly ForbiddenLeakPattern[]
  /** Maximum allowed UTF-8 byte length for a single `<astro-island props="...">` attribute. */
  maxIslandPropsBytes?: number
  /** Expected locales (defaults to `WEB_LOCALES`). */
  locales?: readonly string[]
}

export interface DistInvariantFailure {
  code: string
  route?: string
  file?: string
  message: string
}

export interface RouteMetrics {
  route: string
  viewMode: HomeRouteViewMode
  locale: string
  htmlBytes: number
  gzipBytes: number
  brotliBytes: number
  panelCount: number
  commissionEntryCount: number
  uniqueIdCount: number
  duplicateIds: string[]
  priorityImageCount: number
  imagePreloadCount: number
  modulePreloadCount: number
  maxIslandPropsBytes: number
}

export interface DistInvariantReport {
  ok: boolean
  distDir: string
  failures: DistInvariantFailure[]
  routes: RouteMetrics[]
  summary: {
    publicCommissionCount: number | null
    datedPublicCommissionCount: number | null
    hiddenCommissionCount: number | null
    referencedWebpCount: number
    rawImageLeakCount: number
    searchIndexVersion: string | null
    catalogVersion: string | null
  }
}

const DEFAULT_MAX_ISLAND_PROPS_BYTES = 32_768
const RAW_IMAGE_EXTENSION_PATTERN = /\.(?:jpe?g|png)$/i
const WEBP_EXTENSION_PATTERN = /\.webp$/i
const ISLAND_WEBP_SRCSET_PATTERN = /\/_astro\/[^\s"'<>]+\.webp\s+\d+w/i

const DEFAULT_FORBIDDEN_LEAK_PATTERNS: readonly ForbiddenLeakPattern[] = [
  {
    label: 'local-filesystem-path',
    pattern: /(?:\/Users\/|\/home\/|\/var\/folders\/|file:\/\/\/|[A-Z]:\\\\Users\\\\)/,
  },
  {
    label: 'fact-source-internal-path',
    pattern: /(?:source-images-manifest\.json|generated\/fact-source|generated\/source-images)/,
  },
  {
    label: 'github-repo-url',
    pattern: /https?:\/\/(?:www\.)?github\.com\/[^\s"'<>]+/i,
  },
]

const FORBIDDEN_CRITICAL_MODULE_PATTERNS: readonly { label: string, pattern: RegExp }[] = [
  { label: 'vendor-react', pattern: /(?:^|\/)vendor-react[.\-_]/i },
  { label: 'vendor-ui', pattern: /(?:^|\/)vendor-ui[.\-_]/i },
  { label: 'vendor-search', pattern: /(?:^|\/)vendor-search[.\-_]/i },
  { label: 'fuse', pattern: /(?:^|\/)fuse(?:[.\-_]|$)/i },
  { label: 'homeLocale', pattern: /(?:^|\/)homelocale[.\-_]/i },
  {
    label: 'list-hydration',
    pattern: /(?:^|\/)(?:mountcommissionlisthydration|commissionlistview|commissioncard|listinghydration)[.\-_]/i,
  },
]

const FORBIDDEN_PUBLIC_JSON_KEYS = new Set([
  'fileName',
  'commissionFileName',
  'commissionId',
  'objectKey',
  'relativePath',
  'sha256',
  'Hidden',
  'databaseBinding',
  'imagesBucket',
  'candidateObjectKeys',
])

export function buildExpectedHomeRoutes(locales: readonly string[] = WEB_LOCALES): ExpectedHomeRoute[] {
  const routes: ExpectedHomeRoute[] = []

  for (const locale of locales) {
    const prefix = locale === DEFAULT_WEB_LOCALE
      ? ''
      : `/${locale}`
    routes.push(
      {
        route: `${prefix}/`,
        relativeHtmlPath: locale === DEFAULT_WEB_LOCALE
          ? 'index.html'
          : `${locale}/index.html`,
        locale,
        viewMode: 'character',
      },
      {
        route: `${prefix}/timeline/`,
        relativeHtmlPath: locale === DEFAULT_WEB_LOCALE
          ? 'timeline/index.html'
          : `${locale}/timeline/index.html`,
        locale,
        viewMode: 'timeline',
      },
    )
  }

  return routes
}

/** Parse standard HTML `srcset` attribute into candidate URLs. */
export function parseSrcSetUrls(srcSet: string | null | undefined): string[] {
  if (!srcSet)
    return []

  const urls: string[] = []
  for (const candidate of srcSet.split(',')) {
    const trimmed = candidate.trim()
    if (!trimmed)
      continue
    const url = trimmed.split(/\s+/, 1)[0]
    if (url)
      urls.push(url)
  }
  return urls
}

function normalizeWhitespace(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim()
}

/** Parse Cloudflare Pages `_headers` syntax into ordered pattern rules. */
export function parseCloudflareHeaders(raw: string): CloudflareHeaderRule[] {
  const rules: CloudflareHeaderRule[] = []
  let currentRule: CloudflareHeaderRule | null = null

  for (const rawLine of raw.split(/\r?\n/)) {
    const trimmed = rawLine.trim()
    if (!trimmed || trimmed.startsWith('#'))
      continue

    if (!/^\s/.test(rawLine)) {
      currentRule = {
        pattern: trimmed,
        headers: {},
      }
      rules.push(currentRule)
      continue
    }

    if (!currentRule)
      continue

    const separatorIndex = trimmed.indexOf(':')
    if (separatorIndex <= 0)
      continue

    const name = trimmed.slice(0, separatorIndex).trim()
    const value = trimmed.slice(separatorIndex + 1).trim()
    if (!name)
      continue

    currentRule.headers[name.toLowerCase()] = value
  }

  return rules
}

function compileCloudflarePattern(pattern: string): RegExp {
  const escaped = pattern
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/:[\w-]+/g, '[^/]+')
  return new RegExp(`^${escaped}$`)
}

/** Compute effective lowercase response headers for a given URL pathname under Cloudflare Pages `_headers` rules. */
export function matchHeadersForPath(
  rules: readonly CloudflareHeaderRule[],
  pathname: string,
): Record<string, string> {
  const effective: Record<string, string> = {}
  for (const rule of rules) {
    if (compileCloudflarePattern(rule.pattern).test(pathname)) {
      Object.assign(effective, rule.headers)
    }
  }
  return effective
}

async function pathExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath)
    return true
  }
  catch {
    return false
  }
}

async function collectAllFiles(rootDir: string): Promise<string[]> {
  if (!(await pathExists(rootDir)))
    return []

  const files: string[] = []
  const queue = [rootDir]
  for (let i = 0; i < queue.length; i++) {
    const current = queue[i]
    if (!current)
      continue
    const entries = await fs.readdir(current, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name)
      if (entry.isDirectory()) {
        queue.push(fullPath)
      }
      else if (entry.isFile()) {
        files.push(fullPath)
      }
    }
  }
  return files
}

async function loadFactSourceSnapshot(
  factSourceDir: string,
): Promise<{ content: GeneratedFactSourceContent, manifest: GeneratedSourceImageManifest }> {
  const directContentPath = path.join(factSourceDir, 'content.json')
  const nestedContentPath = path.join(factSourceDir, 'fact-source', 'content.json')
  const baseDir = (await pathExists(directContentPath))
    ? factSourceDir
    : (await pathExists(nestedContentPath))
        ? path.join(factSourceDir, 'fact-source')
        : factSourceDir

  const contentRaw = await fs.readFile(path.join(baseDir, 'content.json'), 'utf8')
  const manifestRaw = await fs.readFile(path.join(baseDir, 'source-images-manifest.json'), 'utf8')
  const content = JSON.parse(contentRaw) as unknown
  const manifest = JSON.parse(manifestRaw) as unknown
  validateGeneratedFactSourceSnapshot(content, manifest)
  return {
    content,
    manifest: manifest as GeneratedSourceImageManifest,
  }
}

function extractEntryPublicId(element: Element): string | null {
  const explicit = element.getAttribute('data-commission-public-id')?.trim()
  if (explicit)
    return explicit

  const searchKey = element.getAttribute('data-commission-search-key')?.trim()
  if (searchKey) {
    const separatorIndex = searchKey.lastIndexOf('::')
    if (separatorIndex !== -1) {
      const publicId = searchKey.slice(separatorIndex + 2).trim()
      if (publicId)
        return publicId
    }
  }

  return null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function collectCatalogCommissionsAndLeaks(
  value: unknown,
  currentPath = '$',
  state = {
    publicIds: new Set<string>(),
    webpUrls: new Set<string>(),
    forbiddenKeyPaths: [] as string[],
    integerIdPaths: [] as string[],
  },
) {
  if (typeof value === 'string') {
    if (value.startsWith('/_astro/') && WEBP_EXTENSION_PATTERN.test(value)) {
      state.webpUrls.add(value)
    }
    else if (value.includes('/_astro/') && value.includes('.webp')) {
      for (const candidate of parseSrcSetUrls(value)) {
        if (candidate.startsWith('/') && WEBP_EXTENSION_PATTERN.test(candidate)) {
          state.webpUrls.add(candidate)
        }
      }
    }
    return state
  }

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      collectCatalogCommissionsAndLeaks(value[i], `${currentPath}[${i}]`, state)
    }
    return state
  }

  if (!isRecord(value))
    return state

  const hasPublicId = typeof value.publicId === 'string' && value.publicId.trim().length > 0
  if (hasPublicId) {
    state.publicIds.add((value.publicId as string).trim())
  }

  for (const [key, child] of Object.entries(value)) {
    const childPath = `${currentPath}.${key}`
    if (FORBIDDEN_PUBLIC_JSON_KEYS.has(key)) {
      state.forbiddenKeyPaths.push(childPath)
    }
    if (key === 'id' && typeof child === 'number') {
      state.integerIdPaths.push(childPath)
    }
    collectCatalogCommissionsAndLeaks(child, childPath, state)
  }

  return state
}

function comparePublicIdSets(
  actual: ReadonlySet<string>,
  expected: ReadonlySet<string>,
): { missing: string[], extra: string[] } {
  const missing: string[] = []
  const extra: string[] = []
  for (const id of expected) {
    if (!actual.has(id))
      missing.push(id)
  }
  for (const id of actual) {
    if (!expected.has(id))
      extra.push(id)
  }
  return { missing, extra }
}

function resolveLocalAssetPath(distDir: string, urlPath: string): string | null {
  const cleanPath = urlPath.split(/[?#]/, 1)[0] ?? ''
  if (!cleanPath.startsWith('/'))
    return null

  let decoded: string
  try {
    decoded = decodeURIComponent(cleanPath)
  }
  catch {
    return null
  }

  const normalized = path.posix.normalize(decoded)
  if (!normalized.startsWith('/') || normalized.includes('..'))
    return null

  const resolvedDist = path.resolve(distDir)
  const resolvedFile = path.resolve(resolvedDist, normalized.slice(1))
  if (resolvedFile !== resolvedDist && !resolvedFile.startsWith(`${resolvedDist}${path.sep}`))
    return null

  return resolvedFile
}

function checkForbiddenChunkName(urlPath: string): string | null {
  for (const rule of FORBIDDEN_CRITICAL_MODULE_PATTERNS) {
    if (rule.pattern.test(urlPath))
      return rule.label
  }
  return null
}

/**
 * Verify all §5.2 hard invariants from `docs/web-listing-architecture-plan.md` against a built `dist/` directory.
 */
export async function verifyDistInvariants(
  options: VerifyDistInvariantsOptions,
): Promise<DistInvariantReport> {
  const distDir = path.resolve(options.distDir)
  const catalogMode = options.catalogMode ?? 'required'
  const maxIslandPropsBytes = options.maxIslandPropsBytes ?? DEFAULT_MAX_ISLAND_PROPS_BYTES
  const leakPatterns = options.forbiddenLeakPatterns ?? DEFAULT_FORBIDDEN_LEAK_PATTERNS
  const expectedRoutes = buildExpectedHomeRoutes(options.locales ?? WEB_LOCALES)

  const failures: DistInvariantFailure[] = []
  const routeMetrics: RouteMetrics[] = []
  const referencedWebpUrls = new Set<string>()
  const publicTextArtifacts = new Map<string, string>()

  if (!(await pathExists(distDir))) {
    failures.push({
      code: 'DIST_DIR_MISSING',
      message: `Build output directory does not exist: ${distDir}`,
    })
    return {
      ok: false,
      distDir,
      failures,
      routes: [],
      summary: {
        publicCommissionCount: null,
        datedPublicCommissionCount: null,
        hiddenCommissionCount: null,
        referencedWebpCount: 0,
        rawImageLeakCount: 0,
        searchIndexVersion: null,
        catalogVersion: null,
      },
    }
  }

  // Optional fact-source snapshot for exact public/dated/hidden parity and leak checks.
  let factSource: { content: GeneratedFactSourceContent, manifest: GeneratedSourceImageManifest } | null = null
  let publicCommissions: Commission[] = []
  let datedPublicCommissions: Commission[] = []
  let hiddenCommissions: Commission[] = []
  let expectedPublicIds: Set<string> | null = null
  let expectedDatedPublicIds: Set<string> | null = null

  if (options.factSourceDir) {
    try {
      factSource = await loadFactSourceSnapshot(options.factSourceDir)
      const allCommissions = factSource.content.characters.flatMap(character => character.commissions)
      hiddenCommissions = allCommissions.filter(commission => commission.Hidden === true)
      publicCommissions = allCommissions.filter(commission => commission.Hidden !== true)
      datedPublicCommissions = publicCommissions.filter(commission => Boolean(commission.commissionDate))
      expectedPublicIds = new Set(publicCommissions.map(commission => commission.publicId))
      expectedDatedPublicIds = new Set(datedPublicCommissions.map(commission => commission.publicId))
    }
    catch (error) {
      failures.push({
        code: 'FACT_SOURCE_INVALID',
        message: `Failed to load fact-source from ${options.factSourceDir}: ${error instanceof Error
          ? error.message
          : String(error)}`,
      })
    }
  }

  // 1. Check raw JPG/PNG leaks in `dist/_astro/` and build static JS import graph for modulepreload closure checks.
  const astroDir = path.join(distDir, '_astro')
  const astroFiles = await collectAllFiles(astroDir)
  let rawImageLeakCount = 0
  const jsStaticImports = new Map<string, string[]>()

  for (const filePath of astroFiles) {
    const relativePath = path.relative(distDir, filePath).split(path.sep).join('/')
    if (RAW_IMAGE_EXTENSION_PATTERN.test(filePath)) {
      rawImageLeakCount += 1
      failures.push({
        code: 'RAW_SOURCE_IMAGE_LEAK',
        file: relativePath,
        message: `Raw source image leaked into dist/_astro/: ${relativePath}`,
      })
    }
    else if (filePath.endsWith('.js')) {
      const code = await fs.readFile(filePath, 'utf8')
      jsStaticImports.set(`/${relativePath}`, collectStaticModuleImports(code))
    }
  }

  // 2. Inspect all 6 static HTML entrypoints.
  const searchVersionsByRoute = new Map<string, string | null>()
  const catalogVersionsByRoute = new Map<string, string | null>()
  const catalogSchemaVersionsByRoute = new Map<string, string | null>()

  for (const expectedRoute of expectedRoutes) {
    const htmlFilePath = path.join(distDir, expectedRoute.relativeHtmlPath)
    if (!(await pathExists(htmlFilePath))) {
      failures.push({
        code: 'MISSING_ROUTE_HTML',
        route: expectedRoute.route,
        file: expectedRoute.relativeHtmlPath,
        message: `Missing static HTML entrypoint for ${expectedRoute.route} (${expectedRoute.relativeHtmlPath})`,
      })
      continue
    }

    const htmlBuffer = await fs.readFile(htmlFilePath)
    const html = htmlBuffer.toString('utf8')
    publicTextArtifacts.set(expectedRoute.relativeHtmlPath, html)

    const gzipBytes = gzipSync(htmlBuffer, { level: 6 }).byteLength
    const brotliBytes = brotliCompressSync(htmlBuffer, {
      params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 5 },
    }).byteLength

    const dom = new JSDOM(html)
    const { document } = dom.window

    // 2a. Single commission panel matching route viewMode.
    const panels = Array.from(document.querySelectorAll('[data-commission-view-panel]'))
    if (panels.length !== 1) {
      failures.push({
        code: 'SINGLE_PANEL_VIOLATION',
        route: expectedRoute.route,
        file: expectedRoute.relativeHtmlPath,
        message: `Expected exactly 1 [data-commission-view-panel] on ${expectedRoute.route}, found ${panels.length}`,
      })
    }
    else {
      const panel = panels[0]!
      const panelMode = panel.getAttribute('data-commission-view-panel')
      if (panelMode !== expectedRoute.viewMode) {
        failures.push({
          code: 'PANEL_VIEW_MODE_MISMATCH',
          route: expectedRoute.route,
          file: expectedRoute.relativeHtmlPath,
          message: `Expected panel view mode "${expectedRoute.viewMode}" on ${expectedRoute.route}, found "${panelMode ?? ''}"`,
        })
      }
      if (panel.getAttribute('data-commission-view-active') === 'false') {
        failures.push({
          code: 'PANEL_NOT_ACTIVE',
          route: expectedRoute.route,
          file: expectedRoute.relativeHtmlPath,
          message: `Commission panel on ${expectedRoute.route} has data-commission-view-active="false"`,
        })
      }
    }

    // 2b. Globally unique DOM ids.
    const idCounts = new Map<string, number>()
    for (const el of document.querySelectorAll('[id]')) {
      const id = el.getAttribute('id') ?? ''
      if (!id) {
        failures.push({
          code: 'EMPTY_DOM_ID',
          route: expectedRoute.route,
          file: expectedRoute.relativeHtmlPath,
          message: `Element <${el.tagName.toLowerCase()}> has an empty id attribute on ${expectedRoute.route}`,
        })
        continue
      }
      idCounts.set(id, (idCounts.get(id) ?? 0) + 1)
    }
    const duplicateIds = [
      ...idCounts.entries(),
    ]
      .filter(([, count]) => count > 1)
      .map(([id]) => id)
      .sort()
    if (duplicateIds.length > 0) {
      failures.push({
        code: 'DUPLICATE_DOM_ID',
        route: expectedRoute.route,
        file: expectedRoute.relativeHtmlPath,
        message: `Found ${duplicateIds.length} duplicate DOM id(s) on ${expectedRoute.route}: ${duplicateIds.slice(0, 10).join(', ')}`,
      })
    }

    // 2c. Canonical & og:url parity.
    const canonicalHref = document.querySelector('link[rel="canonical"]')?.getAttribute('href')?.trim() ?? ''
    const ogUrl = document.querySelector('meta[property="og:url"]')?.getAttribute('content')?.trim() ?? ''
    if (!canonicalHref) {
      failures.push({
        code: 'MISSING_CANONICAL',
        route: expectedRoute.route,
        file: expectedRoute.relativeHtmlPath,
        message: `Missing <link rel="canonical"> on ${expectedRoute.route}`,
      })
    }
    else {
      try {
        const canonicalPathname = new URL(canonicalHref).pathname
        if (canonicalPathname !== expectedRoute.route) {
          failures.push({
            code: 'CANONICAL_PATH_MISMATCH',
            route: expectedRoute.route,
            file: expectedRoute.relativeHtmlPath,
            message: `Canonical pathname "${canonicalPathname}" does not match route "${expectedRoute.route}"`,
          })
        }
      }
      catch {
        failures.push({
          code: 'INVALID_CANONICAL_URL',
          route: expectedRoute.route,
          file: expectedRoute.relativeHtmlPath,
          message: `Invalid canonical URL "${canonicalHref}" on ${expectedRoute.route}`,
        })
      }
    }
    if (!ogUrl || (canonicalHref && ogUrl !== canonicalHref)) {
      failures.push({
        code: 'OG_URL_MISMATCH',
        route: expectedRoute.route,
        file: expectedRoute.relativeHtmlPath,
        message: `og:url "${ogUrl}" does not match canonical "${canonicalHref}" on ${expectedRoute.route}`,
      })
    }

    // 2d. Commission entries parity & dev search attribute leak check.
    const entryElements = Array.from(document.querySelectorAll('[data-commission-entry="true"]'))
    const routePublicIds = new Set<string>()
    for (const entryEl of entryElements) {
      if (entryEl.hasAttribute('data-search-text') || entryEl.hasAttribute('data-search-suggest')) {
        failures.push({
          code: 'DEV_SEARCH_ATTR_LEAK',
          route: expectedRoute.route,
          file: expectedRoute.relativeHtmlPath,
          message: `Dev-only data-search-text/data-search-suggest attribute leaked into production HTML on ${expectedRoute.route}`,
        })
        break
      }
    }
    for (const entryEl of entryElements) {
      const publicId = extractEntryPublicId(entryEl)
      if (!publicId) {
        failures.push({
          code: 'MISSING_ENTRY_PUBLIC_ID',
          route: expectedRoute.route,
          file: expectedRoute.relativeHtmlPath,
          message: `Commission entry missing publicId/data-commission-search-key on ${expectedRoute.route}`,
        })
        continue
      }
      if (routePublicIds.has(publicId)) {
        failures.push({
          code: 'DUPLICATE_ENTRY_PUBLIC_ID',
          route: expectedRoute.route,
          file: expectedRoute.relativeHtmlPath,
          message: `Duplicate commission publicId "${publicId}" rendered on ${expectedRoute.route}`,
        })
      }
      routePublicIds.add(publicId)
    }

    if (expectedPublicIds && expectedDatedPublicIds) {
      const targetSet = expectedRoute.viewMode === 'timeline'
        ? expectedDatedPublicIds
        : expectedPublicIds
      const { missing, extra } = comparePublicIdSets(routePublicIds, targetSet)
      if (missing.length > 0 || extra.length > 0) {
        failures.push({
          code: 'COMMISSION_SET_MISMATCH',
          route: expectedRoute.route,
          file: expectedRoute.relativeHtmlPath,
          message: `Rendered commissions on ${expectedRoute.route} (${routePublicIds.size}) do not match filtered fact-source (${targetSet.size}): missing=${missing.length}, extra=${extra.length}`,
        })
      }
    }

    // 2e. Referenced WebP URLs & raw image refs in HTML.
    const collectHtmlImageUrl = (url: string, context: string) => {
      if (!url.startsWith('/'))
        return
      if (url.startsWith('/_astro/') && RAW_IMAGE_EXTENSION_PATTERN.test(url)) {
        failures.push({
          code: 'RAW_IMAGE_URL_REFERENCED',
          route: expectedRoute.route,
          file: expectedRoute.relativeHtmlPath,
          message: `Raw source image URL "${url}" referenced in ${context} on ${expectedRoute.route}`,
        })
      }
      else if (WEBP_EXTENSION_PATTERN.test(url)) {
        referencedWebpUrls.add(url)
      }
    }

    for (const img of document.querySelectorAll('img')) {
      const src = img.getAttribute('src')?.trim()
      if (src)
        collectHtmlImageUrl(src, '<img src>')
      for (const candidate of parseSrcSetUrls(img.getAttribute('srcset'))) {
        collectHtmlImageUrl(candidate, '<img srcset>')
      }
    }
    for (const source of document.querySelectorAll('source')) {
      for (const candidate of parseSrcSetUrls(source.getAttribute('srcset'))) {
        collectHtmlImageUrl(candidate, '<source srcset>')
      }
    }

    // 2f. Exactly 1 fetchpriority="high" image & 1 matching <link rel="preload" as="image"> (React 19 guard).
    const commissionImgs = Array.from(document.querySelectorAll('[data-commission-image] img'))
    const priorityImgs = Array.from(document.querySelectorAll('img')).filter(
      img => img.getAttribute('fetchpriority')?.toLowerCase() === 'high',
    )
    const imagePreloads = Array.from(document.querySelectorAll('link')).filter((link) => {
      const relTokens = (link.getAttribute('rel') ?? '').toLowerCase().split(/\s+/)
      return relTokens.includes('preload') && link.getAttribute('as')?.toLowerCase() === 'image'
    })

    for (const preload of imagePreloads) {
      const href = preload.getAttribute('href')?.trim()
      if (href)
        collectHtmlImageUrl(href, '<link rel="preload" as="image" href>')
      for (const candidate of parseSrcSetUrls(preload.getAttribute('imagesrcset'))) {
        collectHtmlImageUrl(candidate, '<link rel="preload" as="image" imagesrcset>')
      }
    }

    if (commissionImgs.length > 0) {
      if (priorityImgs.length !== 1) {
        failures.push({
          code: 'PRIORITY_IMAGE_COUNT_MISMATCH',
          route: expectedRoute.route,
          file: expectedRoute.relativeHtmlPath,
          message: `Expected exactly 1 <img fetchpriority="high"> on ${expectedRoute.route}, found ${priorityImgs.length}`,
        })
      }
      if (imagePreloads.length !== 1) {
        failures.push({
          code: 'IMAGE_PRELOAD_COUNT_MISMATCH',
          route: expectedRoute.route,
          file: expectedRoute.relativeHtmlPath,
          message: `Expected exactly 1 <link rel="preload" as="image"> on ${expectedRoute.route} (guards against React 19 duplicate preloads), found ${imagePreloads.length}`,
        })
      }
      if (priorityImgs.length === 1 && imagePreloads.length === 1) {
        const priorityImg = priorityImgs[0]!
        const preload = imagePreloads[0]!

        if (!document.head.contains(preload)) {
          failures.push({
            code: 'IMAGE_PRELOAD_OUTSIDE_HEAD',
            route: expectedRoute.route,
            file: expectedRoute.relativeHtmlPath,
            message: `<link rel="preload" as="image"> on ${expectedRoute.route} is rendered outside <head> (likely leaked by React 19 renderToString)`,
          })
        }
        if (preload.getAttribute('fetchpriority')?.toLowerCase() !== 'high') {
          failures.push({
            code: 'IMAGE_PRELOAD_MISSING_FETCHPRIORITY',
            route: expectedRoute.route,
            file: expectedRoute.relativeHtmlPath,
            message: `<link rel="preload" as="image"> on ${expectedRoute.route} is missing fetchpriority="high"`,
          })
        }
        if (priorityImg.getAttribute('loading')?.toLowerCase() === 'lazy') {
          failures.push({
            code: 'PRIORITY_IMAGE_LAZY',
            route: expectedRoute.route,
            file: expectedRoute.relativeHtmlPath,
            message: `Priority LCP image on ${expectedRoute.route} must not have loading="lazy"`,
          })
        }
        const imgSrc = priorityImg.getAttribute('src')?.trim() ?? ''
        const preloadHref = preload.getAttribute('href')?.trim() ?? ''
        if (imgSrc !== preloadHref) {
          failures.push({
            code: 'IMAGE_PRELOAD_HREF_MISMATCH',
            route: expectedRoute.route,
            file: expectedRoute.relativeHtmlPath,
            message: `Image preload href "${preloadHref}" does not match priority <img> src "${imgSrc}" on ${expectedRoute.route}`,
          })
        }
        const imgSrcSet = normalizeWhitespace(priorityImg.getAttribute('srcset'))
        const preloadSrcSet = normalizeWhitespace(preload.getAttribute('imagesrcset'))
        if (imgSrcSet !== preloadSrcSet) {
          failures.push({
            code: 'IMAGE_PRELOAD_SRCSET_MISMATCH',
            route: expectedRoute.route,
            file: expectedRoute.relativeHtmlPath,
            message: `Image preload imagesrcset does not match priority <img> srcset on ${expectedRoute.route}`,
          })
        }
        const imgSizes = normalizeWhitespace(priorityImg.getAttribute('sizes'))
        const preloadSizes = normalizeWhitespace(preload.getAttribute('imagesizes'))
        if (imgSizes !== preloadSizes) {
          failures.push({
            code: 'IMAGE_PRELOAD_SIZES_MISMATCH',
            route: expectedRoute.route,
            file: expectedRoute.relativeHtmlPath,
            message: `Image preload imagesizes "${preloadSizes}" does not match priority <img> sizes "${imgSizes}" on ${expectedRoute.route}`,
          })
        }
      }
    }
    else if (priorityImgs.length > 0 || imagePreloads.length > 0) {
      failures.push({
        code: 'UNEXPECTED_PRIORITY_PRELOAD',
        route: expectedRoute.route,
        file: expectedRoute.relativeHtmlPath,
        message: `Unexpected priority image (${priorityImgs.length}) or image preload (${imagePreloads.length}) on ${expectedRoute.route} with 0 commission images`,
      })
    }

    // 2g. Critical <link rel="modulepreload"> isolation (direct + static import closure).
    const modulePreloads = Array.from(document.querySelectorAll('link')).filter(
      link => (link.getAttribute('rel') ?? '').toLowerCase().split(/\s+/).includes('modulepreload'),
    )
    const checkedClosure = new Set<string>()
    for (const preload of modulePreloads) {
      const href = preload.getAttribute('href')?.trim() ?? ''
      if (!href)
        continue

      const directHit = checkForbiddenChunkName(href)
      if (directHit) {
        failures.push({
          code: 'FORBIDDEN_CRITICAL_MODULEPRELOAD',
          route: expectedRoute.route,
          file: expectedRoute.relativeHtmlPath,
          message: `Critical <link rel="modulepreload"> on ${expectedRoute.route} includes forbidden chunk (${directHit}): ${href}`,
        })
      }

      if (href.startsWith('/_astro/') && href.endsWith('.js')) {
        const assetPath = resolveLocalAssetPath(distDir, href)
        if (!assetPath || !(await pathExists(assetPath))) {
          failures.push({
            code: 'MISSING_MODULEPRELOAD_ASSET',
            route: expectedRoute.route,
            file: expectedRoute.relativeHtmlPath,
            message: `Modulepreload target does not exist on disk: ${href}`,
          })
          continue
        }

        // Walk static import closure to ensure no preloaded module statically imports a forbidden chunk.
        const queue = [href]
        for (let i = 0; i < queue.length; i++) {
          const current = queue[i]
          if (!current || checkedClosure.has(current))
            continue
          checkedClosure.add(current)

          const currentDir = path.posix.dirname(current)
          for (const specifier of jsStaticImports.get(current) ?? []) {
            const resolved = path.posix.normalize(path.posix.join(currentDir, specifier))
            const transitiveHit = checkForbiddenChunkName(resolved)
            if (transitiveHit) {
              failures.push({
                code: 'FORBIDDEN_CRITICAL_MODULEPRELOAD',
                route: expectedRoute.route,
                file: expectedRoute.relativeHtmlPath,
                message: `Critical modulepreload "${href}" on ${expectedRoute.route} statically imports forbidden chunk (${transitiveHit}): ${resolved}`,
              })
            }
            if (!checkedClosure.has(resolved)) {
              queue.push(resolved)
            }
          }
        }
      }
    }

    // 2h. Version attributes on HTML.
    const searchVersionEl = document.querySelector('[data-search-index-version]')
    const searchVersion = searchVersionEl?.getAttribute('data-search-index-version')?.trim() ?? null
    searchVersionsByRoute.set(expectedRoute.route, searchVersion || null)

    const catalogVersionEl = document.querySelector('[data-catalog-version]')
    const catalogVersion = catalogVersionEl?.getAttribute('data-catalog-version')?.trim() ?? null
    catalogVersionsByRoute.set(expectedRoute.route, catalogVersion || null)

    const catalogSchemaEl = document.querySelector('[data-catalog-schema-version]')
    const catalogSchema = catalogSchemaEl?.getAttribute('data-catalog-schema-version')?.trim() ?? null
    catalogSchemaVersionsByRoute.set(expectedRoute.route, catalogSchema || null)

    // 2i. Zero full-catalog <astro-island props> bloat.
    let routeMaxIslandPropsBytes = 0
    for (const island of document.querySelectorAll('astro-island')) {
      const propsAttr = island.getAttribute('props') ?? ''
      const componentUrl = island.getAttribute('component-url') ?? '<unknown>'
      const byteLength = Buffer.byteLength(propsAttr, 'utf8')
      if (byteLength > routeMaxIslandPropsBytes) {
        routeMaxIslandPropsBytes = byteLength
      }
      if (byteLength > maxIslandPropsBytes) {
        failures.push({
          code: 'ISLAND_PROPS_BLOAT',
          route: expectedRoute.route,
          file: expectedRoute.relativeHtmlPath,
          message: `<astro-island component-url="${componentUrl}"> props on ${expectedRoute.route} is ${byteLength} bytes (limit ${maxIslandPropsBytes})`,
        })
      }
      if (ISLAND_WEBP_SRCSET_PATTERN.test(propsAttr)) {
        failures.push({
          code: 'ISLAND_FULL_CATALOG_BLOAT',
          route: expectedRoute.route,
          file: expectedRoute.relativeHtmlPath,
          message: `<astro-island component-url="${componentUrl}"> props on ${expectedRoute.route} contains serialized WebP srcset image descriptors`,
        })
      }
      if (expectedPublicIds && expectedPublicIds.size >= 10) {
        let embeddedCount = 0
        for (const publicId of expectedPublicIds) {
          if (propsAttr.includes(publicId))
            embeddedCount += 1
        }
        if (embeddedCount >= Math.ceil(expectedPublicIds.size * 0.5)) {
          failures.push({
            code: 'ISLAND_FULL_CATALOG_BLOAT',
            route: expectedRoute.route,
            file: expectedRoute.relativeHtmlPath,
            message: `<astro-island component-url="${componentUrl}"> props on ${expectedRoute.route} embeds ${embeddedCount}/${expectedPublicIds.size} commission publicIds`,
          })
        }
      }
    }

    routeMetrics.push({
      route: expectedRoute.route,
      viewMode: expectedRoute.viewMode,
      locale: expectedRoute.locale,
      htmlBytes: htmlBuffer.byteLength,
      gzipBytes,
      brotliBytes,
      panelCount: panels.length,
      commissionEntryCount: entryElements.length,
      uniqueIdCount: idCounts.size,
      duplicateIds,
      priorityImageCount: priorityImgs.length,
      imagePreloadCount: imagePreloads.length,
      modulePreloadCount: modulePreloads.length,
      maxIslandPropsBytes: routeMaxIslandPropsBytes,
    })

    dom.window.close()
  }

  // 3. Search index & version pointer consistency.
  const distinctSearchVersions = new Set(
    [
      ...searchVersionsByRoute.values(),
    ].filter((v): v is string => Boolean(v)),
  )
  let resolvedSearchVersion: string | null = null
  if (distinctSearchVersions.size !== 1 || [
    ...searchVersionsByRoute.values(),
  ].some(v => !v)) {
    failures.push({
      code: 'SEARCH_VERSION_INCONSISTENT',
      message: `Inconsistent or missing data-search-index-version across HTML routes: ${JSON.stringify(Object.fromEntries(searchVersionsByRoute))}`,
    })
  }
  else {
    resolvedSearchVersion = [...distinctSearchVersions][0]!
  }

  const unversionedSearchPath = path.join(distDir, 'search', 'home-search-entries.json')
  if (await pathExists(unversionedSearchPath)) {
    failures.push({
      code: 'UNVERSIONED_SEARCH_INDEX_PRESENT',
      file: 'search/home-search-entries.json',
      message: 'Unversioned /search/home-search-entries.json must not be emitted',
    })
  }

  const searchVersionPointerPath = path.join(distDir, 'search', 'home-search-version.json')
  if (!(await pathExists(searchVersionPointerPath))) {
    failures.push({
      code: 'MISSING_SEARCH_VERSION_POINTER',
      file: 'search/home-search-version.json',
      message: 'Missing /search/home-search-version.json version pointer',
    })
  }
  else {
    const pointerRaw = await fs.readFile(searchVersionPointerPath, 'utf8')
    publicTextArtifacts.set('search/home-search-version.json', pointerRaw)
    try {
      const pointer = JSON.parse(pointerRaw) as { v?: unknown }
      const pointerVersion = typeof pointer.v === 'string'
        ? pointer.v
        : null
      if (!pointerVersion) {
        failures.push({
          code: 'INVALID_SEARCH_VERSION_POINTER',
          file: 'search/home-search-version.json',
          message: 'home-search-version.json is missing a string "v" field',
        })
      }
      else if (resolvedSearchVersion && pointerVersion !== resolvedSearchVersion) {
        failures.push({
          code: 'SEARCH_VERSION_POINTER_MISMATCH',
          file: 'search/home-search-version.json',
          message: `home-search-version.json (${pointerVersion}) does not match HTML data-search-index-version (${resolvedSearchVersion})`,
        })
      }
    }
    catch (error) {
      failures.push({
        code: 'INVALID_SEARCH_VERSION_POINTER',
        file: 'search/home-search-version.json',
        message: `Failed to parse home-search-version.json: ${error instanceof Error
          ? error.message
          : String(error)}`,
      })
    }
  }

  if (resolvedSearchVersion) {
    const searchEntriesRelPath = `search/home-search-entries.${resolvedSearchVersion}.json`
    const searchEntriesPath = path.join(distDir, searchEntriesRelPath)
    if (!(await pathExists(searchEntriesPath))) {
      failures.push({
        code: 'MISSING_SEARCH_INDEX_FILE',
        file: searchEntriesRelPath,
        message: `Missing hashed search index file /${searchEntriesRelPath}`,
      })
    }
    else {
      const rawSearchEntries = await fs.readFile(searchEntriesPath, 'utf8')
      publicTextArtifacts.set(searchEntriesRelPath, rawSearchEntries)
      try {
        const parsedEntries = JSON.parse(rawSearchEntries) as unknown
        if (!Array.isArray(parsedEntries)) {
          failures.push({
            code: 'INVALID_SEARCH_INDEX_SHAPE',
            file: searchEntriesRelPath,
            message: `Search index /${searchEntriesRelPath} must be a JSON array`,
          })
        }
        else {
          const expectedHash = contentHash(JSON.stringify(parsedEntries))
          const rawHash = contentHash(rawSearchEntries)
          if (resolvedSearchVersion !== expectedHash && resolvedSearchVersion !== rawHash) {
            failures.push({
              code: 'SEARCH_INDEX_HASH_MISMATCH',
              file: searchEntriesRelPath,
              message: `Search index filename hash "${resolvedSearchVersion}" does not match payload contentHash "${expectedHash}"`,
            })
          }

          const searchPublicIds = new Set<string>()
          for (let i = 0; i < parsedEntries.length; i++) {
            const entry = parsedEntries[i]
            if (!isRecord(entry) || typeof entry.publicId !== 'string') {
              failures.push({
                code: 'INVALID_SEARCH_ENTRY',
                file: searchEntriesRelPath,
                message: `Search entry at index ${i} is missing string publicId`,
              })
              continue
            }
            searchPublicIds.add(entry.publicId)
            for (const key of Object.keys(entry)) {
              if (FORBIDDEN_PUBLIC_JSON_KEYS.has(key) || (key === 'id' && typeof entry[key] === 'number')) {
                failures.push({
                  code: 'SEARCH_INDEX_FIELD_LEAK',
                  file: searchEntriesRelPath,
                  message: `Forbidden internal field "${key}" leaked in search entry ${entry.publicId}`,
                })
              }
            }
          }

          if (expectedPublicIds) {
            const { missing, extra } = comparePublicIdSets(searchPublicIds, expectedPublicIds)
            if (missing.length > 0 || extra.length > 0) {
              failures.push({
                code: 'SEARCH_INDEX_SET_MISMATCH',
                file: searchEntriesRelPath,
                message: `Search index entries (${searchPublicIds.size}) do not match filtered fact-source (${expectedPublicIds.size}): missing=${missing.length}, extra=${extra.length}`,
              })
            }
          }
        }
      }
      catch (error) {
        failures.push({
          code: 'INVALID_SEARCH_INDEX_JSON',
          file: searchEntriesRelPath,
          message: `Failed to parse /${searchEntriesRelPath}: ${error instanceof Error
            ? error.message
            : String(error)}`,
        })
      }
    }
  }

  // 4. Display catalog version lock & schema consistency.
  const catalogDir = path.join(distDir, 'catalog')
  const hasCatalogDir = await pathExists(catalogDir)
  const hasAnyCatalogVersionAttr = [
    ...catalogVersionsByRoute.values(),
  ].some(Boolean)
  const shouldCheckCatalog = catalogMode === 'required'
    || (catalogMode === 'auto' && (hasCatalogDir || hasAnyCatalogVersionAttr))

  let resolvedCatalogVersion: string | null = null
  const catalogVersionPointerPath = path.join(catalogDir, 'home-display-catalog-version.json')
  const hasCatalogVersionPointer = await pathExists(catalogVersionPointerPath)

  if (shouldCheckCatalog) {
    const distinctCatalogVersions = new Set(
      [
        ...catalogVersionsByRoute.values(),
      ].filter((v): v is string => Boolean(v)),
    )
    if (distinctCatalogVersions.size !== 1 || [
      ...catalogVersionsByRoute.values(),
    ].some(v => !v)) {
      failures.push({
        code: 'CATALOG_VERSION_INCONSISTENT',
        message: `Inconsistent or missing data-catalog-version across HTML routes: ${JSON.stringify(Object.fromEntries(catalogVersionsByRoute))}`,
      })
    }
    else {
      resolvedCatalogVersion = [...distinctCatalogVersions][0]!
    }

    const distinctCatalogSchemas = new Set(
      [
        ...catalogSchemaVersionsByRoute.values(),
      ].filter((v): v is string => Boolean(v)),
    )
    if (distinctCatalogSchemas.size !== 1 || [
      ...catalogSchemaVersionsByRoute.values(),
    ].some(v => !v)) {
      failures.push({
        code: 'CATALOG_SCHEMA_VERSION_INCONSISTENT',
        message: `Inconsistent or missing data-catalog-schema-version across HTML routes: ${JSON.stringify(Object.fromEntries(catalogSchemaVersionsByRoute))}`,
      })
    }
    const htmlCatalogSchemaVersion = distinctCatalogSchemas.size === 1
      && ![
        ...catalogSchemaVersionsByRoute.values(),
      ].some(v => !v)
      ? [...distinctCatalogSchemas][0]!
      : null
    let parsedHtmlCatalogSchemaVersion: number | null = null
    if (htmlCatalogSchemaVersion !== null) {
      if (!/^[1-9]\d*$/.test(htmlCatalogSchemaVersion)) {
        failures.push({
          code: 'CATALOG_SCHEMA_VERSION_UNSUPPORTED',
          message: `HTML data-catalog-schema-version "${htmlCatalogSchemaVersion}" must be a strict positive integer matching ${SUPPORTED_CATALOG_SCHEMA_VERSION}`,
        })
      }
      else {
        parsedHtmlCatalogSchemaVersion = Number(htmlCatalogSchemaVersion)
        if (parsedHtmlCatalogSchemaVersion !== SUPPORTED_CATALOG_SCHEMA_VERSION) {
          failures.push({
            code: 'CATALOG_SCHEMA_VERSION_UNSUPPORTED',
            message: `HTML data-catalog-schema-version "${htmlCatalogSchemaVersion}" does not match supported schema version ${SUPPORTED_CATALOG_SCHEMA_VERSION}`,
          })
        }
      }
    }

    const unversionedCatalogPath = path.join(catalogDir, 'home-display-catalog.json')
    if (await pathExists(unversionedCatalogPath)) {
      failures.push({
        code: 'UNVERSIONED_CATALOG_PRESENT',
        file: 'catalog/home-display-catalog.json',
        message: 'Unversioned /catalog/home-display-catalog.json must not be emitted',
      })
    }

    if (hasCatalogVersionPointer) {
      const pointerRaw = await fs.readFile(catalogVersionPointerPath, 'utf8')
      publicTextArtifacts.set('catalog/home-display-catalog-version.json', pointerRaw)
      try {
        const pointer = JSON.parse(pointerRaw) as Record<string, unknown>
        const pointerVersion = typeof pointer.v === 'string'
          ? pointer.v
          : typeof pointer.version === 'string'
            ? pointer.version
            : typeof pointer.catalogVersion === 'string'
              ? pointer.catalogVersion
              : null
        if (!pointerVersion || (resolvedCatalogVersion && pointerVersion !== resolvedCatalogVersion)) {
          failures.push({
            code: 'CATALOG_VERSION_POINTER_MISMATCH',
            file: 'catalog/home-display-catalog-version.json',
            message: `Catalog version pointer (${pointerVersion ?? 'missing'}) does not match HTML data-catalog-version (${resolvedCatalogVersion ?? 'missing'})`,
          })
        }
      }
      catch (error) {
        failures.push({
          code: 'INVALID_CATALOG_VERSION_POINTER',
          file: 'catalog/home-display-catalog-version.json',
          message: `Failed to parse catalog version pointer: ${error instanceof Error
            ? error.message
            : String(error)}`,
        })
      }
    }

    if (resolvedCatalogVersion) {
      const catalogRelPath = `catalog/home-display-catalog.${resolvedCatalogVersion}.json`
      const catalogFilePath = path.join(distDir, catalogRelPath)
      if (!(await pathExists(catalogFilePath))) {
        failures.push({
          code: 'MISSING_DISPLAY_CATALOG_FILE',
          file: catalogRelPath,
          message: `Missing immutable display catalog /${catalogRelPath}`,
        })
      }
      else {
        const catalogRaw = await fs.readFile(catalogFilePath, 'utf8')
        publicTextArtifacts.set(catalogRelPath, catalogRaw)
        try {
          const parsedCatalog = JSON.parse(catalogRaw) as unknown
          if (!isRecord(parsedCatalog)) {
            failures.push({
              code: 'INVALID_DISPLAY_CATALOG_SHAPE',
              file: catalogRelPath,
              message: `Display catalog /${catalogRelPath} must be a JSON object`,
            })
          }
          else {
            const embeddedVersion = typeof parsedCatalog.catalogVersion === 'string'
              ? parsedCatalog.catalogVersion.trim()
              : ''
            if (!embeddedVersion) {
              failures.push({
                code: 'CATALOG_EMBEDDED_VERSION_MISSING',
                file: catalogRelPath,
                message: `Display catalog /${catalogRelPath} is missing a non-empty string "catalogVersion" field`,
              })
            }
            else if (embeddedVersion !== resolvedCatalogVersion) {
              failures.push({
                code: 'CATALOG_EMBEDDED_VERSION_MISMATCH',
                file: catalogRelPath,
                message: `Display catalog embedded catalogVersion "${embeddedVersion}" does not match filename/HTML version "${resolvedCatalogVersion}"`,
              })
            }

            const rawSchemaVersion = parsedCatalog.schemaVersion
            if (rawSchemaVersion === undefined || rawSchemaVersion === null || rawSchemaVersion === '') {
              failures.push({
                code: 'CATALOG_SCHEMA_VERSION_MISSING',
                file: catalogRelPath,
                message: `Display catalog /${catalogRelPath} is missing required numeric "schemaVersion" (${SUPPORTED_CATALOG_SCHEMA_VERSION})`,
              })
            }
            else if (
              typeof rawSchemaVersion !== 'number'
              || !Number.isSafeInteger(rawSchemaVersion)
              || rawSchemaVersion !== SUPPORTED_CATALOG_SCHEMA_VERSION
            ) {
              failures.push({
                code: 'CATALOG_SCHEMA_VERSION_UNSUPPORTED',
                file: catalogRelPath,
                message: `Display catalog /${catalogRelPath} has invalid or unsupported schemaVersion ${JSON.stringify(rawSchemaVersion)} (expected numeric ${SUPPORTED_CATALOG_SCHEMA_VERSION})`,
              })
            }
            else if (parsedHtmlCatalogSchemaVersion !== null && rawSchemaVersion !== parsedHtmlCatalogSchemaVersion) {
              failures.push({
                code: 'CATALOG_SCHEMA_VERSION_MISMATCH',
                file: catalogRelPath,
                message: `Display catalog schemaVersion ${rawSchemaVersion} does not match HTML data-catalog-schema-version ${parsedHtmlCatalogSchemaVersion}`,
              })
            }

            // Recompute SHA-256 content hash over the catalog payload body (excluding `catalogVersion`),
            // matching `createHomeDisplayCatalogArtifact` in `apps/web/src/lib/pipeline/homeDisplayCatalog.ts`.
            const { catalogVersion: _omittedCatalogVersion, ...catalogBodyForHash } = parsedCatalog
            const expectedCatalogHash = contentHash(JSON.stringify(catalogBodyForHash))
            if (expectedCatalogHash !== resolvedCatalogVersion) {
              failures.push({
                code: 'CATALOG_CONTENT_HASH_MISMATCH',
                file: catalogRelPath,
                message: `Display catalog payload contentHash "${expectedCatalogHash}" does not match filename/HTML data-catalog-version "${resolvedCatalogVersion}"`,
              })
            }

            const inspected = collectCatalogCommissionsAndLeaks(parsedCatalog)
            for (const webpUrl of inspected.webpUrls) {
              referencedWebpUrls.add(webpUrl)
            }
            for (const leakPath of inspected.forbiddenKeyPaths) {
              failures.push({
                code: 'CATALOG_FIELD_LEAK',
                file: catalogRelPath,
                message: `Forbidden internal field leaked in display catalog at ${leakPath}`,
              })
            }
            for (const idPath of inspected.integerIdPaths) {
              failures.push({
                code: 'CATALOG_INTERNAL_ID_LEAK',
                file: catalogRelPath,
                message: `Internal integer id leaked in display catalog at ${idPath}`,
              })
            }
            if (expectedPublicIds) {
              const { missing, extra } = comparePublicIdSets(inspected.publicIds, expectedPublicIds)
              if (missing.length > 0 || extra.length > 0) {
                failures.push({
                  code: 'CATALOG_SET_MISMATCH',
                  file: catalogRelPath,
                  message: `Display catalog commissions (${inspected.publicIds.size}) do not match filtered fact-source (${expectedPublicIds.size}): missing=${missing.length}, extra=${extra.length}`,
                })
              }
              if (isRecord(parsedCatalog.projection)) {
                const projPublic = parsedCatalog.projection.totalPublicCommissions
                const projDated = parsedCatalog.projection.totalDatedCommissions
                if (typeof projPublic === 'number' && projPublic !== expectedPublicIds.size) {
                  failures.push({
                    code: 'CATALOG_PROJECTION_COUNT_MISMATCH',
                    file: catalogRelPath,
                    message: `Display catalog projection.totalPublicCommissions (${projPublic}) does not match filtered fact-source (${expectedPublicIds.size})`,
                  })
                }
                if (typeof projDated === 'number' && expectedDatedPublicIds && projDated !== expectedDatedPublicIds.size) {
                  failures.push({
                    code: 'CATALOG_PROJECTION_COUNT_MISMATCH',
                    file: catalogRelPath,
                    message: `Display catalog projection.totalDatedCommissions (${projDated}) does not match dated fact-source (${expectedDatedPublicIds.size})`,
                  })
                }
              }
            }
          }
        }
        catch (error) {
          failures.push({
            code: 'INVALID_DISPLAY_CATALOG_JSON',
            file: catalogRelPath,
            message: `Failed to parse /${catalogRelPath}: ${error instanceof Error
              ? error.message
              : String(error)}`,
          })
        }
      }
    }
  }

  // 5. Verify build-info.json & rss.xml (when emitted) for public privacy & leak checks.
  const buildInfoPath = path.join(distDir, 'build-info.json')
  if (await pathExists(buildInfoPath)) {
    const buildInfoRaw = await fs.readFile(buildInfoPath, 'utf8')
    publicTextArtifacts.set('build-info.json', buildInfoRaw)
    try {
      const buildInfo = JSON.parse(buildInfoRaw) as { codeSha?: unknown }
      if (buildInfo.codeSha !== null) {
        failures.push({
          code: 'BUILD_INFO_CODE_SHA_LEAK',
          file: 'build-info.json',
          message: `Public /build-info.json must have codeSha: null, found ${JSON.stringify(buildInfo.codeSha)}`,
        })
      }
    }
    catch (error) {
      failures.push({
        code: 'INVALID_BUILD_INFO_JSON',
        file: 'build-info.json',
        message: `Failed to parse /build-info.json: ${error instanceof Error
          ? error.message
          : String(error)}`,
      })
    }
  }

  const rssPath = path.join(distDir, 'rss.xml')
  if (await pathExists(rssPath)) {
    publicTextArtifacts.set('rss.xml', await fs.readFile(rssPath, 'utf8'))
  }

  // 6. Verify all referenced WebP URLs exist on disk and are non-empty.
  for (const webpUrl of referencedWebpUrls) {
    const resolvedFile = resolveLocalAssetPath(distDir, webpUrl)
    if (!resolvedFile || !(await pathExists(resolvedFile))) {
      failures.push({
        code: 'MISSING_WEBP_ASSET',
        file: webpUrl,
        message: `Referenced WebP image does not exist on disk: ${webpUrl}`,
      })
      continue
    }
    const stat = await fs.stat(resolvedFile)
    if (stat.size <= 0) {
      failures.push({
        code: 'EMPTY_WEBP_ASSET',
        file: webpUrl,
        message: `Referenced WebP image is empty (0 bytes): ${webpUrl}`,
      })
    }
  }

  // 7. Scan all public text artifacts for Hidden leaks, manifest leaks, local paths, and repo URLs.
  for (const [artifactPath, text] of publicTextArtifacts) {
    for (const rule of leakPatterns) {
      if (rule.pattern.test(text)) {
        failures.push({
          code: 'PUBLIC_ARTIFACT_LEAK',
          file: artifactPath,
          message: `Forbidden leak pattern (${rule.label}) found in ${artifactPath}`,
        })
      }
    }

    if (factSource) {
      for (const hidden of hiddenCommissions) {
        if (text.includes(hidden.publicId)) {
          failures.push({
            code: 'HIDDEN_RECORD_LEAK',
            file: artifactPath,
            message: `Hidden commission publicId "${hidden.publicId}" leaked into ${artifactPath}`,
          })
        }
        if (hidden.fileName && text.includes(hidden.fileName)) {
          failures.push({
            code: 'HIDDEN_RECORD_LEAK',
            file: artifactPath,
            message: `Hidden commission fileName "${hidden.fileName}" leaked into ${artifactPath}`,
          })
        }
      }

      for (const manifestFile of factSource.manifest.files) {
        if (manifestFile.objectKey && text.includes(manifestFile.objectKey)) {
          failures.push({
            code: 'MANIFEST_LEAK',
            file: artifactPath,
            message: `Manifest objectKey "${manifestFile.objectKey}" leaked into ${artifactPath}`,
          })
          break
        }
      }
    }
  }

  // 8. Verify `_headers` cache policy.
  const resolvedHeadersPath = options.headersPath
    ? path.resolve(options.headersPath)
    : path.join(distDir, '_headers')

  if (!(await pathExists(resolvedHeadersPath))) {
    failures.push({
      code: 'MISSING_HEADERS_FILE',
      file: '_headers',
      message: `Missing _headers file at ${resolvedHeadersPath}`,
    })
  }
  else {
    const rawHeaders = await fs.readFile(resolvedHeadersPath, 'utf8')
    const rules = parseCloudflareHeaders(rawHeaders)

    const expectCacheControl = (samplePath: string, expectedToken: 'immutable' | 'no-cache') => {
      const effective = matchHeadersForPath(rules, samplePath)
      const cacheControl = effective['cache-control'] ?? ''
      if (!cacheControl.toLowerCase().includes(expectedToken)) {
        failures.push({
          code: 'HEADERS_CACHE_POLICY_VIOLATION',
          file: '_headers',
          route: samplePath,
          message: `_headers Cache-Control for "${samplePath}" must include "${expectedToken}", found "${cacheControl || '<unset>'}"`,
        })
      }
    }

    expectCacheControl('/_astro/chunk.abc12345.js', 'immutable')
    expectCacheControl('/_astro/image.abc12345.webp', 'immutable')
    expectCacheControl('/search/home-search-entries.abcdef123456.json', 'immutable')
    expectCacheControl('/search/home-search-version.json', 'no-cache')
    expectCacheControl('/build-info.json', 'no-cache')
    expectCacheControl('/index.html', 'no-cache')

    for (const expectedRoute of expectedRoutes) {
      expectCacheControl(expectedRoute.route, 'no-cache')
    }

    if (shouldCheckCatalog) {
      expectCacheControl('/catalog/home-display-catalog.abcdef123456.json', 'immutable')
      if (hasCatalogVersionPointer) {
        expectCacheControl('/catalog/home-display-catalog-version.json', 'no-cache')
      }
    }

    const rootHeaders = matchHeadersForPath(rules, '/')
    if (rootHeaders['x-content-type-options']?.toLowerCase() !== 'nosniff') {
      failures.push({
        code: 'HEADERS_SECURITY_POLICY_VIOLATION',
        file: '_headers',
        route: '/',
        message: `_headers must set X-Content-Type-Options: nosniff on "/"`,
      })
    }
    if (!rootHeaders['x-robots-tag']?.toLowerCase().includes('noindex')) {
      failures.push({
        code: 'HEADERS_SECURITY_POLICY_VIOLATION',
        file: '_headers',
        route: '/',
        message: `_headers must set X-Robots-Tag: noindex on "/"`,
      })
    }
  }

  return {
    ok: failures.length === 0,
    distDir,
    failures,
    routes: routeMetrics,
    summary: {
      publicCommissionCount: factSource ? publicCommissions.length : null,
      datedPublicCommissionCount: factSource ? datedPublicCommissions.length : null,
      hiddenCommissionCount: factSource ? hiddenCommissions.length : null,
      referencedWebpCount: referencedWebpUrls.size,
      rawImageLeakCount,
      searchIndexVersion: resolvedSearchVersion,
      catalogVersion: resolvedCatalogVersion,
    },
  }
}

export function formatDistInvariantReport(report: DistInvariantReport): string {
  const lines: string[] = []
  lines.push(`Dist Invariant Verification: ${report.ok ? 'PASS' : 'FAIL'} (${report.distDir})`)
  lines.push(
    `Summary: public=${report.summary.publicCommissionCount ?? 'n/a'} dated=${report.summary.datedPublicCommissionCount ?? 'n/a'} hidden=${report.summary.hiddenCommissionCount ?? 'n/a'} webp=${report.summary.referencedWebpCount} rawLeaks=${report.summary.rawImageLeakCount} searchV=${report.summary.searchIndexVersion ?? 'none'} catalogV=${report.summary.catalogVersion ?? 'none'}`,
  )
  for (const route of report.routes) {
    lines.push(
      `  ${route.route.padEnd(18)} raw=${route.htmlBytes}B gzip=${route.gzipBytes}B br5=${route.brotliBytes}B panels=${route.panelCount} entries=${route.commissionEntryCount} ids=${route.uniqueIdCount}(dup=${route.duplicateIds.length}) lcpImg=${route.priorityImageCount} imgPreload=${route.imagePreloadCount} modPreload=${route.modulePreloadCount} maxIsland=${route.maxIslandPropsBytes}B`,
    )
  }
  if (report.failures.length > 0) {
    lines.push(`Failures (${report.failures.length}):`)
    for (const failure of report.failures) {
      const location = failure.route ?? failure.file ?? 'dist'
      lines.push(`  [${failure.code}] (${location}) ${failure.message}`)
    }
  }
  return `${lines.join('\n')}\n`
}

function parseCliArgs(argv: readonly string[]): VerifyDistInvariantsOptions & { json: boolean } {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url))
  const webRoot = path.resolve(scriptDir, '..')

  let distDir = path.join(webRoot, 'dist')
  let factSourceDir: string | undefined
  let headersPath: string | undefined
  let catalogMode: 'required' | 'auto' | 'skip' = 'required'
  let json = false

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--dist' && argv[i + 1]) {
      distDir = path.resolve(argv[++i]!)
    }
    else if (arg === '--fact-source' && argv[i + 1]) {
      factSourceDir = path.resolve(argv[++i]!)
    }
    else if (arg === '--headers' && argv[i + 1]) {
      headersPath = path.resolve(argv[++i]!)
    }
    else if (arg === '--catalog-mode' && argv[i + 1]) {
      const mode = argv[++i]
      if (mode === 'required' || mode === 'auto' || mode === 'skip') {
        catalogMode = mode
      }
      else {
        throw new Error(`Invalid --catalog-mode "${mode}"; expected required | auto | skip`)
      }
    }
    else if (arg === '--json') {
      json = true
    }
  }

  if (!factSourceDir && process.env.FACT_SOURCE_DIR?.trim()) {
    const envDir = process.env.FACT_SOURCE_DIR.trim()
    factSourceDir = path.isAbsolute(envDir)
      ? envDir
      : path.resolve(webRoot, envDir)
  }

  return {
    distDir,
    factSourceDir,
    headersPath,
    catalogMode,
    json,
  }
}

async function runCli() {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url))
  const webRoot = path.resolve(scriptDir, '..')
  const parsed = parseCliArgs(process.argv.slice(2))

  if (!parsed.factSourceDir) {
    const defaultGenerated = path.join(webRoot, 'generated', 'fact-source')
    if (await pathExists(path.join(defaultGenerated, 'content.json'))) {
      parsed.factSourceDir = defaultGenerated
    }
  }

  const report = await verifyDistInvariants(parsed)
  if (parsed.json) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
  }
  else {
    process.stdout.write(formatDistInvariantReport(report))
  }

  if (!report.ok) {
    process.exitCode = 1
  }
}

const isMainModule = process.argv[1]
  ? path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))
  : false

if (isMainModule) {
  runCli().catch((error) => {
    process.stderr.write(`${error instanceof Error
      ? error.stack ?? error.message
      : String(error)}\n`)
    process.exitCode = 1
  })
}
