import type { CharacterAliasRow } from '@commission-index/domain'
import type { CharacterNameBatchRow } from '../lib/adminActions'
import type { FormState } from '../lib/formState'
import {
  ALIAS_SPLIT_PATTERN,
  foldJapaneseKana,
  normalizeCharacterLocalizedName,
  normalizeCharacterSearchAliases,
} from '@commission-index/domain'
import { FieldLabel } from '@commission-index/ui/field'
import { Input } from '@commission-index/ui/input'
import { Skeleton } from '@commission-index/ui/skeleton'
import { Switch } from '@commission-index/ui/switch'
import { Toggle } from '@commission-index/ui/toggle'
import { ToggleGroup } from '@commission-index/ui/toggle-group'
import { IconArchiveFilled } from '@tabler/icons-react'
import { memo, useActionState, useCallback, useDeferredValue, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { saveCharacterNamesBatch } from '../lib/adminActions'
import { cn, focusOutlineClass } from '../lib/cn'
import { notifyDataUpdate } from '../lib/dataUpdateSignal'
import { INITIAL_FORM_STATE } from '../lib/formState'
import { markPendingRebuild } from '../lib/pendingRebuildSignal'
import { safeStorageSet } from '../lib/storageHelper'
import { FormStatusIndicator } from './FormStatusIndicator'
import { SearchInput } from './SearchInput'
import { SubmitButton } from './SubmitButton'

const SHOW_ZH_TW_STORAGE_KEY = 'admin:character-names:show-zh-tw'

interface CharacterNameValues {
  nameJa: string
  nameZhTw: string
  searchAliases: string
}

type CharacterNameFieldKey = keyof CharacterNameValues

interface FieldDraft {
  baseValue: string
  value: string
}

type CharacterRowFieldDrafts = Partial<Record<CharacterNameFieldKey, FieldDraft>>

interface CharacterRowFieldFlags {
  nameJa: boolean
  nameZhTw: boolean
  searchAliases: boolean
}

const FIELD_KEYS: readonly CharacterNameFieldKey[] = [
  'nameJa',
  'nameZhTw',
  'searchAliases',
]

const EMPTY_VALUES: CharacterNameValues = {
  nameJa: '',
  nameZhTw: '',
  searchAliases: '',
}

const NO_FLAGS: CharacterRowFieldFlags = {
  nameJa: false,
  nameZhTw: false,
  searchAliases: false,
}

const GRID_COLS_THREE = '@min-[52rem]/aliases:grid-cols-[minmax(11rem,1.05fr)_minmax(0,1fr)_minmax(0,1.25fr)]'
const GRID_COLS_FOUR = '@min-[52rem]/aliases:grid-cols-[minmax(10rem,0.95fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)]'

function readStoredShowZhTw(): boolean {
  if (typeof window === 'undefined') {
    return false
  }
  try {
    return window.localStorage.getItem(SHOW_ZH_TW_STORAGE_KEY) === 'true'
  }
  catch {
    return false
  }
}

function parseRawAliases(value: string): string[] {
  return value
    .split(ALIAS_SPLIT_PATTERN)
    .map(part => part.trim().replace(/\s+/g, ' '))
    .filter(Boolean)
}

function updateRowFieldDraft(
  rowDrafts: CharacterRowFieldDrafts | undefined,
  field: CharacterNameFieldKey,
  value: string,
  baseValue: string,
): CharacterRowFieldDrafts | undefined {
  if (value === baseValue) {
    if (!rowDrafts || !Object.hasOwn(rowDrafts, field)) {
      return rowDrafts
    }
    const nextRow = { ...rowDrafts }
    delete nextRow[field]
    return Object.keys(nextRow).length > 0
      ? nextRow
      : undefined
  }
  return {
    ...rowDrafts,
    [field]: {
      baseValue,
      value,
    },
  }
}

interface CharacterNameRowItemProps {
  character: CharacterAliasRow
  idPrefix: string
  values: CharacterNameValues
  dirty: CharacterRowFieldFlags
  conflicts: CharacterRowFieldFlags
  showZhTwInput: boolean
  showZhTwColumn: boolean
  gridColsClass: string
  disabled: boolean
  onFieldChange: (characterId: number, field: CharacterNameFieldKey, value: string) => void
  onPromoteFirstAlias: (characterId: number) => void
}

function DirtyDot() {
  return (
    <span className="pointer-events-none absolute top-1/2 right-3 size-1.5 -translate-y-1/2 rounded-full bg-amber-600 dark:bg-amber-400">
      <span className="sr-only">Unsaved change</span>
    </span>
  )
}

function FieldConflictNotice() {
  return (
    <p
      role="status"
      data-field-conflict="true"
      className="mt-1 text-caption text-amber-700 dark:text-amber-300"
    >
      Updated elsewhere; review before saving.
    </p>
  )
}

function CharacterNameRowItemBase({
  character,
  idPrefix,
  values,
  dirty,
  conflicts,
  showZhTwInput,
  showZhTwColumn,
  gridColsClass,
  disabled,
  onFieldChange,
  onPromoteFirstAlias,
}: CharacterNameRowItemProps) {
  const isArchived = character.status === 'archived'
  const firstAlias = values.nameJa.trim() === ''
    ? (parseRawAliases(values.searchAliases)[0] ?? null)
    : null

  const jaInputId = `${idPrefix}-${character.id}-ja`
  const zhTwInputId = `${idPrefix}-${character.id}-zh-tw`
  const aliasesInputId = `${idPrefix}-${character.id}-aliases`

  return (
    <div
      data-character-name-row={character.id}
      data-character-status={character.status}
      className={cn(
        'grid min-w-0 scroll-mt-48 grid-cols-1 gap-x-4 gap-y-3 px-4 py-4 md:scroll-mt-28 @min-[52rem]/aliases:items-start sm:px-6',
        gridColsClass,
      )}
    >
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-2 gap-y-1 @min-[52rem]/aliases:flex-col @min-[52rem]/aliases:justify-start @min-[52rem]/aliases:pt-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className={cn(
              'min-w-0 text-sm font-medium [overflow-wrap:anywhere]',
              isArchived
                ? 'text-gray-500 dark:text-gray-400'
                : 'text-gray-900 dark:text-gray-100',
            )}
          >
            {character.name}
          </span>
          {isArchived && (
            <IconArchiveFilled
              data-character-status-icon="true"
              role="img"
              aria-label="Archived"
              title="Archived"
              stroke={1.8}
              className="size-4 shrink-0 text-gray-500 dark:text-gray-400"
            />
          )}
        </div>
        <span className="shrink-0 tabular-nums text-caption text-gray-500 dark:text-gray-400">
          {character.commissionCount}
          {' '}
          {character.commissionCount === 1
            ? 'work'
            : 'works'}
        </span>
      </div>

      <div className="flex min-w-0 flex-col">
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 @min-[52rem]/aliases:contents">
          <FieldLabel htmlFor={jaInputId} className="@min-[52rem]/aliases:sr-only">
            Japanese name
            <span className="sr-only">{` for ${character.name}`}</span>
          </FieldLabel>
          {firstAlias && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => onPromoteFirstAlias(character.id)}
              className={cn(
                'inline-flex max-w-full items-center rounded-sm text-left text-caption font-medium text-gray-600 underline decoration-gray-400/70 decoration-1 underline-offset-2 transition-colors hover:text-gray-950 disabled:pointer-events-none disabled:opacity-50 pointer-coarse:min-h-11 @min-[52rem]/aliases:order-2 @min-[52rem]/aliases:mt-1.5 @min-[52rem]/aliases:self-start dark:text-gray-400 dark:decoration-gray-600 dark:hover:text-gray-100',
                focusOutlineClass,
              )}
            >
              <span className="truncate">{`Use "${firstAlias}"`}</span>
            </button>
          )}
        </div>
        <div className="relative min-w-0 @min-[52rem]/aliases:order-1">
          <Input
            id={jaInputId}
            type="text"
            value={values.nameJa}
            disabled={disabled}
            title={dirty.nameJa
              ? 'Unsaved change'
              : undefined}
            onChange={event => onFieldChange(character.id, 'nameJa', event.target.value)}
            placeholder="Falls back to English"
            className="scroll-mt-48 pr-8 md:scroll-mt-28"
          />
          {dirty.nameJa && <DirtyDot />}
        </div>
        {conflicts.nameJa && (
          <div className="@min-[52rem]/aliases:order-3">
            <FieldConflictNotice />
          </div>
        )}
      </div>

      {showZhTwInput
        ? (
            <div className="flex min-w-0 flex-col gap-1.5 @min-[52rem]/aliases:gap-0">
              <FieldLabel htmlFor={zhTwInputId} className="@min-[52rem]/aliases:sr-only">
                Traditional Chinese name
                <span className="sr-only">{` for ${character.name}`}</span>
              </FieldLabel>
              <div className="relative min-w-0">
                <Input
                  id={zhTwInputId}
                  type="text"
                  value={values.nameZhTw}
                  disabled={disabled}
                  title={dirty.nameZhTw
                    ? 'Unsaved change'
                    : undefined}
                  onChange={event => onFieldChange(character.id, 'nameZhTw', event.target.value)}
                  placeholder="Falls back to English"
                  className="scroll-mt-48 pr-8 md:scroll-mt-28"
                />
                {dirty.nameZhTw && <DirtyDot />}
              </div>
              {conflicts.nameZhTw && <FieldConflictNotice />}
            </div>
          )
        : showZhTwColumn
          ? <div aria-hidden="true" className="hidden @min-[52rem]/aliases:block" />
          : null}

      <div className="flex min-w-0 flex-col gap-1.5 @min-[52rem]/aliases:gap-0">
        <FieldLabel htmlFor={aliasesInputId} className="@min-[52rem]/aliases:sr-only">
          Search aliases
          <span className="sr-only">{` for ${character.name}`}</span>
        </FieldLabel>
        <div className="relative min-w-0">
          <Input
            id={aliasesInputId}
            type="text"
            value={values.searchAliases}
            disabled={disabled}
            title={dirty.searchAliases
              ? 'Unsaved change'
              : undefined}
            onChange={event => onFieldChange(character.id, 'searchAliases', event.target.value)}
            placeholder="Comma-separated nicknames or readings…"
            className="scroll-mt-48 pr-8 md:scroll-mt-28"
          />
          {dirty.searchAliases && <DirtyDot />}
        </div>
        {conflicts.searchAliases && <FieldConflictNotice />}
      </div>
    </div>
  )
}

