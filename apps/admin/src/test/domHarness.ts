import type { ReactNode } from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { vi } from 'vitest'

export interface DomHarness {
  readonly container: HTMLDivElement
  render: (node: ReactNode) => Promise<void>
  unmount: () => Promise<void>
}

export function createDomHarness(): DomHarness {
  let container: HTMLDivElement | null = null
  let root: ReturnType<typeof createRoot> | null = null

  const ensureMounted = () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    if (!container) {
      container = document.createElement('div')
      document.body.append(container)
      root = createRoot(container)
    }
    return { container, root: root! }
  }

  return {
    get container() {
      return ensureMounted().container
    },
    async render(node: ReactNode) {
      const mounted = ensureMounted()
      await act(async () => mounted.root.render(node))
    },
    async unmount() {
      if (root) {
        const currentRoot = root
        root = null
        await act(async () => currentRoot.unmount())
      }
      container?.remove()
      container = null
    },
  }
}

export async function setInputValue(
  element: HTMLInputElement | HTMLTextAreaElement,
  value: string,
) {
  const prototype = element instanceof HTMLTextAreaElement
    ? HTMLTextAreaElement.prototype
    : HTMLInputElement.prototype
  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, value)
    element.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
