import type { CreatorAliasEntry } from '@commission-index/domain'
import { buildCreatorAliasesMap, normalizeAliases, normalizeCreatorName } from '@commission-index/domain'
import { cachedOutsideDev } from './cachedOutsideDev'
import { getGeneratedFactSourceContent } from './generatedFactSource'

function loadCreatorAliases(): CreatorAliasEntry[] {
  const aliasMap = new Map<string, string[]>()
  getGeneratedFactSourceContent().creatorAliases.forEach((row) => {
    const creatorName = normalizeCreatorName(row.creatorName)
    if (!creatorName)
      return

    const aliases = normalizeAliases(row.aliases)
    aliasMap.set(
      creatorName,
      [
        ...new Set([
          ...(aliasMap.get(creatorName) ?? []),
          ...aliases,
        ]),
      ],
    )
  })

  return Array.from(aliasMap.entries(), ([creatorName, aliases]) => ({ creatorName, aliases }))
}

export const getCreatorAliases: () => CreatorAliasEntry[] = cachedOutsideDev(loadCreatorAliases)

export const getCreatorAliasesMap: () => Map<string, string[]> = cachedOutsideDev(() =>
  buildCreatorAliasesMap(getCreatorAliases()),
)
