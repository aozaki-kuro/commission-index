import type { ReactNode } from 'react'
import { act } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import { vi } from 'vitest'

export function createDomHarness(setupContainer?: (el: HTMLDivElement) => void) {
  let container: HTMLDivElement | null = null
  let root: ReturnType<typeof createRoot> | null = null

  const ensureMounted = () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    if (!container) {
      container = document.createElement('div')
      setupContainer?.(container)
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
    async hydrate(html: string, node: ReactNode, beforeHydrate?: (el: HTMLDivElement) => void) {
      await this.unmount()
      vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
      container = document.createElement('div')
      setupContainer?.(container)
      container.innerHTML = html
      document.body.append(container)
      beforeHydrate?.(container)
      await act(async () => {
        root = hydrateRoot(container!, node)
        await Promise.resolve()
        await Promise.resolve()
      })
    },
    async unmount() {
      if (root) {
        const current = root
        root = null
        await act(async () => current.unmount())
      }
      container?.remove()
      container = null
    },
  }
}
