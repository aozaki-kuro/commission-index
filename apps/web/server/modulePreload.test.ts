import { describe, expect, it } from 'vitest'
import { collectStaticModuleImports, injectModulePreloadsIntoHtml } from './modulePreload'

describe('modulePreload', () => {
  it('extracts static and side-effect imports while ignoring dynamic imports and __vite__mapDeps', () => {
    const code = [
      'const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["_astro/commissionSearchController.DVK8-Krw.js","_astro/homePageDeferredMounts.C9raPZSy.js","_astro/vendor-search.BLwp12QL.js"])))=>i.map(i=>d[i]);',
      'import{t as e}from"./softNavMount.B1b8EfNb.js";',
      'import"./side-effect.1234.js";',
      'export{a as b}from"../_astro/shared.5678.js";',
      'export*from"./star.90ab.js";',
      'const msg="import \\"./not-real.js\\"";',
      'function loadLater(){return import("./commissionSearchController.DVK8-Krw.js")}',
      'const spacedDynamic = () => import ("./homePageDeferredMounts.C9raPZSy.js");',
    ].join('\n')

    expect(collectStaticModuleImports(code)).toEqual([
      './softNavMount.B1b8EfNb.js',
      './side-effect.1234.js',
      '../_astro/shared.5678.js',
      './star.90ab.js',
    ])
  })

  it('injects deduplicated transitive modulepreloads in BFS order regardless of script attribute order', () => {
    const html = [
      '<!doctype html><html><head>',
      '<link rel="modulepreload" href="/_astro/existing.1111.js">',
      '</head><body>',
      '<script src="/_astro/entryA.aaaa.js" type="module"></script>',
      '<script type="module" src="/_astro/entryB.bbbb.js"></script>',
      '<script type="module">console.log("inline")</script>',
      '</body></html>',
    ].join('')

    const graph: Record<string, string[]> = {
      '/_astro/entryA.aaaa.js': ['./dep1.1111.js', './existing.1111.js', '../../outside.js'],
      '/_astro/entryB.bbbb.js': ['./nested/dep2.2222.js', './dep1.1111.js'],
      '/_astro/dep1.1111.js': ['./shared.3333.js'],
      '/_astro/nested/dep2.2222.js': ['../entryA.aaaa.js'],
      '/_astro/shared.3333.js': [],
    }

    const result = injectModulePreloadsIntoHtml(html, asset => graph[asset] ?? [])

    expect(result).toBe([
      '<!doctype html><html><head>',
      '<link rel="modulepreload" href="/_astro/existing.1111.js">',
      '<link rel="modulepreload" href="/_astro/entryA.aaaa.js">',
      '<link rel="modulepreload" href="/_astro/entryB.bbbb.js">',
      '<link rel="modulepreload" href="/_astro/dep1.1111.js">',
      '<link rel="modulepreload" href="/_astro/nested/dep2.2222.js">',
      '<link rel="modulepreload" href="/_astro/shared.3333.js">',
      '</head><body>',
      '<script src="/_astro/entryA.aaaa.js" type="module"></script>',
      '<script type="module" src="/_astro/entryB.bbbb.js"></script>',
      '<script type="module">console.log("inline")</script>',
      '</body></html>',
    ].join(''))
  })

  it('returns html unchanged when no external _astro module scripts exist', () => {
    const html = '<!doctype html><html><head></head><body><script type="module">1</script></body></html>'
    expect(injectModulePreloadsIntoHtml(html, () => ['./ignored.js'])).toBe(html)
  })

  it('inserts modulepreloads right after the early image preload ahead of inline styles', () => {
    const html = [
      '<!doctype html><html><head>',
      '<meta charset="utf-8">',
      '<link rel="preload" as="image" href="/_astro/hero.webp" fetchpriority="high">',
      '<style>body{margin:0}</style>',
      '</head><body>',
      '<script type="module" src="/_astro/entry.aaaa.js"></script>',
      '</body></html>',
    ].join('')

    const result = injectModulePreloadsIntoHtml(
      html,
      asset => asset === '/_astro/entry.aaaa.js'
        ? ['./chunk.bbbb.js']
        : [],
    )

    expect(result).toBe([
      '<!doctype html><html><head>',
      '<meta charset="utf-8">',
      '<link rel="preload" as="image" href="/_astro/hero.webp" fetchpriority="high">',
      '<link rel="modulepreload" href="/_astro/entry.aaaa.js">',
      '<link rel="modulepreload" href="/_astro/chunk.bbbb.js">',
      '<style>body{margin:0}</style>',
      '</head><body>',
      '<script type="module" src="/_astro/entry.aaaa.js"></script>',
      '</body></html>',
    ].join(''))
  })

  it('falls back to inserting before </head> when no image preload link exists', () => {
    const html = [
      '<!doctype html><html><head>',
      '<link rel="preload" as="font" href="/_astro/font.woff2">',
      '<style>body{margin:0}</style>',
      '</head><body>',
      '<script type="module" src="/_astro/entry.aaaa.js"></script>',
      '</body></html>',
    ].join('')

    const result = injectModulePreloadsIntoHtml(html, () => [])

    expect(result).toBe([
      '<!doctype html><html><head>',
      '<link rel="preload" as="font" href="/_astro/font.woff2">',
      '<style>body{margin:0}</style>',
      '<link rel="modulepreload" href="/_astro/entry.aaaa.js">',
      '</head><body>',
      '<script type="module" src="/_astro/entry.aaaa.js"></script>',
      '</body></html>',
    ].join(''))
  })
})
