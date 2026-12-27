// @vitest-environment jsdom
import { act, createElement, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildWorkGroupOptions, getDefaultPartNumber } from '../../lib/commissionWorkGroups'
import { createDomHarness, setInputValue } from '../../test/domHarness'
import {
  CommissionCharacterField,
  CommissionDateField,
  CommissionHiddenSwitch,
  CommissionWorkGroupField,
} from './CommissionFormFields'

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

function DateFieldHarness({ initialValue = '2026-04-01', onExposeSetValue }: { initialValue?: string, onExposeSetValue?: (setter: (value: string) => void) => void }) {
  const [value, setValue] = useState(initialValue)
  onExposeSetValue?.(setValue)
  return createElement('form', null, createElement(CommissionDateField, { value, onChange: setValue }))
}

describe('commission form fields', () => {
  const dom = createDomHarness()

  afterEach(async () => {
    await dom.unmount()
    vi.useRealTimers()
  })

  it('drives accessible month calendar, roving tabindex, date picking, and future-date custom validity', async () => {
    vi.useFakeTimers({
      toFake: ['Date'],
    })
    vi.setSystemTime(new Date('2026-04-15T12:00:00Z'))
    let setDateProgrammatically!: (value: string) => void
    await dom.render(createElement(DateFieldHarness, {
      initialValue: '2026-04-01',
      onExposeSetValue: (setter) => { setDateProgrammatically = setter },
    }))

    const openCalendar = async () => {
      await act(async () => dom.container.querySelector<HTMLButtonElement>('button[aria-label="Choose delivery date"]')?.click())
      return document.querySelector<HTMLElement>('[role="dialog"][aria-label="Choose delivery date"]')!
    }
    const tabbableDays = (cal: HTMLElement) =>
      [
        ...cal.querySelectorAll<HTMLButtonElement>('[data-calendar-date]'),
      ].filter(d => d.tabIndex === 0).map(d => d.dataset.calendarDate)

    const calendar = await openCalendar()
    expect(calendar.textContent).toContain('April 2026')
    expect(tabbableDays(calendar)).toEqual(['2026-04-01'])
    await vi.waitFor(() => expect(document.activeElement?.getAttribute('data-calendar-date')).toBe('2026-04-01'))

    await act(async () => calendar.querySelector<HTMLButtonElement>('button[aria-label="Next month"]')?.click())
    expect(tabbableDays(calendar)).toEqual(['2026-05-01'])
    await act(async () => calendar.querySelector<HTMLButtonElement>('button[aria-label="Previous month"]')?.click())
    await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="April 27, 2026"]')?.click())

    const input = dom.container.querySelector<HTMLInputElement>('input[name="commissionDate"]')!
    expect(input.value).toBe('2026-04-27')
    expect(document.querySelector('[role="dialog"][aria-label="Choose delivery date"]')).toBeNull()

    // Future date custom validity check (UTC+14), including programmatic value updates (e.g. filename auto-fill)
    vi.setSystemTime(new Date('2026-10-09T12:00:00Z'))
    await setInputValue(input, '2999-12-31')
    expect(input.validity.customError).toBe(true)
    expect(input.validationMessage).toBe('Commission date cannot be in the future.')
    await act(async () => setDateProgrammatically('2026-10-10'))
    expect(input.validity.customError).toBe(false)
  })

  it('recomputes local today live when Today is clicked after midnight while the popover is open', async () => {
    vi.useFakeTimers({
      toFake: ['Date'],
    })
    vi.setSystemTime(new Date(2026, 3, 15, 23, 59, 0))
    await dom.render(createElement(DateFieldHarness, { initialValue: '' }))

    await act(async () => dom.container.querySelector<HTMLButtonElement>('button[aria-label="Choose delivery date"]')?.click())
    const calendar = document.querySelector<HTMLElement>('[role="dialog"][aria-label="Choose delivery date"]')!
    expect(calendar.querySelector('[data-calendar-date="2026-04-15"]')?.hasAttribute('data-today')).toBe(true)

    // Advance past local midnight while the popover remains open.
    vi.setSystemTime(new Date(2026, 3, 16, 0, 1, 0))
    await act(async () => calendar.querySelector<HTMLButtonElement>('button[aria-label="Select today"]')?.click())

    const input = dom.container.querySelector<HTMLInputElement>('input[name="commissionDate"]')!
    expect(input.value).toBe('2026-04-16')
    expect(document.querySelector('[role="dialog"][aria-label="Choose delivery date"]')).toBeNull()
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

    await dom.render(<PartingHarness />)
    const checkbox = () => dom.container.querySelector<HTMLElement>('[role="checkbox"]')!
    expect(new FormData(dom.container.querySelector('form')!).get('workGroupId')).toBe('')
    await act(async () => checkbox().click())
    expect(new FormData(dom.container.querySelector('form')!).get('workGroupId')).toBe('new')
    expect(new FormData(dom.container.querySelector('form')!).get('partNumber')).toBe('1')

    await dom.render(<PartingHarness key="existing" initialGroup="existing-group" initialPart="2" />)
    await act(async () => checkbox().click())
    expect(new FormData(dom.container.querySelector('form')!).get('partNumber')).toBeNull()
    await act(async () => checkbox().click())
    expect(new FormData(dom.container.querySelector('form')!).get('workGroupId')).toBe('existing-group')
    expect(new FormData(dom.container.querySelector('form')!).get('partNumber')).toBe('2')
  })

  it('keeps the character select placeholder stable while loading without showing empty copy', async () => {
    const onChange = () => {}
    await dom.render(<CommissionCharacterField options={[]} selectedCharacterId={null} onChange={onChange} dataState="loading" />)
    const trigger = dom.container.querySelector<HTMLButtonElement>('[role="combobox"]')!
    expect(trigger.textContent).toContain('Select character')
    expect(trigger.disabled).toBe(true)
    expect(dom.container.textContent).not.toContain('No characters')

    await dom.render(
      <CommissionCharacterField
        options={[
          { id: 1, name: 'Character 1' },
        ]}
        selectedCharacterId={null}
        onChange={onChange}
      />,
    )
    expect(dom.container.querySelector('[role="combobox"]')?.textContent).toBe(trigger.textContent)
    expect(dom.container.querySelector<HTMLButtonElement>('[role="combobox"]')?.disabled).toBe(false)
  })

  it('exposes Hidden control as an accessible switch and submits FormData hidden=on only when checked', async () => {
    function HiddenSwitchHarness() {
      const [isHidden, setIsHidden] = useState(false)
      return (
        <form>
          <CommissionHiddenSwitch isHidden={isHidden} onChange={setIsHidden} />
        </form>
      )
    }

    await dom.render(<HiddenSwitchHarness />)
    const hiddenSwitch = dom.container.querySelector<HTMLElement>('[role="switch"]')!
    expect(hiddenSwitch).not.toBeNull()
    expect(dom.container.querySelector('#commission-hidden')).not.toBeNull()
    expect(hiddenSwitch.getAttribute('aria-label')).toBe('Hide commission from public list')
    expect(hiddenSwitch.getAttribute('aria-checked')).toBe('false')
    expect(new FormData(dom.container.querySelector('form')!).get('hidden')).toBeNull()

    await act(async () => hiddenSwitch.click())
    expect(hiddenSwitch.getAttribute('aria-checked')).toBe('true')
    expect(new FormData(dom.container.querySelector('form')!).get('hidden')).toBe('on')

    await act(async () => hiddenSwitch.click())
    expect(hiddenSwitch.getAttribute('aria-checked')).toBe('false')
    expect(new FormData(dom.container.querySelector('form')!).get('hidden')).toBeNull()
  })
})
