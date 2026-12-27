import type { ListingScaleFixture } from './fixtures/listingScaleFixtures'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { buildCharacterSectionIds, buildCommissionEntryAnchorIds } from '@lib/characters/nav'
import { contentHash } from '@lib/utils/contentHash'
import { afterEach, describe, expect, it } from 'vitest'
import { createDistStaticServer } from '../scripts/serveDist'
import {
  buildExpectedHomeRoutes,
  formatDistInvariantReport,
  matchHeadersForPath,
  parseCloudflareHeaders,
  verifyDistInvariants,
} from '../scripts/verifyDistInvariants'
import { createAnchorMatrixFixture, writeListingFixtureToDir } from './fixtures/listingScaleFixtures'

const VALID_HEADERS = `/*
  X-Frame-Options: DENY
  X-Content-Type-Options: nosniff
  X-Robots-Tag: noindex

/build-info.json
  Cache-Control: no-cache

/_astro/*
  Cache-Control: public, max-age=31536000, immutable

/search/home-search-entries.*.json
  Cache-Control: public, max-age=31536000, immutable

/search/home-search-version.json
  Cache-Control: no-cache

/catalog/home-display-catalog.*.json
  Cache-Control: public, max-age=31536000, immutable

/*.html
  Cache-Control: no-cache

/
  Cache-Control: no-cache

/timeline/
  Cache-Control: no-cache

/zh-tw/
  Cache-Control: no-cache

/zh-tw/timeline/
  Cache-Control: no-cache

/ja/
  Cache-Control: no-cache

/ja/timeline/
  Cache-Control: no-cache
`

const tempDirs: string[] = []

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    await fs.rm(dir, { recursive: true, force: true })
  }
})

interface SyntheticDistOptions {
  mutateHtml?: (route: string, html: string, fixture: ListingScaleFixture) => string
  headers?: string
  extraAstroFiles?: Record<string, string>
  overrideSearchVersionPointer?: string
  overrideCatalogBody?: Record<string, unknown>
  mutateCatalogJson?: (catalog: Record<string, unknown>) => Record<string, unknown>
  overrideBuildInfo?: Record<string, unknown>
  emitCatalog?: boolean
}

