export interface CreatorLinkHandle {
  platform: 'twitter' | 'skeb' | 'fanbox' | 'bluesky' | 'litlink'
  handle: string
}

export interface CreatorLinkHints {
  handles: CreatorLinkHandle[]
  platforms: string[]
}

export interface DeterministicCreatorSuggestion {
  aliases: string[]
  source: 'link_handle' | 'kana'
  reason: string
}

const PLATFORM_PRIORITY: Record<CreatorLinkHandle['platform'], number> = {
  twitter: 0,
  skeb: 1,
  fanbox: 2,
  bluesky: 3,
  litlink: 4,
}

const PLATFORM_LABELS: Record<CreatorLinkHandle['platform'], string> = {
  twitter: 'Twitter',
  skeb: 'Skeb',
  fanbox: 'Fanbox',
  bluesky: 'Bluesky',
  litlink: 'lit.link',
}

const TWITTER_HOSTS = new Set([
  'twitter.com',
  'www.twitter.com',
  'mobile.twitter.com',
  'x.com',
  'www.x.com',
  'mobile.x.com',
])
const TWITTER_RESERVED_SEGMENTS = new Set([
  'i',
  'intent',
  'home',
  'search',
  'explore',
  'hashtag',
  'share',
  'status',
  'settings',
  'messages',
  'notifications',
  'compose',
  'login',
  'signup',
  'tos',
  'privacy',
])
const TWITTER_HANDLE_PATTERN = /^\w{1,30}$/

const SKEB_HOSTS = new Set(['skeb.jp', 'www.skeb.jp'])
const FANBOX_HOSTS = new Set(['fanbox.cc', 'www.fanbox.cc'])
const FANBOX_RESERVED_SUBDOMAINS = new Set(['www', 'api', 'downloads'])
const BLUESKY_HOSTS = new Set(['bsky.app', 'www.bsky.app'])
const LITLINK_HOSTS = new Set(['lit.link', 'www.lit.link'])
const LITLINK_RESERVED_SEGMENTS = new Set(['en', 'admin'])
const PIXIV_HOSTS = new Set(['pixiv.net', 'www.pixiv.net'])
const FANTIA_HOSTS = new Set(['fantia.jp', 'www.fantia.jp'])

const PURE_KANA_TOKEN_PATTERN = /^[\u3041-\u3096\u30A1-\u30FA\u30FC]+$/

const KANA_DIGRAPHS: Record<string, string> = {
  きゃ: 'kya',
  きゅ: 'kyu',
  きょ: 'kyo',
  ぎゃ: 'gya',
  ぎゅ: 'gyu',
  ぎょ: 'gyo',
  しゃ: 'sha',
  しゅ: 'shu',
  しょ: 'sho',
  しぇ: 'she',
  じゃ: 'ja',
  じゅ: 'ju',
  じょ: 'jo',
  じぇ: 'je',
  ちゃ: 'cha',
  ちゅ: 'chu',
  ちょ: 'cho',
  ちぇ: 'che',
  ぢゃ: 'ja',
  ぢゅ: 'ju',
  ぢょ: 'jo',
  にゃ: 'nya',
  にゅ: 'nyu',
  にょ: 'nyo',
  ひゃ: 'hya',
  ひゅ: 'hyu',
  ひょ: 'hyo',
  びゃ: 'bya',
  びゅ: 'byu',
  びょ: 'byo',
  ぴゃ: 'pya',
  ぴゅ: 'pyu',
  ぴょ: 'pyo',
  みゃ: 'mya',
  みゅ: 'myu',
  みょ: 'myo',
  りゃ: 'rya',
  りゅ: 'ryu',
  りょ: 'ryo',
  ふぁ: 'fa',
  ふぃ: 'fi',
  ふぇ: 'fe',
  ふぉ: 'fo',
  ふゅ: 'fyu',
  てぃ: 'ti',
  てゅ: 'tyu',
  とぅ: 'tu',
  でぃ: 'di',
  でゅ: 'dyu',
  どぅ: 'du',
  うぃ: 'wi',
  うぇ: 'we',
  うぉ: 'wo',
  ゔぁ: 'va',
  ゔぃ: 'vi',
  ゔぇ: 've',
  ゔぉ: 'vo',
  ゔゅ: 'vyu',
  つぁ: 'tsa',
  つぃ: 'tsi',
  つぇ: 'tse',
  つぉ: 'tso',
  くぁ: 'kwa',
  くぃ: 'kwi',
  くぇ: 'kwe',
  くぉ: 'kwo',
  ぐぁ: 'gwa',
}

