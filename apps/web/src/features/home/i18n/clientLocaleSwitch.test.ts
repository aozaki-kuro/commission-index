// @vitest-environment jsdom
import {
  getWebLocalePathname,
  resolveWebLocaleFromPathname,
} from '@config/locales'
import { getHomeLocaleMessages, getHomePageTitle } from '@features/home/i18n/homeLocale'
import { homeUiStore } from '@features/home/store/homeUiStoreCore'
import { resetHomeNavigationTransaction } from '@lib/navigation/homeNavigationTransaction'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyHomeLocaleToDocument } from './clientLocaleSwitch'
import { buildLocaleUrl, mountHomeLocalePopstate, switchHomeLocale } from './localeSwitchTrigger'

function mountSampleHomeDom() {
  document.documentElement.lang = 'en'
  document.head.innerHTML = `
    <title>Commission Index</title>
    <meta name="description" content="desc">
    <link rel="canonical" href="https://crystallize.cc/">
    <meta property="og:title" content="Commission Index">
    <meta property="og:description" content="desc">
    <meta property="og:url" content="https://crystallize.cc/">
    <meta name="twitter:title" content="Commission Index">
    <meta name="twitter:description" content="desc">
  `
  document.body.innerHTML = `
    <h1 data-i18n="description.heading">Commission Index</h1>
    <button data-mobile-hamburger-inline-toggle="true" aria-expanded="false" aria-label="Open navigation menu"></button>
    <span data-i18n="description.introductionTitle">Introduction</span>
    <p data-i18n="update.totalCommissions" data-i18n-count="150" data-i18n-milestone="true">Currently 150 commissions 🎉</p>
    <p data-i18n="update.recentUpdates">Recent updates</p>
    <p data-i18n="footer.notice">Notice</p>
    <div data-age-gate-bar-anchor="true" data-age-gate-locked-alt="Age-restricted preview">
      <div data-age-gate-bar="true" role="region" aria-label="Age confirmation"></div>
    </div>
    <div id="--------Commissions--------" data-title-character="Commission Index" data-title-timeline="Timeline | Commission Index">
      <img alt="Alice, Anon, 2025/01/02, Part 2" />
    </div>
  `
}

