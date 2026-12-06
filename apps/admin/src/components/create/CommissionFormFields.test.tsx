// @vitest-environment jsdom
import { act, createElement, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildWorkGroupOptions, getDefaultPartNumber } from '../../lib/commissionWorkGroups'
import { CommissionCharacterField, CommissionDateField, CommissionWorkGroupField } from './CommissionFormFields'

function PartingHarness({ initialGroup = '', initialPart = '' }: { initialGroup?: string, initialPart?: string }) {
  const [value, setValue] = useState(initialGroup)
  const [partNumber, setPartNumber] = useState(initialPart)
  return (
    <form>
      <CommissionWorkGroupField
        options={[
          { id: 'existing-group', highestPartNumber: 2, label: 'Existing group' },
        ]}
        value={value}
        onChange={setValue}
        partNumber={partNumber}
        onPartNumberChange={setPartNumber}
      />
    </form>
  )
}

function DateFieldHarness({ initialValue = '2026-04-01' }: { initialValue?: string }) {
  const [value, setValue] = useState(initialValue)
  return createElement('form', null, createElement(CommissionDateField, { value, onChange: setValue }))
}

describe('commission form fields', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>

  afterEach(async () => {
    await act(async () => root?.unmount())
    container?.remove()
    vi.useRealTimers()
  })

  async function render(node: React.ReactNode) {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
    container?.remove()
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    await act(async () => root.render(node))
  }

  it('drives accessible month calendar, roving tabindex, date picking, and future-date custom validity', async () => {
    vi.useFakeTimers({
      toFake: ['Date'],
    })
    vi.setSystemTime(new Date('2026-04-15T12:00:00Z'))
    await render(createElement(DateFieldHarness, { initialValue: '2026-04-01' }))

    const openCalendar = async () => {
      await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Choose delivery date"]')?.click())
      return document.querySelector<HTMLElement>('[role="dialog"][aria-label="Choose delivery date"]')!
    }
    const tabbableDays = (cal: HTMLElement) =>
      [
        ...cal.querySelectorAll<HTMLButtonElement>('[data-calendar-date]'),
      ].filter(d => d.tabIndex === 0).map(d => d.dataset.calendarDate)

    const calendar = await openCalendar()
    expect(calendar.textContent).toContain('April 2026')
    expect(tabbableDays(calendar)).toEqual(['2026-04-01'])
    expect(document.activeElement?.getAttribute('data-calendar-date')).toBe('2026-04-01')

    await act(async () => calendar.querySelector<HTMLButtonElement>('button[aria-label="Next month"]')?.click())
    expect(tabbableDays(calendar)).toEqual(['2026-05-01'])
    await act(async () => calendar.querySelector<HTMLButtonElement>('button[aria-label="Previous month"]')?.click())
    await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="April 27, 2026"]')?.click())

    const input = container.querySelector<HTMLInputElement>('input[name="commissionDate"]')!
    expect(input.value).toBe('2026-04-27')
    expect(document.querySelector('[role="dialog"][aria-label="Choose delivery date"]')).toBeNull()

    // Future date custom validity check (UTC+14)
    vi.setSystemTime(new Date('2026-10-09T12:00:00Z'))
    const setTypedValue = (val: string) => act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, val)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await setTypedValue('2999-12-31')
    expect(input.validity.customError).toBe(true)
    expect(input.validationMessage).toBe('Commission date cannot be in the future.')
    await setTypedValue('2026-10-10')
    expect(input.validity.customError).toBe(false)
  })

  it('builds work-group options/defaults and preserves opt-in part selection across uncheck/recheck', async () => {
    expect(buildWorkGroupOptions([
      {
        characterName: 'Sakura',
        commissionDate: '2025-03-02',
        creatorName: 'Artist',
        workGroupId: 'group-a',
        partNumber: 2,
      },
      {
        characterName: 'Sakura',
        commissionDate: '2025-03-02',
        creatorName: 'Artist',
        workGroupId: 'group-a',
        partNumber: 1,
      },
      {
        characterName: 'Rin',
        commissionDate: null,
        creatorName: null,
        workGroupId: 'group-b',
        partNumber: 1,
      },
      {
        characterName: 'Maya',
        commissionDate: '2025-03-02',
        creatorName: 'Artist',
        workGroupId: null,
        partNumber: null,
      },
    ])).toEqual([
      { id: 'group-b', label: 'Rin · Undated · Anon · 1 part', highestPartNumber: 1 },
      { id: 'group-a', label: 'Sakura · 2025-03-02 · Artist · 2 parts', highestPartNumber: 2 },
    ])
    expect(getDefaultPartNumber('new', [])).toBe('1')
    expect(getDefaultPartNumber('g', [
      { id: 'g', label: 'L', highestPartNumber: 2 },
    ])).toBe('3')
    expect(getDefaultPartNumber('', [])).toBe('')

    await render(<PartingHarness />)
    const checkbox = () => container.querySelector<HTMLInputElement>('input[type="checkbox"]')!
    expect(new FormData(container.querySelector('form')!).get('workGroupId')).toBe('')
    await act(async () => checkbox().click())
    expect(new FormData(container.querySelector('form')!).get('workGroupId')).toBe('new')
    expect(new FormData(container.querySelector('form')!).get('partNumber')).toBe('1')

    await act(async () => root.render(<PartingHarness key="existing" initialGroup="existing-group" initialPart="2" />))
    await act(async () => checkbox().click())
    expect(new FormData(container.querySelector('form')!).get('partNumber')).toBeNull()
    await act(async () => checkbox().click())
    expect(new FormData(container.querySelector('form')!).get('workGroupId')).toBe('existing-group')
    expect(new FormData(container.querySelector('form')!).get('partNumber')).toBe('2')
  })

  it('keeps the character select placeholder stable while loading without showing empty copy', async () => {
    const onChange = () => {}
    await render(<CommissionCharacterField options={[]} selectedCharacterId={null} onChange={onChange} dataState="loading" />)
    const trigger = container.querySelector<HTMLButtonElement>('[role="combobox"]')!
    expect(trigger.textContent).toContain('Select character')
    expect(trigger.disabled).toBe(true)
    expect(container.textContent).not.toContain('No characters')

    await act(async () => root.render(
      <CommissionCharacterField
        options={[
          { id: 1, name: 'Character 1' },
        ]}
        selectedCharacterId={null}
        onChange={onChange}
      />,
    ))
    expect(container.querySelector('[role="combobox"]')?.textContent).toBe(trigger.textContent)
    expect(container.querySelector<HTMLButtonElement>('[role="combobox"]')?.disabled).toBe(false)
  })
})
