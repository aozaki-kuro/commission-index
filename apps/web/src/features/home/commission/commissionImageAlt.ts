interface CommissionImageAltInput {
  characterName: string
  /** Creator name, or the localised anonymous label. */
  creatorLabel: string
  /** Full formatted commission date (yyyy/MM/dd) for alt-text disambiguation; empty when unknown. */
  dateLabel: string
  partLabel: string | null
  locale?: string
}

// The copyright line stays in `data-commission-alt` for the image notice; as alt it made a screen reader read
// the same "©… & Crystallize" for every entry. Only text already rendered beside the image goes in here.
export function buildCommissionImageAlt({
  characterName,
  creatorLabel,
  dateLabel,
  partLabel,
  locale,
}: CommissionImageAltInput): string {
  const separator = locale === 'zh-tw' || locale === 'ja'
    ? '、'
    : ', '
  return [
    characterName,
    creatorLabel,
    dateLabel,
    partLabel,
  ]
    .map(part => part?.trim() ?? '')
    .filter(Boolean)
    .join(separator)
}
