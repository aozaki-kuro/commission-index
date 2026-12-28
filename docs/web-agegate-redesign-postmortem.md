# Web AgeGate Redesign & Interaction Postmortem (`PR #571–#574`)

- **Date:** 2026-12-28
- **Related PRs:** `#571` (head CSS & scroll restore), `#572` (frosted plates + 0-CLS bottom dock), `#573` (CTA focus halo + SSR capsule `inert`), `#574` (stationary dock + crisp offset CTA ring + zero-layout restart)
- **Prior Baseline Audit:** [`docs/web-cold-start-agegate-audit.md`](./web-cold-start-agegate-audit.md)

This document records the engineering arc from an initially wrong cold-start hypothesis to a pure-static, structurally 0-CLS frosted AgeGate, capturing rejected detours, real-device failure modes, and reusable browser/CSS guardrails distilled across Astra and 3 rounds of Opus 5.5 adversarial reviews.

---

## 1. Initial Misdiagnosis vs. Empirical Truth

- **Initial hypothesis:** Unverified AgeGate appeared fast, whereas verified cold starts paused blank before painting everything at once — suggesting we render page content first and pop AgeGate afterward to avoid blocking.
- **Why that hypothesis was wrong on two fronts:**
  1. **Compliance & UX:** Showing 18+ previews for even a single frame before confirmation violates age-gate isolation principles (e.g. Ofcom age-check guidance) and degrades UX by interrupting active reading with a late modal.
  2. **Measured performance:** Across 21 cold-connection Chromium/WebKit traces on production (`https://crystallize.cc/`), the verified path was actually `10–50 ms` faster in `FCP - TTFB` and loaded `9–10` fewer resources than the unverified path. The blank pause came from cold TCP/TLS + edge TTFB (`237–333 ms`), a `72.4 KB` inline `<style>` (`~15.6 KB` Brotli q4) overflowing the first parseable chunk before `</head>`, and an unbounded `<link rel="expect" blocking="render">` on scrolled reloads (`PR #571` fixed the CSS budget, island ordering, and `220 ms` scroll-restore timeout).
- **Lesson:** Never reorder a compliance boundary based on perceived speed; measure cold-connection traces first, because user confirmation pause time on a modal masks background font and image loading and creates a false speed illusion.

---

## 2. Architectural Selection & Rejected Detours (`PR #572`)

Goal: retire the intrusive full-screen React/Base UI AgeGate modal so visitors can browse text, navigation, and search immediately, while guaranteeing **zero pre-confirmation NSFW image leakage** and **zero LCP/CLS regression** for returning confirmed visitors.

| Option / Detour                                            | Why Rejected                                                                                                                                                           |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Emit real `<img src>` behind CSS blur / overlay**        | Browser preload scanner still fetches raw NSFW assets; CSS-off, Reader Mode, printing, and right-click expose artwork.                                                 |
| **Cloudflare Worker HTML rewriting via Cookie**            | Adds runtime Worker hops, cookie/`localStorage` dual-state drift, and edge caching complexity to a pure-static site for negligible LCP gain.                           |
| **Low-res LQIP WebP sprite sheet**                         | Background CSS image requires CSSOM + an extra HTTP round-trip, causing unverified Frame 0 to flash dead gray boxes before glass appears, plus tile bleed maintenance. |
| **In-flow top sticky confirmation bar + `Leave` link**     | Consumes document flow, requires `IntersectionObserver` + `window.scrollBy` anchor compensation on unlock to fight CLS, and the `Leave` link added visual clutter.     |
| **Apple Liquid Glass specular highlights**                 | Drifted from the site's restrained achromatic neutral gallery language; classic `menu-glass` frosted material stays consistent across Web and Admin.                   |
| **Per-card inline `<svg>` + pill badge on frosted plates** | 147 duplicate `<svg>` nodes bloated raw HTML by ~75 KB; pill shells over images fought editorial visual restraint.                                                     |

### The Winning Pure-Static Architecture

1. **Default-locked SSR with Reader-Mode-safe keys (`commissionImageKey.ts`):**
   - Locked `<img>` tags omit `src`/`srcset` and store encoded `data-img-k` / `data-img-s` containing **no `/` or `.webp`** (preventing Firefox Readability / Safari Reader Mode from auto-promoting `data-src`-like attributes).
   - Locked `alt` uses neutral localized text; adult external links omit `href` (`data-locked-href`, `aria-disabled="true"`, `tabIndex={-1}`); copyright context-menu notice stays disabled until confirmed.
2. **Build-time 2×2 Sharp ambient gradient veils (`sampleImageFrostPalette.ts`):**
   - Samples 4 desaturated 3-hex quadrant colors (`--lq-a`..`--lq-d`, ~38 B raw/card, `0` bytes in `<head>`) rendered as pure CSS radial gradients + neutral noise + single CSS `mask` `eye-off 18+` borderless `13px` indicator (with light-mode luminance-adaptive dark/light ink).
   - Guarantees Frame-0 frosted plates, zero silhouette leakage, zero extra HTTP requests, and zero per-card `backdrop-filter` GPU cost.
   - True cross-fade unlock: hides `18+` immediately on confirm while keeping the ambient veil up until `[data-commission-image][data-loaded]` commits, eliminating gray-box flashes.
