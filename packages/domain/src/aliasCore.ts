export const ALIAS_SPLIT_PATTERN = /[,\n，、;；]/
const NORMALIZE_SPACES_PATTERN = /\s+/g

export function normalizeCollapsedTerm(value: string): string {
  return value.trim().replace(NORMALIZE_SPACES_PATTERN, ' ')
}

export function normalizeCollapsedName(value: string): string | null {
  return normalizeCollapsedTerm(value) || null
}

export function normalizeCollapsedKey(value: string): string | null {
  const normalized = normalizeCollapsedName(value)
  return normalized
    ? normalized.toLowerCase()
    : null
}

export function normalizeCaseInsensitiveAliases(aliases: string[] | string): string[] {
  const values = Array.isArray(aliases)
    ? aliases
    : aliases.split(ALIAS_SPLIT_PATTERN)

  const deduped = new Map<string, string>()
  for (const rawValue of values) {
    const value = normalizeCollapsedName(rawValue)
    if (!value)
      continue
    const key = value.toLowerCase()
    if (!deduped.has(key))
      deduped.set(key, value)
  }

  return [
    ...deduped.values(),
  ]
}

export function parseAliasesJsonWith(
  value: string,
  normalize: (aliases: string[] | string) => string[],
): string[] {
  try {
    const parsed = JSON.parse(value) as unknown
    if (Array.isArray(parsed)) {
      return normalize(parsed.filter((alias): alias is string => typeof alias === 'string'))
    }
  }
  catch {
    // 回退到分隔符解析，兼容历史手填值。
  }

  return normalize(value)
}

export function mergeNormalizedAliasRows<TRow, TEntry extends { aliases: string[] }>(
  rows: Iterable<TRow>,
  getName: (row: TRow) => string,
  getAliases: (row: TRow) => string[] | string,
  makeEntry: (name: string, aliases: string[]) => TEntry,
  getEntryName: (entry: TEntry) => string,
): Map<string, TEntry> {
  const merged = new Map<string, TEntry>()

  for (const row of rows) {
    const name = normalizeCollapsedName(getName(row))
    if (!name)
      continue
    const key = name.toLowerCase()
    const rawAliases = getAliases(row)
    const aliases = typeof rawAliases === 'string'
      ? parseAliasesJsonWith(rawAliases, normalizeCaseInsensitiveAliases)
      : normalizeCaseInsensitiveAliases(rawAliases)
    const previous = merged.get(key)
    merged.set(
      key,
      makeEntry(
        previous
          ? getEntryName(previous)
          : name,
        normalizeCaseInsensitiveAliases([
          ...(previous?.aliases ?? []),
          ...aliases,
        ]),
      ),
    )
  }

  return merged
}
