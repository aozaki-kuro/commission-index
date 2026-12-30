# Web Pitfalls, Root Causes & Postmortems (`apps/web`)

Permanent engineering log of real bugs, rejected detours, browser engine traps, and legacy issues resolved across `apps/web` (PR `#570`–`#595` and earlier). Read before modifying CSS, animations, AgeGate, search, navigation, or Opening Plate data pipelines.

Related docs:

- Design system & copy contract: [`docs/web-design-system.md`](./web-design-system.md)
- Runtime & SSR architecture: [`docs/web-architecture.md`](./web-architecture.md)
- Workspace day-1 guardrails: [`apps/web/AGENTS.md`](../apps/web/AGENTS.md)

---

## 1. CSS, WebKit & Vite 8 LightningCSS Traps

| Trap                                                       | Symptom / Root Cause                                                                                                                                                                                                                                           | Permanent Rule                                                                                                                                                                                                       |
| :--------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Standalone `translate` + `transform`**                   | Vite 8 LightningCSS mangles or conflicts standalone `translate` declared alongside `transform` in the same scoped rule.                                                                                                                                        | Never mix standalone `translate` and `transform` in one rule; center fixed layers via `inset: <top> 0 auto 0; margin: 0 auto;` and check `apps/web/dist/index.html` after editing modal CSS.                         |
| **`-webkit-backdrop-filter` order**                        | Placing `-webkit-backdrop-filter` _after_ `backdrop-filter` causes LightningCSS to drop the unprefixed `backdrop-filter` rule in production builds.                                                                                                            | Always write `-webkit-backdrop-filter` **before** `backdrop-filter`.                                                                                                                                                 |
| **Tailwind v4 `outline-none` + `focus-visible:outline-2`** | Tailwind v4 `outline-none` sets `--tw-outline-style: none`, silently suppressing `focus-visible:outline-2`.                                                                                                                                                    | Never pair `outline-none` with `focus-visible:outline-2`.                                                                                                                                                            |
| **Idle `outline: 2px solid transparent`**                  | Windows High Contrast (`forced-colors: active`) overrides `transparent` with `CanvasText`, painting a permanent border around idle buttons.                                                                                                                    | Keep idle decorative outlines at `outline-style: none` (`outline: 2px none transparent`), switching `outline-style: solid` only while active.                                                                        |
| **`writing-mode: vertical-rl` logical axes**               | On the `60px` desktop book spine, `inline-size: 100%` maps to physical **height**, leaving clickable width ~`23px`; `margin-block-end` pushes horizontally instead of vertically; trailing `letter-spacing: 0.28em` misaligns the vertical seal's bottom edge. | Use physical `width: 100%` for full spine hit targets, `margin-inline-end` for vertical spacing in `vertical-rl`, `text-orientation: upright` for vertical numbers, and `margin-block-end: -0.28em` on `.open-seal`. |
| **`font-size-adjust` on CJK fallback text**                | `Shippori Mincho` and `Zen Kaku Gothic New` load `subsets: ['latin']`, so CJK falls back to OS fonts with divergent cap-heights; `font-size-adjust` produces unpredictable cross-OS Latin/CJK size jumps.                                                      | Never use `font-size-adjust` on mixed Latin/CJK copy; unify wall labels at `15px` (`--text-base`) with `align-items: baseline`.                                                                                      |
| **`overflow: hidden` clipping `:focus-visible`**           | Permanent `overflow: hidden` on disclosure clip wrappers chops `2px` `outline-offset: 2px` keyboard rings at rest.                                                                                                                                             | Scope `overflow: hidden; overflow: clip;` strictly to `[data-animating='true']` and clear the attribute on settle/cancel.                                                                                            |
| **Phantom scrollbar during mobile sheet FLIP**             | Translating top carriers downward inside an `overflow-y: auto` adaptive mobile `<dialog>` temporarily pushes child bounds past the dialog height and flashes a vertical scrollbar.                                                                             | Set `dialog.index-sheet[data-archived-animating='true'] { overflow-y: hidden; }` only when `dialog.scrollTop === 0 && Math.abs(deltaDialogH) > 0.5`; clear on settle/cancel.                                         |

---

## 2. Pure GPU Compositor Motion & FLIP Pitfalls

1. **Never animate `height`, `block-size`, or `grid-template-rows` in mobile menus/sidebars (`#594` + legacy Hamburger):**
   - WebKit cannot offload height or grid-row transitions to Core Animation, causing full-panel main-thread layout + repaint every frame on iOS, and `interpolate-size: allow-keywords` is unsupported in Safari/Firefox.
   - **Solution:** Use the **counter-translated clip curtain** (`clip` translates `-H → 0` while inner `content` translates `+H → 0`, paired with `opacity` and FLIP followers) — strictly `transform` and `opacity` on the GPU compositor.
