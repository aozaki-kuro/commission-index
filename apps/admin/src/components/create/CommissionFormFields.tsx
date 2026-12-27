import type { ChangeEvent, ReactNode } from 'react'
import type { CommissionWorkGroupOption } from '../../lib/commissionWorkGroups'
import { isFutureCommissionDate } from '@commission-index/domain'
import { Button } from '@commission-index/ui/button'
import {
  Calendar,
  formatIsoDate,
  getLocalIsoDate,
  parseIsoDate,
} from '@commission-index/ui/calendar'
import { Checkbox } from '@commission-index/ui/checkbox'
import { Field, FieldDescription, FieldLabel } from '@commission-index/ui/field'
import { Input } from '@commission-index/ui/input'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from '@commission-index/ui/input-group'
import { Popover, PopoverContent, PopoverTrigger } from '@commission-index/ui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@commission-index/ui/select'
import { Switch } from '@commission-index/ui/switch'
import { Textarea } from '@commission-index/ui/textarea'
import { IconCalendar } from '@tabler/icons-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { getDefaultPartNumber } from '../../lib/commissionWorkGroups'

// Mirrors the worker rule so the error shows before submit; the worker stays authoritative.
function getCommissionDateValidityMessage(value: string) {
  if (!value) {
    return ''
  }
  if (parseIsoDate(value) === null) {
    return 'Enter a real date in YYYY-MM-DD format.'
  }
  return isFutureCommissionDate(value, new Date())
    ? 'Commission date cannot be in the future.'
    : ''
}

interface ControlledTextFieldProps {
  value: string
  onChange: (value: string) => void
}

interface CharacterSelectOption {
  id: number
  name: string
}

interface CommissionCharacterFieldProps {
  options: CharacterSelectOption[]
  selectedCharacterId: number | null
  onChange: (id: number | null) => void
  disabled?: boolean
  dataState?: 'loading' | 'ready' | 'unavailable'
}

