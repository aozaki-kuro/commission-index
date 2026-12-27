// @vitest-environment jsdom
import type { ImageCropSnapshot } from './ImageCropWorkspace'
import { act, useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sampleOverflowFillColor } from '../../lib/imageCrop'
import { createDomHarness } from '../../test/domHarness'
import { ImageCropDialog } from './ImageCropDialog'

const workspace = vi.hoisted(() => ({
  emitReady: true,
  fitCrop: vi.fn(),
  reset: vi.fn(),
  rotateBy: vi.fn(),
}))

const mockSnapshot: ImageCropSnapshot = {
  cropSize: { x: 0, y: 0, width: 1280, height: 525 },
  mediaSize: {
    width: 1280,
    height: 525,
    naturalWidth: 1280,
    naturalHeight: 525,
  },
  rotation: 0,
  transform: {
    crop: { x: 0, y: 0 },
    rotation: 0,
    zoom: 1,
  },
}

vi.mock('../../lib/imageCrop', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/imageCrop')>()
  return {
    ...actual,
    sampleOverflowFillColor: vi.fn(async () => '#112233'),
  }
})

vi.mock('./ImageCropWorkspace', () => ({
  ImageCropWorkspace: ({
    onChange,
    ref,
  }: {
    onChange: (snapshot: ImageCropSnapshot) => void
    ref?: { current: { fitCrop: () => void, getEditorState: () => null, reset: () => void, rotateBy: (deg: number) => void } | null }
  }) => {
    useEffect(() => {
      if (ref) {
        ref.current = {
          fitCrop: workspace.fitCrop,
          getEditorState: () => null,
          reset: workspace.reset,
          rotateBy: workspace.rotateBy,
        }
      }
      if (workspace.emitReady) {
        onChange(mockSnapshot)
      }
      return () => {
        if (ref) {
          ref.current = null
        }
      }
    }, [onChange, ref])
    return <div data-testid="mock-crop-workspace" />
  },
}))

describe('image crop dialog toolbar', () => {
  const dom = createDomHarness()
  const file = new File(['img'], 'sample.png', { type: 'image/png' })

  beforeEach(() => {
    vi.clearAllMocks()
    workspace.emitReady = true
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:crop-preview'),
      revokeObjectURL: vi.fn(),
    })
  })

  afterEach(async () => {
    await dom.unmount()
  })

  it('keeps native disabled on ToolbarButton controls and scopes Toolbar away from output and dialog actions', async () => {
    workspace.emitReady = false
    await dom.render(<ImageCropDialog file={file} onCancel={vi.fn()} onConfirm={vi.fn()} />)

    const toolbar = document.querySelector<HTMLElement>('[role="toolbar"][aria-label="Crop controls"]')!
    expect(toolbar).not.toBeNull()
    const toolbarButtons = [
      ...toolbar.querySelectorAll<HTMLButtonElement>('button'),
    ]
    expect(toolbarButtons).toHaveLength(5)
    for (const button of toolbarButtons) {
      expect(button.disabled).toBe(true)
      expect(button.hasAttribute('disabled')).toBe(true)
    }

    const output = document.querySelector<HTMLElement>('output[aria-label="Image rotation"]')!
    const cancel = [
      ...document.querySelectorAll<HTMLButtonElement>('button'),
    ].find(b => b.textContent === 'Cancel')!
    const useImage = [
      ...document.querySelectorAll<HTMLButtonElement>('button'),
    ].find(b => b.textContent === 'Use image')!
    expect(toolbar.contains(output)).toBe(false)
    expect(toolbar.contains(cancel)).toBe(false)
    expect(toolbar.contains(useImage)).toBe(false)
  })

  it('toggles Extend and Match edges via Base UI Toggle without double-firing handlers', async () => {
    await dom.render(<ImageCropDialog file={file} onCancel={vi.fn()} onConfirm={vi.fn()} />)

    const toolbar = document.querySelector<HTMLElement>('[role="toolbar"][aria-label="Crop controls"]')!
    const rotateLeft = toolbar.querySelector<HTMLButtonElement>('button[aria-label="Rotate image left 90 degrees"]')!
    const extend = toolbar.querySelector<HTMLButtonElement>('button[aria-label="Extend frame past image"]')!

    expect(rotateLeft.disabled).toBe(false)
    expect(extend.getAttribute('aria-pressed')).toBe('false')

    await act(async () => rotateLeft.click())
    expect(workspace.rotateBy).toHaveBeenCalledExactlyOnceWith(-90)

    await act(async () => extend.click())
    expect(extend.getAttribute('aria-pressed')).toBe('true')

    const matchEdges = toolbar.querySelector<HTMLButtonElement>('button[aria-label="Fill empty area with the image\'s edge colour"]')!
    expect(matchEdges.getAttribute('aria-pressed')).toBe('false')

    await act(async () => {
      matchEdges.click()
      await Promise.resolve()
    })
    await vi.waitFor(() => expect(matchEdges.getAttribute('aria-pressed')).toBe('true'))
    expect(sampleOverflowFillColor).toHaveBeenCalledTimes(1)

    await act(async () => matchEdges.click())
    expect(matchEdges.getAttribute('aria-pressed')).toBe('false')
    expect(sampleOverflowFillColor).toHaveBeenCalledTimes(1)

    await act(async () => extend.click())
    expect(extend.getAttribute('aria-pressed')).toBe('false')
    expect(toolbar.querySelector('button[aria-label="Fill empty area with the image\'s edge colour"]')).toBeNull()
  })
})