2. **Translating clip box intercepts pointer clicks over the trigger button above it (`#594`):**
   - When `.index-sheet-archived-clip` translates upward by `-clipH`, its transparent upper region overlaps `#index-archived-toggle` and swallows rapid reverse clicks. Standard Playwright `.click()` waits out occlusion and masks the bug.
   - **Solution:** Set `pointer-events: none` on `.index-sheet-archived-clip[data-animating='true']`, and assert `document.elementFromPoint(...)` hits `#index-archived-toggle` while `data-animating === 'true'` in Playwright.
3. **Mid-flight reversal drift & opacity flicker (`#594`):**
   - Reversing mid-collapse using a single scalar `openFraction` loses `scrollShift` already applied to carriers/footer on short or `78dvh`-capped sheets, and causes opacity flashes whenever slide (`280ms`/`200ms`) and fade (`220ms`/`150ms`) finish at different times.
   - **Solution:** Before calling `cancel()`, sample the exact live computed `translateY` of `dialog`, top carrier (`#index-archived-annex`), `foot`, `clip`, and `content`, plus `content`'s live `opacity`; start the reversed WAAPI keyframes directly from those sampled values.
4. **Dialog entrance CSS `transform` transition fighting WAAPI (`#594`):**
   - Expanding Archived within `300ms` of opening `#index-dialog` raced WAAPI `transform` against `dialog.index-sheet[open]`'s CSS `transform` entrance transition.
   - **Solution:** Call `finishDialogTransformTransition(dialog)` (`anim.finish()` on any running `CSSTransition` with `transitionProperty === 'transform'`) before measuring and starting WAAPI.
5. **Focus trapped or dropped during collapse (`#594`):**
   - Hiding `list.hidden = true` to measure collapsed layout (or in the `!canAnimate` / reduced-motion branch) drops `document.activeElement` to `BODY` _before_ any post-measure focus check runs; meanwhile leaving a sliding-shut list interactive allows `Tab` into clipped links.
   - **Solution:** Evacuate focus back to `[data-toggle-index-archived="true"]` **before** any `list.hidden = true` (both animated and reduced-motion paths), and set `inert` on the collapsing list until settled/cancelled.
6. **Zero-layout CSS keyframe restart (`#574`):**
   - Single-frame `requestAnimationFrame` coalesces attribute removal + re-add before Chromium style recalc (silent no-op; masked by Playwright pointer `.click()` hit-tests), while `offsetWidth` forces synchronous full-DOM layout.
   - **Solution:** Flush styles only via `void win.getComputedStyle(el, pseudo).animationName`, and verify repeat triggers in Playwright using programmatic `el.click()`.
7. **Search enter/clear jump & focus loss (`#588`):**
   - Measuring `.filter-band` height _after_ React removed its buttons/text yielded an empty box height and caused exit jumps; skipping offscreen `#opening-plate` scroll compensation under `prefers-reduced-motion` jumped deep-scrolled viewports when clearing search; running `scrollIntoView()` while the list still carried FLIP `transform` landed off-target; clearing via keyboard left focus stranded.
   - **Solution:** Snapshot `.filter-band` content + height _before_ clearing, run offscreen scroll compensation _before_ animation-capability early returns, suppress FLIP on hidden-hash clear-and-jump, mark exiting `.filter-band` `inert`, and return focus to `#corner-find`.
8. **No load or scroll-reveal animations (`#570`+):**
   - Hero fade delayed Chrome LCP to `2.0–3.8s` and finished before iOS Safari Frame 0; scroll reveals flashed on fast scroll or left paused artwork dimmed. Render intro, spine, and cards at full opacity immediately (only decoded artwork images run the `340ms` scale-fade after `img.decode()`).

---

## 3. AgeGate, Privacy & Cold-Start Postmortem (`#571`–`#574`, `#579`, `#590`)

1. **Do not reorder compliance gates for perceived speed (`#571`):**
   - Live cold-connection traces proved the verified path was actually `10–50ms` faster than unverified; the blank pause came from cold TCP/TLS + Cloudflare TTFB (`237–333ms`), a bloated `72.4 KB` inline `<style>` overflowing the first parseable Brotli q4 chunk before `</head>`, and an unbounded `<link rel="expect" blocking="render">` on scrolled reloads.
   - **Fixes kept:** Keep critical inline CSS compact (IW10 budget, zero unused modal utilities in `<head>`), stream visible static markup early, and arm a `220ms` JS hard timeout on `<link rel="expect" blocking="render">` so slow/discarded-tab reloads never stall.
