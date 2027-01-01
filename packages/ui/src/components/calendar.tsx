import type { ComponentProps, KeyboardEvent } from 'react'
import { IconChevronLeft, IconChevronRight } from '@tabler/icons-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { cn, focusOutlineClass } from '../lib/cn'
import { Button } from './button'

const WEEKDAY_LABELS_MONDAY = [
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
  'Sat',
  'Sun',
] as const

const WEEKDAY_LABELS_SUNDAY = [
  'Sun',
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
  'Sat',
] as const

const monthFormatter = new Intl.DateTimeFormat('en', {
  month: 'long',
  timeZone: 'UTC',
  year: 'numeric',
})

const dateFormatter = new Intl.DateTimeFormat('en', {
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
  year: 'numeric',
})

export function parseIsoDate(value?: string): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return null
  }

  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  if (
    date.getUTCFullYear() !== year
    || date.getUTCMonth() !== month - 1
    || date.getUTCDate() !== day
  ) {
    return null
  }

  return date
}

export function formatIsoDate(date: Date): string {
  return [
    String(date.getUTCFullYear()).padStart(4, '0'),
    String(date.getUTCMonth() + 1).padStart(2, '0'),
    String(date.getUTCDate()).padStart(2, '0'),
  ].join('-')
}

export function getLocalIsoDate(now = new Date()): string {
  return [
    String(now.getFullYear()).padStart(4, '0'),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-')
}

function getMonthStart(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1))
}

function addDays(date: Date, amount: number): Date {
  return new Date(Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate() + amount,
  ))
}

function addMonthsClamped(date: Date, amount: number): Date {
  const targetYear = date.getUTCFullYear()
  const targetMonth = date.getUTCMonth() + amount
  const lastDayOfTargetMonth = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate()
  return new Date(Date.UTC(
    targetYear,
    targetMonth,
    Math.min(date.getUTCDate(), lastDayOfTargetMonth),
  ))
}

function buildCalendarWeeks(month: Date, weekStartsOn: 0 | 1): Date[][] {
  const firstDay = getMonthStart(month)
  const startOffset = weekStartsOn === 1
    ? (firstDay.getUTCDay() + 6) % 7
    : firstDay.getUTCDay()
  const gridStart = addDays(firstDay, -startOffset)

  const dates = Array.from({ length: 42 }, (_, index) => addDays(gridStart, index))
  return Array.from({ length: 6 }, (_, weekIndex) => dates.slice(weekIndex * 7, weekIndex * 7 + 7))
}

function isSameUtcMonth(a: Date, b: Date): boolean {
  return a.getUTCFullYear() === b.getUTCFullYear() && a.getUTCMonth() === b.getUTCMonth()
}

export interface CalendarProps extends Omit<ComponentProps<'div'>, 'onSelect'> {
  /** Selected date in `YYYY-MM-DD` format. */
  value?: string
  /** Called with a `YYYY-MM-DD` string when the user selects a day or clicks Today. */
  onSelect?: (isoDate: string) => void
  /** Controlled visible month (any UTC Date within that month). */
  month?: Date
  /** Initial visible month when uncontrolled. Defaults to `value` or local today. */
  defaultMonth?: Date
  /** Called when the visible month changes via controls or keyboard navigation. */
  onMonthChange?: (month: Date) => void
  /** Override local-today (`YYYY-MM-DD`); defaults to current local date on mount/open. */
  today?: string
  /** Predicate to disable specific `YYYY-MM-DD` dates. */
  disabledDate?: (isoDate: string) => boolean
  /** Render the Today shortcut button in the footer. Defaults to `true`. */
  showTodayButton?: boolean
  /** First day of the week: `1` (Monday, default) or `0` (Sunday). */
  weekStartsOn?: 0 | 1
}

