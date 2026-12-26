// @vitest-environment jsdom
import type { ReactNode } from 'react'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Alert, AlertDescription, AlertTitle } from '../src/components/alert'
import { Badge } from '../src/components/badge'
import { Button } from '../src/components/button'
import { Calendar } from '../src/components/calendar'
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '../src/components/dialog'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '../src/components/field'
import { Input } from '../src/components/input'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupTextarea,
} from '../src/components/input-group'
import { Spinner } from '../src/components/spinner'
import { Switch } from '../src/components/switch'
import { tabsListVariants, tabsTriggerVariants } from '../src/components/tabs'
import { ToastProvider, useToast } from '../src/components/toast'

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

function getClassTokens(element: Element) {
  return (element.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
}

describe('core ui primitives', () => {
  const dom = createDomHarness()

  afterEach(async () => {
    await dom.unmount()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('renders button variants, sizes, focus outline, and coarse-pointer hit targets', async () => {
    const onClick = vi.fn()
    await dom.render(
      <div>
        <Button onClick={onClick}>Primary</Button>
        <Button variant="secondary" size="sm" className="text-gray-900">Compact</Button>
        <Button variant="outline" size="icon" aria-label="Filter">F</Button>
        <Button variant="ghost" size="icon-sm" aria-label="Close">X</Button>
        <Button variant="destructive" disabled>Delete</Button>
        <Button variant="ghost-destructive" size="xs">Remove</Button>
        <Button variant="ghost" size="icon-xs" aria-label="Clear">C</Button>
        <Button variant="link">Details</Button>
      </div>,
    )

    const buttons = Array.from(dom.container.querySelectorAll('button'))
    expect(buttons).toHaveLength(8)

    const [
      primary,
      compact,
      iconButton,
      iconSmButton,
      destructive,
      xsButton,
      iconXsButton,
    ] = buttons
    expect(primary.dataset.slot).toBe('button')
    expect(getClassTokens(primary)).toContain('h-9')
    expect(getClassTokens(primary)).toContain('focus-visible:outline-2')
    expect(getClassTokens(primary)).toContain('pointer-coarse:min-h-11')
    expect(getClassTokens(primary)).not.toContain('outline-none')

    expect(getClassTokens(compact)).toContain('h-8')
    expect(getClassTokens(compact)).toContain('text-caption')
    expect(getClassTokens(compact)).toContain('text-gray-900')
    expect(getClassTokens(compact)).toContain('pointer-coarse:min-h-11')

    expect(getClassTokens(iconButton)).toContain('size-9')
    expect(getClassTokens(iconButton)).toContain('pointer-coarse:size-11')
    expect(getClassTokens(iconSmButton)).toContain('size-8')
    expect(getClassTokens(iconSmButton)).toContain('pointer-coarse:size-11')
    expect(getClassTokens(xsButton)).toContain('pointer-coarse:min-h-11')
    expect(getClassTokens(iconXsButton)).toContain('pointer-coarse:size-11')

    expect(destructive.disabled).toBe(true)

    await act(async () => {
      primary.click()
      destructive.click()
    })
    expect(onClick).toHaveBeenCalledOnce()

    for (const button of buttons) {
      const tokens = getClassTokens(button)
      expect(tokens).toContain('focus-visible:outline-2')
      expect(tokens).not.toContain('outline-none')
    }
  })

  it('renders input with unified focus, responsive text size, and coarse-pointer height', async () => {
    await dom.render(
      <div>
        <Input aria-label="Creator" placeholder="Artist name" />
        <Input type="search" aria-label="Search" aria-invalid="true" />
      </div>,
    )

    const [textInput, searchInput] = dom.container.querySelectorAll('input')
    expect(textInput.dataset.slot).toBe('input')
    expect(textInput.type).toBe('text')
    expect(getClassTokens(textInput)).toContain('h-9')
    expect(getClassTokens(textInput)).toContain('text-base')
    expect(getClassTokens(textInput)).toContain('sm:text-sm')
    expect(getClassTokens(textInput)).toContain('pointer-coarse:min-h-11')
    expect(getClassTokens(textInput)).toContain('focus-visible:outline-2')
    expect(getClassTokens(textInput)).not.toContain('outline-none')

    expect(searchInput.type).toBe('search')
    expect(searchInput.getAttribute('aria-invalid')).toBe('true')
  })

  it('renders field group, fieldset, labels, descriptions, and alert errors', async () => {
    await dom.render(
      <FieldGroup>
        <FieldSet>
          <FieldLegend>Commission metadata</FieldLegend>
          <Field disabled>
            <FieldLabel htmlFor="commission-creator">Creator</FieldLabel>
            <Input id="commission-creator" disabled />
            <FieldDescription>Public attribution label.</FieldDescription>
            <FieldError>Creator is required.</FieldError>
          </Field>
        </FieldSet>
      </FieldGroup>,
    )

    const fieldGroup = dom.container.querySelector('[data-slot="field-group"]')
    const fieldSet = dom.container.querySelector('[data-slot="field-set"]')
    const fieldLegend = dom.container.querySelector('[data-slot="field-legend"]')
    const field = dom.container.querySelector('[data-slot="field"]')
    const label = dom.container.querySelector<HTMLLabelElement>('[data-slot="field-label"]')
    const description = dom.container.querySelector('[data-slot="field-description"]')
    const error = dom.container.querySelector('[data-slot="field-error"]')

    expect(fieldGroup).not.toBeNull()
    expect(fieldSet).not.toBeNull()
    expect(fieldLegend?.textContent).toBe('Commission metadata')
    expect(field?.hasAttribute('data-disabled')).toBe(true)
    expect(label?.htmlFor).toBe('commission-creator')
    expect(description?.textContent).toBe('Public attribution label.')
    expect(error?.getAttribute('role')).toBe('alert')
    expect(error?.textContent).toBe('Creator is required.')
  })

  it('renders badge variants, custom render targets, and focus outlines without outline-none', async () => {
    await dom.render(
      <div>
        <Badge>Default</Badge>
        <Badge variant="secondary">Secondary</Badge>
        <Badge variant="outline">Outline</Badge>
        <Badge variant="chip" render={<button type="button" />}>Tag chip</Badge>
        <Badge variant="destructive">Hidden</Badge>
      </div>,
    )

    const badges = Array.from(dom.container.querySelectorAll('[data-slot="badge"]'))
    expect(badges).toHaveLength(5)
    expect(badges[0].getAttribute('data-variant')).toBe('default')
    expect(badges[3].tagName).toBe('BUTTON')
    expect(badges[3].getAttribute('data-variant')).toBe('chip')
    expect(getClassTokens(badges[3])).toContain('text-caption')

    for (const badge of badges) {
      const tokens = getClassTokens(badge)
      expect(tokens).toContain('focus-visible:outline-2')
      expect(tokens).not.toContain('outline-none')
    }
  })

  it('renders alert variants with status role, title, and description', async () => {
    await dom.render(
      <div>
        <Alert>
          <AlertTitle>Info</AlertTitle>
          <AlertDescription>Saved draft.</AlertDescription>
        </Alert>
        <Alert variant="warning">
          <AlertTitle>Warning</AlertTitle>
          <AlertDescription>Unsaved edits remain.</AlertDescription>
        </Alert>
        <Alert variant="destructive">
          <AlertTitle>Error</AlertTitle>
          <AlertDescription>Upload failed.</AlertDescription>
        </Alert>
        <Alert variant="success">
          <AlertTitle>Success</AlertTitle>
          <AlertDescription>Rebuild queued.</AlertDescription>
        </Alert>
      </div>,
    )

    const alerts = Array.from(dom.container.querySelectorAll('[data-slot="alert"]'))
    expect(alerts).toHaveLength(4)
    for (const alert of alerts) {
      expect(alert.getAttribute('role')).toBe('alert')
    }
    expect(alerts[1].querySelector('[data-slot="alert-title"]')?.textContent).toBe('Warning')
    expect(alerts[2].querySelector('[data-slot="alert-description"]')?.textContent).toBe('Upload failed.')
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
        FieldError: SsrFieldError,
        FieldGroup: SsrFieldGroup,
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
      <SsrFieldGroup>
        <SsrField>
          <SsrFieldLabel htmlFor="ssr-creator">Creator</SsrFieldLabel>
          <SsrInput id="ssr-creator" placeholder="Search" />
          <SsrFieldDescription>Helper text</SsrFieldDescription>
          <SsrFieldError>Required</SsrFieldError>
        </SsrField>
        <SsrButton variant="secondary" size="sm">Save</SsrButton>
        <SsrBadge variant="chip">Tag</SsrBadge>
        <SsrAlert variant="warning">
          <SsrAlertTitle>Notice</SsrAlertTitle>
          <SsrAlertDescription>Details</SsrAlertDescription>
        </SsrAlert>
      </SsrFieldGroup>,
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

  it('labels description-only toasts via toast title so toast dialogs have an accessible name', async () => {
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

    await dom.render(
      <ToastProvider enablePersistentNotices={false}>
        <Trigger />
      </ToastProvider>,
    )

    await act(async () => {
      dom.container.querySelector<HTMLButtonElement>('button')?.click()
    })

    const toastRoot = document.querySelector<HTMLElement>('[data-slot="toast-root"]')
    const toastTitle = toastRoot?.querySelector<HTMLElement>('[data-slot="toast-title"]')
    expect(toastRoot).not.toBeNull()
    expect(toastTitle?.textContent).toBe('Commission saved.')
    expect(toastRoot?.getAttribute('aria-labelledby')).toBe(toastTitle?.id)
  })

  it('renders spinner with motion-safe spin so reduced-motion is respected by default', async () => {
    await dom.render(<Spinner className="size-5" />)

    const spinner = dom.container.querySelector('[data-slot="spinner"]')
    expect(spinner).not.toBeNull()
    expect(spinner?.getAttribute('aria-hidden')).toBe('true')

    const tokens = getClassTokens(spinner!)
    expect(tokens).toContain('motion-safe:animate-spin')
    expect(tokens).not.toContain('animate-spin')
    expect(tokens).toContain('size-5')
  })

  it('renders input group with h-9 desktop parity, coarse-pointer height, focus/invalid selectors, and unclipped right icon buttons', async () => {
    const onClear = vi.fn()
    await dom.render(
      <div>
        <InputGroup>
          <InputGroupAddon align="inline-start">
            <span>Q</span>
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            aria-label="Search commissions"
            aria-invalid="true"
            placeholder="Search"
          />
          <InputGroupAddon align="inline-end">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="Clear search"
              onClick={onClear}
            >
              X
            </Button>
          </InputGroupAddon>
        </InputGroup>
        <InputGroup>
          <InputGroupTextarea aria-label="Notes" placeholder="Details" />
        </InputGroup>
      </div>,
    )

    const groups = Array.from(dom.container.querySelectorAll('[data-slot="input-group"]'))
    expect(groups).toHaveLength(2)

    const [searchGroup] = groups
    const groupTokens = getClassTokens(searchGroup)
    expect(groupTokens).toContain('h-9')
    expect(groupTokens).toContain('pointer-coarse:min-h-11')
    expect(groupTokens).toContain('has-[[data-slot=input-group-control]:focus-visible]:outline-2')
    expect(groupTokens).toContain('has-[[data-slot=input-group-control][aria-invalid=true]]:border-red-500')
    expect(groupTokens).toContain('has-[[data-slot=input-group-control][data-invalid]]:border-red-500')
    expect(groupTokens).not.toContain('overflow-hidden')

    const input = searchGroup.querySelector<HTMLInputElement>('[data-slot="input-group-control"]')!
    expect(input.type).toBe('search')
    expect(input.getAttribute('aria-invalid')).toBe('true')
    const inputTokens = getClassTokens(input)
    expect(inputTokens).toContain('border-0')
    expect(inputTokens).toContain('h-auto')
    expect(inputTokens).toContain('pointer-coarse:min-h-0')
    expect(inputTokens).not.toContain('h-9')
    expect(inputTokens).not.toContain('border')
    expect(inputTokens).not.toContain('focus-visible:outline-2')

    const [startAddon, endAddon] = Array.from(
      searchGroup.querySelectorAll<HTMLElement>('[data-slot="input-group-addon"]'),
    )
    expect(startAddon.dataset.align).toBe('inline-start')
    expect(endAddon.dataset.align).toBe('inline-end')

    const clearButton = endAddon.querySelector<HTMLButtonElement>('button')!
    expect(getClassTokens(clearButton)).toContain('focus-visible:outline-2')
    expect(getClassTokens(clearButton)).toContain('pointer-coarse:size-11')

    await act(async () => {
      clearButton.click()
    })
    expect(onClear).toHaveBeenCalledOnce()

    const textarea = groups[1].querySelector<HTMLTextAreaElement>('[data-slot="input-group-control"]')!
    expect(getClassTokens(textarea)).toContain('border-0')
    expect(getClassTokens(textarea)).toContain('min-h-20')
  })

  it('renders switch sizes, coarse-pointer target, focus outline, and interactive toggle state', async () => {
    const onCheckedChange = vi.fn()
    await dom.render(
      <div>
        <Switch
          aria-label="Hide commission from public list"
          defaultChecked={false}
          onCheckedChange={checked => onCheckedChange(checked)}
        />
        <Switch
          size="sm"
          aria-label="Disabled switch"
          defaultChecked
          disabled
        />
      </div>,
    )

    const switches = Array.from(dom.container.querySelectorAll<HTMLElement>('[data-slot="switch"]'))
    expect(switches).toHaveLength(2)

    const [primarySwitch, disabledSwitch] = switches
    expect(primarySwitch.getAttribute('role')).toBe('switch')
    expect(primarySwitch.getAttribute('aria-checked')).toBe('false')
    expect(getClassTokens(primarySwitch)).toContain('focus-visible:outline-2')
    expect(getClassTokens(primarySwitch)).toContain('pointer-coarse:min-h-11')
    expect(getClassTokens(primarySwitch)).toContain('pointer-coarse:min-w-11')
    expect(getClassTokens(primarySwitch)).not.toContain('outline-none')

    const track = primarySwitch.querySelector('[data-slot="switch-track"]')!
    const thumb = primarySwitch.querySelector('[data-slot="switch-thumb"]')!
    expect(getClassTokens(track)).toContain('h-5')
    expect(getClassTokens(track)).toContain('w-9')
    expect(getClassTokens(thumb)).toContain('motion-reduce:transition-none')

    const smTrack = disabledSwitch.querySelector('[data-slot="switch-track"]')!
    expect(getClassTokens(smTrack)).toContain('h-4')
    expect(getClassTokens(smTrack)).toContain('w-7')
    expect(disabledSwitch.getAttribute('aria-checked')).toBe('true')

    await act(async () => {
      primarySwitch.click()
    })
    expect(primarySwitch.getAttribute('aria-checked')).toBe('true')
    expect(onCheckedChange).toHaveBeenCalledExactlyOnceWith(true)

    await act(async () => {
      disabledSwitch.click()
    })
    expect(disabledSwitch.getAttribute('aria-checked')).toBe('true')
  })

  it('renders dialog footer with mobile safe-area padding and clean justify overrides', async () => {
    await dom.render(
      <div>
        <DialogFooter>
          <Button variant="secondary">Cancel</Button>
          <Button>Save</Button>
        </DialogFooter>
        <DialogFooter className="flex-row flex-wrap items-center justify-between gap-3">
          <Button variant="ghost-destructive">Delete</Button>
          <div>
            <Button variant="secondary">Cancel</Button>
            <Button>Save</Button>
          </div>
        </DialogFooter>
        <DialogFooter className="justify-end">
          <Button>Apply</Button>
        </DialogFooter>
      </div>,
    )

    const footers = Array.from(dom.container.querySelectorAll('[data-slot="dialog-footer"]'))
    expect(footers).toHaveLength(3)

    const [defaultFooter, splitFooter, endFooter] = footers
    const defaultTokens = getClassTokens(defaultFooter)
    expect(defaultTokens).toContain('pb-[max(1rem,env(safe-area-inset-bottom))]')
    expect(defaultTokens).toContain('sm:pb-3.5')
    expect(defaultTokens).toContain('justify-end')
    expect(defaultTokens).not.toContain('sm:justify-end')

    const splitTokens = getClassTokens(splitFooter)
    expect(splitTokens).toContain('pb-[max(1rem,env(safe-area-inset-bottom))]')
    expect(splitTokens).toContain('sm:pb-3.5')
    expect(splitTokens).toContain('justify-between')
    expect(splitTokens).not.toContain('justify-end')
    expect(splitTokens).not.toContain('sm:justify-end')

    const endTokens = getClassTokens(endFooter)
    expect(endTokens).toContain('justify-end')
    expect(endTokens).not.toContain('sm:justify-end')
  })

  it('exports segmented tabs list and trigger variants supporting both data-active and aria-pressed', () => {
    const listClasses = tabsListVariants({ variant: 'segmented' }).split(/\s+/)
    const triggerClasses = tabsTriggerVariants({ variant: 'segmented', size: 'sm' }).split(/\s+/)

    expect(listClasses).toContain('rounded-lg')
    expect(triggerClasses).toContain('data-[active]:bg-white')
    expect(triggerClasses).toContain('aria-pressed:bg-white')
    expect(triggerClasses).toContain('pointer-coarse:min-h-11')
    expect(triggerClasses).toContain('focus-visible:outline-2')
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
})