3. **Zero-regression returning-user LCP (`HomePage.astro` `head-start`):**
   - Inline script ahead of inline CSS checks confirmation (or Lighthouse UA), hides dock & veils before Frame 0 (`0 CLS`), synchronously injects the hero `<link rel="preload" as="image" fetchpriority="high">`, and promotes DOM images/links before paint without React hydration.
   - `isImageActuallyLoaded` guards against the HTML spec trap where src-less `<img>` elements report `img.complete === true` (fixed across `imageFadeIn.ts`, `CommissionImage.tsx`, `AnalyticsScript.astro`, and `homeClientDirective.ts`).
   - `mountCommissionListHydration.ts` captures `initialAgeConfirmed` in the pre-hydration snapshot for zero React 19 hydration mismatches (no `suppressHydrationWarning`).
4. **Structurally 0-CLS out-of-flow bottom floating dock (`AgeGateScript.astro`):**
   - Pure-static `position: fixed` `menu-glass` bar (`inset-x-* mx-auto` instead of `left-1/2 -translate-x-1/2` so Vite 8 LightningCSS never collides standalone `translate` with `transform`), `688px` desktop (`8px` clearance from desktop sidebars at `1024px`), `56px` locked inner height across all 3 locales on `360px` mobile.
   - Exclusive mobile bottom slot: closed floating nav capsule carries `inert` from SSR through the `150ms` dock exit (cleared pre-hydration for returning visits by `MobileHamburgerMenu.astro`), preventing stacked `backdrop-filter` glass layers and keyboard focus leaks.

---

## 3. Mobile "Requires Two Taps to Dismiss" Root Causes & Fixes

On real iOS devices, tapping Confirm on cold loads often required two taps. Investigation isolated two stacked causes:

1. **Pre-boot tap loss:** `AgeGateScript.astro` paints at Frame 0, while `HomeClientScript.astro` (`mountAgeGateController`) evaluates after the ~400 KB HTML body + module fetch. A tap before module boot was silently dropped.
   - **Fix:** Added a tiny inline click-capture script directly beneath the dock markup that persists confirmation, starts the `150ms` exit, and flags `ageGateEarlyConfirmed`; `mountAgeGateController` adopts it on boot **after re-verifying storage** (preventing a cross-tab revocation race during module load).
2. **iOS Safari bottom toolbar wake zone + touch target height:** `bottom: 1.25rem` (`20px`) sat inside iOS Safari's collapsed bottom-bar wake zone (~44px), where the first tap wakes browser chrome instead of firing `click`; the `40px` button was also slightly shy of Apple HIG's `44pt` target floor.
   - **Fix:** Elevated mobile clearance to `bottom-[max(1.75rem,calc(env(safe-area-inset-bottom)+1rem))]`, added `touch-action: manipulation`, and expanded the vertical hit area to `48px` via `::after { inset: -0.25rem }` without thickening the `56px` dock geometry.

---

## 4. Desktop Nudge Failure Modes & 3-Round Adversarial Audit (`PR #573 → #574`)

When a visitor clicks a locked artwork plate, the bottom dock should calmly guide their eye to the CTA button ("the button is right here" — never a scolding horizontal shake or alarm multi-flash). Three rounds of Opus 5.5 adversarial code + live browser-probe audits exposed five interacting failure modes:

### What Went Wrong

1. **"Only lights up on press/release" — programmatic `.focus()` bug:**
   - Calling `confirmButton.focus({ preventScroll: true })` inside a `click` handler on a non-focusable `aria-hidden` `<div>` veil caused both Chromium and WebKit to match `:focus-visible` on mouse clicks.
   - Result: a permanent gray `outline` stayed on the CTA button after the nudge finished, occluded the inner `0–4px` of the ruby halo, disappeared on the next `mousedown` (blurring to `BODY`), and snapped back on `mouseup` (`click`).
2. **Faint / invisible halo (`box-shadow` + `--ease-enter`):**
   - A 2-stop `box-shadow` animated with `--ease-enter` (`cubic-bezier(0.22, 1, 0.36, 1)`) spent 94% of its fade in the first ~140ms (dropping to `alpha 0.03` by `300ms`).
   - At `0.55` alpha hugging a `gray-900` (light) or `gray-100` (dark) button, ruby washed out into dusty pink/dim maroon; `10px` spread also spilled `2px` outside the dock's `8px` padding.
3. **Unnecessary motion & CSS cascade conflicts:**
   - `age-gate-cta-pop` (`scale`) overrode Tailwind's `active:scale-[0.97]` during the animation window (CSS animations outrank normal rules) and blurred button typography inside `backdrop-filter`.
   - `age-gate-dock-lift` (`-3px` vertical hop on a `688px` `backdrop-filter` bar) barely registered in peripheral vision, forced blur resampling on every frame, collided with closing/overlay `transform` transitions, and forced a throttle state machine to avoid mid-flight snaps.