async function createSyntheticValidDist(options: SyntheticDistOptions = {}) {
  const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'verify-dist-invariants-'))
  tempDirs.push(rootDir)

  const fixture = createAnchorMatrixFixture()
  const { factSourceDir } = await writeListingFixtureToDir(fixture, path.join(rootDir, 'fixture'))
  const distDir = path.join(rootDir, 'dist')
  await fs.mkdir(path.join(distDir, '_astro'), { recursive: true })
  await fs.mkdir(path.join(distDir, 'search'), { recursive: true })

  const sectionIds = buildCharacterSectionIds(fixture.content.characters)
  const entryAnchors = buildCommissionEntryAnchorIds(fixture.content.characters)
  const publicCommissions = fixture.content.characters.flatMap(char =>
    char.commissions
      .filter(c => c.Hidden !== true)
      .map(c => ({
        character: char.name,
        sectionId: sectionIds.get(char.name)!,
        commission: c,
      })),
  )
  const datedPublicCommissions = publicCommissions.filter(item => Boolean(item.commission.commissionDate))

  // Create WebP assets and clean critical JS chunk.
  const webpFiles = new Map<string, { src: string, srcSet: string }>()
  for (const item of publicCommissions) {
    const base = `/_astro/img-${item.commission.publicId.slice(0, 8)}`
    const w768 = `${base}.768.webp`
    const w1080 = `${base}.1080.webp`
    const w1280 = `${base}.1280.webp`
    await Promise.all([
      fs.writeFile(path.join(distDir, w768.slice(1)), 'WEBP768'),
      fs.writeFile(path.join(distDir, w1080.slice(1)), 'WEBP1080'),
      fs.writeFile(path.join(distDir, w1280.slice(1)), 'WEBP1280'),
    ])
    webpFiles.set(item.commission.publicId, {
      src: w1280,
      srcSet: `${w768} 768w, ${w1080} 1080w, ${w1280} 1280w`,
    })
  }

  await fs.writeFile(
    path.join(distDir, '_astro', 'HomeClientScript.clean123.js'),
    'import "./homeUiStoreCore.clean123.js";\nconsole.info("ready");\n',
  )
  await fs.writeFile(
    path.join(distDir, '_astro', 'homeUiStoreCore.clean123.js'),
    'export const state = {};\n',
  )

  if (options.extraAstroFiles) {
    for (const [name, content] of Object.entries(options.extraAstroFiles)) {
      await fs.writeFile(path.join(distDir, '_astro', name), content)
    }
  }

  // Search index & pointer.
  const searchEntries = publicCommissions.map(item => ({
    publicId: item.commission.publicId,
    domKey: `${item.sectionId}::${item.commission.publicId}`,
    sectionId: item.sectionId,
    searchText: `${item.character} ${item.commission.Keyword ?? ''}`.trim(),
    searchSuggest: item.character,
  }))
  const searchPayload = JSON.stringify(searchEntries)
  const searchVersion = contentHash(searchPayload)
  await fs.writeFile(path.join(distDir, 'search', `home-search-entries.${searchVersion}.json`), searchPayload)
  await fs.writeFile(
    path.join(distDir, 'search', 'home-search-version.json'),
    JSON.stringify({ v: options.overrideSearchVersionPointer ?? searchVersion }),
  )

  // Display catalog (matches `createHomeDisplayCatalogArtifact`: hash `{ schemaVersion, commissions, projection }`).
  const emitCatalog = options.emitCatalog ?? true
  const catalogEntries = publicCommissions.map(item => ({
    publicId: item.commission.publicId,
    characterSectionId: item.sectionId,
    elementId: entryAnchors.get(item.commission.publicId)!,
    commissionDate: item.commission.commissionDate,
    image: {
      src: webpFiles.get(item.commission.publicId)!.src,
      srcSet: webpFiles.get(item.commission.publicId)!.srcSet,
      sizes: '(max-width: 768px) 92vw, 640px',
      width: 1280,
      height: 525,
    },
  }))
  const catalogPayloadBase = options.overrideCatalogBody ?? {
    schemaVersion: 1,
    commissions: catalogEntries,
    projection: {
      totalPublicCommissions: publicCommissions.length,
      totalDatedCommissions: datedPublicCommissions.length,
    },
  }
  const catalogVersion = contentHash(JSON.stringify(catalogPayloadBase))
  const defaultCatalogObject: Record<string, unknown> = {
    schemaVersion: catalogPayloadBase.schemaVersion,
    catalogVersion,
    ...catalogPayloadBase,
  }
  const finalCatalogObject = options.mutateCatalogJson
    ? options.mutateCatalogJson(defaultCatalogObject)
    : defaultCatalogObject
  const catalogPayload = JSON.stringify(finalCatalogObject)
  if (emitCatalog) {
    await fs.mkdir(path.join(distDir, 'catalog'), { recursive: true })
    await fs.writeFile(path.join(distDir, 'catalog', `home-display-catalog.${catalogVersion}.json`), catalogPayload)
  }

  // Build info + headers.
  await fs.writeFile(
    path.join(distDir, 'build-info.json'),
    JSON.stringify(options.overrideBuildInfo ?? {
      schemaVersion: 3,
      factSourceRevision: fixture.content.meta.revision,
      builtAt: '2026-01-01T00:00:00.000Z',
      codeSha: null,
    }),
  )
  await fs.writeFile(path.join(distDir, '_headers'), options.headers ?? VALID_HEADERS)

  // Emit all 6 routes.
  const sizes = '(max-width: 768px) 92vw, 640px'
  for (const route of buildExpectedHomeRoutes()) {
    const entries = route.viewMode === 'timeline'
      ? datedPublicCommissions
      : publicCommissions
    const first = entries[0]!
    const firstImg = webpFiles.get(first.commission.publicId)!
    const entriesHtml = entries.map((item, idx) => {
      const img = webpFiles.get(item.commission.publicId)!
      const anchorId = entryAnchors.get(item.commission.publicId)!
      const isPriority = idx === 0
      const isEager = idx === 1
      return `<div id="${anchorId}" data-commission-entry="true" data-commission-search-key="${item.sectionId}::${item.commission.publicId}"><div data-commission-image="true"${isPriority ? ' data-loaded=""' : ''}><img src="${img.src}" srcset="${img.srcSet}" sizes="${sizes}" loading="${isPriority || isEager
        ? 'eager'
        : 'lazy'}"${isPriority ? ' fetchpriority="high"' : ''} alt="${item.character}"></div></div>`
    }).join('\n')

    const catalogAttrs = emitCatalog
      ? ` data-catalog-version="${catalogVersion}" data-catalog-schema-version="1"`
      : ''
    let html = `<!doctype html>
<html lang="${route.locale}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="preload" as="image" type="image/webp" href="${firstImg.src}" imagesrcset="${firstImg.srcSet}" imagesizes="${sizes}" fetchpriority="high" />
  <link rel="canonical" href="https://crystallize.cc${route.route}" />
  <meta property="og:url" content="https://crystallize.cc${route.route}" />
  <link rel="modulepreload" href="/_astro/HomeClientScript.clean123.js" />
  <link rel="modulepreload" href="/_astro/homeUiStoreCore.clean123.js" />
  <title>Commission Index</title>
</head>
<body>
  <astro-island component-url="/_astro/DesktopSidebarNavIsland.abc.js" props="{&quot;locale&quot;:[0,&quot;${route.locale}&quot;]}"></astro-island>
  <div id="--------Commissions--------" data-search-index-version="${searchVersion}"${catalogAttrs}>
    <div data-commission-view-panel="${route.viewMode}" data-commission-view-active="true">
      ${entriesHtml}
    </div>
  </div>
</body>
</html>`
    if (options.mutateHtml) {
      html = options.mutateHtml(route.route, html, fixture)
    }
    const targetPath = path.join(distDir, route.relativeHtmlPath)
    await fs.mkdir(path.dirname(targetPath), { recursive: true })
    await fs.writeFile(targetPath, html)
  }

  return {
    distDir,
    factSourceDir,
    fixture,
    searchVersion,
    catalogVersion,
  }
}