describe('in-place locale switching', () => {
  beforeEach(() => {
    homeUiStore.reset()
    resetHomeNavigationTransaction()
    window.history.replaceState(null, '', '/')
    mountSampleHomeDom()
  })

  afterEach(() => {
    homeUiStore.reset()
    resetHomeNavigationTransaction()
    vi.restoreAllMocks()
  })

  it('resolves and formats locale pathnames consistently across character and timeline routes', () => {
    expect(getWebLocalePathname('en')).toBe('/')
    expect(getWebLocalePathname('zh-tw')).toBe('/zh-tw/')
    expect(getWebLocalePathname('ja')).toBe('/ja/')

    expect(resolveWebLocaleFromPathname('/')).toBe('en')
    expect(resolveWebLocaleFromPathname('/ja')).toBe('ja')
    expect(resolveWebLocaleFromPathname('/ja/')).toBe('ja')
    expect(resolveWebLocaleFromPathname('/zh-tw/')).toBe('zh-tw')
    expect(resolveWebLocaleFromPathname('/unknown/')).toBe('en')

    expect(buildLocaleUrl('ja', 'https://crystallize.cc/timeline/?q=alice#sec-1')).toBe(
      '/ja/timeline/?q=alice#sec-1',
    )
    expect(buildLocaleUrl('en', 'https://crystallize.cc/zh-tw/?q=rain')).toBe('/?q=rain')
  })

  it('patches static Astro chrome, view-aware head metadata, and store in place without tearing down images', () => {
    const imgBefore = document.querySelector('img')
    applyHomeLocaleToDocument('ja', document)

    const ja = getHomeLocaleMessages('ja')
    expect(document.documentElement.lang).toBe(ja.lang)
    expect(document.title).toBe(ja.meta.title)
    expect(document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href).toBe(
      'https://crystallize.cc/ja/',
    )
    expect(document.querySelector<HTMLMetaElement>('meta[property="og:url"]')?.content).toBe(
      'https://crystallize.cc/ja/',
    )
    expect(document.querySelector<HTMLMetaElement>('meta[name="description"]')?.content).toBe(
      ja.meta.description,
    )
    expect(homeUiStore.getSnapshot().locale).toBe('ja')
    expect(homeUiStore.getSnapshot().localeMessages).toBe(ja)

    // Same <img> node stays mounted with zero DOM teardown (React owns card i18n via homeUiStore).
    expect(document.querySelector('img')).toBe(imgBefore)
    expect(document.querySelector('h1')?.textContent).toBe(ja.description.heading)
    expect(
      document.querySelector('[data-mobile-hamburger-inline-toggle]')?.getAttribute('aria-label'),
    ).toBe(ja.controls.openNavigationMenu)
    expect(document.querySelector('[data-i18n="update.totalCommissions"]')?.textContent).toBe(
      `${ja.update.formatTotalCommissions(150)} 🎉`,
    )
    expect(document.querySelector('[data-i18n="update.recentUpdates"]')?.textContent).toBe(
      ja.update.recentUpdates,
    )
    expect(document.querySelector('[data-i18n="footer.notice"]')?.textContent).toBe(
      ja.footer.notice,
    )
    expect(document.getElementById('--------Commissions--------')?.dataset.titleTimeline).toBe(
      getHomePageTitle(ja, 'timeline'),
    )
    expect(document.querySelector('[data-age-gate-bar="true"][role="region"]')?.getAttribute('aria-label')).toBe(
      ja.warning.barAriaLabel,
    )
    expect(document.querySelector('[data-age-gate-bar-anchor="true"]')?.getAttribute('data-age-gate-locked-alt')).toBe(
      ja.warning.lockedPreviewAlt,
    )

    // Timeline route updates canonical, og:url, and timeline page title.
    window.history.replaceState(null, '', '/zh-tw/timeline/')
    applyHomeLocaleToDocument('zh-tw', document)
    const zhTw = getHomeLocaleMessages('zh-tw')
    expect(document.title).toBe(getHomePageTitle(zhTw, 'timeline'))
    expect(document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href).toBe(
      'https://crystallize.cc/zh-tw/timeline/',
    )
    expect(document.querySelector<HTMLMetaElement>('meta[property="og:url"]')?.content).toBe(
      'https://crystallize.cc/zh-tw/timeline/',
    )
  })

  it('pushes canonical timeline locale URL preserving query/hash and syncs back on popstate', async () => {
    window.history.replaceState(null, '', '/timeline/?q=alice#top')
    const cleanupPopstate = mountHomeLocalePopstate(window, document)

    const switched = await switchHomeLocale('zh-tw', {
      win: window,
      doc: document,
    })
    expect(switched).toBe(true)
    expect(window.location.pathname).toBe('/zh-tw/timeline/')
    expect(window.location.search).toBe('?q=alice')
    expect(window.location.hash).toBe('#top')
    expect(document.documentElement.lang).toBe('zh-Hant-TW')

    // Simulate browser Back to English timeline pathname without pushing a new entry.
    window.history.replaceState(null, '', '/timeline/?q=alice#top')
    window.dispatchEvent(new PopStateEvent('popstate'))
    await vi.waitFor(() => {
      expect(homeUiStore.getSnapshot().locale).toBe('en')
    })
    expect(document.documentElement.lang).toBe('en')
    expect(document.querySelector('h1')?.textContent).toBe('Commission Index')

    cleanupPopstate()
  })

  it('ignores stale out-of-order async locale resolutions during rapid clicks', async () => {
    let resolveFirst!: () => void
    const firstPromise = new Promise<typeof import('./clientLocaleSwitch')>((resolve) => {
      resolveFirst = () => resolve({ applyHomeLocaleToDocument })
    })

    const firstSwitch = switchHomeLocale('ja', {
      win: window,
      doc: document,
      loadModule: () => firstPromise,
    })
    const secondSwitch = switchHomeLocale('zh-tw', {
      win: window,
      doc: document,
      loadModule: () => Promise.resolve({ applyHomeLocaleToDocument }),
    })

    expect(await secondSwitch).toBe(true)
    expect(homeUiStore.getSnapshot().locale).toBe('zh-tw')

    resolveFirst()
    expect(await firstSwitch).toBe(false)
    expect(homeUiStore.getSnapshot().locale).toBe('zh-tw')
    expect(window.location.pathname).toBe('/zh-tw/')
  })

  it('cancels an in-flight switch when clicking back to the current locale or receiving a same-locale popstate', async () => {
    let resolveJa!: () => void
    const jaPromise = new Promise<typeof import('./clientLocaleSwitch')>((resolve) => {
      resolveJa = () => resolve({ applyHomeLocaleToDocument })
    })

    const inFlightJa = switchHomeLocale('ja', {
      win: window,
      doc: document,
      loadModule: () => jaPromise,
    })

    // User cancels by clicking current English locale before the Japanese chunk finishes loading.
    expect(await switchHomeLocale('en', { win: window, doc: document })).toBe(true)

    resolveJa()
    expect(await inFlightJa).toBe(false)
    expect(homeUiStore.getSnapshot().locale).toBe('en')
    expect(window.location.pathname).toBe('/')

    // Same-locale popstate while another switch is in flight must also invalidate the stale switch.
    const cleanupPopstate = mountHomeLocalePopstate(window, document)
    let resolveZh!: () => void
    const zhPromise = new Promise<typeof import('./clientLocaleSwitch')>((resolve) => {
      resolveZh = () => resolve({ applyHomeLocaleToDocument })
    })
    const inFlightZh = switchHomeLocale('zh-tw', {
      win: window,
      doc: document,
      loadModule: () => zhPromise,
    })
    window.dispatchEvent(new PopStateEvent('popstate'))
    resolveZh()
    expect(await inFlightZh).toBe(false)
    expect(homeUiStore.getSnapshot().locale).toBe('en')
    cleanupPopstate()
  })

  it('preserves query/hash updates made while the locale chunk is loading', async () => {
    window.history.replaceState(null, '', '/?q=old')
    let resolveJa!: () => void
    const jaPromise = new Promise<typeof import('./clientLocaleSwitch')>((resolve) => {
      resolveJa = () => resolve({ applyHomeLocaleToDocument })
    })

    const pending = switchHomeLocale('ja', {
      win: window,
      doc: document,
      loadModule: () => jaPromise,
    })

    // Address changes while chunk is still in flight.
    window.history.replaceState(null, '', '/timeline/?q=new#sec-2')
    resolveJa()

    expect(await pending).toBe(true)
    expect(window.location.pathname).toBe('/ja/timeline/')
    expect(window.location.search).toBe('?q=new')
    expect(window.location.hash).toBe('#sec-2')
  })
})
