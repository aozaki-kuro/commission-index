# Web Architecture & Runtime Reference (`apps/web`)

On-demand technical reference for the Astro 7 public site (`crystallize.cc`), covering static output invariants, islands, CSS/font budgets, motion contracts, AgeGate, and search UX.

Related docs:

- Product context: [`apps/web/PRODUCT.md`](../apps/web/PRODUCT.md)
- Unified UI system & signature motion specs: [`docs/ui-system-plan.md`](./ui-system-plan.md)
- Listing architecture plan: [`docs/web-listing-architecture-plan.md`](./web-listing-architecture-plan.md)
- Cold-start audit & AgeGate redesign postmortem: [`docs/web-cold-start-agegate-audit.md`](./web-cold-start-agegate-audit.md), [`docs/web-agegate-redesign-postmortem.md`](./web-agegate-redesign-postmortem.md)

---

## 1. Static Output, Fact-Source & Astro 7 Contracts

- Static output only. `generated/*` is the sole fact source; never read SQLite or `data/images/*`.
- Fact-source schema v3: `publicId` is the public identity for anchors, search, RSS, and update summaries; integer `id` is internal only.
- Character anchor IDs come exclusively from `getCharacterSectionId` (`lib/characters/nav.ts`; title IDs, hashes, entry anchors via `getCommissionEntryAnchorId`, and RSS links derive from it). It keeps the ASCII slug for public deep links and falls back to `character-<character id>` when the slug is empty (all-CJK names) or already claimed by an earlier character in `sortOrder`. Never re-slug with `kebabCase` elsewhere.
- Never parse `fileName` for metadata or identity. Source images resolve only by integer `id` through the generated manifest (exact match); a missing image renders as missing, never a neighbouring file.
- Multi-part works (`workGroupId`/`partNumber`) stay separate; lists, search, and RSS keep every numbered non-preview part.
- Legacy preview markers are derived by the exporter; Web aggregation consumes explicit `legacySeriesKind`/`seriesOrder` fields and never parses `fileName`.
- Reject stale, duplicate-ID, or malformed generated input at the read boundary, not deeper in the pipeline.
- Imports use `@layouts/*`, `@features/*`, `@lib/*` from `apps/web/tsconfig.json` (kept in sync with `config/vitest.config.ts`). Do not add `#` aliases.
- Search metadata and timeline grouping have one shared implementation in `@commission-index/domain`. `buildCommissionSearchMetadata` takes `fileName` only from Admin; public Web omits it so search text stays identity-free.
- Locale list lives in `src/config/locales.ts` (`WEB_LOCALES`); to add a language, extend it and add `src/pages/<locale>/index.astro` (Astro i18n and both home locale tables derive from it).
- Public output must never contain commit SHAs, repo URLs, or the GitHub owner name (GitHub commit search resolves SHAs back to the public repo). `/build-info.json` always sets `codeSha: null` (`createPublicBuildInfo`).
- Generated-data getters: `data/cachedOutsideDev.ts` is the standard "re-read in dev, cache in build" wrapper; keep bespoke caches (per-limit, path/mtime keyed) as they are.
- Astro 7 settings:
  - Keep `i18n.routing.redirectToDefaultLocale` explicit.
  - Keep `src/content.config.ts` present even when empty (suppresses dev warning).
  - Do not enable CSP (Shiki inline styles conflict; analytics requires `https://sight.crystallize.cc`).

---

## 2. Home Page Architecture (6 Static Routes + Unified React List)

### 2.1 Routes, SSR & Hydration Lifecycle

