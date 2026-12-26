import type { CharacterAliasRow, CreatorAliasRow, KeywordAliasRow } from '@commission-index/domain'
import type { ComponentProps } from 'react'
import type { AliasRow } from './AliasPanel'
import { hasCjkCharacter } from '@commission-index/domain'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@commission-index/ui/tabs'
import { useMemo, useState } from 'react'
import {
  saveCharacterAliasesBatchAction,
  saveCreatorAliasesBatchAction,
  saveKeywordAliasesBatchAction,
} from '../lib/adminActions'
import { AliasPanel } from './AliasPanel'

interface AdminAliasesDashboardProps {
  characters: CharacterAliasRow[]
  creators: CreatorAliasRow[]
  keywords: KeywordAliasRow[]
  isLoading?: boolean
  isUnavailable?: boolean
  onSaved?: () => void
}

type AliasTab = 'character' | 'creator' | 'keyword'

function toCharacterAliasRows(characters: CharacterAliasRow[]): AliasRow[] {
  return characters.map(row => ({
    key: row.characterName,
    count: row.commissionCount,
    initialValue: row.aliases.join(', '),
  }))
}

function toCreatorAliasRows(creators: CreatorAliasRow[]): AliasRow[] {
  return creators
    .filter(row => hasCjkCharacter(row.creatorName))
    .map(row => ({
      key: row.creatorName,
      count: row.commissionCount,
      initialValue: row.aliases.join(', '),
    }))
}

function toKeywordAliasRows(keywords: KeywordAliasRow[]): AliasRow[] {
  return keywords.map(row => ({
    key: row.baseKeyword,
    count: row.commissionCount,
    initialValue: row.aliases.join(', '),
  }))
}

function buildCharacterPayload(rows: AliasRow[], drafts: Record<string, string>) {
  return JSON.stringify(rows.map(row => ({
    characterName: row.key,
    aliases: drafts[row.key] ?? '',
  })))
}

function buildCreatorPayload(rows: AliasRow[], drafts: Record<string, string>) {
  return JSON.stringify(rows.map(row => ({
    creatorName: row.key,
    aliases: (drafts[row.key] ?? '').trim(),
  })))
}

function buildKeywordPayload(rows: AliasRow[], drafts: Record<string, string>) {
  return JSON.stringify(rows.map(row => ({
    baseKeyword: row.key,
    aliases: drafts[row.key] ?? '',
  })))
}

type AliasPanelConfig = Omit<ComponentProps<typeof AliasPanel>, 'isLoading' | 'isUnavailable' | 'onSaved' | 'rows'>

interface AliasTabConfig {
  label: string
  description: string
  panel: AliasPanelConfig
  rows: AliasRow[]
  tab: AliasTab
}

export function AdminAliasesDashboard({
  characters,
  creators,
  keywords,
  isLoading = false,
  isUnavailable = false,
  onSaved,
}: AdminAliasesDashboardProps) {
  const [activeTab, setActiveTab] = useState<AliasTab>('character')

  const characterRows = useMemo(() => toCharacterAliasRows(characters), [characters])
  const creatorRows = useMemo(() => toCreatorAliasRows(creators), [creators])
  const keywordRows = useMemo(() => toKeywordAliasRows(keywords), [keywords])

  const tabs: AliasTabConfig[] = [
    {
      label: 'Character',
      description: 'Character aliases have top priority over creator and keyword aliases for duplicate terms.',
      panel: {
        formAction: saveCharacterAliasesBatchAction,
        title: 'Character aliases',
        saveLabel: 'Save character aliases',
        errorFallback: 'Unable to save character aliases.',
        emptyMessage: 'No characters available.',
        columnHeader: 'Character',
        placeholder: 'Comma-separated aliases…',
        buildPayload: buildCharacterPayload,
      },
      rows: characterRows,
      tab: 'character',
    },
    {
      label: 'Creator',
      description: 'Edit romanized aliases for creators with CJK names to stabilize search matching.',
      panel: {
        formAction: saveCreatorAliasesBatchAction,
        title: 'Creator aliases',
        saveLabel: 'Save creator aliases',
        errorFallback: 'Unable to save creator aliases.',
        emptyMessage: 'No creators available for alias editing.',
        columnHeader: 'Creator',
        placeholder: 'Comma-separated aliases…',
        suggestionKind: 'creator',
        buildPayload: buildCreatorPayload,
      },
      rows: creatorRows,
      tab: 'creator',
    },
    {
      label: 'Keyword',
      description: 'Keywords duplicated in character or creator aliases are hidden here to avoid mapping conflicts.',
      panel: {
        formAction: saveKeywordAliasesBatchAction,
        title: 'Keyword aliases',
        saveLabel: 'Save keyword aliases',
        errorFallback: 'Unable to save keyword aliases.',
        emptyMessage: 'No keywords available yet. Add keywords to commissions first.',
        columnHeader: 'Base keyword',
        placeholder: 'Comma-separated aliases…',
        suggestionKind: 'keyword',
        buildPayload: buildKeywordPayload,
      },
      rows: keywordRows,
      tab: 'keyword',
    },
  ]

  const activeDescription = tabs.find(item => item.tab === activeTab)?.description ?? ''

  return (
    <section className="w-full min-w-0 space-y-4">
      <Tabs
        value={activeTab}
        onValueChange={(value) => {
          if (typeof value === 'string') {
            setActiveTab(value as AliasTab)
          }
        }}
        className="gap-4"
      >
        <div className="space-y-2.5">
          <TabsList
            variant="line"
            activateOnFocus
            aria-label="Alias mapping sections"
            className="flex-wrap gap-x-1 sm:gap-x-2"
          >
            {tabs.map(({ label, rows, tab }) => (
              <TabsTrigger
                key={tab}
                id={`aliases-tab-${tab}`}
                value={tab}
                className="gap-1.5 px-2.5 sm:px-3.5"
              >
                <span>{label}</span>
                <span className="inline-flex min-w-4 items-center justify-center tabular-nums text-caption leading-none text-gray-500 group-data-[active]/tab:text-gray-700 dark:text-gray-400 dark:group-data-[active]/tab:text-gray-300">
                  {isLoading || isUnavailable
                    ? '—'
                    : rows.length}
                </span>
              </TabsTrigger>
            ))}
          </TabsList>
          <p className="min-w-0 text-sm leading-relaxed text-gray-600 dark:text-gray-400">
            {activeDescription}
          </p>
        </div>

        {tabs.map(({ panel, rows, tab }) => (
          <TabsContent
            key={tab}
            id={`aliases-panel-${tab}`}
            value={tab}
            keepMounted
          >
            <AliasPanel
              rows={rows}
              {...panel}
              isLoading={isLoading}
              isUnavailable={isUnavailable}
              onSaved={onSaved}
            />
          </TabsContent>
        ))}
      </Tabs>
    </section>
  )
}