2. **Default-locked SSR without image leakage (`#572`):**
   - Never emit `<img src>` behind CSS blur (preload scanner still downloads NSFW assets; Reader Mode/printing/CSS-off leak them). Store encoded `data-img-k` / `data-img-s` without `/` or `.webp`, build-time 2×2 Sharp frost palettes (`--lq-a`..`--lq-d`), and `data-locked-href` on adult links.
3. **Src-less `img.complete === true` spec trap (`#572`):**
   - Per HTML spec, an `<img>` without `src` reports `img.complete === true`. Always guard decode/loaded checks with `isImageActuallyLoaded(img)` (`Boolean(img.currentSrc || img.getAttribute('src')) && img.complete && img.naturalWidth > 0`).
4. **Never call `.focus()` for pointer-only nudges (`#573` → `#574`):**
   - Programmatically focusing the AgeGate button after clicking a non-focusable `<div>` veil triggers `:focus-visible` in Chromium & WebKit, leaving a permanent keyboard focus ring on mouse users that snaps on/off across `mousedown`/`mouseup`.
   - **Solution:** Stationary dock + borderless rose atmospheric wash & hairline bloom (`#590`), zero `.focus()`, zero bounce, and clear nudge state via `homeUiStore.subscribe` when any overlay opens.
5. **iOS cold-load two-tap dismiss (`#572`):**
   - Taps arriving before deferred module scripts evaluated were lost, and a low bottom offset collided with iOS Safari's collapsed bottom-bar wake zone (~`44px`).
   - **Solution:** Inline pre-boot click capture directly beneath the bar (re-verified against storage on module boot to handle cross-tab revocations) + safe bottom inset + `touch-action: manipulation` + `>= 44×44px` hit target.
6. **Stale AgeGate accessible name after locale switch (`#579`):**
   - Updating `aria-label` on the outer anchor left the inner `role="region"` bar announcing the previous language (`年齢確認` after switching to English). Always update `aria-label` on the actual `[data-age-gate-bar="true"][role="region"]` element.

---

## 4. Search, IME, Top-Layer Dialogs & CLS Pitfalls

1. **Japanese IME premature search & URL pollution (`#579`):**
   - Checking `isComposingRef` only on submit still wrote intermediate kana (`?q=にほ`) into the URL and hid `#opening-plate` with 0 results mid-composition.
   - **Solution:** During `compositionstart..compositionend`, update input draft state only; commit once on `compositionend` while keeping the Safari same-tick Enter/Escape guard.
2. **`closedby="any"` fails on full-viewport `<dialog>` margins (`#579`):**
   - On a full-viewport `<dialog>`, clicking the empty paper margin around `.paper-inner` still lands _inside_ the `<dialog>` box, so native `closedby="any"` light-dismiss never fires in Chromium or WebKit.
   - **Solution:** When `contentSelector` is provided, keep the inner-bounds `pointerdown` + `pointerup` outside check even on browsers supporting `closedby`.
