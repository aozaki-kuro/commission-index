export interface CreatorAliasEntry {
  creatorName: string
  aliases: string[]
}

export interface CharacterAliasEntry {
  characterName: string
  aliases: string[]
}

export interface KeywordAliasEntry {
  baseKeyword: string
  aliases: string[]
}

export interface CreatorAliasRow extends CreatorAliasEntry {
  commissionCount: number
}

export interface CharacterAliasRow extends CharacterAliasEntry {
  commissionCount: number
}

export interface KeywordAliasRow extends KeywordAliasEntry {
  commissionCount: number
}

export type AliasSuggestionKind = 'creator' | 'keyword'

export type AliasSuggestionSource = 'link_handle' | 'kana' | 'web_search' | 'llm' | 'none'

export type AliasSuggestionMode = 'llm_web_search' | 'llm' | 'deterministic_only'

export interface AliasSuggestionItem {
  term: string
  aliases: string[]
  source: AliasSuggestionSource
  reason: string
}

export interface AliasSuggestionResponse {
  kind: AliasSuggestionKind
  mode: AliasSuggestionMode
  webSearchFallback: boolean
  notice: string | null
  suggestions: AliasSuggestionItem[]
}