- 6 static HTML entrypoints: Character view (`/`, `/zh-tw/`, `/ja/`, SSR all public works with archived sections collapsed by default) and Timeline view (`/timeline/`, `/zh-tw/timeline/`, `/ja/timeline/`, SSR all dated public works in reverse date order). Every route renders a **single** commission panel with globally unique DOM IDs.
- Legacy `/?view=timeline` URLs redirect before paint via the earliest `<head>` inline script on Character routes using `location.replace()` (stripping only `view`, preserving `?q=` / other params and `#hash`, with strict anti-loop protection).
- `HomePage.astro` server-renders the commission list via `renderCommissionListServer` (`renderToString(<CommissionListView ... />)` over `HomeDisplayCatalog` built by `@lib/pipeline/homeDisplayCatalog` with Astro `getImage()`), stripping React 19's auto-emitted `<link rel="preload" as="image">` tags so `HomePage.astro`'s `head-start` age-confirmed script stays the sole `<head>` image preload owner. Never pass the full catalog through `<astro-island props>`.
- Interactive shell islands run as `@astrojs/react` islands over `@commission-index/ui` (`@base-ui/react`) — `MobileViewModeTabsIsland`, `DesktopSidebarNavIsland`, `MobileNavCapsuleAndMenu`, `SearchSpotlightIsland` — using the custom `client:home` directive (`src/lib/astro/homeClientDirective.ts`, registered in `server/assetsPipelineAstro.ts`) rather than `client:idle`, paired with pure vanilla TS critical mounts (`HomeClientScript.astro`, `homePageClient.ts`, `warning/ageGateMount.ts`) and `ImageCopyrightNotice` (lazy-mounted via `createRoot` on first `contextmenu` when confirmed).
- `client:home` gates islands by viewport media query (`desktop-sidebar` on `>= 64rem`, `mobile-menu`/`mobile-tabs` on `< 64rem`) and wakes shell islands strictly on intent rather than post-LCP idle at `scrollY === 0`:
  - User `scroll` after HTML parsing prefetches `load()` immediately via `preloadOnce()`, resets the `140ms` quiet debounce timer on both `scroll` and `scrollend`, and re-checks scroll quietness inside the final idle slice before committing hydration (direct pointer/touch/focus/click cancels the timer and reuses the warm promise).
  - Deep-scroll restores (`scrollY > 0`) wait for the LCP priority image (`img[fetchpriority="high"]`, when promoted) to load and `decode()` before hydrating in staggered `requestIdleCallback` slices.
  - Pre-hydration desktop sidebar disclosure clicks (`sidebarPendingLocaleOpen` / `sidebarPendingArchivedOpen`) replay once on mount; pre-hydration view-switch links in `MobileViewModeTabs.astro` and `DesktopSidebarNav.astro` preserve `?q=` (`mobile-tabs` wakes immediately on `?q=` and `home:search-active-change`).
- `mountCommissionListHydration.ts` loads only via dynamic `import()` on user intent (early pointer/touch/focus/click, search shortcuts, `HOME_LOCALE_SWITCHED_EVENT`, archived expand/collapse, `OPEN_COMMISSION_SEARCH_PANEL_EVENT`, `popstate`, initial `?q=`, or pending pre-hydration state — zero automatic idle fetch or `hydrateRoot` on cold start; teardown before resolve skips mount; never statically import deferred modules from critical ones):
  - Fetches exact immutable `/catalog/home-display-catalog.<v>.json` matching `data-catalog-version` / `data-catalog-schema-version` (never mixing schema versions; on 404/offline sets `data-commission-list-hydrated="failed"` and leaves SSR HTML untouched so real `<a href>` links degrade cleanly).
  - Snapshots pre-hydration DOM state (`[data-loaded]`, `data-archived-visibility`, `initialAgeConfirmed`, early interest clicks, and returning-voter `localStorage` buttons synced pre-paint by `markInterestButtonRecordedDom` without `data-pending-interest`), disposes vanilla `imageFadeIn`, and wraps `hydrateRoot` in `startTransition` with `onRecoverableError` logging and zero `suppressHydrationWarning`.
- **No colliding `.astro`/`.tsx` basenames:** never place `.astro` and `.tsx` files with the same basename in the same directory (use `*Island.tsx` suffixes) so Astro/Vite resolution never collides.

### 2.2 Bundles, CSS Budget, Fonts & Preload Pipeline

