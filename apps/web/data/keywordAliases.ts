import type { KeywordAliasEntry } from '@commission-index/domain'
import { buildKeywordAliasesMap, mergeKeywordAliasRows } from '@commission-index/domain'
import { cachedOutsideDev } from './cachedOutsideDev'
import { getGeneratedFactSourceContent } from './generatedFactSource'

function loadKeywordAliases(): KeywordAliasEntry[] {
  return Array.from(mergeKeywordAliasRows(getGeneratedFactSourceContent().keywordAliases).values()).toSorted(
    (a, b) => a.baseKeyword.localeCompare(b.baseKeyword, 'ja'),
  )
}

export const getKeywordAliases: () => KeywordAliasEntry[] = cachedOutsideDev(loadKeywordAliases)

export const getKeywordAliasesMap: () => Map<string, string[]> = cachedOutsideDev(() =>
  buildKeywordAliasesMap(getKeywordAliases()),
)
