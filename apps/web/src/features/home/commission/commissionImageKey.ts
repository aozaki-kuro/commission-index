/**
 * Reader-mode-safe deferred image key codec & DOM promotion helpers for default-locked commission
 * plates.
 *
 * Firefox Readability (`_fixLazyImages`) and Safari Reader scan `<img>` `data-*` attributes for
 * values resembling image URLs (`*.webp`, `/_astro/...`, `http...`) and auto-promote them into
 * `<img src>`. Encoding locked image descriptors into compact extension-free keys (`a:<stem>` /
 * `u:<base64url>`) prevents reader-mode leakage while staying brotli-friendly in SSR HTML.
 */

const ASTRO_WEBP_PATTERN = /^\/_astro\/([^/?#]+)\.webp$/
const WIDTH_DESCRIPTOR_PATTERN = /^(\d+)w$/

function encodeBase64UrlUtf8(input: string): string {
  const bytes = new TextEncoder().encode(input)
  let binary = ''
  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function decodeBase64UrlUtf8(encoded: string): string {
  const normalized = encoded.replace(/-/g, '+').replace(/_/g, '/')
  const padLen = (4 - (normalized.length % 4)) % 4
  const binary = atob(normalized + '='.repeat(padLen))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return new TextDecoder().decode(bytes)
}

export function encodeDeferredImageSrc(src: string): string {
  const match = ASTRO_WEBP_PATTERN.exec(src)
  if (match)
    return `a:${match[1]}`
  return `u:${encodeBase64UrlUtf8(src)}`
}

export function decodeDeferredImageSrc(encoded: string): string {
  if (!encoded)
    return ''
  if (encoded.startsWith('a:'))
    return `/_astro/${encoded.slice(2)}.webp`
  if (encoded.startsWith('u:')) {
    try {
      return decodeBase64UrlUtf8(encoded.slice(2))
    }
    catch {
      return ''
    }
  }
  return ''
}

export function encodeDeferredImageSrcSet(srcSet: string): string {
  const trimmed = srcSet.trim()
  if (!trimmed)
    return ''

  const parts = trimmed.split(',').map(part => part.trim()).filter(Boolean)
  const compactEntries: string[] = []
  let allAstroWebp = parts.length > 0

  for (const part of parts) {
    const tokens = part.split(/\s+/)
    if (tokens.length !== 2) {
      allAstroWebp = false
      break
    }
    const urlMatch = ASTRO_WEBP_PATTERN.exec(tokens[0]!)
    const widthMatch = WIDTH_DESCRIPTOR_PATTERN.exec(tokens[1]!)
    if (!urlMatch || !widthMatch) {
      allAstroWebp = false
      break
    }
    compactEntries.push(`${urlMatch[1]}@${widthMatch[1]}`)
  }

  if (allAstroWebp)
    return `a:${compactEntries.join('|')}`

  return `u:${encodeBase64UrlUtf8(trimmed)}`
}

export function decodeDeferredImageSrcSet(encoded: string): string {
  if (!encoded)
    return ''
  if (encoded.startsWith('a:')) {
    return encoded
      .slice(2)
      .split('|')
      .filter(Boolean)
      .map((entry) => {
        const atIdx = entry.lastIndexOf('@')
        if (atIdx <= 0)
          return ''
        const stem = entry.slice(0, atIdx)
        const width = entry.slice(atIdx + 1)
        return `/_astro/${stem}.webp ${width}w`
      })
      .filter(Boolean)
      .join(', ')
  }
  if (encoded.startsWith('u:')) {
    try {
      return decodeBase64UrlUtf8(encoded.slice(2))
    }
    catch {
      return ''
    }
  }
  return ''
}

/**
 * Checks whether an `<img>` has genuinely finished loading a promoted image URL.
 * An `<img>` without a `src` attribute reports `complete === true` per the HTML spec, so callers
 * must verify a non-empty resolved URL before trusting `img.complete`.
 */
export function isImageActuallyLoaded(img: HTMLImageElement): boolean {
  const hasSrc = Boolean(img.currentSrc || img.getAttribute('src'))
  return hasSrc && img.complete
}

const LIGHT_VEIL_SCRIM_ALPHA = 0.45
const DARK_FROST_LUMINANCE_THRESHOLD = 0.21

function parseCompactHexChannel(ch: string): number {
  const parsed = Number.parseInt(ch, 16)
  return Number.isNaN(parsed)
    ? 0x88
    : parsed * 17
}

function linearizeSrgb(byte: number): number {
  const s = byte / 255
  return s <= 0.03928
    ? s / 12.92
    : ((s + 0.055) / 1.055) ** 2.4
}

/**
 * Computes whether a 4-quadrant `#rgb` frost palette stays dark enough under the light-mode
 * 45% white veil scrim that the borderless `eye-off 18+` indicator needs light ink for contrast.
 */
export function isDarkFrostPalette(palette?: readonly [string, string, string, string] | null): boolean {
  if (!palette || palette.length < 4)
    return false

  let luminanceSum = 0
  let count = 0
  for (const hex of palette) {
    if (hex.length !== 4 || hex[0] !== '#')
      continue
    const r = parseCompactHexChannel(hex[1]!) * (1 - LIGHT_VEIL_SCRIM_ALPHA) + 255 * LIGHT_VEIL_SCRIM_ALPHA
    const g = parseCompactHexChannel(hex[2]!) * (1 - LIGHT_VEIL_SCRIM_ALPHA) + 255 * LIGHT_VEIL_SCRIM_ALPHA
    const b = parseCompactHexChannel(hex[3]!) * (1 - LIGHT_VEIL_SCRIM_ALPHA) + 255 * LIGHT_VEIL_SCRIM_ALPHA
    luminanceSum += 0.2126 * linearizeSrgb(r) + 0.7152 * linearizeSrgb(g) + 0.0722 * linearizeSrgb(b)
    count += 1
  }

  return count > 0 && (luminanceSum / count) < DARK_FROST_LUMINANCE_THRESHOLD
}

function resolveSlotContainerActiveIndex(slotEl: HTMLElement): number {
  const parent = slotEl.parentElement
  const slots = parent
    ? parent.querySelectorAll<HTMLElement>('.opening-plate-slot[data-lead-slot]')
    : []
  if (slots.length <= 1)
    return 0
  const raw = slotEl.ownerDocument?.documentElement.dataset.leadSlot
  const parsed = raw !== undefined
    ? Number.parseInt(raw, 10)
    : 0
  return Number.isInteger(parsed) && parsed >= 0 && parsed < slots.length
    ? parsed
    : 0
}

/**
 * Promotes locked commission `<img>` elements and external attribution links in place.
 * Attribute order is strictly `sizes` -> `srcset` -> `src` so browsers select the optimal width
 * rung on the first network request without double-fetching.
 *
 * For multi-slot `#opening-plate` pools (`.opening-plate-slot[data-lead-slot]`), ONLY promotes
 * the active slot (`html[data-lead-slot]`, default `0`) and demotes inactive slots' fetchpriority
 * / loading without promoting their `src`/`srcset` so unselected hidden candidates never download.
 */
export function promoteLockedCommissionDom(root: ParentNode): void {
  const slotContainer = root instanceof HTMLElement && root.id === 'opening-plate'
    ? root
    : root.querySelector?.<HTMLElement>('#opening-plate') ?? null
  if (slotContainer) {
    const slots = slotContainer.querySelectorAll<HTMLElement>('.opening-plate-slot[data-lead-slot]')
    if (slots.length >= 2) {
      const activeIdx = resolveSlotContainerActiveIndex(slots[0]!)
      const activeSlotEl = slotContainer.querySelector<HTMLElement>(
        `.opening-plate-slot[data-lead-slot="${activeIdx}"]`,
      )
      const activePublicId = activeSlotEl
        ?.querySelector<HTMLElement>('[data-opening-lead-public-id]')
        ?.dataset
        .openingLeadPublicId
        ?.trim()
      if (activePublicId) {
        slotContainer.dataset.openingLeadPublicId = activePublicId
      }
    }
  }

  for (const img of root.querySelectorAll<HTMLImageElement>('[data-commission-image="true"] img[data-img-k]')) {
    const slot = img.closest<HTMLElement>('.opening-plate-slot[data-lead-slot]')
    if (slot) {
      const activeIdx = resolveSlotContainerActiveIndex(slot)
      if (slot.dataset.leadSlot !== String(activeIdx)) {
        img.setAttribute('fetchpriority', 'low')
        img.setAttribute('loading', 'lazy')
        img.setAttribute('decoding', 'async')
        continue
      }
      img.setAttribute('fetchpriority', 'high')
      img.setAttribute('loading', 'eager')
      img.setAttribute('decoding', 'sync')
    }

    const srcKey = img.dataset.imgK
    if (!srcKey)
      continue
    const decodedSrc = decodeDeferredImageSrc(srcKey)
    if (!decodedSrc)
      continue

    const srcSetKey = img.dataset.imgS
    const decodedSrcSet = srcSetKey
      ? decodeDeferredImageSrcSet(srcSetKey)
      : ''

    // Preserve `sizes` first, then `srcset`, then `src`.
    if (decodedSrcSet && img.getAttribute('srcset') !== decodedSrcSet) {
      img.setAttribute('srcset', decodedSrcSet)
    }
    if (img.getAttribute('src') !== decodedSrc) {
      img.setAttribute('src', decodedSrc)
    }

    const fullAlt = img.dataset.imgA
    if (fullAlt !== undefined) {
      img.setAttribute('alt', fullAlt)
    }
  }

  for (const link of root.querySelectorAll<HTMLAnchorElement>('a[data-locked-href]')) {
    const slot = link.closest<HTMLElement>('.opening-plate-slot[data-lead-slot]')
    if (slot) {
      const activeIdx = resolveSlotContainerActiveIndex(slot)
      if (slot.dataset.leadSlot !== String(activeIdx)) {
        continue
      }
    }
    const href = link.dataset.lockedHref
    if (!href)
      continue
    link.setAttribute('href', href)
    link.removeAttribute('aria-disabled')
    link.removeAttribute('tabindex')
  }
}

/**
 * Re-locks unhydrated commission `<img>` elements and external attribution links (e.g., when
 * another tab clears age confirmation via `storage` event before React hydrates the list).
 */
export function demoteLockedCommissionDom(root: ParentNode, lockedAltLabel: string): void {
  for (const img of root.querySelectorAll<HTMLImageElement>('[data-commission-image="true"] img[data-img-k]')) {
    img.removeAttribute('srcset')
    img.removeAttribute('src')
    img.setAttribute('alt', lockedAltLabel)
    img.parentElement?.removeAttribute('data-loaded')

    const slot = img.closest<HTMLElement>('.opening-plate-slot[data-lead-slot]')
    if (slot) {
      const isDefaultSlot = slot.dataset.leadSlot === '0'
      img.setAttribute('fetchpriority', isDefaultSlot ? 'high' : 'low')
      img.setAttribute('loading', isDefaultSlot ? 'eager' : 'lazy')
      img.setAttribute('decoding', isDefaultSlot ? 'sync' : 'async')
    }
  }

  for (const link of root.querySelectorAll<HTMLAnchorElement>('a[data-locked-href]')) {
    link.removeAttribute('href')
    link.setAttribute('aria-disabled', 'true')
    link.setAttribute('tabindex', '-1')
  }
}