- `astro.config.ts` splits chunks into `vendor-react`, `vendor-icons`, `vendor-search-ui` (Combobox/Floating UI), `vendor-ui`, and `home-critical` (importing listing constants only from `listing/listingConstants.ts` so `listingDisplayModel.ts` stays lazy) and sets `build.inlineStylesheets: 'always'`.
- `src/styles/globals.css` imports `@commission-index/ui/styles/theme.css`, scopes Tailwind v4 to `source('../')` (excluding tests, non-UI dirs, pure logic modules, closed-modal components, and `/404`), and declares explicit `@source` entries only for SSR-rendered `packages/ui` files (`cn`, `badge`, `button`, `collapsible`, `tabs`), guarded by `src/styles/globals.test.ts`.
- Closed-modal utilities (`combobox`, `dialog`, `toggle` + lazy dialog/notice components) compile into `src/styles/lazyUi.css` (`src/styles/injectLazyUiStyle.ts`); closed-modal/mobile-only CSS (`searchSpotlight.css`, `mobileNavCapsuleAndMenu.css`) loads via Vite `?inline` (`src/lib/dom/injectLazyStyle.ts`), leaving only `searchStrip.css` in SSR `<head>` to stay inside TCP IW10. `/404` imports `src/components/shared/notFound.css` directly.
- Offscreen commission cards (`data-offscreen-cv="true"`, everything after the first two `priority`/`eager` cards) and `[data-archived-sections-placeholder="true"]` use `content-visibility: auto` so Frame 0 skips offscreen layout and unused font weights (`IBM Plex Sans 600`).
- `BaseLayout.astro` disables `<Font preload={false} />` while keeping `font-display: swap`, Astro's metric-adjusted `Arial`/`Courier New` fallbacks, and Linux metric-adjusted `@font-face` fallbacks in `globals.css` listed before generic `'sans-serif'` / `'ui-monospace'` in `astro.config.ts` (keep `'sans-serif'`, not `'system-ui'`, because Astro's `system-ui` table omits weight `700`).
- `server/assetsPipelineAstro.ts` (`server/modulePreload.ts`) injects `<link rel="modulepreload">` at `astro:build:done` only for external `/_astro/*.js` entry scripts and their static imports (never lazy `import(...)` / `__vite__mapDeps` chunks).
- **Island & store boundaries:** `src/features/home/store/homeUiStoreCore.ts` (pure vanilla TS, zero React) is split from `homeUiStore.ts` (React hook + provider). Vanilla entry scripts must import only `homeUiStoreCore.ts` so `vendor-react`/`vendor-ui` stay out of critical `<link rel="modulepreload">`.

### 2.3 Unified Routing, History, Scroll Restore & 7 Anchor Formats

- **No `<ClientRouter />`.** All URL parsing/building flows through `@lib/navigation/homeLocation.ts` and single coordinator `@lib/navigation/homeNavigationTransaction.ts` (monotonic sequence tokens, locale/view `pushState`, debounced search `replaceState`, immediate clear `replaceState`, BFCache-safe `pagehide`/`pageshow`).
- Client language switches intercept unmodified primary clicks via `i18n/localeSwitchTrigger.ts` (lazy-importing `clientLocaleSwitch.ts` + `homeLocale.ts`), update `homeUiStore.setLocale(locale, messages)`, and patch outer chrome/hero/footer `[data-i18n]` nodes in place.
- Hydrated view switches (`handleViewModeLinkClick` in `nav/homeNavClick.ts`, shared by sidebar, mobile tabs, and hamburger) preserve `?q=` and work-level `#hash` (filtering section/year hashes across views) and follow `@lib/navigation/viewSwitchScroll.ts`:
  - Inline tabs (`MobileViewModeTabs`) and shallow switches (`#--------Commissions--------` top `>= 0`) preserve `scrollY` (`0px` drift).
  - Deep switches from desktop sidebar or mobile menu (which closes synchronously before commit to release `html.overflow-hidden`) land at `#commission-search` minus `24px` on `home:commission-list-committed`.
  - Pre-hydration / 404 native `<a href>` fallbacks pass a one-shot `home:view-switch-scroll-intent` via `sessionStorage` consumed pre-paint in `HomePage.astro`.
  - Back/Forward (`popstate`) and Reload restore per-entry `anchorPublicId + anchorOffset`.
