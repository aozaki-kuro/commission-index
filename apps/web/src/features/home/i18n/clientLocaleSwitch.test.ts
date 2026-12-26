// @vitest-environment jsdom
import {
  getWebLocalePathname,
  resolveWebLocaleFromPathname,
} from '@config/locales'
import { getHomeLocaleMessages } from '@features/home/i18n/homeLocale'
import { homeUiStore } from '@features/home/store/homeUiStoreCore'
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
    <p data-i18n="update.lastUpdate">Last update:</p>
    <p data-i18n="footer.rightsLine" data-i18n-index="0">Rights</p>
    <p data-i18n="footer.obscuredNames">Obscured</p>
    <p data-i18n="footer.noIndexing">No index</p>
    <p data-i18n="controls.collapsedArchivedSummary" data-i18n-chars="3" data-i18n-commissions="12">3 Archived Characters / 12 commissions</p>
    <span data-i18n="controls.loadArchivedCharacters">Show archived</span>
    <p data-i18n="listing.toBeAnnounced">To be announced ...</p>
    <div data-commission-image="true" data-commission-alt="© 2025 Anon & Crystallize" data-i18n-anon-year="2025">
      <img
        alt="Alice, Anon, 2025/01/02, Part 2"
        data-i18n-alt-char="Alice"
        data-i18n-alt-creator=""
        data-i18n-alt-date="2025/01/02"
        data-i18n-alt-part="2"
      />
    </div>
    <span data-i18n="listing.anonymousCreator">Anon</span>
    <span data-commission-part-label data-commission-part-number="2">Part 2</span>
    <a data-i18n="listing.designLink">Design</a>
    <button
      type="button"
      data-commission-interest-key="unrecorded"
      data-commission-interest-recorded-label="Recorded"
      data-commission-interest-recorded-title="Already recorded"
      title="Record interest in this unpublished commission"
      aria-pressed="false"
    >
      <span data-commission-interest-label>Want this</span>
    </button>
    <button
      type="button"
      data-commission-interest-key="recorded"
      data-commission-interest-recorded-label="Recorded"
      data-commission-interest-recorded-title="Already recorded"
      title="Already recorded"
      aria-pressed="true"
      disabled
    >
      <span data-commission-interest-label>Recorded</span>
    </button>
  `
}

describe('in-place locale switching', () => {
  beforeEach(() => {
    homeUiStore.reset()
    window.history.replaceState(null, '', '/')
    mountSampleHomeDom()
  })

  afterEach(() => {
    homeUiStore.reset()
    vi.restoreAllMocks()
  })

  it('resolves and formats locale pathnames consistently', () => {
    expect(getWebLocalePathname('en')).toBe('/')
    expect(getWebLocalePathname('zh-tw')).toBe('/zh-tw/')
    expect(getWebLocalePathname('ja')).toBe('/ja/')

    expect(resolveWebLocaleFromPathname('/')).toBe('en')
    expect(resolveWebLocaleFromPathname('/ja')).toBe('ja')
    expect(resolveWebLocaleFromPathname('/ja/')).toBe('ja')
    expect(resolveWebLocaleFromPathname('/zh-tw/')).toBe('zh-tw')
    expect(resolveWebLocaleFromPathname('/unknown/')).toBe('en')

    expect(buildLocaleUrl('ja', 'https://crystallize.cc/?view=timeline&q=alice#sec-1')).toBe(
      '/ja/?view=timeline&q=alice#sec-1',
    )
    expect(buildLocaleUrl('en', 'https://crystallize.cc/zh-tw/?q=rain')).toBe('/?q=rain')
  })

  it('patches static DOM nodes, head metadata, image alts, interest buttons, and store in place', () => {
    const imgBefore = document.querySelector('img')
    applyHomeLocaleToDocument('ja', document)

    const ja = getHomeLocaleMessages('ja')
    expect(document.documentElement.lang).toBe(ja.lang)
    expect(document.title).toBe(ja.meta.title)
    expect(document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href).toBe(
      'https://crystallize.cc/ja/',
    )
    expect(document.querySelector<HTMLMetaElement>('meta[name="description"]')?.content).toBe(
      ja.meta.description,
    )
    expect(homeUiStore.getSnapshot().locale).toBe('ja')
    expect(homeUiStore.getSnapshot().localeMessages).toBe(ja)

    // Same <img> node stays mounted with zero DOM teardown.
    expect(document.querySelector('img')).toBe(imgBefore)
    expect(document.querySelector('h1')?.textContent).toBe(ja.description.heading)
    expect(
      document.querySelector('[data-mobile-hamburger-inline-toggle]')?.getAttribute('aria-label'),
    ).toBe(ja.controls.openNavigationMenu)
    expect(document.querySelector('[data-i18n="update.totalCommissions"]')?.textContent).toBe(
      `${ja.update.formatTotalCommissions(150)} 🎉`,
    )
    expect(document.querySelector('[data-i18n="controls.collapsedArchivedSummary"]')?.textContent).toBe(
      ja.controls.formatCollapsedArchivedSummary(3, 12),
    )
    expect(document.querySelector('[data-commission-image]')?.getAttribute('data-commission-alt')).toBe(
      `© 2025 ${ja.listing.anonymousCreator} & Crystallize`,
    )
    expect(document.querySelector('img')?.alt).toBe(
      `Alice, ${ja.listing.anonymousCreator}, 2025/01/02, ${ja.listing.formatPartLabel(2)}`,
    )
    expect(document.querySelector('[data-commission-part-label]')?.textContent).toBe(
      ja.listing.formatPartLabel(2),
    )
    expect(document.querySelector('[data-i18n="listing.designLink"]')?.textContent).toBe(
      ja.listing.designLink,
    )

    const unrecordedBtn = document.querySelector<HTMLButtonElement>('[data-commission-interest-key="unrecorded"]')!
    expect(unrecordedBtn.querySelector('[data-commission-interest-label]')?.textContent).toBe(ja.listing.wantThis)
    expect(unrecordedBtn.title).toBe(ja.listing.wantThisTitle)
    expect(unrecordedBtn.dataset.commissionInterestRecordedLabel).toBe(ja.listing.wantThisRecorded)

    const recordedBtn = document.querySelector<HTMLButtonElement>('[data-commission-interest-key="recorded"]')!
    expect(recordedBtn.querySelector('[data-commission-interest-label]')?.textContent).toBe(ja.listing.wantThisRecorded)
    expect(recordedBtn.title).toBe(ja.listing.wantThisRecordedTitle)
  })

  it('pushes locale URL preserving query/hash and syncs back on popstate', async () => {
    window.history.replaceState(null, '', '/?view=timeline&q=alice#top')
    const cleanupPopstate = mountHomeLocalePopstate(window, document)

    const switched = await switchHomeLocale('zh-tw', {
      win: window,
      doc: document,
    })
    expect(switched).toBe(true)
    expect(window.location.pathname).toBe('/zh-tw/')
    expect(window.location.search).toBe('?view=timeline&q=alice')
    expect(window.location.hash).toBe('#top')
    expect(document.documentElement.lang).toBe('zh-Hant-TW')

    // Simulate browser Back to English pathname without pushing a new entry.
    window.history.replaceState(null, '', '/?view=timeline&q=alice#top')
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
    window.history.replaceState(null, '', '/?view=timeline&q=new#sec-2')
    resolveJa()

    expect(await pending).toBe(true)
    expect(window.location.pathname).toBe('/ja/')
    expect(window.location.search).toBe('?view=timeline&q=new')
    expect(window.location.hash).toBe('#sec-2')
  })
})
