import type { AliasSuggestionKind, AliasSuggestionSource } from '@commission-index/domain'
import { normalizeAliases, normalizeCharacterLocalizedName, normalizeKeywordAliases } from '@commission-index/domain'

export const SUGGEST_BATCH_CHUNK_SIZE = 5

export const SUGGESTION_SOURCE_LABELS: Record<AliasSuggestionSource, string> = {
  link_handle: 'Link handle',
  kana: 'Kana reading',
  web_search: 'Web search',
  llm: 'Model (no web search)',
  none: 'No alias suggested',
}

function normalizeAliasDraft(value: string, kind: AliasSuggestionKind): string {
  if (kind === 'character') {
    return normalizeCharacterLocalizedName(value) ?? ''
  }
  const normalized = kind === 'creator'
    ? normalizeAliases(value)
    : normalizeKeywordAliases(value)
  return normalized.join(', ')
}

export function mergeSuggestedAliases(currentValue: string, incoming: string[], kind: AliasSuggestionKind): string {
  if (kind === 'character') {
    return normalizeCharacterLocalizedName(incoming[0])
      ?? normalizeCharacterLocalizedName(currentValue)
      ?? ''
  }
  const normalized = kind === 'creator'
    ? normalizeAliases([
        ...normalizeAliases(currentValue),
        ...incoming,
      ])
    : normalizeKeywordAliases([
        ...normalizeKeywordAliases(currentValue),
        ...incoming,
      ])
  return normalized.join(', ')
}

export function hasNewSuggestedAliases(currentValue: string, incoming: string[], kind: AliasSuggestionKind): boolean {
  if (kind === 'character') {
    const candidate = normalizeCharacterLocalizedName(incoming[0])
    return Boolean(candidate && candidate !== normalizeAliasDraft(currentValue, kind))
  }
  return incoming.length > 0 && mergeSuggestedAliases(currentValue, incoming, kind) !== normalizeAliasDraft(currentValue, kind)
}
