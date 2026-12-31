import { ALIAS_SPLIT_PATTERN, normalizeCollapsedName } from './aliasCore'
import { normalizeCharacterAliasKey } from './characterAliases'

export type CharacterDisplayLocale = 'en' | 'zh-tw' | 'ja'
export type CharacterDisplayLang = 'en' | 'zh-Hant-TW' | 'ja'

export interface CharacterNameFields {
  name: string
  nameJa?: string | null
  nameZhTw?: string | null
}

export interface ResolvedCharacterDisplayName {
  text: string
  lang: CharacterDisplayLang
}

export function resolveCharacterDisplayName(
  character: CharacterNameFields,
  locale: CharacterDisplayLocale,
): ResolvedCharacterDisplayName {
  if (locale === 'ja') {
    const ja = character.nameJa?.trim()
    if (ja)
      return { text: ja, lang: 'ja' }
    return { text: character.name, lang: 'en' }
  }

  if (locale === 'zh-tw') {
    // Strictly monolingual fallback: never fall back from zh-tw to ja.
    const zhTw = character.nameZhTw?.trim()
    if (zhTw)
      return { text: zhTw, lang: 'zh-Hant-TW' }
    return { text: character.name, lang: 'en' }
  }

  return { text: character.name, lang: 'en' }
}

export function normalizeCharacterLocalizedName(value: string | null | undefined): string | null {
  if (value == null)
    return null
  return normalizeCollapsedName(value)
}

export function normalizeCharacterSearchAliases(
  aliases: readonly string[] | string,
  formalNames: CharacterNameFields,
): string[] {
  const formalKeys = new Set<string>()
  for (const candidate of [formalNames.name, formalNames.nameJa, formalNames.nameZhTw]) {
    if (typeof candidate !== 'string')
      continue
    const key = normalizeCharacterAliasKey(candidate)
    if (key)
      formalKeys.add(key)
  }

  const values = typeof aliases === 'string'
    ? aliases.split(ALIAS_SPLIT_PATTERN)
    : aliases
  const deduped = new Map<string, string>()

  for (const rawValue of values) {
    const normalized = normalizeCollapsedName(rawValue)
    if (!normalized)
      continue
    // Do NOT fold kana here so explicit hiragana reading aliases are preserved alongside katakana.
    const key = normalizeCharacterAliasKey(normalized)
    if (!key || formalKeys.has(key) || deduped.has(key))
      continue
    deduped.set(key, normalized)
  }

  return Array.from(deduped.values())
}

export function collectCharacterSearchTerms(
  character: CharacterNameFields & { searchAliases?: readonly string[] },
): string[] {
  const terms: string[] = []
  const seen = new Set<string>()

  const push = (value: string | null | undefined) => {
    const normalized = normalizeCharacterLocalizedName(value)
    if (!normalized)
      return
    const key = normalizeCharacterAliasKey(normalized)
    if (!key || seen.has(key))
      return
    seen.add(key)
    terms.push(normalized)
  }

  push(character.name)
  push(character.nameJa)
  push(character.nameZhTw)
  if (character.searchAliases) {
    for (const alias of character.searchAliases) {
      push(alias)
    }
  }

  return terms
}
