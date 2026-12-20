// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountBrowsePopoverClose } from './browsePopoverClose'

describe('mountBrowsePopoverClose', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    document.body.innerHTML = ''
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query === '(min-width: 48rem)',
      })),
    )
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  function buildPopoverDom() {
    const root = document.createElement('section')
    root.id = 'commission-search'
    const trigger = document.createElement('button')
    trigger.id = 'search-browse-trigger'
    const popover = document.createElement('div')
    popover.id = 'search-browse-popover'
    popover.setAttribute('popover', '')
    popover.innerHTML = `
      <div data-browse-surface="true">
        <input id="commission-search-input" />
        <div data-search-panel-body="true"></div>
        <div data-search-panel-footer="true"></div>
      </div>
    `
    root.append(trigger, popover)
    document.body.appendChild(root)

    let open = false
    Object.assign(popover, {
      showPopover: vi.fn(() => {
        open = true
        popover.style.display = 'flex'
      }),
      hidePopover: vi.fn(() => {
        open = false
        popover.style.display = ''
      }),
      matches: vi.fn((selector: string) => selector === ':popover-open' && open),
    })

    const surface = popover.querySelector<HTMLElement>('[data-browse-surface="true"]')!
    const input = popover.querySelector<HTMLInputElement>('#commission-search-input')!

    return {
      root,
      trigger,
      popover,
      surface,
      input,
      isOpen: () => open,
    }
  }

  it('switches hydrated popover to manual and runs unified Spotlight pure-GPU WAAPI open/close', async () => {
    const { popover, isOpen } = buildPopoverDom()

    let finishOpen!: () => void
    let finishClose!: () => void
    const openAnim = {
      finished: new Promise<void>(r => (finishOpen = r)),
      cancel: vi.fn(),
    } as unknown as Animation
    const closeAnim = {
      finished: new Promise<void>(r => (finishClose = r)),
      cancel: vi.fn(),
    } as unknown as Animation

    const popoverAnimate = vi
      .fn()
      .mockReturnValueOnce(openAnim)
      .mockReturnValueOnce(closeAnim)
    Object.assign(popover, { animate: popoverAnimate })

    const ctrl = mountBrowsePopoverClose(popover)

    expect(popover.getAttribute('popover')).toBe('manual')

    ctrl.open(() => popover.showPopover())
    expect(popover.getAttribute('data-gpu-anim')).toBe('open')
    expect(popoverAnimate).toHaveBeenCalledWith(
      [
        { transform: 'translateY(-7px) scale(0.978)', opacity: 0 },
        { transform: 'translateY(0px) scale(1)', opacity: 1 },
      ],
      expect.objectContaining({ duration: 210 }),
    )

    finishOpen()
    await Promise.resolve()
    expect(popover.hasAttribute('data-gpu-anim')).toBe(false)

    // Close animates the popover as one unified GPU layer.
    ctrl.close()
    expect(popover.getAttribute('data-gpu-anim')).toBe('close')
    expect(popoverAnimate).toHaveBeenLastCalledWith(
      [
        { transform: 'translateY(0px) scale(1)', opacity: 1 },
        { transform: 'translateY(-4px) scale(0.985)', opacity: 0 },
      ],
      expect.objectContaining({ duration: 155, fill: 'forwards' }),
    )

    finishClose()
    await Promise.resolve()
    expect(isOpen()).toBe(false)
    expect(popover.hasAttribute('data-gpu-anim')).toBe(false)

    ctrl.dispose()
    expect(popover.getAttribute('popover')).toBe('')
  })

  it('marks closing popover inert, blurs active input, and clears inert on cancelClose', () => {
    const { popover, input } = buildPopoverDom()
    const ctrl = mountBrowsePopoverClose(popover)

    popover.showPopover()
    input.focus()
    expect(document.activeElement).toBe(input)

    ctrl.close()
    expect(popover.hasAttribute('data-closing')).toBe(true)
    expect(popover.inert).toBe(true)
    expect(document.activeElement).not.toBe(input)

    ctrl.cancelClose()
    expect(popover.hasAttribute('data-closing')).toBe(false)
    expect(popover.inert).toBe(false)

    ctrl.dispose()
  })

  it('restores focus to opener on Escape dismiss but not on outside pointerdown', async () => {
    const { popover, trigger, input } = buildPopoverDom()
    const outside = document.createElement('button')
    document.body.appendChild(outside)

    const onRestoreFocus = vi.fn()
    const ctrl = mountBrowsePopoverClose(popover, { onRestoreFocus })

    trigger.focus()
    ctrl.open(() => popover.showPopover())
    input.focus()

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    expect(popover.inert).toBe(true)
    await vi.advanceTimersByTimeAsync(200)
    expect(popover.inert).toBe(false)
    expect(onRestoreFocus).toHaveBeenCalledTimes(1)
    expect(onRestoreFocus).toHaveBeenCalledWith(trigger)

    // Reopen and dismiss via outside pointerdown: must NOT call onRestoreFocus.
    onRestoreFocus.mockClear()
    trigger.focus()
    ctrl.open(() => popover.showPopover())
    input.focus()
    outside.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(200)
    expect(popover.inert).toBe(false)
    expect(onRestoreFocus).not.toHaveBeenCalled()

    ctrl.dispose()
  })

  it('dismisses smoothly on outside pointerdown (and ::backdrop click) while ignoring inside surface clicks', async () => {
    const { popover, surface, isOpen } = buildPopoverDom()
    const outside = document.createElement('div')
    document.body.appendChild(outside)

    const ctrl = mountBrowsePopoverClose(popover)

    popover.showPopover()
    expect(isOpen()).toBe(true)

    // Pointer inside surface must not close.
    surface.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    expect(popover.hasAttribute('data-closing')).toBe(false)

    // Pointer on popover itself (Spotlight ::backdrop) starts smooth close.
    popover.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    expect(popover.hasAttribute('data-closing')).toBe(true)
    await vi.advanceTimersByTimeAsync(200)
    expect(isOpen()).toBe(false)

    // Pointer on unrelated outside element also closes smoothly.
    popover.showPopover()
    outside.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    expect(popover.hasAttribute('data-closing')).toBe(true)
    await vi.advanceTimersByTimeAsync(200)
    expect(isOpen()).toBe(false)

    ctrl.dispose()
  })
})