- **Reload restore failsafe & stream order:** On non-zero reload or deep pre-hydration view switch, `HomePage.astro`'s `<head>` script sets `html[data-home-scroll-restoring="true"]` (1.5 s CSS opacity failsafe), injects `<link rel="expect" href="#home-scroll-restore-ready" blocking="render">`, and arms a `220 ms` JS hard timeout (`__homeScrollRestoreExpectTimer`) that removes the blocking link, clears restoring state, marks `data-home-scroll-restore-timed-out="true"`, and cancels late forced scroll. `<DesktopSidebarNav>` renders ahead of `[data-home-scroll-restore-shell]` for atomic Frame-0 3-column paint; closed `<MobileHamburgerMenu>` stays after it so `<h1>` and `#--------Commissions--------` stream early.
- **Listing, archived sections & 7 anchor formats:**
  - Archived sections on Character routes are omitted from collapsed SSR HTML (`[data-archived-sections-container]` starts empty & `hidden`) and lazy-mounted from the display catalog on demand via `CommissionListView.tsx` (preserving mounted archived nodes across subsequent collapses so images never re-decode, bridging `ARCHIVED_CHARACTERS_*_REQUEST_EVENT`, and dispatching `ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT` / `ARCHIVED_CHARACTERS_COLLAPSED_EVENT` in `useLayoutEffect` strictly after commit). Pre-hydration archived clicks and archived reload/history restores stamp `data-archived-pending-expand="true"` on `#--------Commissions--------` (outside the React-hydrated child tree for 0 hydration mismatch), while unresolved Character `#hash` deep links wake lazy hydration so `CommissionListView` auto-expands archived only for confirmed archived targets.
  - `homeHashTarget.ts` and `lib/navigation/hashAnchor.ts` own the 4-state hash lifecycle (`pending` | `resolved` | `unknown` | `failed`) across all 7 formats: `#<sectionId>`, `#title-<sectionId>`, `#<sectionId>-<shortHash>`, `#<sectionId>-commission-<uuid>` (with rename fallback), `#<sectionId>-YYYYMMDD` (sibling `<span>` deduped per character/day), `#timeline-year-YYYY`, `#title-timeline-year-YYYY`.
  - `clearHashIfTargetOffscreen` drops a hash once the target's top edge leaves the viewport (not the entire multi-screen section) and never strips `pending` or `failed` (search-filtered) hashes; `CommissionListView` renders an inline localized clear-filter notice when `?q=` hides a `#hash` target.
  - Preserve `data-*` DOM contract names (`data-archived-visibility`, `data-commission-list-hydrated`, etc.).
  - Never mark `display: none` sections as entered viewport in observers; avoid interleaving geometry reads and style writes; never lazy-load content above an anchor target on the navigation path.

---

## 3. Visual System, Motion Contracts & CSS Gotchas

- **No load or scroll-reveal animations:** Intro, desktop sidebars, and commission entries render at full opacity/scale with native 1:1 scrolling (hero fade delayed Chrome LCP to 2.0–3.8 s and finished before iOS Safari Frame 0; scroll reveals flashed on fast scroll or left paused artwork dimmed).
- **Image fade-in (`commission/imageFadeIn.ts`):** Reveals `[data-commission-image] > img` over `340ms var(--ease-enter)` (`opacity: 0 → 1`, `scale(1.015 → 1)` inside `overflow-hidden`, scale off under reduced motion) after `load` + `img.decode()` (error/rejected decode still marks `data-loaded`). Fail-open under `html[data-image-fade=on]`. Priority LCP image is server-rendered with `data-loaded`, `decoding="async"`, `fetchpriority="high"`; second visible entry uses `loading="eager"` + `fetchpriority="low"`; deeper cards use `loading="lazy"` + `fetchpriority="low"`. Uses document-level capture listeners.
- **Mobile floating capsule & auto-hide (`MobileHamburgerMenu.astro`, `MobileNavCapsuleAndMenu.tsx`, `floatingButtonsAutoHide.ts`):**
  - Below `lg`, single frosted glass shell `[data-mobile-floating-shell="true"]` at `bottom-[max(1.25rem,env(safe-area-inset-bottom))]` contracts `6rem -> 2.5rem` into centered `×` close disc (`gray-200/95` / dark `gray-700/92`, `48px` `::after` hit area) with asymmetric icon timing.
  - Scroll-down auto-hide (`data-floating-hidden`, CSS-only, no `aria-hidden`/`inert`) keeps transforms on `[data-mobile-hamburger-toggle-wrap="true"]` (never `[data-mobile-hamburger]`) and never sets `pointer-events-auto` directly on `[data-mobile-floating-capsule]` or its buttons. Stays hidden while paused and returns on ~8px upward scroll — **never add an idle reveal timer**.
  - `data-floating-search-visible` hides the capsule on screen 1 while `#search-browse-trigger` is visible (`rect.bottom > 0`); masthead inline trigger beside `<h1>` queues pre-mount taps (`data-pending-open`) and glides the `40px` close disc without expanding to `96px`.
  - Mobile menu (`z-65` under `z-70` toggle wrap) follows apple.com's staggered `28px/600` rows (`--menu-rows`, `--menu-gap`, `18.25rem` offset), Base UI `Collapsible` (`keepMounted`, `[data-collapsed]` `0fr` grid row + `visibility: hidden`), GPU-only WAAPI FLIP via `mobileMenuSectionFlip.ts` (never animate height/`grid-template-rows` on WebKit; never WAAPI-transform `[data-mobile-hamburger-row]` directly — animate its children; compensate clamped `scrollTop`), `inert` whenever closed, closes across `min-width: 64rem`, and restores focus to `lastOpener` (or landed section on nav jumps).
  - `STYLES.floatingButton` / `STYLES.floatingCapsule` / `STYLES.floatingCapsuleSlot` share the neutral frosted material, hairline ring, and dual shadows (do not soften).