4. **Chromium single-frame `rAF` animation restart is a silent NO-OP:**
   - Deleting `data-nudge` in a click handler and re-adding it in a single `requestAnimationFrame` executes **before** style recalculation in the same frame in Chromium; Chromium coalesces both writes into no change, permanently killing repeat-click feedback.
   - **Why standard Playwright tests missed it:** Playwright's real mouse `.click()` triggers a hit-test that incidentally flushes style, masking the bug that programmatic/rapid clicks reproduce immediately.
5. **Secondary edge cases caught in audit:**
   - Opening Search Spotlight or Mobile Menu mid-nudge and closing within the timer replayed a stale nudge because `:not([data-search-panel-open])` re-matched.
   - Hiding the dock with `opacity: 0; pointer-events: none` left the CTA keyboard-focusable via `Tab`.
   - Keeping `outline: 2px solid transparent` at rest causes Windows High Contrast (`forced-colors: active`) to paint a permanent `CanvasText` ring around the idle button.

### The Final Elegant Solution (`PR #574`)

- **Stationary dock, single-channel focus cue:** Deleted `age-gate-dock-lift`, `age-gate-cta-pop`, `.focus()`, `rAF`, and throttle state completely (net negative code).
- **Crisp offset full-opacity ruby `outline` on `[data-age-gate-confirm]::before`:**
  - `2px` transparent frosted-glass gap (`outline-offset: 2px`) + `2px` full-opacity stroke = `4px` total (comfortably inside the `8px` dock padding, zero clipping, `border-radius: inherit`).
  - Light `#9d3757` (~6.3:1) / Dark `#d6567c` (~4.3:1); `900ms` animation (`14% -> 60%` ~415ms full-opacity hold, fading out in place without muddy expansion); `outline: 2px none transparent` at rest flipping `outline-style: solid` only while active (`forced-colors: active` safe); static full-opacity offset ring under `prefers-reduced-motion: reduce`.
- **Reliable zero-layout animation restart:**
  ```ts
  if (bar.dataset.nudge === 'true') {
    delete bar.dataset.nudge
    // Style-only flush (no layout) so Chromium commits removal before restarting `age-gate-cta-ring`.
    void win.getComputedStyle(confirmButton, '::before').animationName
  }
  bar.dataset.nudge = 'true'
  ```
- **Clean overlay & a11y boundaries:** Subscribed to `homeUiStore` to clear `data-nudge` when Search or Mobile Menu opens; added delayed `visibility: hidden` (`transition-delay: 0ms` under reduced motion) on hidden dock states; added a Playwright regression test using programmatic `veil.click()` after `450ms` to verify `age-gate-cta-ring` restarts (`currentTime < 200ms`) with zero `:focus-visible`.

---

## 5. Reusable Frontend Guardrails Distilled

1. **Never call `.focus()` for pointer-only visual nudges:** Programmatic focus after clicking a non-focusable element triggers `:focus-visible` in Chromium/WebKit and leaves a persistent keyboard focus ring on mouse users.
2. **Prefer contrast/outline cues over `transform` hops on `backdrop-filter` surfaces:** Peripheral vision reads luminance/color contrast far better than 2–3px shifts, and keeping glass surfaces stationary avoids blur resampling and transform-transition collisions.
3. **Never restart CSS keyframe animations with single-frame `rAF` or `offsetWidth`:** Single-frame `rAF` coalesces before Chromium style recalc (silent no-op), while `offsetWidth` forces synchronous layout across the whole DOM. Flush styles only via `void getComputedStyle(el, pseudo).animationName`, and verify repeat triggers in Playwright with programmatic `el.click()` (not only pointer `.click()`).
4. **Watch animation-vs-`:active` cascade collisions:** Any `@keyframes` animating `scale` or `transform` overrides normal `:active` utility rules for its entire duration.
5. **Pair `opacity: 0; pointer-events: none` with delayed `visibility: hidden` (and `transition-delay: 0ms` in `prefers-reduced-motion`):** Otherwise keyboard `Tab` still lands on invisible controls inside fixed overlays.
6. **Keep decorative `outline` at `outline-style: none` when idle:** `outline: 2px solid transparent` renders as a permanent `CanvasText` border in Windows `forced-colors: active`.
7. **Never use steep ease-out (`cubic-bezier(0.22, 1, 0.36, 1)`) for 2-stop attention fades:** It exhausts >90% of opacity before mid-duration; give attention rings an explicit hold plateau (`14% -> 60%`) before fading out in place.
8. **Capture pre-boot taps inline for Frame-0 static controls:** Any interactive button rendered before deferred module bundles evaluate (especially on mobile) needs an inline click listener plus storage re-verification when the module boots.