const KANA_MONOGRAPHS: Record<string, string> = {
  あ: 'a',
  い: 'i',
  う: 'u',
  え: 'e',
  お: 'o',
  か: 'ka',
  き: 'ki',
  く: 'ku',
  け: 'ke',
  こ: 'ko',
  が: 'ga',
  ぎ: 'gi',
  ぐ: 'gu',
  げ: 'ge',
  ご: 'go',
  さ: 'sa',
  し: 'shi',
  す: 'su',
  せ: 'se',
  そ: 'so',
  ざ: 'za',
  じ: 'ji',
  ず: 'zu',
  ぜ: 'ze',
  ぞ: 'zo',
  た: 'ta',
  ち: 'chi',
  つ: 'tsu',
  て: 'te',
  と: 'to',
  だ: 'da',
  ぢ: 'ji',
  づ: 'zu',
  で: 'de',
  ど: 'do',
  な: 'na',
  に: 'ni',
  ぬ: 'nu',
  ね: 'ne',
  の: 'no',
  は: 'ha',
  ひ: 'hi',
  ふ: 'fu',
  へ: 'he',
  ほ: 'ho',
  ば: 'ba',
  び: 'bi',
  ぶ: 'bu',
  べ: 'be',
  ぼ: 'bo',
  ぱ: 'pa',
  ぴ: 'pi',
  ぷ: 'pu',
  ぺ: 'pe',
  ぽ: 'po',
  ま: 'ma',
  み: 'mi',
  む: 'mu',
  め: 'me',
  も: 'mo',
  や: 'ya',
  ゆ: 'yu',
  よ: 'yo',
  ら: 'ra',
  り: 'ri',
  る: 'ru',
  れ: 're',
  ろ: 'ro',
  わ: 'wa',
  ゐ: 'wi',
  ゑ: 'we',
  を: 'wo',
  ん: 'n',
  ゔ: 'vu',
  ぁ: 'a',
  ぃ: 'i',
  ぅ: 'u',
  ぇ: 'e',
  ぉ: 'o',
  ゃ: 'ya',
  ゅ: 'yu',
  ょ: 'yo',
  ゎ: 'wa',
  ヵ: 'ka',
  ヶ: 'ke',
  ヷ: 'va',
  ヸ: 'vi',
  ヹ: 've',
  ヺ: 'vo',
}

function toHiraganaChar(char: string): string {
  const code = char.charCodeAt(0)
  // Shift Katakana block (ァ..ヶ) down to Hiragana (ぁ..ゖ).
  if (code >= 0x30A1 && code <= 0x30F6) {
    return String.fromCharCode(code - 0x60)
  }
  return char
}

function splitPathSegments(pathname: string): string[] {
  return pathname
    .split('/')
    .map(segment => segment.trim())
    .filter(Boolean)
}

function stripLeadingAt(value: string): string {
  return value.replace(/^@+/, '').trim()
}

export function extractCreatorLinkHints(links: Iterable<string>): CreatorLinkHints {
  const rawHandles: Array<{ handle: CreatorLinkHandle, order: number }> = []
  const platformSet = new Set<string>()
  let order = 0

  for (const rawLink of links) {
    const trimmed = rawLink.trim()
    if (!trimmed || !URL.canParse(trimmed)) {
      continue
    }

    const url = new URL(trimmed)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      continue
    }

    const host = url.hostname.toLowerCase()
    const segments = splitPathSegments(url.pathname)

    if (PIXIV_HOSTS.has(host)) {
      platformSet.add('pixiv')
      continue
    }

    if (FANTIA_HOSTS.has(host)) {
      platformSet.add('fantia')
      continue
    }

    if (TWITTER_HOSTS.has(host)) {
      const first = segments[0]
      if (first && TWITTER_HANDLE_PATTERN.test(first) && !TWITTER_RESERVED_SEGMENTS.has(first.toLowerCase())) {
        rawHandles.push({
          handle: { platform: 'twitter', handle: first },
          order: order++,
        })
      }
      continue
    }

    if (SKEB_HOSTS.has(host)) {
      const first = segments[0]
      if (first?.startsWith('@')) {
        const handle = stripLeadingAt(first)
        if (handle) {
          rawHandles.push({
            handle: { platform: 'skeb', handle },
            order: order++,
          })
        }
      }
      continue
    }

    if (FANBOX_HOSTS.has(host)) {
      const first = segments[0]
      if (first?.startsWith('@')) {
        const handle = stripLeadingAt(first)
        if (handle) {
          rawHandles.push({
            handle: { platform: 'fanbox', handle },
            order: order++,
          })
        }
      }
      continue
    }

    if (host.endsWith('.fanbox.cc')) {
      const subdomain = host.slice(0, -'.fanbox.cc'.length)
      if (subdomain && !subdomain.includes('.') && !FANBOX_RESERVED_SUBDOMAINS.has(subdomain)) {
        rawHandles.push({
          handle: { platform: 'fanbox', handle: subdomain },
          order: order++,
        })
      }
      continue
    }

    if (BLUESKY_HOSTS.has(host)) {
      if (segments[0]?.toLowerCase() === 'profile' && segments[1]) {
        const rawProfile = stripLeadingAt(segments[1])
        const handle = rawProfile.replace(/\.bsky\.social$/i, '').trim()
        if (handle && !handle.startsWith('did:')) {
          rawHandles.push({
            handle: { platform: 'bluesky', handle },
            order: order++,
          })
        }
      }
      continue
    }

    if (LITLINK_HOSTS.has(host)) {
      const first = segments[0]
      if (first && !LITLINK_RESERVED_SEGMENTS.has(first.toLowerCase())) {
        const handle = stripLeadingAt(first)
        if (handle) {
          rawHandles.push({
            handle: { platform: 'litlink', handle },
            order: order++,
          })
        }
      }
    }
  }

  rawHandles.sort((left, right) =>
    PLATFORM_PRIORITY[left.handle.platform] - PLATFORM_PRIORITY[right.handle.platform]
    || left.order - right.order,
  )

  const dedupedHandles: CreatorLinkHandle[] = []
  const seen = new Set<string>()
  for (const entry of rawHandles) {
    const key = entry.handle.handle.toLowerCase()
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    dedupedHandles.push(entry.handle)
  }

  return {
    handles: dedupedHandles,
    platforms: [...platformSet],
  }
}