- **Desktop sidebars (`DesktopSidebarNav.astro`, `DesktopSidebarNavIsland.tsx`):** Landmark IDs `#home-controls` and `#character-list` (`pl-[clamp(1rem,calc(50vw-31rem),3rem)]` for 64px optical gap at `>= 1088px`). Uniform ink `gray-700`/`gray-200` (selected view `gray-900`/white) on `li`/wrapper so `<a>` inherits (`dark:text-inherit`). Disclosures slide via `nav/sidebarDisclosureSlide.ts` (transform/opacity only; `<Collapsible open={open || isClosing}>` + `onFinish(cancel)` + `MutationObserver` + `[data-closing] { display: block !important }`, zero `flushSync`).
- **Hover, focus, palette, type & z-index:**
  - Hover: two kinds only — `hover:opacity-70` (`data-link-style`) for text/icons, and `gray-900/6` (dark `white/10`) on `rounded-sm px-3 py-2` rows inside `menu-glass`. No color hovers on text.
  - Focus: `focus-visible:outline-2 outline-offset-2 outline-gray-500` (dark `outline-gray-400`); no rings; **never** pair with `outline-none`.
  - Palette: achromatic `oklch` `gray-*` from `@commission-index/ui/styles/theme.css` (`#ffffff` / `#171717`); never blue-tinted greys, `stone`/`zinc`/`slate`, `backdrop-saturate-*`, or shimmer image placeholders. Check dark mode by eye.
  - Typography & layers: `text-2xs` (`11px`), `text-caption` (`0.8125rem`); bare Tailwind `z-*` (`10–30` page/sidebars, `50` image notice, `60/65/70` hamburger, `75` age-gate dock, `80` floating capsule root, `85` search spotlight).
  - Material & motion: always reuse `menu-glass` and `@theme static` tokens (`--ease-enter`, `--ease-exit`, `--ease-apple-spring`). Tailwind 4 `scale-*`/`translate-*` transition `scale`/`translate`, not `transform`. Preserve all §3 contracts in `docs/ui-system-plan.md`.
- **Vite 8 / LightningCSS production CSS gotchas:** Never declare standalone `translate` alongside `transform` in the same scoped rule (center fixed dialogs with `inset: <top> 0 auto 0; margin: 0 auto;`), and never place `-webkit-backdrop-filter` _after_ `backdrop-filter` (LightningCSS drops the unprefixed rule). Always inspect `apps/web/dist/index.html` after editing scoped modal/backdrop CSS.

---

## 4. AgeGate Runtime Contract

See [`docs/web-agegate-redesign-postmortem.md`](./web-agegate-redesign-postmortem.md) for full rationale and edge cases.

