// @vitest-environment jsdom
import { COMMISSION_LIST_COMMITTED_EVENT, COMMISSION_LIST_ROOT_ID } from '@features/home/listing/listingConstants'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  animateCommissionPanelEnter,
  animateThemeGlyphFlip,
  createArchivedDirectoryFlipController,
  runAfterlightViewTransition,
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
        <div id="dir-archived-list" hidden></div>
        <div class="dir-foot"></div>
      </section>
      <div id="commission-search" class="filter-band" data-active="true"></div>
      <div data-home-scroll-restore-shell="true"></div>
      <footer class="colophon-footer"></footer>
    `
    const list = document.getElementById('dir-archived-list')!
    const dirFoot = document.querySelector<HTMLElement>('#directory .dir-foot')!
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
    attachMockAnimate(list)
    attachMockAnimate(dirFoot)
    attachMockAnimate(filterBand)
    attachMockAnimate(shell)
    attachMockAnimate(footer)

    // Simulate dirFoot shifting down 80px when #dir-archived-list is unhidden, or mid-flight visual top.
    let visualTopOverride: number | null = null
    vi.spyOn(dirFoot, 'getBoundingClientRect').mockImplementation(() => {
      const top = visualTopOverride ?? (list.hidden ? 200 : 280)
      return {
        top,
        bottom: top + 40,
        left: 0,
        right: 390,
        width: 390,
        height: 40,
        x: 0,
        y: top,
        toJSON: () => ({}),
      }
    })

    const controller = createArchivedDirectoryFlipController({ listId: 'dir-archived-list' })

    // Expand animates list + all 4 followers (dirFoot, #commission-search, shell, footer).
    controller.toggle(true)
    expect(list.hidden).toBe(false)
    expect(list.animate).toHaveBeenCalledOnce()
    expect(dirFoot.animate).toHaveBeenCalledOnce()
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
    const dirFootCallsBeforeReverse = (dirFoot.animate as ReturnType<typeof vi.fn>).mock.calls.length
    interruptedAnims[0]!.cancel.mockImplementation(() => {
      // Once WAAPI cancels, layout returns to expanded top (280).
      visualTopOverride = null
    })

    controller.toggle(true)
    expect(interruptedAnims[0]!.cancel).toHaveBeenCalled()
    const reverseKeyframes = (dirFoot.animate as ReturnType<typeof vi.fn>).mock.calls[dirFootCallsBeforeReverse]?.[0] as Array<Record<string, string>>
    expect(reverseKeyframes?.[0]?.transform).toBe('translateY(-40px)')
    expect(reverseKeyframes?.[1]?.transform).toBe('translateY(0)')

    for (const item of interruptedAnims) {
      item.finish()
    }
    await Promise.resolve()
    await Promise.resolve()
    expect(list.hidden).toBe(false)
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
    expect(glyphAnimateSpy).toHaveBeenCalledOnce()
    expect(panelAnimateSpy).toHaveBeenCalledOnce()
  })
})