describe('verifyDistInvariants', () => {
  it('passes on a clean 6-route dist matching §5.2 invariants', async () => {
    const { distDir, factSourceDir, fixture, searchVersion, catalogVersion } = await createSyntheticValidDist()
    const report = await verifyDistInvariants({ distDir, factSourceDir })

    expect(report.ok, JSON.stringify(report.failures, null, 2)).toBe(true)
    expect(report.failures).toEqual([])
    expect(report.routes).toHaveLength(6)
    expect(report.summary.publicCommissionCount).toBe(fixture.expectedPublicCount)
    expect(report.summary.datedPublicCommissionCount).toBe(fixture.expectedDatedPublicCount)
    expect(report.summary.hiddenCommissionCount).toBe(fixture.expectedHiddenCount)
    expect(report.summary.rawImageLeakCount).toBe(0)
    expect(report.summary.referencedWebpCount).toBe(fixture.expectedPublicCount * 3)
    expect(report.summary.searchIndexVersion).toBe(searchVersion)
    expect(report.summary.catalogVersion).toBe(catalogVersion)
  })

  it('catches duplicate DOM ids, multi-panel leaks, and React 19 duplicate image preloads', async () => {
    const { distDir, factSourceDir } = await createSyntheticValidDist({
      mutateHtml: (route, html) => {
        if (route !== '/')
          return html
        return html.replace(
          '</body>',
          '<link rel="preload" as="image" href="/_astro/dup.webp" fetchpriority="high" /><div id="dup-id"></div><div id="dup-id"></div><div data-commission-view-panel="timeline"></div></body>',
        )
      },
    })

    const report = await verifyDistInvariants({ distDir, factSourceDir })
    expect(report.ok).toBe(false)
    const codes = new Set(report.failures.map(f => f.code))
    expect(codes.has('SINGLE_PANEL_VIOLATION')).toBe(true)
    expect(codes.has('DUPLICATE_DOM_ID')).toBe(true)
    expect(codes.has('IMAGE_PRELOAD_COUNT_MISMATCH')).toBe(true)
    expect(codes.has('MISSING_WEBP_ASSET')).toBe(true)
  })

  it('catches raw JPG/PNG leaks, Hidden record leaks, and build-info codeSha leaks', async () => {
    const { distDir, factSourceDir } = await createSyntheticValidDist({
      extraAstroFiles: {
        'leaked-original.png': 'PNGDATA',
      },
      overrideBuildInfo: {
        schemaVersion: 3,
        factSourceRevision: 'abc',
        builtAt: '2026-01-01T00:00:00.000Z',
        codeSha: '1234567deadbeef',
      },
      mutateHtml: (route, html, fixture) => {
        if (route !== '/ja/')
          return html
        return html.replace('</body>', `<!-- ${fixture.hiddenSentinels.publicIds[0]} --></body>`)
      },
    })

    const report = await verifyDistInvariants({ distDir, factSourceDir })
    expect(report.ok).toBe(false)
    const codes = new Set(report.failures.map(f => f.code))
    expect(codes.has('RAW_SOURCE_IMAGE_LEAK')).toBe(true)
    expect(codes.has('HIDDEN_RECORD_LEAK')).toBe(true)
    expect(codes.has('BUILD_INFO_CODE_SHA_LEAK')).toBe(true)
    expect(formatDistInvariantReport(report)).toContain('FAIL')
  })

  it('catches React 19 body-injected image preloads and enforces catalogMode required vs auto', async () => {
    const { distDir, factSourceDir } = await createSyntheticValidDist({
      emitCatalog: false,
      mutateHtml: (route, html) => {
        if (route !== '/')
          return html
        const preloadMatch = html.match(/<link rel="preload" as="image"[^>]+>/)
        if (!preloadMatch)
          return html
        return html
          .replace(preloadMatch[0], '')
          .replace('</body>', `${preloadMatch[0]}</body>`)
      },
    })

    const autoReport = await verifyDistInvariants({ distDir, factSourceDir, catalogMode: 'auto' })
    expect(autoReport.ok).toBe(false)
    expect(autoReport.failures.map(f => f.code)).toContain('IMAGE_PRELOAD_OUTSIDE_HEAD')
    expect(autoReport.failures.map(f => f.code)).not.toContain('CATALOG_VERSION_INCONSISTENT')

    const requiredReport = await verifyDistInvariants({ distDir, factSourceDir, catalogMode: 'required' })
    expect(requiredReport.ok).toBe(false)
    expect(requiredReport.failures.map(f => f.code)).toContain('CATALOG_VERSION_INCONSISTENT')
  })

  it('catches forbidden critical modulepreload chunks (direct and transitive static imports)', async () => {
    const { distDir, factSourceDir } = await createSyntheticValidDist({
      extraAstroFiles: {
        'HomeClientScript.clean123.js': 'import "./vendor-react.abc123.js";\n',
        'vendor-react.abc123.js': 'export const r = 1;\n',
        'homeLocale.abc123.js': 'export const l = 1;\n',
      },
      mutateHtml: (route, html) => {
        if (route !== '/timeline/')
          return html
        return html.replace('</head>', '<link rel="modulepreload" href="/_astro/homeLocale.abc123.js" /></head>')
      },
    })

    const report = await verifyDistInvariants({ distDir, factSourceDir })
    expect(report.ok).toBe(false)
    const modFailures = report.failures.filter(f => f.code === 'FORBIDDEN_CRITICAL_MODULEPRELOAD')
    expect(modFailures.some(f => f.message.includes('vendor-react'))).toBe(true)
    expect(modFailures.some(f => f.message.includes('homeLocale'))).toBe(true)
  })

  it('catches version pointer mismatch, island full-catalog bloat, internal catalog IDs, and _headers regressions', async () => {
    const { distDir, factSourceDir } = await createSyntheticValidDist({
      overrideSearchVersionPointer: 'stale0000000',
      overrideCatalogBody: {
        schemaVersion: 1,
        entries: [
          { id: 101, publicId: '00000000-0000-4000-8000-000000000001', fileName: 'secret.png' },
        ],
      },
      headers: `/*\n  X-Content-Type-Options: nosniff\n  X-Robots-Tag: noindex\n\n/_astro/*\n  Cache-Control: no-cache\n`,
      mutateHtml: (route, html) => {
        if (route !== '/')
          return html
        return html.replace(
          '</body>',
          '<astro-island component-url="/_astro/Bad.js" props="[{&quot;srcSet&quot;:&quot;/_astro/img.768.webp 768w&quot;}]"></astro-island></body>',
        )
      },
    })

    const report = await verifyDistInvariants({ distDir, factSourceDir })
    expect(report.ok).toBe(false)
    const codes = new Set(report.failures.map(f => f.code))
    expect(codes.has('SEARCH_VERSION_POINTER_MISMATCH')).toBe(true)
    expect(codes.has('CATALOG_FIELD_LEAK')).toBe(true)
    expect(codes.has('CATALOG_INTERNAL_ID_LEAK')).toBe(true)
    expect(codes.has('ISLAND_FULL_CATALOG_BLOAT')).toBe(true)
    expect(codes.has('HEADERS_CACHE_POLICY_VIOLATION')).toBe(true)
  })

  it('strictly fails when catalog schemaVersion/catalogVersion fields or attributes are missing or payload hash is tampered', async () => {
    const missingFieldsDist = await createSyntheticValidDist({
      mutateHtml: (route, html) => route === '/'
        ? html.replace(' data-catalog-schema-version="1"', '')
        : html,
      mutateCatalogJson: (catalog) => {
        const { catalogVersion: _cv, schemaVersion: _sv, ...rest } = catalog
        return rest
      },
    })

    const missingReport = await verifyDistInvariants({
      distDir: missingFieldsDist.distDir,
      factSourceDir: missingFieldsDist.factSourceDir,
    })
    expect(missingReport.ok).toBe(false)
    const missingCodes = new Set(missingReport.failures.map(f => f.code))
    expect(missingCodes.has('CATALOG_SCHEMA_VERSION_INCONSISTENT')).toBe(true)
    expect(missingCodes.has('CATALOG_EMBEDDED_VERSION_MISSING')).toBe(true)
    expect(missingCodes.has('CATALOG_SCHEMA_VERSION_MISSING')).toBe(true)

    const tamperedHashDist = await createSyntheticValidDist({
      mutateCatalogJson: catalog => ({
        ...catalog,
        tampered: true,
      }),
    })

    const tamperedReport = await verifyDistInvariants({
      distDir: tamperedHashDist.distDir,
      factSourceDir: tamperedHashDist.factSourceDir,
    })
    expect(tamperedReport.ok).toBe(false)
    expect(tamperedReport.failures.map(f => f.code)).toContain('CATALOG_CONTENT_HASH_MISMATCH')
  })

  it('rejects string schemaVersion "1", unsupported numeric schemaVersion 2, and non-integer HTML schema attributes', async () => {
    const stringSchemaDist = await createSyntheticValidDist({
      overrideCatalogBody: {
        schemaVersion: '1',
        commissions: [],
        projection: {},
      },
    })
    const stringSchemaReport = await verifyDistInvariants({
      distDir: stringSchemaDist.distDir,
    })
    expect(stringSchemaReport.ok).toBe(false)
    expect(stringSchemaReport.failures.map(f => f.code)).toContain('CATALOG_SCHEMA_VERSION_UNSUPPORTED')

    const unsupportedNumberDist = await createSyntheticValidDist({
      overrideCatalogBody: {
        schemaVersion: 2,
        commissions: [],
        projection: {},
      },
      mutateHtml: (_route, html) => html.replace('data-catalog-schema-version="1"', 'data-catalog-schema-version="2"'),
    })
    const unsupportedNumberReport = await verifyDistInvariants({
      distDir: unsupportedNumberDist.distDir,
    })
    expect(unsupportedNumberReport.ok).toBe(false)
    const unsupportedCodes = unsupportedNumberReport.failures.filter(f => f.code === 'CATALOG_SCHEMA_VERSION_UNSUPPORTED')
    expect(unsupportedCodes.length).toBeGreaterThanOrEqual(2)

    const malformedHtmlAttrDist = await createSyntheticValidDist({
      mutateHtml: (_route, html) => html.replace('data-catalog-schema-version="1"', 'data-catalog-schema-version="01"'),
    })
    const malformedHtmlReport = await verifyDistInvariants({
      distDir: malformedHtmlAttrDist.distDir,
    })
    expect(malformedHtmlReport.ok).toBe(false)
    expect(malformedHtmlReport.failures.map(f => f.code)).toContain('CATALOG_SCHEMA_VERSION_UNSUPPORTED')
  })

  it('parses Cloudflare Pages _headers rules accurately', () => {
    const rules = parseCloudflareHeaders(VALID_HEADERS)
    expect(matchHeadersForPath(rules, '/_astro/app.123.js')['cache-control']).toContain('immutable')
    expect(matchHeadersForPath(rules, '/timeline/')['cache-control']).toBe('no-cache')
    expect(matchHeadersForPath(rules, '/ja/timeline/')['cache-control']).toBe('no-cache')
    expect(matchHeadersForPath(rules, '/catalog/home-display-catalog.abcdef123456.json')['cache-control']).toContain('immutable')
    expect(matchHeadersForPath(rules, '/search/home-search-version.json')['cache-control']).toBe('no-cache')
  })

  it('serves dist with _headers cache rules, auto trailing slash, and 404 for /admin routes', async () => {
    const { distDir, searchVersion, catalogVersion } = await createSyntheticValidDist()
    const server = await createDistStaticServer({ distDir, port: 0 })
    try {
      const homeRes = await fetch(`${server.url}/`)
      expect(homeRes.status).toBe(200)
      expect(homeRes.headers.get('cache-control')).toBe('no-cache')
      expect(homeRes.headers.get('x-robots-tag')).toBe('noindex')

      const redirectRes = await fetch(`${server.url}/timeline`, { redirect: 'manual' })
      expect(redirectRes.status).toBe(308)
      expect(redirectRes.headers.get('location')).toBe('/timeline/')

      const searchRes = await fetch(`${server.url}/search/home-search-entries.${searchVersion}.json`)
      expect(searchRes.status).toBe(200)
      expect(searchRes.headers.get('cache-control')).toContain('immutable')

      const catalogRes = await fetch(`${server.url}/catalog/home-display-catalog.${catalogVersion}.json`)
      expect(catalogRes.status).toBe(200)
      expect(catalogRes.headers.get('cache-control')).toContain('immutable')

      const adminRes = await fetch(`${server.url}/admin`)
      expect(adminRes.status).toBe(404)

      const apiAdminRes = await fetch(`${server.url}/api/admin/bootstrap`)
      expect(apiAdminRes.status).toBe(404)
    }
    finally {
      await server.close()
    }
  })
})
