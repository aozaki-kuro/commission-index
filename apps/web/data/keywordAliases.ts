import type { KeywordAliasEntry } from '@commission-index/domain'
import {
  buildKeywordAliasesMap,
  normalizeKeywordAliases,
  normalizeKeywordAliasKey,
} from '@commission-index/domain'
import { cachedOutsideDev } from './cachedOutsideDev'
import { getGeneratedFactSourceContent } from './generatedFactSource'

function loadKeywordAliases(): KeywordAliasEntry[] {
  const aliasMap = new Map<string, { baseKeyword: string, aliases: string[] }>()
  getGeneratedFactSourceContent().keywordAliases.forEach((row) => {
    const normalizedBaseKeyword = row.baseKeyword.trim()
    if (!normalizedBaseKeyword)
      return

    const key = normalizeKeywordAliasKey(normalizedBaseKeyword)
    if (!key)
      return

    const aliases = normalizeKeywordAliases(row.aliases)
    const previous = aliasMap.get(key)
    aliasMap.set(key, {
      baseKeyword: previous?.baseKeyword ?? normalizedBaseKeyword,
      aliases: normalizeKeywordAliases([
        ...(previous?.aliases ?? []),
        ...aliases,
      ]),
    })
  })

  return [
    ...aliasMap.values(),
  ].toSorted((a, b) =>
    a.baseKeyword.localeCompare(b.baseKeyword, 'ja'))
}

export const getKeywordAliases: () => KeywordAliasEntry[] = cachedOutsideDev(loadKeywordAliases)

export const getKeywordAliasesMap: () => Map<string, string[]> = cachedOutsideDev(() =>
  buildKeywordAliasesMap(getKeywordAliases()),
)
