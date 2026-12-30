// @vitest-environment jsdom
import { COMMISSION_LIST_COMMITTED_EVENT, COMMISSION_LIST_ROOT_ID } from '@features/home/listing/listingConstants'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  animateCommissionPanelEnter,
  animateSearchPanelTransition,
  animateThemeGlyphFlip,
  consumeOpeningPlateFlipSuppression,
  createArchivedDirectoryFlipController,
  createIndexArchivedFlipController,
  createOpeningPlateFlipController,
  runAfterlightViewTransition,
  suppressNextOpeningPlateFlip,
  waitForCommissionListCommit,
} from './afterlightMotion'

function mockReducedMotion(reduced: boolean) {
  vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
    matches: query.includes('prefers-reduced-motion: reduce')
      ? reduced
      : false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })))
}

function createFakeAnimation() {
  let resolveFinished!: () => void
  const finished = new Promise<void>((resolve) => {
    resolveFinished = resolve
  })
  const cancel = vi.fn()
  return {
    anim: { finished, cancel } as unknown as Animation,
    finish: () => resolveFinished(),
    cancel,
  }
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
      update: () => {
        order.push('update')
      },
      onReady: () => order.push('ready'),
      onFinished: () => order.push('finished'),
    })

    expect(res.usedViewTransition).toBe(false)
    expect(order).toEqual(['update'])
    expect(document.documentElement.dataset.vtKind).toBeUndefined()
    await res.finished
    expect(order).toEqual(['update', 'ready', 'finished'])

    // Even with startViewTransition available, reduced motion must bypass it synchronously.
    mockReducedMotion(true)
    const startVt = vi.fn()
    Object.defineProperty(document, 'startViewTransition', {
      configurable: true,
      value: startVt,
    })
    const reducedRes = runAfterlightViewTransition({
      kind: 'view-switch',
      update: () => {
        order.push('reduced-update')
      },
    })
    expect(reducedRes.usedViewTransition).toBe(false)
    expect(startVt).not.toHaveBeenCalled()
    expect(order).toContain('reduced-update')
  })

  it('scopes html[data-vt-kind], cleans up on finish, and skips superseded transitions safely', async () => {
    const transitions: Array<{
      skipTransition: ReturnType<typeof vi.fn>
      resolveReady: () => void
      resolveFinished: () => void
    }> = []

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
        const updateCallbackDone = Promise.resolve(cb())
        const skipTransition = vi.fn()
        transitions.push({ skipTransition, resolveReady, resolveFinished })
        return {
          ready,
          finished,
          updateCallbackDone,
          skipTransition,
        }
      }),
    })

    const onReady1 = vi.fn()
    const first = runAfterlightViewTransition({
      kind: 'theme',
      update: () => {},
      onReady: onReady1,
    })
    expect(first.usedViewTransition).toBe(true)
    expect(document.documentElement.dataset.vtKind).toBe('theme')

    // Start a second transition before the first finishes: first must be skipped, vtKind switches cleanly.
    const onReady2 = vi.fn()
    const second = runAfterlightViewTransition({
      kind: 'locale',
      update: () => {},
      onReady: onReady2,
    })
    expect(transitions[0]?.skipTransition).toHaveBeenCalledOnce()
    expect(document.documentElement.dataset.vtKind).toBe('locale')

    // Settling the superseded first transition must NOT remove the second transition's vtKind.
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

    // Mismatched viewMode should not settle the promise.
    window.dispatchEvent(new CustomEvent(COMMISSION_LIST_COMMITTED_EVENT, {
      detail: { viewMode: 'character' },
    }))
    await Promise.resolve()
    await Promise.resolve()
    expect(resolved).toBe(false)

    // Matching viewMode settles cleanly after synchronous listeners run.
    window.dispatchEvent(new CustomEvent(COMMISSION_LIST_COMMITTED_EVENT, {
      detail: { viewMode: 'timeline' },
    }))
    await pending
    expect(resolved).toBe(true)
  })

  it('runs GPU-only WAAPI FLIP for archived directory expand/collapse (including filter-band) and continues smoothly on mid-flight reversal', async () => {
    document.body.innerHTML = `
      <section id="directory">
        <div class="dir-tools"></div>
        <nav class="dir-modes"></nav>
        <div id="dir-names-character"></div>
        <div id="dir-archived-list" hidden></div>
        <div class="dir-floor" aria-hidden="true"></div>
      </section>
      <div id="commission-search" class="filter-band" data-active="true"></div>
      <div data-home-scroll-restore-shell="true"></div>
      <footer class="colophon-footer"></footer>
    `
    const dirTools = document.querySelector<HTMLElement>('#directory .dir-tools')!
    const dirModes = document.querySelector<HTMLElement>('#directory .dir-modes')!
    const list = document.getElementById('dir-archived-list')!
    const dirFloor = document.querySelector<HTMLElement>('#directory .dir-floor')!
    const filterBand = document.getElementById('commission-search')!
    const shell = document.querySelector<HTMLElement>('[data-home-scroll-restore-shell="true"]')!
    const footer = document.querySelector<HTMLElement>('.colophon-footer')!

    const created: ReturnType<typeof createFakeAnimation>[] = []
    const attachMockAnimate = (el: HTMLElement) => {
      el.animate = vi.fn((keyframes) => {
        // Ensure FLIP never animates layout height.
        for (const frame of keyframes as Array<Record<string, unknown>>) {
          expect(frame).not.toHaveProperty('height')
          expect(frame).not.toHaveProperty('blockSize')
        }
        const fake = createFakeAnimation()
        created.push(fake)
        return fake.anim
      })
    }
    attachMockAnimate(dirTools)
    attachMockAnimate(dirModes)
    attachMockAnimate(list)
    attachMockAnimate(dirFloor)
    attachMockAnimate(filterBand)
    attachMockAnimate(shell)
    attachMockAnimate(footer)

    // Simulate dirFloor shifting down 80px when #dir-archived-list is unhidden, or mid-flight visual top.
    let visualTopOverride: number | null = null
    vi.spyOn(dirFloor, 'getBoundingClientRect').mockImplementation(() => {
      const top = visualTopOverride ?? (list.hidden ? 200 : 280)
      return {
        top,
        bottom: top + 1,
        left: 0,
        right: 390,
        width: 390,
        height: 1,
        x: 0,
        y: top,
        toJSON: () => ({}),
      }
    })

    const controller = createArchivedDirectoryFlipController({ listId: 'dir-archived-list' })

    // Expand animates list + all 4 followers (dirFloor, #commission-search, shell, footer)
    // while .dir-tools and .dir-modes stay completely motionless.
    controller.toggle(true)
    expect(list.hidden).toBe(false)
    expect(dirTools.animate).not.toHaveBeenCalled()
    expect(dirModes.animate).not.toHaveBeenCalled()
    expect(list.animate).toHaveBeenCalledOnce()
    expect(dirFloor.animate).toHaveBeenCalledOnce()
    expect(filterBand.animate).toHaveBeenCalledOnce()
    expect(shell.animate).toHaveBeenCalledOnce()
    expect(footer.animate).toHaveBeenCalledOnce()
    for (const item of created) {
      item.finish()
    }
    await Promise.resolve()
    await Promise.resolve()

    // Start collapse -> remains visible during exit animation, hides once animations finish.
    const collapseStartIdx = created.length
    controller.toggle(false)
    expect(list.hidden).toBe(false)
    const collapseAnims = created.slice(collapseStartIdx)
    expect(collapseAnims.length).toBe(5)

    for (const item of collapseAnims) {
      item.finish()
    }
    await Promise.resolve()
    await Promise.resolve()
    expect(list.hidden).toBe(true)

    // Re-expand, start collapse, then interrupt halfway (`visualTop = 240`) with re-expand ->
    // continues smoothly from `-40px` to `0` instead of jumping!
    controller.toggle(true)
    for (const item of created.slice(collapseStartIdx + 5)) {
      item.finish()
    }
    await Promise.resolve()
    await Promise.resolve()

    const interruptedStartIdx = created.length
    controller.toggle(false)
    const interruptedAnims = created.slice(interruptedStartIdx)

    visualTopOverride = 240
    const dirFloorCallsBeforeReverse = (dirFloor.animate as ReturnType<typeof vi.fn>).mock.calls.length
    interruptedAnims[0]!.cancel.mockImplementation(() => {
      // Once WAAPI cancels, layout returns to expanded top (280).
      visualTopOverride = null
    })

    controller.toggle(true)
    expect(interruptedAnims[0]!.cancel).toHaveBeenCalled()
    const reverseKeyframes = (dirFloor.animate as ReturnType<typeof vi.fn>).mock.calls[dirFloorCallsBeforeReverse]?.[0] as Array<Record<string, string>>
    expect(reverseKeyframes?.[0]?.transform).toBe('translateY(-40px)')
    expect(reverseKeyframes?.[1]?.transform).toBe('translateY(0)')
    expect(dirTools.animate).not.toHaveBeenCalled()
    expect(dirModes.animate).not.toHaveBeenCalled()

    for (const item of interruptedAnims) {
      item.finish()
    }
    await Promise.resolve()
    await Promise.resolve()
    expect(list.hidden).toBe(false)
  })

  it('runs GPU counter-translated curtain + adaptive sheet FLIP for #index-archived-list on desktop and mobile with mid-flight reversal', async () => {
    document.body.innerHTML = `
      <dialog id="index-dialog" open>
        <div class="index-sheet-inner">
          <div class="index-sheet-top"></div>
          <nav class="index-sheet-modes"></nav>
          <div class="index-sheet-chapters">
            <div id="index-names-character"></div>
            <div id="index-archived-annex">
              <button id="index-archived-toggle" type="button" data-toggle-index-archived="true" aria-expanded="false"></button>
              <div id="index-archived-list" data-index-archived-clip="true" hidden>
                <div data-index-archived-content="true"><a id="index-archived-link" href="#orion">Orion</a></div>
              </div>
            </div>
          </div>
          <div class="index-sheet-foot"></div>
        </div>
      </dialog>
    `
    const dialog = document.getElementById('index-dialog')!
    const top = dialog.querySelector<HTMLElement>('.index-sheet-top')!
    const modes = dialog.querySelector<HTMLElement>('.index-sheet-modes')!
    const activeNames = document.getElementById('index-names-character')!
    const annex = document.getElementById('index-archived-annex')!
    const clip = document.getElementById('index-archived-list')!
    const content = clip.querySelector<HTMLElement>('[data-index-archived-content="true"]')!
    const foot = dialog.querySelector<HTMLElement>('.index-sheet-foot')!

    const created: ReturnType<typeof createFakeAnimation>[] = []
    const attachMockAnimate = (el: HTMLElement) => {
      el.animate = vi.fn((keyframes) => {
        for (const frame of keyframes as Array<Record<string, unknown>>) {
          expect(frame).not.toHaveProperty('height')
          expect(frame).not.toHaveProperty('blockSize')
          expect(frame).not.toHaveProperty('gridTemplateRows')
        }
        const fake = createFakeAnimation()
        created.push(fake)
        return fake.anim
      })
    }
    for (const el of [
      dialog,
      top,
      modes,
      activeNames,
      annex,
      clip,
      content,
      foot,
    ]) {
      attachMockAnimate(el)
    }

    const makeRect = (topVal: number, heightVal: number) => ({
      top: topVal,
      bottom: topVal + heightVal,
      left: 0,
      right: 390,
      width: 390,
      height: heightVal,
      x: 0,
      y: topVal,
      toJSON: () => ({}),
    })

    // 1. Desktop 100dvh sidebar: dialog height is constant (800), footer stays pinned (740), clip is 160px.
    let mobileAdaptive = false
    vi.spyOn(dialog, 'getBoundingClientRect').mockImplementation(() =>
      makeRect(0, mobileAdaptive
        ? (clip.hidden ? 340 : 500)
        : 800))
    vi.spyOn(clip, 'getBoundingClientRect').mockImplementation(() =>
      makeRect(260, clip.hidden ? 0 : 160))
    vi.spyOn(foot, 'getBoundingClientRect').mockImplementation(() =>
      makeRect(mobileAdaptive
        ? (clip.hidden ? 280 : 440)
        : 740, 48))

    const controller = createIndexArchivedFlipController({
      dialogId: 'index-dialog',
      listId: 'index-archived-list',
    })

    controller.toggle(true)
    expect(clip.hidden).toBe(false)
    expect(clip.dataset.animating).toBe('true')
    expect(dialog.dataset.archivedAnimating).toBeUndefined()
    // Desktop dialog height didn't change -> dialog & top carriers untouched; clip/content counter-translate.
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
    for (const item of created) item.finish()
    await Promise.resolve()
    await Promise.resolve()
    expect(clip.dataset.animating).toBeUndefined()

    // Collapse on desktop: evacuates focus from inside the list BEFORE hiding/measuring, stays visible until WAAPI finishes.
    const archivedLink = document.getElementById('index-archived-link')!
    const toggleBtn = document.getElementById('index-archived-toggle')!
    archivedLink.focus()
    expect(document.activeElement).toBe(archivedLink)
    const collapseStart = created.length
    controller.toggle(false)
    expect(document.activeElement).toBe(toggleBtn)
    expect(clip.hidden).toBe(false)
    expect(clip.dataset.animating).toBe('true')
    for (const item of created.slice(collapseStart)) item.finish()
    await Promise.resolve()
    await Promise.resolve()
    expect(clip.hidden).toBe(true)
    expect(clip.dataset.animating).toBeUndefined()

    // 2. Mobile adaptive-height sheet: dialog grows 340 -> 500 (+160), top carriers counter-translate +160.
    mobileAdaptive = true
    const mobileExpandStart = created.length
    controller.toggle(true)
    expect(clip.hidden).toBe(false)
    expect(dialog.dataset.archivedAnimating).toBe('true')
    expect((dialog.animate as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]).toEqual([
      { transform: 'translateY(-160px)' },
      { transform: 'translateY(0)' },
    ])
    expect((annex.animate as ReturnType<typeof vi.fn>).mock.calls[0]?.[0]).toEqual([
      { transform: 'translateY(160px)' },
      { transform: 'translateY(0)' },
    ])

    // Mid-flight reversal halfway through mobile expand: sample live transforms & distinct opacity (0.25)
    // directly so slide & fade never flicker or jump.
    const origGetComputedStyle = window.getComputedStyle
    const computedStyleSpy = vi.spyOn(window, 'getComputedStyle').mockImplementation((el) => {
      if (el === dialog) {
        return { transform: 'matrix(1, 0, 0, 1, 0, -80)', opacity: '1' } as CSSStyleDeclaration
      }
      if (el === annex) {
        return { transform: 'matrix(1, 0, 0, 1, 0, 80)', opacity: '1' } as CSSStyleDeclaration
      }
      if (el === clip) {
        return { transform: 'matrix(1, 0, 0, 1, 0, -80)', opacity: '1' } as CSSStyleDeclaration
      }
      if (el === content) {
        return { transform: 'matrix(1, 0, 0, 1, 0, 80)', opacity: '0.25' } as CSSStyleDeclaration
      }
      return origGetComputedStyle(el)
    })
    const dialogCallsBeforeReverse = (dialog.animate as ReturnType<typeof vi.fn>).mock.calls.length
    const contentCallsBeforeReverse = (content.animate as ReturnType<typeof vi.fn>).mock.calls.length
    controller.toggle(false)
    computedStyleSpy.mockRestore()

    expect(clip.hasAttribute('inert')).toBe(true)
    expect(created[mobileExpandStart]!.cancel).toHaveBeenCalled()
    expect((dialog.animate as ReturnType<typeof vi.fn>).mock.calls[dialogCallsBeforeReverse]?.[0]).toEqual([
      { transform: 'translateY(-80px)' },
      { transform: 'translateY(-160px)' },
    ])
    // Opacity fade starts from exact sampled 0.25 rather than openFraction (0.5).
    expect((content.animate as ReturnType<typeof vi.fn>).mock.calls[contentCallsBeforeReverse + 1]?.[0]).toEqual([
      { opacity: 0.25 },
      { opacity: 0 },
    ])
    for (const item of created.slice(mobileExpandStart)) item.finish()
    await Promise.resolve()
    await Promise.resolve()
    expect(clip.hidden).toBe(true)
    expect(clip.hasAttribute('inert')).toBe(false)
    expect(dialog.dataset.archivedAnimating).toBeUndefined()

    // 3. Scroll-clamped collapse -> mid-flight expand reversal preserves sampled scrollShift on carriers & footer.
    mobileAdaptive = false
    const scrollExpandStart = created.length
    controller.toggle(true)
    for (const item of created.slice(scrollExpandStart)) item.finish()
    await Promise.resolve()
    await Promise.resolve()

    const scrollCollapseStart = created.length
    controller.toggle(false)
    expect(clip.hasAttribute('inert')).toBe(true)

    const reverseScrollSpy = vi.spyOn(window, 'getComputedStyle').mockImplementation((el) => {
      if (el === annex) {
        return { transform: 'matrix(1, 0, 0, 1, 0, 50)', opacity: '1' } as CSSStyleDeclaration
      }
      if (el === foot) {
        return { transform: 'matrix(1, 0, 0, 1, 0, -30)', opacity: '1' } as CSSStyleDeclaration
      }
      if (el === clip) {
        return { transform: 'matrix(1, 0, 0, 1, 0, -80)', opacity: '1' } as CSSStyleDeclaration
      }
      if (el === content) {
        return { transform: 'matrix(1, 0, 0, 1, 0, 80)', opacity: '0.1' } as CSSStyleDeclaration
      }
      return origGetComputedStyle(el)
    })
    const annexCallsBeforeScrollReverse = (annex.animate as ReturnType<typeof vi.fn>).mock.calls.length
    const footCallsBeforeScrollReverse = (foot.animate as ReturnType<typeof vi.fn>).mock.calls.length
    controller.toggle(true)
    reverseScrollSpy.mockRestore()

    expect(clip.hasAttribute('inert')).toBe(false)
    expect((annex.animate as ReturnType<typeof vi.fn>).mock.calls[annexCallsBeforeScrollReverse]?.[0]).toEqual([
      { transform: 'translateY(50px)' },
      { transform: 'translateY(0)' },
    ])
    expect((foot.animate as ReturnType<typeof vi.fn>).mock.calls[footCallsBeforeScrollReverse]?.[0]).toEqual([
      { transform: 'translateY(-30px)' },
      { transform: 'translateY(0)' },
    ])
    for (const item of created.slice(scrollCollapseStart)) item.finish()
    await Promise.resolve()
    await Promise.resolve()
    controller.toggle(false)
    for (const item of created.slice(scrollCollapseStart)) item.finish()
    await Promise.resolve()
    await Promise.resolve()
    expect(clip.hidden).toBe(true)

    // 4. Reduced motion toggles hidden synchronously without creating WAAPI animations and evacuates focus.
    mockReducedMotion(true)
    const countBeforeReduced = created.length
    controller.toggle(true)
    expect(clip.hidden).toBe(false)
    expect(created.length).toBe(countBeforeReduced)
    archivedLink.focus()
    expect(document.activeElement).toBe(archivedLink)
    controller.toggle(false)
    expect(document.activeElement).toBe(toggleBtn)
    expect(clip.hidden).toBe(true)
    expect(created.length).toBe(countBeforeReduced)
  })

  it('animates the theme glyph flip and incoming commission panel via WAAPI while guarding viewMode and reduced motion', () => {
    document.body.innerHTML = `
      <button id="theme-corner-btn"><span class="theme-glyph">◐</span></button>
      <div data-commission-view-panel="timeline" data-commission-view-active="true"></div>
    `
    const glyph = document.querySelector<HTMLElement>('.theme-glyph')!
    const panel = document.querySelector<HTMLElement>('[data-commission-view-panel]')!
    const glyphAnimateSpy = vi.fn(() => createFakeAnimation().anim)
    const panelAnimateSpy = vi.fn(() => createFakeAnimation().anim)
    glyph.animate = glyphAnimateSpy
    glyph.getAnimations = vi.fn(() => [])
    panel.animate = panelAnimateSpy
    panel.getAnimations = vi.fn(() => [])

    animateThemeGlyphFlip(true)
    // Mismatched expectedViewMode must NOT animate the stale panel.
    animateCommissionPanelEnter('character')
    expect(panelAnimateSpy).not.toHaveBeenCalled()
    // Matching expectedViewMode animates once.
    animateCommissionPanelEnter('timeline')
    expect(glyphAnimateSpy).toHaveBeenCalledOnce()
    expect(panelAnimateSpy).toHaveBeenCalledOnce()

    mockReducedMotion(true)
    animateThemeGlyphFlip(false)
    animateCommissionPanelEnter('timeline')
    animateSearchPanelTransition('timeline')
    expect(glyphAnimateSpy).toHaveBeenCalledOnce()
    expect(panelAnimateSpy).toHaveBeenCalledOnce()
  })

  it('runs GPU-only WAAPI FLIP for #opening-plate search collapse/restore, reverses mid-flight, and skips FLIP when off-screen', async () => {
    document.body.innerHTML = `
      <div id="opening-plate"><figure class="exhibit-plate"></figure></div>
      <section id="directory"></section>
      <div id="commission-search" class="filter-band" data-active="true"></div>
      <div data-home-scroll-restore-shell="true"></div>
      <footer class="colophon-footer"></footer>
    `
    const plate = document.getElementById('opening-plate')!
    const directory = document.getElementById('directory')!
    const filterBand = document.getElementById('commission-search')!
    const shell = document.querySelector<HTMLElement>('[data-home-scroll-restore-shell="true"]')!
    const footer = document.querySelector<HTMLElement>('.colophon-footer')!

    const created: ReturnType<typeof createFakeAnimation>[] = []
    const attachMockAnimate = (el: HTMLElement) => {
      el.animate = vi.fn((keyframes) => {
        for (const frame of keyframes as Array<Record<string, unknown>>) {
          expect(frame).not.toHaveProperty('height')
          expect(frame).not.toHaveProperty('blockSize')
        }
        const fake = createFakeAnimation()
        created.push(fake)
        return fake.anim
      })
    }
    attachMockAnimate(plate)
    attachMockAnimate(directory)
    attachMockAnimate(filterBand)
    attachMockAnimate(shell)
    attachMockAnimate(footer)

    let plateTop = 140
    let dirVisualTopOverride: number | null = null
    vi.spyOn(plate, 'getBoundingClientRect').mockImplementation(() => ({
      top: plateTop,
      bottom: plateTop + 260,
      left: 0,
      right: 640,
      width: 640,
      height: plate.hidden ? 0 : 260,
      x: 0,
      y: plateTop,
      toJSON: () => ({}),
    }))
    vi.spyOn(directory, 'getBoundingClientRect').mockImplementation(() => {
      const top = dirVisualTopOverride ?? (plate.hidden ? 140 : 400)
      return {
        top,
        bottom: top + 80,
        left: 0,
        right: 640,
        width: 640,
        height: 80,
        x: 0,
        y: top,
        toJSON: () => ({}),
      }
    })

    const controller = createOpeningPlateFlipController()

    // 1. Entering search collapses `#opening-plate` via GPU FLIP (`-260px`) and hides after finish.
    controller.setHidden(true)
    expect(plate.hidden).toBe(false)
    expect(plate.animate).toHaveBeenCalledOnce()
    expect(directory.animate).toHaveBeenCalledOnce()
    expect(filterBand.animate).toHaveBeenCalledOnce()
    expect(shell.animate).toHaveBeenCalledOnce()
    expect(footer.animate).toHaveBeenCalledOnce()
    for (const item of created) {
      item.finish()
    }
    await Promise.resolve()
    await Promise.resolve()
    expect(plate.hidden).toBe(true)

    // 2. Clearing search restores `#opening-plate` smoothly and glides followers down `+260px`.
    const expandStartIdx = created.length
    controller.setHidden(false)
    expect(plate.hidden).toBe(false)
    const dirExpandFrames = (directory.animate as ReturnType<typeof vi.fn>).mock.calls[1]?.[0] as Array<Record<string, string>>
    expect(dirExpandFrames?.[0]?.transform).toBe('translateY(-260px)')
    expect(dirExpandFrames?.[1]?.transform).toBe('translateY(0)')
    for (const item of created.slice(expandStartIdx)) {
      item.finish()
    }
    await Promise.resolve()
    await Promise.resolve()

    // 3. Interrupting collapse halfway (`dirVisualTop = 270`) reverses smoothly from `-130px` -> `0`.
    const midStartIdx = created.length
    controller.setHidden(true)
    const midAnims = created.slice(midStartIdx)
    dirVisualTopOverride = 270
    const dirCallsBeforeReverse = (directory.animate as ReturnType<typeof vi.fn>).mock.calls.length
    midAnims[0]!.cancel.mockImplementation(() => {
      dirVisualTopOverride = null
    })
    const reverseStartIdx = created.length
    controller.setHidden(false)
    expect(midAnims[0]!.cancel).toHaveBeenCalled()
    const reverseFrames = (directory.animate as ReturnType<typeof vi.fn>).mock.calls[dirCallsBeforeReverse]?.[0] as Array<Record<string, string>>
    expect(reverseFrames?.[0]?.transform).toBe('translateY(-130px)')
    expect(reverseFrames?.[1]?.transform).toBe('translateY(0)')

    for (const item of created.slice(reverseStartIdx)) {
      item.finish()
    }
    await Promise.resolve()
    await Promise.resolve()
    expect(plate.hidden).toBe(false)

    // 4. Off-screen viewport guard: when scrolled deep below (`plate.bottom <= 0` / `anchor.top < -240`),
    // skips FLIP AND compensates `window.scrollBy` so `[overflow-anchor:none]` never jumps the viewport.
    const scrollBySpy = vi.spyOn(window, 'scrollBy').mockImplementation(() => {})
    const animateCallsBeforeOffscreen = (plate.animate as ReturnType<typeof vi.fn>).mock.calls.length
    plateTop = -400
    dirVisualTopOverride = null
    controller.setHidden(true)
    expect(plate.hidden).toBe(true)
    expect((plate.animate as ReturnType<typeof vi.fn>).mock.calls.length).toBe(animateCallsBeforeOffscreen)
    expect(scrollBySpy).toHaveBeenCalledWith(0, -260)

    // Restore off-screen above viewport compensates scrollBy(+260) without running FLIP.
    scrollBySpy.mockClear()
    vi.spyOn(directory, 'getBoundingClientRect').mockImplementation(() => {
      const top = plate.hidden
        ? -300
        : -40
      return {
        top,
        bottom: top + 80,
        left: 0,
        right: 640,
        width: 640,
        height: 80,
        x: 0,
        y: top,
        toJSON: () => ({}),
      }
    })
    controller.setHidden(false)
    expect(plate.hidden).toBe(false)
    expect((plate.animate as ReturnType<typeof vi.fn>).mock.calls.length).toBe(animateCallsBeforeOffscreen)
    expect(scrollBySpy).toHaveBeenCalledWith(0, 260)

    // Reduced motion still compensates scrollBy when toggling an off-screen plate above the viewport.
    mockReducedMotion(true)
    scrollBySpy.mockClear()
    controller.setHidden(true)
    expect(plate.hidden).toBe(true)
    expect(scrollBySpy).toHaveBeenCalledWith(0, -260)
    scrollBySpy.mockClear()
    controller.setHidden(false)
    expect(plate.hidden).toBe(false)
    expect(scrollBySpy).toHaveBeenCalledWith(0, 260)
    mockReducedMotion(false)
    scrollBySpy.mockRestore()

    // 5. One-shot FLIP suppression flag is consumed cleanly once.
    expect(consumeOpeningPlateFlipSuppression(document)).toBe(false)
    suppressNextOpeningPlateFlip(document)
    expect(consumeOpeningPlateFlipSuppression(document)).toBe(true)
    expect(consumeOpeningPlateFlipSuppression(document)).toBe(false)
  })
})
