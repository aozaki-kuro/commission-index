const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

/**
 * Parse a validated ISO "yyyy-MM-dd" date string into a UTC Date.
 */
export function parseIsoDate(dateStr: string | null | undefined): Date | null {
  if (!dateStr)
    return null

  const match = ISO_DATE_PATTERN.exec(dateStr)
  if (!match)
    return null

  const year = Number.parseInt(match[1], 10)
  const month = Number.parseInt(match[2], 10) - 1
  const day = Number.parseInt(match[3], 10)
  const date = new Date(Date.UTC(year, month, day))

  return date.getUTCFullYear() === year && date.getUTCMonth() === month && date.getUTCDate() === day
    ? date
    : null
}

/**
 * Format an ISO "yyyy-MM-dd" commission date as "yyyy/MM/dd", or "" if missing/invalid.
 */
export function formatCommissionDate(dateStr: string | null | undefined): string {
  const date = parseIsoDate(dateStr)
  return date
    ? date.toISOString().slice(0, 10).replaceAll('-', '/')
    : ''
}
