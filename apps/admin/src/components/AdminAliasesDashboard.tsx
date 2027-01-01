import type { CharacterAliasRow, CreatorAliasRow, KeywordAliasRow } from '@commission-index/domain'
import type { ComponentProps } from 'react'
import type { AliasRow } from './AliasPanel'
import { hasCjkCharacter } from '@commission-index/domain'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@commission-index/ui/tabs'
import { useMemo, useState } from 'react'
import {
  saveCreatorAliasesBatchAction,
  saveKeywordAliasesBatchAction,
} from '../lib/adminActions'
import { AliasPanel } from './AliasPanel'
import { CharacterNamesPanel } from './CharacterNamesPanel'

interface AdminAliasesDashboardProps {
  characters: CharacterAliasRow[]
  creators: CreatorAliasRow[]
  keywords: KeywordAliasRow[]
  isLoading?: boolean
  isUnavailable?: boolean
  onSaved?: () => void
}

type AliasTab = 'character' | 'creator' | 'keyword'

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

interface AliasTabMeta {
  count: number
  label: string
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

  const creatorRows = useMemo(() => toCreatorAliasRows(creators), [creators])
  const keywordRows = useMemo(() => toKeywordAliasRows(keywords), [keywords])

  const creatorPanel: AliasPanelConfig = {
    formAction: saveCreatorAliasesBatchAction,
    title: 'Creator aliases',
    saveLabel: 'Save creator aliases',
    errorFallback: 'Unable to save creator aliases.',
    emptyMessage: 'No CJK creators yet.',
    columnHeader: 'Creator',
    placeholder: 'Comma-separated aliases…',
    suggestionKind: 'creator',
    buildPayload: buildCreatorPayload,
  }

  const keywordPanel: AliasPanelConfig = {
    formAction: saveKeywordAliasesBatchAction,
    title: 'Keyword aliases',
    saveLabel: 'Save keyword aliases',
    errorFallback: 'Unable to save keyword aliases.',
    emptyMessage: 'No keywords yet.',
    columnHeader: 'Base keyword',
    placeholder: 'Comma-separated aliases…',
    suggestionKind: 'keyword',
    buildPayload: buildKeywordPayload,
  }

  const tabs: AliasTabMeta[] = [
    {
      label: 'Character',
      count: characters.length,
      tab: 'character',
    },
    {
      label: 'Creator',
      count: creatorRows.length,
      tab: 'creator',
    },
    {
      label: 'Keyword',
      count: keywordRows.length,
      tab: 'keyword',
    },
  ]

  return (
    <section className="w-full min-w-0">
      <Tabs
        value={activeTab}
        onValueChange={(value) => {
          if (typeof value === 'string') {
            setActiveTab(value as AliasTab)
          }
        }}
        className="gap-3"
      >
        <TabsList
          variant="line"
          activateOnFocus
          aria-label="Alias mapping sections"
          className="flex-wrap gap-x-1 sm:gap-x-2"
        >
          {tabs.map(({ count, label, tab }) => (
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
                  : count}
              </span>
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent
          id="aliases-panel-character"
          value="character"
          keepMounted
        >
          <CharacterNamesPanel
            characters={characters}
            isLoading={isLoading}
            isUnavailable={isUnavailable}
            onSaved={onSaved}
          />
        </TabsContent>

        <TabsContent
          id="aliases-panel-creator"
          value="creator"
          keepMounted
        >
          <AliasPanel
            rows={creatorRows}
            {...creatorPanel}
            isLoading={isLoading}
            isUnavailable={isUnavailable}
            onSaved={onSaved}
          />
        </TabsContent>

        <TabsContent
          id="aliases-panel-keyword"
          value="keyword"
          keepMounted
        >
          <AliasPanel
            rows={keywordRows}
            {...keywordPanel}
            isLoading={isLoading}
            isUnavailable={isUnavailable}
            onSaved={onSaved}
          />
        </TabsContent>
      </Tabs>
    </section>
  )
}