export function Calendar({
  className,
  defaultMonth,
  disabledDate,
  month,
  onFocusCapture,
  onMonthChange,
  onPointerEnter,
  onSelect,
  ref,
  showTodayButton = true,
  today,
  value,
  weekStartsOn = 1,
  ...props
}: CalendarProps) {
  const rootRef = useRef<HTMLDivElement>(null)
  const setRootNode = useCallback((node: HTMLDivElement | null) => {
    rootRef.current = node
    if (typeof ref === 'function') {
      ref(node)
    }
    else if (ref) {
      ref.current = node
    }
  }, [ref])

  const [liveToday, setLiveToday] = useState(() => getLocalIsoDate())
  const syncLiveToday = useCallback(() => {
    const next = getLocalIsoDate()
    setLiveToday(previous => (previous === next
      ? previous
      : next))
    return next
  }, [])

  useEffect(() => {
    const now = new Date()
    const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
    const delay = Math.max(1000, nextMidnight.getTime() - now.getTime() + 50)
    const timer = window.setTimeout(syncLiveToday, delay)
    return () => window.clearTimeout(timer)
  }, [liveToday, syncLiveToday])

  const resolvedToday = today ?? liveToday
  const selectedDate = parseIsoDate(value)

  const [uncontrolledMonth, setUncontrolledMonth] = useState<Date>(() => {
    if (defaultMonth) {
      return getMonthStart(defaultMonth)
    }
    if (selectedDate) {
      return getMonthStart(selectedDate)
    }
    const fallbackToday = parseIsoDate(resolvedToday) ?? parseIsoDate(getLocalIsoDate())!
    return getMonthStart(fallbackToday)
  })

  const visibleMonth = month
    ? getMonthStart(month)
    : uncontrolledMonth
  const [focusedDate, setFocusedDate] = useState<string | null>(null)
  const [focusRequest, setFocusRequest] = useState<{ date: string, seq: number } | null>(null)
  const lastHandledFocusSeqRef = useRef(0)

  const weeks = useMemo(
    () => buildCalendarWeeks(visibleMonth, weekStartsOn),
    [visibleMonth, weekStartsOn],
  )
  const weekdayLabels = weekStartsOn === 1
    ? WEEKDAY_LABELS_MONDAY
    : WEEKDAY_LABELS_SUNDAY

  const inMonthIsoDates = useMemo(() => {
    const result: string[] = []
    for (const week of weeks) {
      for (const date of week) {
        if (isSameUtcMonth(date, visibleMonth)) {
          result.push(formatIsoDate(date))
        }
      }
    }
    return result
  }, [visibleMonth, weeks])

  const enabledInMonthIsoDates = useMemo(
    () => inMonthIsoDates.filter(iso => !(disabledDate?.(iso) ?? false)),
    [disabledDate, inMonthIsoDates],
  )

  // Roving tabindex: exactly one in-month day is tabbable so Prev/Next navigation never strands the grid.
  const tabCandidates = enabledInMonthIsoDates.length > 0
    ? enabledInMonthIsoDates
    : inMonthIsoDates
  const tabStopValue = [focusedDate, value, resolvedToday].find(
    candidate => candidate !== null && candidate !== undefined && tabCandidates.includes(candidate),
  ) ?? tabCandidates[0]

  useEffect(() => {
    if (!focusRequest || focusRequest.seq === lastHandledFocusSeqRef.current) {
      return
    }
    lastHandledFocusSeqRef.current = focusRequest.seq
    const targetButton = rootRef.current?.querySelector<HTMLButtonElement>(
      `[data-calendar-date="${focusRequest.date}"]`,
    )
    if (targetButton && !targetButton.disabled) {
      targetButton.focus()
    }
  }, [focusRequest])

  const updateVisibleMonth = (nextMonth: Date) => {
    const normalized = getMonthStart(nextMonth)
    if (!month) {
      setUncontrolledMonth(normalized)
    }
    onMonthChange?.(normalized)
  }

  const isDateDisabled = (date: Date) => disabledDate?.(formatIsoDate(date)) ?? false

  const findNextEnabledDateByStep = (start: Date, stepDays: number, maxSteps = 366): Date | null => {
    let candidate = start
    for (let step = 0; step < maxSteps; step += 1) {
      if (!isDateDisabled(candidate)) {
        return candidate
      }
      candidate = addDays(candidate, stepDays)
    }
    return null
  }

  const findNearestEnabledInMonth = (targetDate: Date): Date | null => {
    const monthStart = getMonthStart(targetDate)
    const year = monthStart.getUTCFullYear()
    const monthIndex = monthStart.getUTCMonth()
    const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate()
    const anchorDay = targetDate.getUTCDate()

    for (let offset = 0; offset < daysInMonth; offset += 1) {
      const before = anchorDay - offset
      if (before >= 1) {
        const candidate = new Date(Date.UTC(year, monthIndex, before))
        if (!isDateDisabled(candidate)) {
          return candidate
        }
      }
      if (offset > 0) {
        const after = anchorDay + offset
        if (after <= daysInMonth) {
          const candidate = new Date(Date.UTC(year, monthIndex, after))
          if (!isDateDisabled(candidate)) {
            return candidate
          }
        }
      }
    }
    return null
  }

  const moveFocusToDate = (targetDate: Date) => {
    const targetIso = formatIsoDate(targetDate)
    setFocusedDate(targetIso)
    if (!isSameUtcMonth(targetDate, visibleMonth)) {
      updateVisibleMonth(targetDate)
    }
    setFocusRequest(prev => ({ date: targetIso, seq: (prev?.seq ?? 0) + 1 }))
  }

  const handleDayKeyDown = (event: KeyboardEvent<HTMLButtonElement>, date: Date) => {
    let nextDate: Date | null = null

    if (event.key === 'ArrowLeft') {
      nextDate = findNextEnabledDateByStep(addDays(date, -1), -1)
    }
    else if (event.key === 'ArrowRight') {
      nextDate = findNextEnabledDateByStep(addDays(date, 1), 1)
    }
    else if (event.key === 'ArrowUp') {
      nextDate = findNextEnabledDateByStep(addDays(date, -7), -7)
    }
    else if (event.key === 'ArrowDown') {
      nextDate = findNextEnabledDateByStep(addDays(date, 7), 7)
    }
    else if (event.key === 'Home') {
      const dayOfWeek = weekStartsOn === 1
        ? (date.getUTCDay() + 6) % 7
        : date.getUTCDay()
      const rowStart = addDays(date, -dayOfWeek)
      nextDate = findNextEnabledDateByStep(rowStart, 1, dayOfWeek + 1)
    }
    else if (event.key === 'End') {
      const dayOfWeek = weekStartsOn === 1
        ? (date.getUTCDay() + 6) % 7
        : date.getUTCDay()
      const rowEnd = addDays(date, 6 - dayOfWeek)
      nextDate = findNextEnabledDateByStep(rowEnd, -1, 7 - dayOfWeek)
    }
    else if (event.key === 'PageUp' || event.key === 'PageDown') {
      const monthDelta = event.key === 'PageUp'
        ? (event.shiftKey
            ? -12
            : -1)
        : (event.shiftKey
            ? 12
            : 1)
      const targetMonthDate = addMonthsClamped(date, monthDelta)
      nextDate = isDateDisabled(targetMonthDate)
        ? findNearestEnabledInMonth(targetMonthDate)
        : targetMonthDate
    }
    else {
      return
    }

    event.preventDefault()
    if (!nextDate) {
      return
    }
    moveFocusToDate(nextDate)
  }

  const handleSelectIso = (isoDate: string) => {
    if (disabledDate?.(isoDate)) {
      return
    }
    setFocusedDate(isoDate)
    onSelect?.(isoDate)
  }

  const handleSelectToday = () => {
    const currentToday = syncLiveToday()
    if (disabledDate?.(currentToday)) {
      return
    }
    const todayDate = parseIsoDate(currentToday)
    if (todayDate && !isSameUtcMonth(todayDate, visibleMonth)) {
      updateVisibleMonth(todayDate)
    }
    handleSelectIso(currentToday)
  }

  const isTodayDisabled = disabledDate?.(liveToday) ?? false
  const monthLabel = monthFormatter.format(visibleMonth)

  return (
    <div
      ref={setRootNode}
      data-slot="calendar"
      onFocusCapture={(event) => {
        syncLiveToday()
        onFocusCapture?.(event)
      }}
      onPointerEnter={(event) => {
        syncLiveToday()
        onPointerEnter?.(event)
      }}
      className={cn('w-full min-w-0 text-gray-900 select-none dark:text-gray-100', className)}
      {...props}
    >
      <header className="mb-3 flex items-center justify-between gap-2">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Previous month"
          onClick={() => {
            setFocusedDate(null)
            updateVisibleMonth(addMonthsClamped(visibleMonth, -1))
          }}
        >
          <IconChevronLeft className="size-4" stroke={1.8} aria-hidden="true" />
        </Button>
        <h3 aria-live="polite" className="text-sm font-semibold tracking-tight tabular-nums">
          {monthLabel}
        </h3>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Next month"
          onClick={() => {
            setFocusedDate(null)
            updateVisibleMonth(addMonthsClamped(visibleMonth, 1))
          }}
        >
          <IconChevronRight className="size-4" stroke={1.8} aria-hidden="true" />
        </Button>
      </header>

      <div role="grid" aria-label={monthLabel}>
        <div role="row" className="mb-1 grid grid-cols-7">
          {weekdayLabels.map(day => (
            <div
              key={day}
              role="columnheader"
              aria-label={day}
              className="py-1 text-center text-caption font-medium text-gray-500 dark:text-gray-400"
            >
              {day.slice(0, 1)}
            </div>
          ))}
        </div>

        {weeks.map(week => (
          <div key={formatIsoDate(week[0])} role="row" className="grid grid-cols-7">
            {week.map((date) => {
              const isoDate = formatIsoDate(date)
              const isCurrentMonth = isSameUtcMonth(date, visibleMonth)
              const isSelected = isoDate === value
              const isToday = isoDate === resolvedToday
              const isTabStop = isoDate === tabStopValue
              const isDisabled = disabledDate?.(isoDate) ?? false

              return (
                <div
                  key={isoDate}
                  role="gridcell"
                  aria-selected={isSelected}
                  className="flex items-center justify-center"
                >
                  <button
                    type="button"
                    disabled={isDisabled}
                    aria-label={dateFormatter.format(date)}
                    aria-pressed={isSelected}
                    aria-current={isToday
                      ? 'date'
                      : undefined}
                    data-calendar-date={isoDate}
                    data-selected={isSelected
                      ? ''
                      : undefined}
                    data-today={isToday
                      ? ''
                      : undefined}
                    data-outside-month={!isCurrentMonth
                      ? ''
                      : undefined}
                    tabIndex={isTabStop
                      ? 0
                      : -1}
                    onClick={() => handleSelectIso(isoDate)}
                    onKeyDown={event => handleDayKeyDown(event, date)}
                    className={cn(
                      'flex h-9 w-full max-w-9 items-center justify-center rounded-full text-sm tabular-nums transition-[background-color,color] pointer-coarse:min-h-11 pointer-coarse:max-w-11',
                      focusOutlineClass,
                      'disabled:pointer-events-none disabled:opacity-40',
                      isCurrentMonth
                        ? 'text-gray-800 dark:text-gray-100'
                        : 'text-gray-400 dark:text-gray-500',
                      !isSelected && 'hover:bg-gray-900/6 dark:hover:bg-white/10',
                      isToday && !isSelected && 'bg-gray-900/6 font-semibold text-gray-950 underline decoration-gray-400 underline-offset-4 dark:bg-white/10 dark:text-white dark:decoration-gray-500',
                      isSelected && 'bg-gray-900 font-semibold text-white hover:bg-gray-800 dark:bg-gray-100 dark:text-gray-950 dark:hover:bg-gray-200',
                    )}
                  >
                    {date.getUTCDate()}
                  </button>
                </div>
              )
            })}
          </div>
        ))}
      </div>

      {showTodayButton && (
        <div className="mt-3 flex justify-end border-t border-gray-200/80 pt-3 dark:border-gray-800">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label="Select today"
            disabled={isTodayDisabled}
            onClick={handleSelectToday}
          >
            Today
          </Button>
        </div>
      )}
    </div>
  )
}