export function formatLinkHandleAsAlias(handle: string): string {
  const cleaned = stripLeadingAt(handle)
  if (!cleaned) {
    return ''
  }

  // Keep intentional mixed-case handles like NakamuraRohane intact; title-case plain lowercase handles.
  if (!/[A-Z]/.test(cleaned)) {
    return `${cleaned.charAt(0).toUpperCase()}${cleaned.slice(1)}`
  }

  return cleaned
}

function readKanaSyllable(hiragana: string, index: number): { romaji: string, length: number } {
  const digraph = hiragana.slice(index, index + 2)
  if (digraph.length === 2 && Object.hasOwn(KANA_DIGRAPHS, digraph)) {
    return { romaji: KANA_DIGRAPHS[digraph]!, length: 2 }
  }

  const char = hiragana[index]!
  return { romaji: KANA_MONOGRAPHS[char] ?? '', length: 1 }
}

function romanizeKanaToken(token: string): string {
  const hiragana = Array.from(token, toHiraganaChar).join('')
  let result = ''
  let index = 0

  while (index < hiragana.length) {
    const char = hiragana[index]!

    if (char === 'っ') {
      let lookahead = index + 1
      while (lookahead < hiragana.length && hiragana[lookahead] === 'っ') {
        lookahead += 1
      }
      if (lookahead < hiragana.length) {
        const next = readKanaSyllable(hiragana, lookahead).romaji
        if (next.startsWith('ch')) {
          result += 't'
        }
        else if (/^[bcdfghj-np-tv-z]/.test(next)) {
          result += next[0]!
        }
      }
      index += 1
      continue
    }

    if (char === 'ー') {
      const lastChar = result.slice(-1)
      if (/^[aeiou]$/.test(lastChar)) {
        const nextRomaji = index + 1 < hiragana.length
          ? readKanaSyllable(hiragana, index + 1).romaji
          : ''
        // Avoid triple vowels when a chōonpu immediately precedes the same standalone vowel (e.g. けーえぬ -> Keenu).
        if (!nextRomaji.startsWith(lastChar)) {
          result += lastChar
        }
      }
      index += 1
      continue
    }

    const { romaji, length } = readKanaSyllable(hiragana, index)
    result += romaji
    index += length
  }

  if (!result) {
    return ''
  }

  return `${result.charAt(0).toUpperCase()}${result.slice(1)}`
}

export function romanizePureKana(value: string): string | null {
  const trimmed = value.trim()
  if (!trimmed) {
    return null
  }

  const tokens = trimmed.split(/\s+/)
  if (tokens.some(token => !PURE_KANA_TOKEN_PATTERN.test(token))) {
    return null
  }

  const romanizedTokens = tokens.map(romanizeKanaToken).filter(Boolean)
  if (romanizedTokens.length === 0) {
    return null
  }

  return romanizedTokens.join(' ')
}

export function buildDeterministicCreatorSuggestion(
  creatorName: string,
  links: Iterable<string>,
): {
  hints: CreatorLinkHints
  kanaRomaji: string | null
  deterministic: DeterministicCreatorSuggestion | null
} {
  const hints = extractCreatorLinkHints(links)
  const kanaRomaji = romanizePureKana(creatorName)
  const firstHandle = hints.handles[0]

  if (firstHandle) {
    const alias = formatLinkHandleAsAlias(firstHandle.handle)
    if (alias && alias.toLowerCase() !== creatorName.trim().toLowerCase()) {
      return {
        hints,
        kanaRomaji,
        deterministic: {
          aliases: [alias],
          source: 'link_handle',
          reason: `From ${PLATFORM_LABELS[firstHandle.platform]} @${firstHandle.handle}`,
        },
      }
    }
  }

  if (kanaRomaji) {
    return {
      hints,
      kanaRomaji,
      deterministic: {
        aliases: [kanaRomaji],
        source: 'kana',
        reason: 'From kana reading',
      },
    }
  }

  return {
    hints,
    kanaRomaji,
    deterministic: null,
  }
}
