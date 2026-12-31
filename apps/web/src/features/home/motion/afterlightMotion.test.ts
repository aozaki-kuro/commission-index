// @vitest-environment jsdom
import type { FakeAnimationHandle } from '@features/home/testUtils'
import { COMMISSION_LIST_COMMITTED_EVENT, COMMISSION_LIST_ROOT_ID } from '@features/home/listing/listingConstants'
import { attachMockAnimate, createFakeAnimation, makeMockRect } from '@features/home/testUtils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  animateCommissionPanelEnter,
  animateThemeGlyphFlip,
  runAfterlightViewTransition,
  waitForCommissionListCommit,
} from './afterlightCoreMotion'
import {
  createArchivedDirectoryFlipController,
  createIndexArchivedFlipController,
} from './afterlightFlipMotion'
import {
  animateSearchPanelTransition,
  consumeOpeningPlateFlipSuppression,
  createOpeningPlateFlipController,
  suppressNextOpeningPlateFlip,
} from './afterlightSearchMotion'

function mockReducedMotion(reduced: boolean) {
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
    matches: query.includes('prefers-reduced-motion: reduce')
      ? reduced
      : false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })))
}

async function finishAll(items: FakeAnimationHandle[]) {
  for (const item of items) item.finish()
  await Promise.resolve()
  await Promise.resolve()
}

