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

export interface Deferred<T> {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason?: unknown) => void
}

export function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

export function btn(root: ParentNode, label: string | RegExp): HTMLButtonElement {
  const match = [
    ...root.querySelectorAll<HTMLButtonElement>('button'),
  ].find((button) => {
    const text = button.textContent?.trim() ?? ''
    const aria = button.getAttribute('aria-label') ?? ''
    return typeof label === 'string'
      ? text === label || aria === label
      : label.test(text) || label.test(aria)
  })
  if (!match) {
    throw new Error(`Button not found: ${String(label)}`)
  }
  return match
}

export async function clickButton(root: ParentNode, label: string | RegExp) {
  await act(async () => btn(root, label).click())
}

export async function clickMenuItem(triggerSelector: string, label: string) {
  await act(async () => document.querySelector<HTMLButtonElement>(triggerSelector)!.click())
  const item = [
    ...document.querySelectorAll<HTMLElement>('[role="menuitem"]'),
  ].find(node => node.textContent?.trim() === label)
  if (!item) {
    throw new Error(`Menu item not found: ${label}`)
  }
  await act(async () => item.click())
}

export function getActiveModalDialog(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[role="dialog"]:not([data-slot="toast-root"])')
}
