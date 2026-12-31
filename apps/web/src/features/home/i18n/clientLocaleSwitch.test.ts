// @vitest-environment jsdom
import { getWebLocalePathname, resolveWebLocaleFromPathname } from '@config/locales'
import { getHomeLocaleMessages, getHomePageTitle } from '@features/home/i18n/homeLocale'
import { homeUiStore } from '@features/home/store/homeUiStoreCore'
import { createDeferred } from '@features/home/testUtils'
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
    <meta property="og:title" content="Commission Index"><meta property="og:description" content="desc"><meta property="og:url" content="https://crystallize.cc/">
    <meta name="twitter:title" content="Commission Index"><meta name="twitter:description" content="desc">
  `
  document.body.innerHTML = `
    <h1 data-i18n="description.heading">Commission Index</h1>
    <p data-i18n="update.totalCommissions" data-i18n-count="150" data-i18n-milestone="true">Currently 150 commissions 🎉</p>
    <p data-i18n="footer.notice">Notice</p>
    <div data-age-gate-bar-anchor="true" data-age-gate-locked-alt="Age-restricted preview">
      <div data-age-gate-bar="true" role="region" aria-label="Age confirmation"></div>
    </div>
    <div id="--------Commissions--------" data-title-character="Commission Index" data-title-timeline="Timeline | Commission Index">
      <img alt="Alice" />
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

  it('resolves locale pathnames and builds view-preserving locale URLs', () => {
    expect([
      getWebLocalePathname('en'),
      getWebLocalePathname('zh-tw'),
      getWebLocalePathname('ja'),
    ]).toEqual(['/', '/zh-tw/', '/ja/'])
    expect([
      resolveWebLocaleFromPathname('/'),
      resolveWebLocaleFromPathname('/ja'),
      resolveWebLocaleFromPathname('/zh-tw/'),
      resolveWebLocaleFromPathname('/unknown/'),
    ]).toEqual(['en', 'ja', 'zh-tw', 'en'])
    expect(buildLocaleUrl('ja', 'https://crystallize.cc/timeline/?q=alice#sec-1')).toBe('/ja/timeline/?q=alice#sec-1')
    expect(buildLocaleUrl('en', 'https://crystallize.cc/zh-tw/?q=rain')).toBe('/?q=rain')
  })

  it('patches static Astro chrome, view-aware head metadata, and store in place without tearing down images', () => {
    const imgBefore = document.querySelector('img')
    applyHomeLocaleToDocument('ja', document)

    const ja = getHomeLocaleMessages('ja')
    expect(document.documentElement.lang).toBe(ja.lang)
    expect(document.title).toBe(ja.meta.title)
    expect(document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href).toBe('https://crystallize.cc/ja/')
    expect(homeUiStore.getSnapshot()).toMatchObject({ locale: 'ja', localeMessages: ja })
    expect(document.querySelector('img')).toBe(imgBefore)
    expect(document.querySelector('[data-i18n="update.totalCommissions"]')?.textContent).toBe(`${ja.update.formatTotalCommissions(150)} 🎉`)
    expect(document.querySelector('[data-age-gate-bar="true"][role="region"]')?.getAttribute('aria-label')).toBe(ja.warning.barAriaLabel)
    expect(document.getElementById('--------Commissions--------')?.dataset.titleTimeline).toBe(getHomePageTitle(ja, 'timeline'))

    window.history.replaceState(null, '', '/zh-tw/timeline/')
    applyHomeLocaleToDocument('zh-tw', document)
    const zhTw = getHomeLocaleMessages('zh-tw')
    expect(document.title).toBe(getHomePageTitle(zhTw, 'timeline'))
    expect(document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href).toBe('https://crystallize.cc/zh-tw/timeline/')
  })

  it('pushes canonical timeline locale URL, syncs back on popstate, and preserves in-flight URL edits', async () => {
    window.history.replaceState(null, '', '/timeline/?q=alice#top')
    const cleanup = mountHomeLocalePopstate(window, document)

    expect(await switchHomeLocale('zh-tw', { win: window, doc: document })).toBe(true)
    expect(`${window.location.pathname}${window.location.search}${window.location.hash}`).toBe('/zh-tw/timeline/?q=alice#top')

    window.history.replaceState(null, '', '/timeline/?q=alice#top')
    window.dispatchEvent(new PopStateEvent('popstate'))
    await vi.waitFor(() => expect(homeUiStore.getSnapshot().locale).toBe('en'))

    // Preserve address edits made while locale chunk is loading.
    window.history.replaceState(null, '', '/?q=old')
    const deferred = createDeferred<typeof import('./clientLocaleSwitch')>()
    const pending = switchHomeLocale('ja', {
      win: window,
      doc: document,
      loadModule: () => deferred.promise,
    })
    window.history.replaceState(null, '', '/timeline/?q=new#sec-2')
    deferred.resolve({ applyHomeLocaleToDocument })
    expect(await pending).toBe(true)
    expect(`${window.location.pathname}${window.location.search}${window.location.hash}`).toBe('/ja/timeline/?q=new#sec-2')
    cleanup()
  })

  it('ignores stale out-of-order resolutions and cancels in-flight switches on current-locale click or same-locale popstate', async () => {
    const first = createDeferred<typeof import('./clientLocaleSwitch')>()
    const p1 = switchHomeLocale('ja', {
      win: window,
      doc: document,
      loadModule: () => first.promise,
    })
    const p2 = switchHomeLocale('zh-tw', {
      win: window,
      doc: document,
      loadModule: () => Promise.resolve({ applyHomeLocaleToDocument }),
    })
    expect(await p2).toBe(true)
    first.resolve({ applyHomeLocaleToDocument })
    expect(await p1).toBe(false)
    expect(homeUiStore.getSnapshot().locale).toBe('zh-tw')

    const cleanup = mountHomeLocalePopstate(window, document)
    const stale = createDeferred<typeof import('./clientLocaleSwitch')>()
    const p3 = switchHomeLocale('ja', {
      win: window,
      doc: document,
      loadModule: () => stale.promise,
    })
    window.dispatchEvent(new PopStateEvent('popstate'))
    stale.resolve({ applyHomeLocaleToDocument })
    expect(await p3).toBe(false)
    expect(homeUiStore.getSnapshot().locale).toBe('zh-tw')
    cleanup()
  })
})