const CharacterNameRowItem = memo(CharacterNameRowItemBase)

interface CharacterNamesPanelProps {
  characters: CharacterAliasRow[]
  isLoading?: boolean
  isUnavailable?: boolean
  onSaved?: () => void
}

export function CharacterNamesPanel({
  characters,
  isLoading = false,
  isUnavailable = false,
  onSaved,
}: CharacterNamesPanelProps) {
  const id = useId()
  const [query, setQuery] = useState('')
  const [missingOnly, setMissingOnly] = useState(false)
  const [showZhTw, setShowZhTw] = useState(readStoredShowZhTw)
  const [drafts, setDrafts] = useState<Record<number, CharacterRowFieldDrafts>>({})
  const [saved, setSaved] = useState<{
    characters: CharacterAliasRow[]
    values: Record<number, Partial<CharacterNameValues>>
  }>({ characters, values: {} })

  const deferredQuery = useDeferredValue(query)
  const latestCharactersRef = useRef(characters)
  useEffect(() => {
    latestCharactersRef.current = characters
  }, [characters])

  const orderedCharacters = useMemo(
    () => characters.toSorted((left, right) => left.sortOrder - right.sortOrder || left.id - right.id),
    [characters],
  )

  const characterById = useMemo(
    () => new Map(orderedCharacters.map(character => [character.id, character])),
    [orderedCharacters],
  )

  const baseline = useMemo<Record<number, CharacterNameValues>>(
    () => Object.fromEntries(orderedCharacters.map((character) => {
      const savedFields = saved.characters === characters
        ? saved.values[character.id]
        : undefined
      return [
        character.id,
        {
          nameJa: savedFields?.nameJa !== undefined
            ? savedFields.nameJa
            : (character.nameJa ?? ''),
          nameZhTw: savedFields?.nameZhTw !== undefined
            ? savedFields.nameZhTw
            : (character.nameZhTw ?? ''),
          searchAliases: savedFields?.searchAliases !== undefined
            ? savedFields.searchAliases
            : character.searchAliases.join(', '),
        },
      ]
    })),
    [characters, orderedCharacters, saved],
  )

  const values = useMemo<Record<number, CharacterNameValues>>(
    () => Object.fromEntries(orderedCharacters.map((character) => {
      const base = baseline[character.id] ?? EMPTY_VALUES
      const rowDrafts = drafts[character.id]
      if (!rowDrafts) {
        return [character.id, base]
      }
      return [
        character.id,
        {
          nameJa: rowDrafts.nameJa
            ? rowDrafts.nameJa.value
            : base.nameJa,
          nameZhTw: rowDrafts.nameZhTw
            ? rowDrafts.nameZhTw.value
            : base.nameZhTw,
          searchAliases: rowDrafts.searchAliases
            ? rowDrafts.searchAliases.value
            : base.searchAliases,
        },
      ]
    })),
    [baseline, drafts, orderedCharacters],
  )

  const rowFlagsById = useMemo(() => {
    const dirtyMap = new Map<number, CharacterRowFieldFlags>()
    const conflictMap = new Map<number, CharacterRowFieldFlags>()
    for (const character of orderedCharacters) {
      const rowDrafts = drafts[character.id]
      if (!rowDrafts) {
        continue
      }
      const base = baseline[character.id] ?? EMPTY_VALUES
      const nameJaDirty = Boolean(rowDrafts.nameJa && rowDrafts.nameJa.value !== base.nameJa)
      const nameZhTwDirty = Boolean(rowDrafts.nameZhTw && rowDrafts.nameZhTw.value !== base.nameZhTw)
      const searchAliasesDirty = Boolean(rowDrafts.searchAliases && rowDrafts.searchAliases.value !== base.searchAliases)
      if (nameJaDirty || nameZhTwDirty || searchAliasesDirty) {
        dirtyMap.set(character.id, {
          nameJa: nameJaDirty,
          nameZhTw: nameZhTwDirty,
          searchAliases: searchAliasesDirty,
        })
      }
      const nameJaConflict = nameJaDirty && rowDrafts.nameJa!.baseValue !== base.nameJa
      const nameZhTwConflict = nameZhTwDirty && rowDrafts.nameZhTw!.baseValue !== base.nameZhTw
      const searchAliasesConflict = searchAliasesDirty && rowDrafts.searchAliases!.baseValue !== base.searchAliases
      if (nameJaConflict || nameZhTwConflict || searchAliasesConflict) {
        conflictMap.set(character.id, {
          nameJa: nameJaConflict,
          nameZhTw: nameZhTwConflict,
          searchAliases: searchAliasesConflict,
        })
      }
    }
    return { conflictMap, dirtyMap }
  }, [baseline, drafts, orderedCharacters])

  const baselineRef = useRef(baseline)
  const characterByIdRef = useRef(characterById)
  useLayoutEffect(() => {
    baselineRef.current = baseline
    characterByIdRef.current = characterById
  }, [baseline, characterById])

  const changedRows = useMemo(
    () => orderedCharacters.filter(character => rowFlagsById.dirtyMap.has(character.id)),
    [orderedCharacters, rowFlagsById.dirtyMap],
  )

  const preparedRows = useMemo(
    () => orderedCharacters.map((character) => {
      const base = baseline[character.id] ?? EMPTY_VALUES
      return {
        character,
        isMissingJaBaseline: base.nameJa.trim() === '',
        searchText: foldJapaneseKana(
          [
            character.name,
            base.nameJa,
            base.nameZhTw,
            base.searchAliases,
          ]
            .join(' ')
            .toLocaleLowerCase(),
        ),
      }
    }),
    [baseline, orderedCharacters],
  )

  const missingJaCount = useMemo(
    () => preparedRows.reduce((count, item) => count + (item.isMissingJaBaseline ? 1 : 0), 0),
    [preparedRows],
  )

  const normalizedQuery = foldJapaneseKana(deferredQuery.trim().toLocaleLowerCase())
  const visibleRows = useMemo(
    () => preparedRows
      .filter(item =>
        (!missingOnly || item.isMissingJaBaseline)
        && (!normalizedQuery || item.searchText.includes(normalizedQuery)),
      )
      .map(item => item.character),
    [missingOnly, normalizedQuery, preparedRows],
  )

  const anyVisibleRowHasZhTw = useMemo(
    () => visibleRows.some((character) => {
      const base = baseline[character.id] ?? EMPTY_VALUES
      const current = values[character.id] ?? EMPTY_VALUES
      return base.nameZhTw.trim() !== '' || current.nameZhTw.trim() !== ''
    }),
    [baseline, values, visibleRows],
  )
  const showZhTwColumn = showZhTw || anyVisibleRowHasZhTw
  const gridColsClass = showZhTwColumn
    ? GRID_COLS_FOUR
    : GRID_COLS_THREE

  const handleShowZhTwChange = useCallback((next: boolean) => {
    setShowZhTw(next)
    if (typeof window === 'undefined') {
      return
    }
    try {
      safeStorageSet(window.localStorage, SHOW_ZH_TW_STORAGE_KEY, next ? 'true' : 'false')
    }
    catch {
      // Ignore SecurityError when storage access is blocked in the browser context.
    }
  }, [])

  const handleFieldChange = useCallback((characterId: number, field: CharacterNameFieldKey, value: string) => {
    setDrafts((current) => {
      const base = baselineRef.current[characterId] ?? EMPTY_VALUES
      const nextRow = updateRowFieldDraft(current[characterId], field, value, base[field])
      if (nextRow === current[characterId]) {
        return current
      }
      if (!nextRow) {
        const next = { ...current }
        delete next[characterId]
        return next
      }
      return {
        ...current,
        [characterId]: nextRow,
      }
    })
  }, [])

  const handlePromoteFirstAlias = useCallback((characterId: number) => {
    setDrafts((current) => {
      const base = baselineRef.current[characterId] ?? EMPTY_VALUES
      const existingRow = current[characterId]
      const currentNameJa = existingRow?.nameJa
        ? existingRow.nameJa.value
        : base.nameJa
      if (currentNameJa.trim() !== '') {
        return current
      }
      const currentSearchAliases = existingRow?.searchAliases
        ? existingRow.searchAliases.value
        : base.searchAliases
      const parsed = parseRawAliases(currentSearchAliases)
      const firstAlias = parsed[0]
      if (!firstAlias) {
        return current
      }
      const currentNameZhTw = existingRow?.nameZhTw
        ? existingRow.nameZhTw.value
        : base.nameZhTw
      const character = characterByIdRef.current.get(characterId)
      const remaining = normalizeCharacterSearchAliases(parsed.slice(1), {
        name: character?.name ?? '',
        nameJa: firstAlias,
        nameZhTw: normalizeCharacterLocalizedName(currentNameZhTw),
      })

      let nextRow = updateRowFieldDraft(existingRow, 'nameJa', firstAlias, base.nameJa)
      nextRow = updateRowFieldDraft(nextRow, 'searchAliases', remaining.join(', '), base.searchAliases)
      if (!nextRow) {
        if (!Object.hasOwn(current, characterId)) {
          return current
        }
        const next = { ...current }
        delete next[characterId]
        return next
      }
      return {
        ...current,
        [characterId]: nextRow,
      }
    })
  }, [])

  const [state, action, pending] = useActionState(async (previous: FormState): Promise<FormState> => {
    if (changedRows.length === 0) {
      return previous
    }

    const submittedRaw: Record<number, Partial<CharacterNameValues>> = {}
    const submittedCanonical: Record<number, Partial<CharacterNameValues>> = {}
    const payloadRows: CharacterNameBatchRow[] = changedRows.map((character) => {
      const dirty = rowFlagsById.dirtyMap.get(character.id) ?? NO_FLAGS
      const current = values[character.id] ?? EMPTY_VALUES
      const rawFields: Partial<CharacterNameValues> = {}
      const canonicalFields: Partial<CharacterNameValues> = {}
      const payloadRow: CharacterNameBatchRow = { id: character.id }

      const resolvedNameJa = normalizeCharacterLocalizedName(current.nameJa)
      const resolvedNameZhTw = normalizeCharacterLocalizedName(current.nameZhTw)

      if (dirty.nameJa) {
        rawFields.nameJa = current.nameJa
        canonicalFields.nameJa = resolvedNameJa ?? ''
        payloadRow.nameJa = resolvedNameJa
      }
      if (dirty.nameZhTw) {
        rawFields.nameZhTw = current.nameZhTw
        canonicalFields.nameZhTw = resolvedNameZhTw ?? ''
        payloadRow.nameZhTw = resolvedNameZhTw
      }
      if (dirty.searchAliases) {
        const normalizedAliases = normalizeCharacterSearchAliases(current.searchAliases, {
          name: character.name,
          nameJa: resolvedNameJa,
          nameZhTw: resolvedNameZhTw,
        })
        rawFields.searchAliases = current.searchAliases
        canonicalFields.searchAliases = normalizedAliases.join(', ')
        payloadRow.searchAliases = normalizedAliases
      }

      submittedRaw[character.id] = rawFields
      submittedCanonical[character.id] = canonicalFields
      return payloadRow
    })

    let result: FormState
    try {
      result = await saveCharacterNamesBatch(payloadRows)
    }
    catch (error) {
      return {
        status: 'error',
        message: error instanceof Error
          ? error.message
          : 'Unable to save character names.',
      }
    }

    if (result.status === 'success') {
      setSaved((current) => {
        const baseValues = current.characters === latestCharactersRef.current
          ? current.values
          : {}
        const mergedValues: Record<number, Partial<CharacterNameValues>> = { ...baseValues }
        for (const [idKey, fields] of Object.entries(submittedCanonical)) {
          const numericId = Number(idKey)
          mergedValues[numericId] = {
            ...mergedValues[numericId],
            ...fields,
          }
        }
        return {
          characters: latestCharactersRef.current,
          values: mergedValues,
        }
      })
      setDrafts((current) => {
        const next = { ...current }
        for (const [idKey, rawFields] of Object.entries(submittedRaw)) {
          const numericId = Number(idKey)
          const currentRow = current[numericId]
          if (!currentRow) {
            continue
          }
          const updatedRow = { ...currentRow }
          for (const field of FIELD_KEYS) {
            if (rawFields[field] !== undefined && updatedRow[field]?.value === rawFields[field]) {
              delete updatedRow[field]
            }
          }
          if (Object.keys(updatedRow).length === 0) {
            delete next[numericId]
          }
          else {
            next[numericId] = updatedRow
          }
        }
        return next
      })
      notifyDataUpdate()
      markPendingRebuild()
      onSaved?.()
    }

    return result
  }, INITIAL_FORM_STATE)

  return (
    <form
      action={action}
      className="min-w-0 rounded-xl border border-gray-200 bg-card text-sm text-card-foreground dark:border-gray-800"
      aria-busy={isLoading || pending}
    >
      <h2 className="sr-only">Character names</h2>

      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2.5 rounded-t-xl border-b border-gray-200/80 bg-white/85 px-4 py-3 backdrop-blur-xl sm:px-6 dark:border-gray-800 dark:bg-card/85">
        <div className="flex w-full max-w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-2 sm:w-auto">
          <SearchInput
            id={`${id}-filter`}
            label="Filter character names"
            value={query}
            onValueChange={setQuery}
            disabled={isLoading || isUnavailable}
            placeholder="Filter character or alias"
            preventEnterSubmit
            className="w-full min-w-0 sm:w-56"
          />
          <div className="flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-2 sm:w-auto sm:justify-start">
            <ToggleGroup
              variant="segmented"
              size="sm"
              aria-label="Filter entries"
              value={[
                missingOnly
                  ? 'missing'
                  : 'all',
              ]}
              onValueChange={(next) => {
                if (next.length > 0)
                  setMissingOnly(next[0] === 'missing')
              }}
              disabled={isLoading || isUnavailable}
              className="flex-wrap"
            >
              <Toggle value="all">All</Toggle>
              <Toggle value="missing" className="tabular-nums">
                {isLoading || isUnavailable
                  ? 'Missing'
                  : `Missing (${missingJaCount})`}
              </Toggle>
            </ToggleGroup>

            <label className="inline-flex min-h-8 shrink-0 cursor-pointer items-center gap-2 text-caption font-medium text-gray-700 select-none pointer-coarse:min-h-11 dark:text-gray-300">
              <Switch
                size="sm"
                checked={showZhTw}
                onCheckedChange={handleShowZhTwChange}
                disabled={isLoading || isUnavailable}
                aria-label="Traditional Chinese"
              />
              <span>Traditional Chinese</span>
            </label>

            <span className="tabular-nums text-caption text-gray-500 dark:text-gray-400" aria-live="polite">
              {changedRows.length > 0
                ? `${changedRows.length} unsaved`
                : isLoading || isUnavailable
                  ? '— characters'
                  : `${visibleRows.length} of ${orderedCharacters.length} characters`}
            </span>
          </div>
        </div>

        <div className="flex w-full max-w-full flex-wrap items-center gap-2 sm:w-auto">
          <SubmitButton
            disabled={pending || isLoading || isUnavailable || changedRows.length === 0}
            className="grow sm:grow-0"
          >
            Save character names
          </SubmitButton>
        </div>
      </div>

      <div className="@container/aliases">
        {isLoading
          ? (
              <div aria-hidden="true" className="divide-y divide-gray-200 dark:divide-gray-800">
                {[0, 1, 2, 3].map(index => (
                  <div
                    key={index}
                    className={cn(
                      'grid grid-cols-1 gap-x-4 gap-y-3 px-4 py-4 sm:px-6',
                      GRID_COLS_THREE,
                    )}
                  >
                    <Skeleton animated className="h-5 w-32 rounded" />
                    <Skeleton animated className="h-9 w-full rounded-lg pointer-coarse:min-h-11" />
                    <Skeleton animated className="h-9 w-full rounded-lg pointer-coarse:min-h-11" />
                  </div>
                ))}
              </div>
            )
          : isUnavailable
            ? <p className="px-4 py-6 text-sm text-gray-500 sm:px-6 dark:text-gray-400">Character name data is unavailable. Use the retry notice to load it.</p>
            : visibleRows.length === 0
              ? (
                  <p className="px-4 py-6 text-sm text-gray-500 sm:px-6 dark:text-gray-400">
                    {orderedCharacters.length === 0
                      ? 'No characters available.'
                      : missingOnly && !normalizedQuery
                        ? 'All characters have a Japanese name.'
                        : 'No characters match this filter.'}
                  </p>
                )
              : (
                  <>
                    <div
                      aria-hidden="true"
                      className={cn(
                        'hidden items-center gap-x-4 border-b border-gray-200 px-4 py-2.5 text-caption font-medium text-gray-500 @min-[52rem]/aliases:grid sm:px-6 dark:border-gray-800 dark:text-gray-400',
                        gridColsClass,
                      )}
                    >
                      <span>Character</span>
                      <span>Japanese name</span>
                      {showZhTwColumn && <span>Traditional Chinese</span>}
                      <span>Search aliases</span>
                    </div>
                    <div className="divide-y divide-gray-200 dark:divide-gray-800">
                      {visibleRows.map((character) => {
                        const rowBaseline = baseline[character.id] ?? EMPTY_VALUES
                        const rowValues = values[character.id] ?? EMPTY_VALUES
                        const showZhTwInput = showZhTw
                          || rowBaseline.nameZhTw.trim() !== ''
                          || rowValues.nameZhTw.trim() !== ''
                        return (
                          <CharacterNameRowItem
                            key={character.id}
                            character={character}
                            idPrefix={id}
                            values={rowValues}
                            dirty={rowFlagsById.dirtyMap.get(character.id) ?? NO_FLAGS}
                            conflicts={rowFlagsById.conflictMap.get(character.id) ?? NO_FLAGS}
                            showZhTwInput={showZhTwInput}
                            showZhTwColumn={showZhTwColumn}
                            gridColsClass={gridColsClass}
                            disabled={pending}
                            onFieldChange={handleFieldChange}
                            onPromoteFirstAlias={handlePromoteFirstAlias}
                          />
                        )
                      })}
                    </div>
                  </>
                )}
      </div>

      <FormStatusIndicator
        status={state.status}
        message={state.message}
        successLabel="Character names saved"
        errorFallback="Unable to save character names."
      />
    </form>
  )
}
