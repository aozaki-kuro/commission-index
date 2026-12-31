import type { ReactNode } from 'react'
import { Toast as ToastPrimitive } from '@base-ui/react/toast'
import { act, StrictMode, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Button, buttonVariants } from '../src/components/button'
import { Calendar } from '../src/components/calendar'
import { Dialog, DialogContent, DialogTitle } from '../src/components/dialog'
import { Field, FieldDescription, FieldError, FieldLabel } from '../src/components/field'
import { Input } from '../src/components/input'
import { ToastProvider, useToast } from '../src/components/toast'
import { Toggle, toggleVariants } from '../src/components/toggle'
import { ToggleGroup } from '../src/components/toggle-group'

function createDomHarness() {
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

describe('core ui primitives', () => {
  const dom = createDomHarness()

  afterEach(async () => {
    await dom.unmount()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('supports Base UI state-callback className on Button and Field label/description a11y wiring', async () => {
    await dom.render(
      <div>
        <Button disabled className={state => (state.disabled ? 'custom-disabled-btn' : 'custom-enabled-btn')}>
          Disabled
        </Button>
        <Field disabled invalid>
          <FieldLabel>Creator</FieldLabel>
          <Input placeholder="Artist" />
          <FieldDescription>Public attribution label.</FieldDescription>
          <FieldError match>Creator is required.</FieldError>
        </Field>
        <FieldLabel htmlFor="standalone-alias" className="standalone-label">Standalone</FieldLabel>
      </div>,
    )

    const button = dom.container.querySelector<HTMLButtonElement>('[data-slot="button"]')!
    expect(button.disabled).toBe(true)
    expect(button.className).toContain('custom-disabled-btn')

    const [label, standaloneLabel] = Array.from(
      dom.container.querySelectorAll<HTMLLabelElement>('[data-slot="field-label"]'),
    )
    const input = dom.container.querySelector<HTMLInputElement>('[data-slot="input"]')!
    const description = dom.container.querySelector<HTMLElement>('[data-slot="field-description"]')!
    const error = dom.container.querySelector<HTMLElement>('[data-slot="field-error"]')!
    expect(label.htmlFor).toBe(input.id)
    expect(input.getAttribute('aria-describedby')).toContain(description.id)
    expect(standaloneLabel.htmlFor).toBe('standalone-alias')
    expect(description.className).toContain('text-caption')
    expect(description.className).not.toContain('text-xs')
    expect(error.className).toContain('text-caption')
    expect(error.className).not.toContain('text-xs')
  })

  it('imports and renders core primitives without browser globals (ssr-safe)', async () => {
    vi.resetModules()
    vi.stubGlobal('window', undefined)
    vi.stubGlobal('document', undefined)

    const [
      { Button: SsrButton },
      { Input: SsrInput },
      {
        Field: SsrField,
        FieldDescription: SsrFieldDescription,
        FieldLabel: SsrFieldLabel,
      },
      { Badge: SsrBadge },
      { Alert: SsrAlert, AlertDescription: SsrAlertDescription, AlertTitle: SsrAlertTitle },
    ] = await Promise.all([
      import('../src/components/button'),
      import('../src/components/input'),
      import('../src/components/field'),
      import('../src/components/badge'),
      import('../src/components/alert'),
    ])

    const html = renderToStaticMarkup(
      <div>
        <SsrField>
          <SsrFieldLabel htmlFor="ssr-creator">Creator</SsrFieldLabel>
          <SsrInput id="ssr-creator" placeholder="Search" />
          <SsrFieldDescription>Helper text</SsrFieldDescription>
        </SsrField>
        <SsrButton variant="secondary" size="sm">Save</SsrButton>
        <SsrBadge variant="chip">Tag</SsrBadge>
        <SsrAlert variant="warning">
          <SsrAlertTitle>Notice</SsrAlertTitle>
          <SsrAlertDescription>Details</SsrAlertDescription>
        </SsrAlert>
      </div>,
    )

    expect(html).toContain('data-slot="button"')
    expect(html).toContain('data-slot="input"')
    expect(html).toContain('data-slot="field"')
    expect(html).toContain('data-slot="badge"')
    expect(html).toContain('data-slot="alert"')
  })

  it('recomputes live local date and disabled state when clicking calendar today across midnight', async () => {
    vi.useFakeTimers({
      toFake: [
        'Date',
        'setTimeout',
        'clearTimeout',
      ],
    })
    vi.setSystemTime(new Date(2026, 3, 15, 23, 59, 0))
    const onSelect = vi.fn()

    await dom.render(
      <Calendar
        today="2026-04-15"
        disabledDate={iso => iso === '2026-04-15'}
        onSelect={onSelect}
      />,
    )

    const todayButton = () => dom.container.querySelector<HTMLButtonElement>('button[aria-label="Select today"]')!
    expect(todayButton().disabled).toBe(true)

    await act(async () => {
      vi.advanceTimersByTime(65_000)
    })
    expect(todayButton().disabled).toBe(false)

    await act(async () => {
      todayButton().click()
    })

    expect(onSelect).toHaveBeenCalledExactlyOnceWith('2026-04-16')

    // If the live local date is disabled after midnight, clicking Today does not select or switch months.
    onSelect.mockClear()
    await dom.render(
      <Calendar
        key="disabled-after-midnight"
        defaultMonth={new Date(Date.UTC(2026, 2, 1))}
        disabledDate={iso => iso === '2026-04-17'}
        onSelect={onSelect}
      />,
    )
    vi.setSystemTime(new Date(2026, 3, 17, 0, 5, 0))
    await act(async () => {
      todayButton().click()
    })
    expect(onSelect).not.toHaveBeenCalled()
    expect(dom.container.querySelector('h3')?.textContent).toBe('March 2026')
    expect(todayButton().disabled).toBe(true)
  })

  it('skips disabled dates and refuses to jump into all-disabled months on keyboard navigation', async () => {
    await dom.render(
      <Calendar
        defaultMonth={new Date(Date.UTC(2026, 3, 1))}
        today="2026-04-15"
        value="2026-04-13"
        disabledDate={iso => iso === '2026-04-14' || iso > '2026-04-15'}
      />,
    )

    const dayButton = (iso: string) =>
      dom.container.querySelector<HTMLButtonElement>(`[data-calendar-date="${iso}"]`)!

    const startDay = dayButton('2026-04-13')
    startDay.focus()

    // ArrowRight skips disabled 2026-04-14 and lands on enabled 2026-04-15.
    await act(async () => {
      startDay.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    })
    expect(document.activeElement).toBe(dayButton('2026-04-15'))

    // ArrowRight at the last enabled day keeps focus on 2026-04-15 instead of stranding focus.
    await act(async () => {
      dayButton('2026-04-15').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    })
    expect(document.activeElement).toBe(dayButton('2026-04-15'))
    expect(dom.container.querySelector('h3')?.textContent).toBe('April 2026')

    // PageDown into an all-disabled future month stays on April 2026 with focus intact.
    await act(async () => {
      dayButton('2026-04-15').dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }))
    })
    expect(dom.container.querySelector('h3')?.textContent).toBe('April 2026')
    expect(document.activeElement).toBe(dayButton('2026-04-15'))
  })

  it('supports ToastProvider accessibility, StrictMode, mount-time useEffect push, external toastManager, and deprecated prop', async () => {
    function Trigger() {
      const toast = useToast()
      return (
        <Button
          type="button"
          onClick={() => {
            toast.push({
              id: 'saved-toast',
              message: 'Commission saved.',
              tone: 'success',
            })
          }}
        >
          Push toast
        </Button>
      )
    }

    function MountPusher() {
      const toast = useToast()
      useEffect(() => {
        toast.push({
          id: 'mount-toast',
          message: 'Loaded on mount.',
          tone: 'neutral',
        })
      }, [toast])
      return null
    }

    await dom.render(
      <StrictMode>
        <ToastProvider enablePersistentNotices={false}>
          <MountPusher />
          <Trigger />
        </ToastProvider>
      </StrictMode>,
    )

    // Mount-time child useEffect push is not dropped in StrictMode.
    const mountRoot = document.querySelector<HTMLElement>('[data-slot="toast-root"]')
    expect(mountRoot?.querySelector('[data-slot="toast-title"]')?.textContent).toBe('Loaded on mount.')

    await act(async () => {
      dom.container.querySelector<HTMLButtonElement>('button')?.click()
    })

    const toastRoots = Array.from(document.querySelectorAll<HTMLElement>('[data-slot="toast-root"]'))
    const savedRoot = toastRoots.find(el => el.textContent?.includes('Commission saved.'))
    const savedTitle = savedRoot?.querySelector<HTMLElement>('[data-slot="toast-title"]')
    expect(savedRoot).toBeDefined()
    expect(savedTitle?.textContent).toBe('Commission saved.')
    expect(savedRoot?.getAttribute('aria-labelledby')).toBe(savedTitle?.id)

    await dom.unmount()

    // External Base UI toastManager receives and renders imperative adds.
    const externalManager = ToastPrimitive.createToastManager<{ tone?: 'neutral' | 'success' | 'error' | 'warning', dismissible?: boolean }>()
    await dom.render(
      <ToastProvider toastManager={externalManager}>
        <Trigger />
      </ToastProvider>,
    )

    await act(async () => {
      externalManager.add({
        id: 'external-toast',
        title: 'External manager toast.',
        data: { tone: 'warning', dismissible: true },
      })
    })
    expect(document.querySelector('[data-slot="toast-root"]')?.textContent).toContain('External manager toast.')
  })

  it('applies data-starting-style when a controlled Dialog mounts already open', async () => {
    const rafCallbacks: FrameRequestCallback[] = []
    vi.stubGlobal('requestAnimationFrame', vi.fn((cb: FrameRequestCallback) => {
      rafCallbacks.push(cb)
      return rafCallbacks.length
    }))
    vi.stubGlobal('cancelAnimationFrame', vi.fn())

    await dom.render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>First open animation</DialogTitle>
        </DialogContent>
      </Dialog>,
    )

    const popup = document.querySelector<HTMLElement>('[data-slot="dialog-content"]')
    expect(popup).not.toBeNull()
    expect(popup?.hasAttribute('data-starting-style')).toBe(true)

    await act(async () => {
      for (const callback of rafCallbacks.splice(0, rafCallbacks.length)) {
        callback(16)
      }
    })
    expect(popup?.hasAttribute('data-starting-style')).toBe(false)
  })

  it('supports Button variant="unstyled" and size="none" without opinionated classes', async () => {
    expect(buttonVariants({ variant: 'unstyled', size: 'none' })).toBe('')
    expect(buttonVariants({ variant: 'default', size: 'none' })).not.toContain('h-9')
    expect(buttonVariants({ variant: 'default', size: 'none' })).toContain('bg-gray-900')

    await dom.render(
      <Button
        variant="unstyled"
        size="none"
        className={state => (state.disabled
          ? 'raw-disabled'
          : 'raw-btn')}
      >
        Raw action
      </Button>,
    )

    const button = dom.container.querySelector<HTMLButtonElement>('[data-slot="button"]')!
    expect(button.className).toBe('raw-btn')
  })

  it('renders Toggle and ToggleGroup with inherited variants, unstyled override, and zero chromatic tokens', async () => {
    expect(toggleVariants({ variant: 'unstyled', size: 'sm' })).toBe('')
    expect(toggleVariants({ variant: 'outline', size: 'none' })).not.toContain('h-9')
    const allStyledToggleClasses = (['segmented', 'ghost', 'outline'] as const)
      .flatMap(variant => (['default', 'sm', 'xs'] as const).map(size => toggleVariants({ variant, size })))
      .join(' ')
    expect(allStyledToggleClasses).not.toMatch(/\b(?:emerald|amber|red)-/)

    await dom.render(
      <div>
        <ToggleGroup variant="segmented" size="sm" defaultValue={['grid']} aria-label="Layout">
          <Toggle value="grid">Grid</Toggle>
          <Toggle value="list">List</Toggle>
        </ToggleGroup>
        <ToggleGroup variant="plain" aria-label="Filters">
          <Toggle value="chip" variant="unstyled" className="raw-chip">Chip</Toggle>
        </ToggleGroup>
      </div>,
    )

    const [segmentedGroup, plainGroup] = Array.from(
      dom.container.querySelectorAll<HTMLElement>('[data-slot="toggle-group"]'),
    )
    const [gridToggle] = Array.from(segmentedGroup.querySelectorAll<HTMLButtonElement>('[data-slot="toggle"]'))
    const chipToggle = plainGroup.querySelector<HTMLButtonElement>('[data-slot="toggle"]')!

    expect(segmentedGroup.getAttribute('data-variant')).toBe('segmented')
    expect(gridToggle.className).toContain('h-7')
    expect(chipToggle.className).toBe('raw-chip')
  })
})
