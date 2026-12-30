export const COMMISSION_IMAGE_WIDTH = 1280
// Exact 2.0x Retina lock on desktop (`--plate: 40rem` = 640px CSS -> 1280px source pixels):
// - Tablet (`>= 48rem`): `.gallery-canvas` caps inner track at `48rem` (768px).
// - Mobile (`< 48rem`): Opening lead plate is full-bleed (390px @ 3x = 1170px < 1280px).
// - Gallery plates alternate 20px (1.25rem) horizontal bleed on mobile (370px @ 3x = 1110px).
export const COMMISSION_LEAD_IMAGE_SIZES = '(min-width: 64rem) 640px, (min-width: 48rem) 768px, 100vw'
export const COMMISSION_IMAGE_SIZES = '(min-width: 64rem) 640px, calc(100vw - 20px)'
// Shared by the inline <img> and the LCP preload so the preload describes exactly the image it hints.
export const COMMISSION_INLINE_IMAGE_WIDTHS = [640, 960, 1280]

export function getCommissionImageSizes(isLead: boolean): string {
  return isLead
    ? COMMISSION_LEAD_IMAGE_SIZES
    : COMMISSION_IMAGE_SIZES
}