- **Default-locked SSR:** Zero raw `<img src>`/`srcset`, zero static `<link rel="preload" as="image">`, neutral localized `alt`, adult links omitting `href` (`data-locked-href` + `aria-disabled="true"` + `tabIndex={-1}`), Reader-Mode-safe `data-img-k`/`data-img-s` (no `/` or `.webp`), and build-time 2×2 desaturated ambient hex veils (`sampleImageFrostPalette.ts` -> `--lq-a`..`--lq-d`, borderless 13px `eye-off 18+`, `220ms` cross-fade on `[data-commission-image][data-loaded]`).
- **Pre-paint returning-user path:** `HomePage.astro` `head-start` sets `data-age-confirmed="true"` + `data-age-confirmed-initial="true"` (0 CLS hide), injects hero preload, and promotes DOM images/links before paint. `isImageActuallyLoaded` guards src-less `img.complete === true`.
- **Bottom floating dock & controller (`AgeGateScript.astro`, `ageGateMount.ts`):** Pure-static `position: fixed` `menu-glass` dock (`z-75`, `688px` desktop / `inset-x-4` mobile, `56px` height, inline pre-boot click capture re-verified on module boot, idempotent `onConfirm`, `280ms` exit overlapped at `60ms` by mobile capsule reveal while keeping closed capsule `inert` from SSR through exit, delayed `visibility: hidden` when hidden/overlaid, cross-tab `storage` sync/re-lock, best-effort persistence via `window[CONFIRMED_IN_MEMORY_FLAG]`).
- **Plate-click CTA nudge:** Stationary dock (zero bounce/pop, zero `.focus()`), `900ms` full-opacity `2px` offset ruby `outline` on `[data-age-gate-confirm]::before` (`#9d3757` light / `#d6567c` dark, `outline: 2px none transparent` at rest for Windows `forced-colors: active`, static offset ring under reduced motion), restarted via zero-layout `void getComputedStyle(confirmButton, '::before').animationName`, and cleared on confirm/re-lock/overlay open (`homeUiStore.subscribe`).

---

## 5. Search UX, Alt Text & Analytics

- **Search UI (`CommissionSearchIsland.astro`, `SearchSpotlightIsland.tsx`):** `client:home`, Base UI `Dialog` (`variant="spotlight"`) + `Combobox`, inline pre-hydration capture (`searchPendingKeyword`, `searchPendingOpen`, `Cmd/Ctrl+K`, `/`), `searchBarTransition.ts` (`260ms/280ms` strip clip morph), `720px` desktop GPU Spotlight (`210ms/155ms` + mid-flight reversal + 1-rAF deferred card filter), `< 48rem` full-screen frosted sheet + `[data-browse-close]` morph. Non-destructive filtering (toggles `.hidden` so typing never unmounts `<img>`).
- **Search index & catalog:** Content-hashed immutable JSONs (`/search/home-search-entries.<v>.json`, `/catalog/home-display-catalog.<v>.json`, `Cache-Control: public, max-age=31536000, immutable`). Search version lives on `#--------Commissions--------[data-search-index-version]` with 404 retry via `/search/home-search-version.json` (`no-cache`). Index fetches lazily on `?q=`, missing featured keywords, first search interaction, or `popstate` onto `?q=`; in-flight queries hold instead of running against an empty index; failed loads preserve the list with a retry action. Rebuild snapshot key includes search mode and archived visibility.
- **URL sync & links:** `?q=` writes via `replaceState` ~300 ms after apply (never `pushState`), cleared immediately on reset; `popstate` with `?q=` change wins over typed text. Published works render valid `http(s)` links from any host via `linkDisplay.ts` (known platforms first). Search locale labels come from `homeSearchControls.ts`. Click interceptors must bail on `!isUnmodifiedPrimaryClick(event)`.
- **Commission image alt:** `<img>` `alt` carries character, creator (or localized anonymous label), date, and part (`commission/commissionImageAlt.ts`); copyright line lives only in `data-commission-alt` for `ImageCopyrightNotice`.
- **Unpublished interest:** Keys `localStorage` and `i_want_to_see_it { commission }` on `commission.publicId` (joined in Admin `GET /api/admin/interest`).
- **Analytics (`@lib/analytics/events.ts`):** Decision-driven events only (`age_gate` has `shown`/`confirmed`, no `left`; drop answered events). Properties stay low-cardinality (`view_mode`, `layout`; never dynamic counts/IDs/names). `search_used.source` (`input` | `keyword` | `url_query`) and `popular_keyword_clicked.from` (`row` | `all`) are accurate from 2026-11-01 onward.

---

## 6. Production `/admin` 404 Verification

CI runs this in `.github/actions/deploy-web-snapshot` alongside `/api/admin/health` and `/build-info.json` revision match. For manual checks against live Cloudflare (`vite preview` does not replicate edge status):

```bash
curl -I https://<your-domain>/admin
curl -I https://<your-domain>/admin/aliases
curl -I https://<your-domain>/api/admin/bootstrap
```

All three must return `404` via `assets.not_found_handling = "404-page"`.