describe('afterlightMotion', () => {
  beforeEach(() => {
    document.body.innerHTML = ''
    delete document.documentElement.dataset.vtKind
    mockReducedMotion(false)
  })

  afterEach(() => {
    document.body.innerHTML = ''
    delete document.documentElement.dataset.vtKind
    Reflect.deleteProperty(document, 'startViewTransition')
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('runs update synchronously when startViewTransition is unavailable or reduced motion is enabled', async () => {
    const order: string[] = []
    const res = runAfterlightViewTransition({
      kind: 'theme',
      update: () => { order.push('update') },
      onReady: () => order.push('ready'),
      onFinished: () => order.push('finished'),
    })
    expect(res.usedViewTransition).toBe(false)
    expect(order).toEqual(['update'])
    expect(document.documentElement.dataset.vtKind).toBeUndefined()
    await res.finished
    expect(order).toEqual(['update', 'ready', 'finished'])

    mockReducedMotion(true)
    const startVt = vi.fn()
    Object.defineProperty(document, 'startViewTransition', { configurable: true, value: startVt })
    const reducedRes = runAfterlightViewTransition({
      kind: 'view-switch',
      update: () => {
        order.push('reduced')
      },
    })
    expect(reducedRes.usedViewTransition).toBe(false)
    expect(startVt).not.toHaveBeenCalled()
    expect(order).toContain('reduced')
  })

  it('scopes html[data-vt-kind], cleans up on finish, and skips superseded transitions safely', async () => {
    const transitions: Array<{ skipTransition: ReturnType<typeof vi.fn>, resolveReady: () => void, resolveFinished: () => void }> = []
    Object.defineProperty(document, 'startViewTransition', {
      configurable: true,
      value: vi.fn((cb: () => void | Promise<void>) => {
        let resolveReady!: () => void
        let resolveFinished!: () => void
        const ready = new Promise<void>((r) => {
          resolveReady = r
        })
        const finished = new Promise<void>((r) => {
          resolveFinished = r
        })
        const skipTransition = vi.fn()
        transitions.push({ skipTransition, resolveReady, resolveFinished })
        return {
          ready,
          finished,
          updateCallbackDone: Promise.resolve(cb()),
          skipTransition,
        }
      }),
    })

    const onReady2 = vi.fn()
    const first = runAfterlightViewTransition({
      kind: 'theme',
      update: () => {},
    })
    expect(first.usedViewTransition).toBe(true)
    expect(document.documentElement.dataset.vtKind).toBe('theme')

    const second = runAfterlightViewTransition({
      kind: 'locale',
      update: () => {},
      onReady: onReady2,
    })
    expect(transitions[0]?.skipTransition).toHaveBeenCalledOnce()
    expect(document.documentElement.dataset.vtKind).toBe('locale')

    transitions[0]?.resolveFinished()
    await first.finished
    expect(document.documentElement.dataset.vtKind).toBe('locale')

    transitions[1]?.resolveReady()
    await Promise.resolve()
    expect(onReady2).toHaveBeenCalledOnce()
    transitions[1]?.resolveFinished()
    await second.finished
    expect(document.documentElement.dataset.vtKind).toBeUndefined()
  })

  it('waits for matching COMMISSION_LIST_COMMITTED_EVENT when hydrated and resolves immediately when unhydrated', async () => {
    document.body.innerHTML = `<div id="${COMMISSION_LIST_ROOT_ID}"></div>`
    await expect(waitForCommissionListCommit(window, document, 'timeline')).resolves.toBeUndefined()

    const listRoot = document.getElementById(COMMISSION_LIST_ROOT_ID)!
    listRoot.dataset.commissionListHydrated = 'true'
    let resolved = false
    const pending = waitForCommissionListCommit(window, document, 'timeline', 500).then(() => {
      resolved = true
    })

    window.dispatchEvent(new CustomEvent(COMMISSION_LIST_COMMITTED_EVENT, {
      detail: { viewMode: 'character' },
    }))
    await Promise.resolve()
    await Promise.resolve()
    expect(resolved).toBe(false)

    window.dispatchEvent(new CustomEvent(COMMISSION_LIST_COMMITTED_EVENT, {
      detail: { viewMode: 'timeline' },
    }))
    await pending
    expect(resolved).toBe(true)
  })

  it('runs GPU-only WAAPI FLIP for archived directory expand/collapse and mid-flight reversal', async () => {
    document.body.innerHTML = `
      <section id="directory">
        <nav class="dir-modes"></nav>
        <div id="dir-archived-list" hidden></div>
        <div class="dir-floor"></div>
      </section>
      <div id="commission-search"></div>
      <div data-home-scroll-restore-shell="true"></div>
      <footer class="colophon-footer"></footer>
    `
    const dirModes = document.querySelector<HTMLElement>('.dir-modes')!
    const list = document.getElementById('dir-archived-list')!
    const dirFloor = document.querySelector<HTMLElement>('.dir-floor')!
    const created: FakeAnimationHandle[] = []
    for (const el of [
      dirModes,
      list,
      dirFloor,
      document.getElementById('commission-search')!,
      document.querySelector<HTMLElement>('[data-home-scroll-restore-shell]')!,
      document.querySelector<HTMLElement>('.colophon-footer')!,
    ]) {
      attachMockAnimate(el, created)
    }

    let visualTopOverride: number | null = null
    vi.spyOn(dirFloor, 'getBoundingClientRect').mockImplementation(() =>
      makeMockRect(visualTopOverride ?? (list.hidden ? 200 : 280), 1))

    const controller = createArchivedDirectoryFlipController({ listId: 'dir-archived-list' })
    controller.toggle(true)
    expect(list.hidden).toBe(false)
    expect(dirModes.animate).not.toHaveBeenCalled()
    expect(created).toHaveLength(5)
    await finishAll(created)

    const collapseStart = created.length
    controller.toggle(false)
    expect(list.hidden).toBe(false)
    await finishAll(created.slice(collapseStart))
    expect(list.hidden).toBe(true)

    // Mid-flight reversal from halfway (`visualTop = 240`) glides smoothly from `-40px` -> `0`.
    const reopenStart = created.length
    controller.toggle(true)
    await finishAll(created.slice(reopenStart))
    const midStart = created.length
    controller.toggle(false)
    const midAnims = created.slice(midStart)
    visualTopOverride = 240
    const callsBefore = (dirFloor.animate as ReturnType<typeof vi.fn>).mock.calls.length
    midAnims[0]!.cancel.mockImplementation(() => {
      visualTopOverride = null
    })

    controller.toggle(true)
    expect(midAnims[0]!.cancel).toHaveBeenCalled()
    expect((dirFloor.animate as ReturnType<typeof vi.fn>).mock.calls[callsBefore]?.[0]).toEqual([
      { transform: 'translateY(-40px)' },
      { transform: 'translateY(0)' },
    ])
    await finishAll(midAnims)
    expect(list.hidden).toBe(false)
  })

  it('runs GPU counter-translated curtain for #index-archived-list with focus evacuation, inert during collapse, and reduced-motion bypass', async () => {
    document.body.innerHTML = `
      <dialog id="index-dialog" open>
        <div class="index-sheet-top"></div>
        <nav class="index-sheet-modes"></nav>
        <div id="index-names-character"></div>
        <div id="index-archived-annex">
          <button id="index-archived-toggle" type="button" data-toggle-index-archived="true"></button>
          <div id="index-archived-list" hidden>
            <div data-index-archived-content="true"><a id="index-archived-link" href="#orion">Orion</a></div>
          </div>
        </div>
        <div class="index-sheet-foot"></div>
      </dialog>
    `
    const dialog = document.getElementById('index-dialog')!
    const annex = document.getElementById('index-archived-annex')!
    const clip = document.getElementById('index-archived-list')!
    const content = clip.querySelector<HTMLElement>('[data-index-archived-content="true"]')!
    const foot = dialog.querySelector<HTMLElement>('.index-sheet-foot')!
    const created: FakeAnimationHandle[] = []
    for (const el of [
      dialog,
      dialog.querySelector<HTMLElement>('.index-sheet-top')!,
      dialog.querySelector<HTMLElement>('.index-sheet-modes')!,
      document.getElementById('index-names-character')!,
      annex,
      clip,
      content,
      foot,
    ]) {
      attachMockAnimate(el, created)
    }

    let mobileAdaptive = false
    vi.spyOn(dialog, 'getBoundingClientRect').mockImplementation(() => makeMockRect(0, mobileAdaptive
      ? (clip.hidden ? 340 : 500)
      : 800))
    vi.spyOn(clip, 'getBoundingClientRect').mockImplementation(() => makeMockRect(260, clip.hidden ? 0 : 160))
    vi.spyOn(foot, 'getBoundingClientRect').mockImplementation(() => makeMockRect(mobileAdaptive
      ? (clip.hidden ? 280 : 440)
      : 740, 48))

    const controller = createIndexArchivedFlipController({ dialogId: 'index-dialog', listId: 'index-archived-list' })

    // Desktop constant-height sidebar: dialog & annex untouched; clip/content counter-translate.
    controller.toggle(true)
    expect(clip.hidden).toBe(false)
    expect(clip.dataset.animating).toBe('true')
    expect(dialog.animate).not.toHaveBeenCalled()
    expect(annex.animate).not.toHaveBeenCalled()
    expect((clip.animate as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]).toEqual([
      { transform: 'translateY(-160px)' },
      { transform: 'translateY(0)' },
    ])
    expect((content.animate as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]).toEqual([
      { transform: 'translateY(160px)' },
      { transform: 'translateY(0)' },
    ])
    await finishAll(created)
    expect(clip.dataset.animating).toBeUndefined()

    // Collapse evacuates focus, marks list inert during exit, then clears hidden & inert.
    const archivedLink = document.getElementById('index-archived-link')!
    const toggleBtn = document.getElementById('index-archived-toggle')!
    archivedLink.focus()
    const collapseStart = created.length
    controller.toggle(false)
    expect(document.activeElement).toBe(toggleBtn)
    expect(clip.hidden).toBe(false)
    expect(clip.hasAttribute('inert')).toBe(true)
    await finishAll(created.slice(collapseStart))
    expect(clip.hidden).toBe(true)
    expect(clip.hasAttribute('inert')).toBe(false)

    // Mobile adaptive sheet: dialog grows +160px and top carriers counter-translate +160px.
    mobileAdaptive = true
    const mobileStart = created.length
    controller.toggle(true)
    expect(dialog.dataset.archivedAnimating).toBe('true')
    expect(dialog.animate).toHaveBeenCalledOnce()
    expect(annex.animate).toHaveBeenCalledOnce()
    // Reversing mid-flight cancels prior animations cleanly.
    controller.toggle(false)
    expect(created[mobileStart]!.cancel).toHaveBeenCalled()
    await finishAll(created.slice(mobileStart))
    expect(clip.hidden).toBe(true)
    expect(dialog.dataset.archivedAnimating).toBeUndefined()

    // Reduced motion toggles synchronously with zero WAAPI calls and still evacuates focus.
    mockReducedMotion(true)
    const countBefore = created.length
    controller.toggle(true)
    expect(clip.hidden).toBe(false)
    archivedLink.focus()
    controller.toggle(false)
    expect(document.activeElement).toBe(toggleBtn)
    expect(clip.hidden).toBe(true)
    expect(created).toHaveLength(countBefore)
  })

  it('animates theme glyph flip and incoming panel while guarding viewMode and reduced motion', () => {
    document.body.innerHTML = `
      <button id="theme-corner-btn"><span class="theme-glyph">◐</span></button>
      <div data-commission-view-panel="timeline" data-commission-view-active="true"></div>
    `
    const glyph = document.querySelector<HTMLElement>('.theme-glyph')!
    const panel = document.querySelector<HTMLElement>('[data-commission-view-panel]')!
    const glyphSpy = vi.fn(() => createFakeAnimation().anim)
    const panelSpy = vi.fn(() => createFakeAnimation().anim)
    glyph.animate = glyphSpy
    glyph.getAnimations = vi.fn(() => [])
    panel.animate = panelSpy
    panel.getAnimations = vi.fn(() => [])

    animateThemeGlyphFlip(true)
    animateCommissionPanelEnter('character')
    expect(panelSpy).not.toHaveBeenCalled()
    animateCommissionPanelEnter('timeline')
    expect(glyphSpy).toHaveBeenCalledOnce()
    expect(panelSpy).toHaveBeenCalledOnce()

    mockReducedMotion(true)
    animateThemeGlyphFlip(false)
    animateCommissionPanelEnter('timeline')
    animateSearchPanelTransition('timeline')
    expect(glyphSpy).toHaveBeenCalledOnce()
    expect(panelSpy).toHaveBeenCalledOnce()
  })

  it('runs GPU-only WAAPI FLIP for #opening-plate, reverses mid-flight, compensates off-screen scrollBy, and consumes suppression once', async () => {
    document.body.innerHTML = `
      <div id="opening-plate"><figure class="exhibit-plate"></figure></div>
      <section id="directory"></section>
      <div id="commission-search"></div>
      <div data-home-scroll-restore-shell="true"></div>
      <footer class="colophon-footer"></footer>
    `
    const plate = document.getElementById('opening-plate')!
    const directory = document.getElementById('directory')!
    const created: FakeAnimationHandle[] = []
    for (const el of [
      plate,
      directory,
      document.getElementById('commission-search')!,
      document.querySelector<HTMLElement>('[data-home-scroll-restore-shell]')!,
      document.querySelector<HTMLElement>('.colophon-footer')!,
    ]) {
      attachMockAnimate(el, created)
    }

    let plateTop = 140
    let dirOverride: number | null = null
    vi.spyOn(plate, 'getBoundingClientRect').mockImplementation(() => makeMockRect(plateTop, plate.hidden ? 0 : 260, 640))
    vi.spyOn(directory, 'getBoundingClientRect').mockImplementation(() => makeMockRect(dirOverride ?? (plate.hidden ? 140 : 400), 80, 640))

    const controller = createOpeningPlateFlipController()
    controller.setHidden(true)
    expect(plate.hidden).toBe(false)
    expect(created).toHaveLength(5)
    await finishAll(created)
    expect(plate.hidden).toBe(true)

    const expandStart = created.length
    controller.setHidden(false)
    expect(plate.hidden).toBe(false)
    expect((directory.animate as ReturnType<typeof vi.fn>).mock.calls[1]?.[0]).toEqual([
      { transform: 'translateY(-260px)' },
      { transform: 'translateY(0)' },
    ])
    await finishAll(created.slice(expandStart))

    // Mid-flight reversal from halfway (`dirOverride = 270`).
    const midStart = created.length
    controller.setHidden(true)
    const midAnims = created.slice(midStart)
    dirOverride = 270
    const callsBefore = (directory.animate as ReturnType<typeof vi.fn>).mock.calls.length
    midAnims[0]!.cancel.mockImplementation(() => {
      dirOverride = null
    })
    const revStart = created.length
    controller.setHidden(false)
    expect(midAnims[0]!.cancel).toHaveBeenCalled()
    expect((directory.animate as ReturnType<typeof vi.fn>).mock.calls[callsBefore]?.[0]).toEqual([
      { transform: 'translateY(-130px)' },
      { transform: 'translateY(0)' },
    ])
    await finishAll(created.slice(revStart))

    // Off-screen guard skips FLIP and compensates scrollBy (including under reduced motion).
    const scrollBySpy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})
    const callsBeforeOffscreen = (plate.animate as ReturnType<typeof vi.fn>).mock.calls.length
    plateTop = -400
    controller.setHidden(true)
    expect(plate.hidden).toBe(true)
    expect((plate.animate as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(callsBeforeOffscreen)
    expect(scrollBySpy).toHaveBeenCalledWith(0, -260)

    vi.spyOn(directory, 'getBoundingClientRect').mockImplementation(() => makeMockRect(plate.hidden
      ? -300
      : -40, 80, 640))
    mockReducedMotion(true)
    scrollBySpy.mockClear()
    controller.setHidden(false)
    expect(plate.hidden).toBe(false)
    expect(scrollBySpy).toHaveBeenCalledWith(0, 260)

    expect(consumeOpeningPlateFlipSuppression(document)).toBe(false)
    suppressNextOpeningPlateFlip(document)
    expect(consumeOpeningPlateFlipSuppression(document)).toBe(true)
    expect(consumeOpeningPlateFlipSuppression(document)).toBe(false)
  })
})
