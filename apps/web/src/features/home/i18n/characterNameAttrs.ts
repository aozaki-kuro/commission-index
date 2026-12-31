import type { CharacterDisplayLocale, CharacterNameFields } from '@commission-index/domain'
import { resolveCharacterDisplayName } from '@commission-index/domain'

export interface CharacterNameSpanProps {
  readonly 'text': string
  readonly 'lang'?: 'en'
  readonly 'data-char-name-en'?: string
  readonly 'data-char-name-ja'?: string
  readonly 'data-char-name-zh-tw'?: string
  readonly 'data-char-lang-fallback'?: ''
}

/**
 * Computes strictly monolingual SSR text and optional attributes for static Astro DOM nodes
 * (`#directory`, `#index-dialog`, `#updates-pop`).
 *
 * - Translated characters (where `nameJa` or `nameZhTw` is present and not identically equal to
 *   `name` in both locales) emit `data-char-name-en` (+ present localized attrs) for in-place text
 *   and `lang="en"` sync.
 * - Untranslated characters (`nameJa === null && nameZhTw === null`) emit zero `data-char-name-*`
 *   attributes and a lightweight boolean `data-char-lang-fallback=""` marker so in-place locale
 *   switching toggles `lang="en"` identically to direct SSR on `/ja/` and `/zh-tw/`.
 */
export function buildCharacterNameSpanProps(
  character: CharacterNameFields,
  locale: CharacterDisplayLocale,
): CharacterNameSpanProps {
  const resolved = resolveCharacterDisplayName(character, locale)
  const nameJa = character.nameJa?.trim() || null
  const nameZhTw = character.nameZhTw?.trim() || null
  const isNativeInAllLocales = nameJa === character.name && nameZhTw === character.name
  const isUntranslated = nameJa === null && nameZhTw === null
  const needsCharNameDataset = !isUntranslated && !isNativeInAllLocales

  return {
    text: resolved.text,
    ...(locale !== 'en' && resolved.lang === 'en'
      ? { lang: 'en' as const }
      : {}),
    ...(isUntranslated
      ? { 'data-char-lang-fallback': '' as const }
      : {}),
    ...(needsCharNameDataset
      ? {
          'data-char-name-en': character.name,
          ...(nameJa !== null
            ? { 'data-char-name-ja': nameJa }
            : {}),
          ...(nameZhTw !== null
            ? { 'data-char-name-zh-tw': nameZhTw }
            : {}),
        }
      : {}),
  }
}
