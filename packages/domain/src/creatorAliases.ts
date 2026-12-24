import { ALIAS_SPLIT_PATTERN, parseAliasesJsonWith } from './aliasCore'

const PART_SUFFIX_PATTERN = /\s*\(part\s*\d+\)$/i
const CJK_CHARACTER_PATTERN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u

export function normalizeCreatorName(value: string): string | null {
  const trimmed = value.trim()
  if (!trimmed)
    return null

  const withoutPartSuffix = trimmed.replace(PART_SUFFIX_PATTERN, '').trim()
  return withoutPartSuffix || null
}

export function normalizeAliases(aliases: string[] | string): string[] {
  const values = Array.isArray(aliases)
    ? aliases
    : aliases.split(ALIAS_SPLIT_PATTERN)
  const normalized = values.map(alias => alias.trim()).filter(Boolean)
  return [
    ...new Set(normalized),
  ]
}

export function parseAliasesJson(value: string): string[] {
  return parseAliasesJsonWith(value, normalizeAliases)
}

export function mergeCreatorAliasRows(
  rows: Iterable<{ creatorName: string, aliases: string[] | string }>,
): Map<string, string[]> {
  const aliasMap = new Map<string, string[]>()

  for (const row of rows) {
    const creatorName = normalizeCreatorName(row.creatorName)
    if (!creatorName)
      continue

    const aliases = typeof row.aliases === 'string'
      ? parseAliasesJson(row.aliases)
      : normalizeAliases(row.aliases)

    aliasMap.set(
      creatorName,
      normalizeAliases([
        ...(aliasMap.get(creatorName) ?? []),
        ...aliases,
      ]),
    )
  }

  return aliasMap
}

export function hasCjkCharacter(value: string) {
  return CJK_CHARACTER_PATTERN.test(value)
}
