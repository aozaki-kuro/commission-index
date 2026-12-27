import type { CreatorAliasEntry } from '@commission-index/domain'
import { buildCreatorAliasesMap, mergeCreatorAliasRows } from '@commission-index/domain'
import { cachedOutsideDev } from './cachedOutsideDev'
import { getGeneratedFactSourceContent } from './generatedFactSource'

function loadCreatorAliases(): CreatorAliasEntry[] {
  return Array.from(
    mergeCreatorAliasRows(getGeneratedFactSourceContent().creatorAliases).entries(),
    ([creatorName, aliases]) => ({ creatorName, aliases }),
  )
}

export const getCreatorAliases: () => CreatorAliasEntry[] = cachedOutsideDev(loadCreatorAliases)

export const getCreatorAliasesMap: () => Map<string, string[]> = cachedOutsideDev(() =>
  buildCreatorAliasesMap(getCreatorAliases()),
)
