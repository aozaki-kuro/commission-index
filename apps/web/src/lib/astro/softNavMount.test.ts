// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { bindSoftNavMount } from './softNavMount'

describe('bindSoftNavMount', () => {
  it('mounts on astro:page-load, tears down before swap or duplicate load, and detaches on dispose', () => {
    const teardownA = vi.fn()
    const teardownB = vi.fn()
    const mount = vi.fn<() => () => void>()
      .mockReturnValueOnce(teardownA)
      .mockReturnValueOnce(teardownB)

    const unbind = bindSoftNavMount(mount)

    document.dispatchEvent(new Event('astro:page-load'))
    document.dispatchEvent(new Event('astro:page-load'))
    expect(mount).toHaveBeenCalledTimes(2)
    expect(teardownA).toHaveBeenCalledOnce()
    expect(teardownB).not.toHaveBeenCalled()

    document.dispatchEvent(new Event('astro:before-swap'))
    expect(teardownB).toHaveBeenCalledOnce()

    unbind()
    document.dispatchEvent(new Event('astro:page-load'))
    expect(mount).toHaveBeenCalledTimes(2)
  })
})
