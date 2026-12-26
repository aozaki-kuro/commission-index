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
  return element.className.split(/\s+/).filter(Boolean)
}

describe('core ui primitives', () => {
  const dom = createDomHarness()

  afterEach(async () => {
    await dom.unmount()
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
})