export function CommissionCharacterField({
  options,
  selectedCharacterId,
  onChange,
  disabled = false,
  dataState = 'ready',
}: CommissionCharacterFieldProps) {
  const hasCharacters = options.length > 0
  const isDisabled = disabled || dataState !== 'ready' || !hasCharacters
  const selectItems = useMemo(
    () => options.map(option => ({
      label: option.name,
      value: String(option.id),
    })),
    [options],
  )

  return (
    <Field>
      <input
        type="hidden"
        name="characterId"
        value={selectedCharacterId === null
          ? ''
          : String(selectedCharacterId)}
      />
      <FieldLabel htmlFor="create-commission-character">
        Character
      </FieldLabel>
      <Select
        items={selectItems}
        value={selectedCharacterId === null
          ? null
          : String(selectedCharacterId)}
        onValueChange={value => onChange(value
          ? Number(value)
          : null)}
        disabled={isDisabled}
      >
        <SelectTrigger
          id="create-commission-character"
          aria-label="Character"
          aria-busy={dataState === 'loading'}
        >
          <SelectValue placeholder="Select character" />
        </SelectTrigger>
        <SelectContent>
          {options.map(option => (
            <SelectItem key={option.id} value={String(option.id)}>
              {option.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <FieldDescription>
        {dataState === 'ready' && !hasCharacters
          ? 'Add a character to get started.'
          : 'Choose a character.'}
      </FieldDescription>
    </Field>
  )
}

interface CommissionWorkGroupFieldProps {
  options: CommissionWorkGroupOption[]
  value: string
  onChange: (value: string) => void
  partNumber: string
  onPartNumberChange: (value: string) => void
  visibilityControl?: ReactNode
}

export function CommissionDateField({
  value,
  onChange,
}: ControlledTextFieldProps) {
  const dateInputRef = useRef<HTMLInputElement>(null)
  const previousValueRef = useRef(value)

  // Keep customValidity in sync when value changes programmatically (e.g. filename date auto-fill),
  // without pre-validating an untouched initial value on mount.
  useEffect(() => {
    if (previousValueRef.current === value) {
      return
    }
    previousValueRef.current = value
    dateInputRef.current?.setCustomValidity(getCommissionDateValidityMessage(value))
  }, [value])

  const handleDateInput = (event: ChangeEvent<HTMLInputElement>) => {
    const nextValue = event.target.value
    previousValueRef.current = nextValue
    event.target.setCustomValidity(getCommissionDateValidityMessage(nextValue))
    onChange(nextValue)
  }

  return (
    <Field>
      <FieldLabel htmlFor="create-commission-date">
        Delivery date
      </FieldLabel>
      <InputGroup className="h-9 items-center pointer-coarse:min-h-11">
        <InputGroupInput
          ref={dateInputRef}
          id="create-commission-date"
          type="text"
          name="commissionDate"
          inputMode="numeric"
          autoComplete="off"
          placeholder="YYYY-MM-DD"
          pattern="[0-9]{4}-[0-9]{2}-[0-9]{2}"
          title="Enter a valid date in YYYY-MM-DD format."
          required
          value={value}
          onChange={handleDateInput}
          onBlur={(event) => {
            event.currentTarget.setCustomValidity(
              getCommissionDateValidityMessage(event.currentTarget.value),
            )
          }}
          className="h-full min-h-0 tabular-nums pointer-coarse:min-h-0"
          aria-describedby="create-commission-date-hint"
        />
        <InputGroupAddon align="inline-end" className="h-full self-stretch border-l border-gray-200/90 p-0 dark:border-gray-700/90">
          <CommissionDatePicker
            value={value}
            onSelect={(dateValue) => {
              dateInputRef.current?.setCustomValidity(getCommissionDateValidityMessage(dateValue))
              onChange(dateValue)
            }}
          />
        </InputGroupAddon>
      </InputGroup>
      <FieldDescription id="create-commission-date-hint">
        Use YYYY-MM-DD.
      </FieldDescription>
    </Field>
  )
}

interface CommissionDatePickerProps {
  value: string
  onSelect: (value: string) => void
}

function CommissionDatePicker({ value, onSelect }: CommissionDatePickerProps) {
  const selectedDate = parseIsoDate(value)
  const [today, setToday] = useState(getLocalIsoDate)
  const calendarRef = useRef<HTMLDivElement>(null)
  const [visibleMonth, setVisibleMonth] = useState(
    () => selectedDate ?? parseIsoDate(today)!,
  )
  const [isOpen, setIsOpen] = useState(false)

  const handleOpenChange = (open: boolean) => {
    if (open) {
      const currentToday = getLocalIsoDate()
      setToday(currentToday)
      setVisibleMonth(selectedDate ?? parseIsoDate(currentToday)!)
    }
    setIsOpen(open)
  }

  return (
    <Popover open={isOpen} onOpenChange={handleOpenChange}>
      <PopoverTrigger
        render={(
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Choose delivery date"
            aria-haspopup="dialog"
            className="h-full w-9 rounded-l-none rounded-r-[calc(var(--radius-lg)-1px)] text-gray-700 focus-visible:z-10 pointer-coarse:-my-px pointer-coarse:size-11 dark:text-gray-200"
          />
        )}
      >
        <IconCalendar className="size-4" stroke={1.8} aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent
        role="dialog"
        aria-label="Choose delivery date"
        side="bottom"
        align="start"
        sideOffset={8}
        positionerClassName="z-80"
        className="w-[min(20rem,calc(100vw-2rem))] p-4"
        initialFocus={() => {
          const targetIso = formatIsoDate(selectedDate ?? parseIsoDate(today)!)
          return calendarRef.current?.querySelector<HTMLButtonElement>(
            `[data-calendar-date="${targetIso}"]`,
          ) ?? true
        }}
      >
        <Calendar
          ref={calendarRef}
          value={value}
          month={visibleMonth}
          onMonthChange={setVisibleMonth}
          today={today}
          onSelect={(isoDate) => {
            setToday(getLocalIsoDate())
            onSelect(isoDate)
            setIsOpen(false)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

export function CommissionCreatorField({ value, onChange }: ControlledTextFieldProps) {
  return (
    <Field>
      <FieldLabel htmlFor="create-commission-creator">
        Creator (optional)
      </FieldLabel>
      <Input
        id="create-commission-creator"
        type="text"
        name="creatorName"
        autoComplete="off"
        placeholder="Artist or studio"
        value={value}
        onChange={event => onChange(event.target.value)}
      />
      <FieldDescription>
        Leave blank if unknown.
      </FieldDescription>
    </Field>
  )
}

export function CommissionWorkGroupField({
  options,
  value,
  onChange,
  partNumber,
  onPartNumberChange,
  visibilityControl,
}: CommissionWorkGroupFieldProps) {
  const selectedGroup = options.find(option => option.id === value)
  const isGrouped = Boolean(value)
  const previousSelectionRef = useRef({ value, partNumber })
  const workGroupSelectItems = useMemo(
    () => [
      { label: 'New multi-part group', value: 'new' },
      ...options.map(option => ({ label: option.label, value: option.id })),
    ],
    [options],
  )

  return (
    <div className="min-w-0">
      <input type="hidden" name="workGroupId" value={value} />
      <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
        <label className="flex min-h-9 cursor-pointer items-center gap-2.5 text-sm font-medium text-gray-700 select-none pointer-coarse:min-h-11 dark:text-gray-200">
          <Checkbox
            checked={isGrouped}
            aria-expanded={isGrouped}
            aria-controls="commission-parting-fields"
            onCheckedChange={(checked) => {
              if (!checked) {
                previousSelectionRef.current = { value, partNumber }
                onChange('')
                onPartNumberChange('')
                return
              }
              const nextValue = previousSelectionRef.current.value || 'new'
              onChange(nextValue)
              onPartNumberChange(previousSelectionRef.current.partNumber || partNumber || getDefaultPartNumber(nextValue, options))
            }}
          />
          Part of a multi-part work
        </label>
        {visibilityControl}
      </div>
      {isGrouped
        ? (
            <div id="commission-parting-fields" className="mt-3 grid min-w-0 gap-4 md:grid-cols-[2fr_1fr]">
              <Field>
                <FieldLabel htmlFor="create-commission-work-group">
                  Part group
                </FieldLabel>
                <Select
                  items={workGroupSelectItems}
                  value={value}
                  onValueChange={(nextValue) => {
                    if (!nextValue) {
                      return
                    }
                    onChange(nextValue)
                    onPartNumberChange(
                      nextValue === 'new' && partNumber
                        ? partNumber
                        : getDefaultPartNumber(nextValue, options),
                    )
                  }}
                >
                  <SelectTrigger
                    id="create-commission-work-group"
                    aria-label="Part grouping"
                    className="min-w-0"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="new">New multi-part group</SelectItem>
                    {options.map(option => (
                      <SelectItem key={option.id} value={option.id}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FieldDescription>
                  Keep separately published parts in one explicit group.
                </FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor="create-commission-part-number">
                  Part number
                </FieldLabel>
                <Input
                  id="create-commission-part-number"
                  type="number"
                  name="partNumber"
                  min={1}
                  step={1}
                  required
                  value={partNumber}
                  onChange={event => onPartNumberChange(event.target.value)}
                  className="tabular-nums"
                  aria-label="Part number"
                />
                <FieldDescription className="tabular-nums">
                  {selectedGroup
                    ? `Next available: ${selectedGroup.highestPartNumber + 1}.`
                    : 'Use a positive whole number.'}
                </FieldDescription>
              </Field>
            </div>
          )
        : null}
    </div>
  )
}

export function CommissionLinksField({
  value,
  onChange,
}: ControlledTextFieldProps) {
  return (
    <Field>
      <FieldLabel htmlFor="create-commission-links">
        Links (optional, one per line)
      </FieldLabel>
      <Textarea
        id="create-commission-links"
        name="links"
        rows={3}
        placeholder="https://example.com"
        value={value}
        onChange={event => onChange(event.target.value)}
      />
      <FieldDescription>
        Paste each URL on a separate line, or leave blank if none.
      </FieldDescription>
    </Field>
  )
}

interface CommissionDesignDescriptionFieldsProps {
  designValue: string
  onDesignChange: (value: string) => void
  descriptionValue: string
  onDescriptionChange: (value: string) => void
  descriptionPlaceholder?: string
}

export function CommissionDesignDescriptionFields({
  designValue,
  onDesignChange,
  descriptionValue,
  onDescriptionChange,
  descriptionPlaceholder,
}: CommissionDesignDescriptionFieldsProps) {
  return (
    <div className="
      grid gap-4
      @min-[30rem]/fields:grid-cols-2
    "
    >
      <Field>
        <FieldLabel htmlFor="create-commission-design">
          Design link (optional)
        </FieldLabel>
        <Input
          id="create-commission-design"
          type="url"
          inputMode="url"
          name="design"
          placeholder="https://example.com"
          value={designValue}
          onChange={event => onDesignChange(event.target.value)}
        />
      </Field>

      <Field>
        <FieldLabel htmlFor="create-commission-description">
          Description (optional)
        </FieldLabel>
        <Input
          id="create-commission-description"
          type="text"
          name="description"
          placeholder={descriptionPlaceholder}
          value={descriptionValue}
          onChange={event => onDescriptionChange(event.target.value)}
        />
      </Field>
    </div>
  )
}

export function CommissionKeywordField({ value, onChange }: ControlledTextFieldProps) {
  return (
    <Field>
      <FieldLabel htmlFor="create-commission-keyword">
        Keywords (optional, comma-separated, search-only)
      </FieldLabel>
      <Input
        id="create-commission-keyword"
        type="text"
        name="keyword"
        placeholder="e.g. studio k, skeb, private tag"
        value={value}
        onChange={event => onChange(event.target.value)}
      />
      <FieldDescription>
        Separate keywords with commas. They are searchable but never rendered publicly.
      </FieldDescription>
    </Field>
  )
}

interface CommissionHiddenSwitchProps {
  isHidden: boolean
  onChange: (next: boolean) => void
}

export function CommissionHiddenSwitch({
  isHidden,
  onChange,
}: CommissionHiddenSwitchProps) {
  return (
    <label className="flex min-h-9 cursor-pointer items-center gap-2.5 text-sm font-medium text-gray-700 select-none pointer-coarse:min-h-11 dark:text-gray-200">
      <Switch
        id="commission-hidden"
        name="hidden"
        checked={isHidden}
        onCheckedChange={checked => onChange(checked)}
        aria-label="Hide commission from public list"
      />
      Hidden
    </label>
  )
}