3. **WebKit dialog close focus returns to `BODY` (`#579`):**
   - Relying on `document.activeElement` inside click handlers failed on WebKit (where clicking a `<button>` doesn't focus it before the handler runs).
   - **Solution:** Pass explicit `triggerEl` through click handlers, custom events, and pre-boot queues, falling back to `document.activeElement` only for keyboard shortcuts (`Cmd+K`, `/`).
4. **Inline `Archived` directory row & 500ms CLS exemption (`#595`):**
   - Splitting `Archived 8 ∨` into a separate `.dir-annex` row made `By character` `~44–56px` taller than `By date`, jumping the gallery on view switches; furthermore, collapsing an expanded `#dir-archived-list` asynchronously when a slow search projection resolved could exceed W3C's `500ms` `hadRecentInput` CLS exemption window.
   - **Solution:** Keep `Archived N ∨` inline at the end of `#dir-names-character` (single-row desktop silhouette matching `By date`) and collapse `archivedDirExpanded` synchronously when `searchQuery` transitions to a new non-empty value inside the user input tick.
5. **Uncommitted search draft wiped on `#hash` navigation (`#579`):**
   - Typing `Lucia` and clicking `#lucia` cleared the input inside `onPopState`. Reuse `preserveUncommittedInput` so pure hash changes keep drafts and only real query/locale/view navigations sync URL state.
6. **Stale async native `<dialog>` `close` event on rapid reopen (`#594`):**
   - Native `close` fires asynchronously; rapidly reopening `#index-dialog` allowed the previous close event to cancel the new animation and clear `lastIndexOpener`. Guard `onIndexDialogClose` with `if (indexDialog?.open) return`.
7. **Dead search syntax example (`#591`):**
   - `Lucia !Anon` excluded 0 entries because undisclosed creators are stored blank in the search index (same 25 hits as `Lucia`). Always live-verify syntax examples against actual index counts (`Lucia 七市` / `Lucia | 七市` / `Lucia !七市`).
8. **Zero-archived search results opening empty Archived disclosure (`#579`):**
   - Drive both `#directory` and `#index-dialog` Archived toggle disabled/opacity state from the search projection's archived match count (dim & disable in place rather than hiding, preventing row reflow).

---

## 5. Streaming SSR, Hash Anchors & Navigation Pitfalls

1. **Streaming HTML pre-boot click loss (`#579`):**
   - Placing the pre-boot capture script inside `<main>` missed taps on corner triggers parsed before `<main>` arrived during chunked SSR.
   - **Solution:** Place the delegate capture script ahead of the first interactive element, buffering intents in `window.__homePreBootQueue` (including last actual archived `open` state), and verify with a real chunked HTTP proxy test in Playwright.
2. **Timeline character links pointing to missing section IDs (`#579`):**
   - Timeline pages only render `#timeline-year-YYYY` sections, so `#lucia` links on wall labels broke (`147/147`). Share one helper across SSR and React: Character view uses `#<sectionId>`, Timeline view links to `<localizedCharacterPath>#<sectionId>`.
3. **`#opening-plate` outside the list panel (`#579`, `#581`):**
   - Moving the lead plate outside `#--------Commissions--------` broke legacy `#renamed-commission-<uuid>` lookup when the lead entry was targeted, and switching lead works without `key={leadEntry.publicId}` caused `CommissionImage` to reuse the previous image's `loaded` state.
   - **Solution:** Search both `#opening-plate` and the active panel in `hashAnchor.ts` (keeping inactive panels excluded), and key `CommissionCard` by `publicId`.
4. **Archived hash re-expanding after manual collapse — and repeat navigation (`#579`):**
   - Manually collapsing `<details id="archived-sec">` after arriving via `/#n-yuta` was overridden by hydration unless `dismissedArchivedHash` was tracked; conversely, failing to clear `dismissedArchivedHash` on a _new_ `hashchange` broke revisiting the same anchor.
   - **Solution:** Clear `dismissedArchivedHash` unconditionally on fresh `hashchange`, and clear the archived hash on manual collapse.
5. **Modified clicks (`Cmd`/`Ctrl`/middle-click) mutating current tab (`#579`):**
   - Always guard custom link click handlers with `isUnmodifiedPrimaryClick(event)` before expanding archived sections, closing popovers, or calling `preventDefault()`.
6. **`content-visibility: auto` anchor overshoot (`#576`):**
   - Offscreen cards use estimated `contain-intrinsic-size`, so jumping directly to a deep anchor can overshoot until intrinsic heights resolve. Set `document.documentElement.dataset.homeCvBypass = 'true'` before programmatic anchor jumps.

---

## 6. Curated Opening Plate & D1 / Admin Integration Pitfalls (`#581`, `#583`)

1. **Cold deploy / read before migration (`#583`):**
   - Reading or exporting `home_opening_plate` before migration `0006` ran failed Admin data loading. Lazily ensure the table (`CREATE TABLE IF NOT EXISTS home_opening_plate ...`) on read and export.
2. **Legacy D1 `source_images` join mismatch (`#581`):**
   - Admin supported legacy `source_images` rows (`commission_id IS NULL` joined by `commission_file_name`), while `exportWebFactSource.ts` joined only by `commission_id`, causing empty exports and build failure. Keep ID-first + legacy filename fallback identical across Admin queries and the exporter.
3. **Auto opening-plate tie-breaker divergence (`#581`):**
   - Admin's Auto preview sorted same-day ties by active-first + character order, whereas Web used `@commission-index/domain`'s `sortCommissionsByDate` (`id` desc). Reuse `sortCommissionsByDate` in Admin Auto preview (falling back to character order only for undated works).
4. **Optimistic save clobbered by stale bootstrap & invalid drafts (`#581`):**
   - After `PUT /api/admin/opening-plate`, old parent props reverted the UI back to Auto until background refresh finished; meanwhile, if another tab hid/deleted the drafted work, Save could still submit an invalid ID. Apply PUT responses optimistically in parent state before background refresh, gate Save on `draftPlateState.curatedCommission !== null`, and clear `dirty` when remote state matches draft.
