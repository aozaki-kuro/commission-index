import type { AliasSuggestionKind, AliasSuggestionSource } from '@commission-index/domain'
import { normalizeAliases, normalizeKeywordAliases } from '@commission-index/domain'

export const SUGGEST_BATCH_CHUNK_SIZE = 5

export const SUGGESTION_SOURCE_LABELS: Record<AliasSuggestionSource, string> = {
  link_handle: 'Link handle',
  kana: 'Kana reading',
  web_search: 'Web search',
  llm: 'Model (no web search)',
  none: 'No alias suggested',
}

export function normalizeAliasDraft(value: string, kind: AliasSuggestionKind): string {
  const normalized = kind === 'creator'
    ? normalizeAliases(value)
    : normalizeKeywordAliases(value)
  return normalized.join(', ')
}

export function mergeSuggestedAliases(currentValue: string, incoming: string[], kind: AliasSuggestionKind): string {
  const merged = kind === 'creator'
    ? normalizeAliases([
        ...normalizeAliases(currentValue),
        ...incoming,
      ])
    : normalizeKeywordAliases([
        ...normalizeKeywordAliases(currentValue),
        ...incoming,
      ])
  return merged.join(', ')
}

export function hasNewSuggestedAliases(currentValue: string, incoming: string[], kind: AliasSuggestionKind): boolean {
  return incoming.length > 0 && mergeSuggestedAliases(currentValue, incoming, kind) !== normalizeAliasDraft(currentValue, kind)
}
