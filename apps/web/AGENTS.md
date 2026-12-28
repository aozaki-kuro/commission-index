# web

Active Astro 7 public runtime (`crystallize.cc`). Workspace, deploy and CI rules live in the root `AGENTS.md`;
product context is `PRODUCT.md`.

## Rules

- Static output only. `generated/*` is the only fact source; never read SQLite or `data/images/*`.
- Fact-source schema v3: `publicId` is the identity for anchors, search, RSS and update summaries. Integer `id` is internal only.
- Character anchor ids come only from `getCharacterSectionId` (`lib/characters/nav.ts`; title ids, hashes, entry anchors via `getCommissionEntryAnchorId`, RSS links derive from it). It keeps the ASCII slug (public deep links) and falls back to `character-<character id>` when the slug is empty (all-CJK names) or already held by a character earlier in `sortOrder`. Never re-slug a name with `kebabCase` elsewhere.
- Never parse `fileName` for metadata or identity. Source images resolve only by integer `id` through the generated manifest (exact match); a missing image renders as missing, never a neighbouring file.
- Multi-part works (`workGroupId`/`partNumber`) stay separate; lists, search and RSS keep every numbered non-preview part.
- The exporter derives legacy preview markers from filenames. Web aggregation consumes the explicit `legacySeriesKind`/`seriesOrder` fields and never parses `fileName`.
- Reject stale, duplicate-ID or malformed generated input at the read boundary, not deeper in the pipeline.
- Imports use the `@layouts/*`, `@features/*`, `@lib/*` aliases from `tsconfig.json`. Do not add `#` aliases.
- Search metadata and timeline grouping have one implementation in `@commission-index/domain`; do not re-fork them into web. `buildCommissionSearchMetadata` takes `fileName` only from admin (legacy-key search term); the public site omits it so its search text stays identity-free.
- Locale list lives in `src/config/locales.ts` (`WEB_LOCALES`); to add a language, extend it and add `src/pages/<locale>/index.astro` (astro i18n and both home locale tables derive from it).
- Public output must not carry commit SHAs, repo URLs or the GitHub owner name. The repo is public, and GitHub commit search resolves a SHA or prefix to it. `/build-info.json` therefore always has `codeSha: null` (`createPublicBuildInfo`).

## Astro 7

- Keep `i18n.routing.redirectToDefaultLocale` explicit
- Keep `src/content.config.ts` present even when empty (suppresses dev warning)
- Do not enable CSP (Shiki inline styles conflict; analytics needs `https://sight.crystallize.cc`)

## Home Page Architecture (6 Static Routes + Unified React List)

Public listing serves 6 static HTML entrypoints — Character view (`/`, `/zh-tw/`, `/ja/`, SSR all public works with
archived sections collapsed by default) and Timeline view (`/timeline/`, `/zh-tw/timeline/`, `/ja/timeline/`, SSR all
dated public works in reverse date order). Every route renders a **single** commission panel with globally unique DOM
IDs. Legacy `/?view=timeline` URLs redirect before paint via the earliest `<head>` inline script on Character routes
using `location.replace()` (stripping only `view`, preserving `?q=` / other params and `#hash`, with strict anti-loop
protection).

The commission list (`apps/web/src/features/home/listing/`) is server-rendered inside `HomePage.astro` via
`renderCommissionListServer` (`renderToString(<CommissionListView ... />)` over `HomeDisplayCatalog` built by
`@lib/pipeline/homeDisplayCatalog` using Astro `getImage()` for all public works, stripping React 19's auto-emitted
`<link rel="preload" as="image">` tags so `HomePage.astro`'s `head-start` age-confirmed script stays the sole `<head>` image preload owner) — never pass
the full catalog through `<astro-island props>`. Interactive shell islands run as `@astrojs/react` islands over `@commission-index/ui` (`@base-ui/react`) —
`MobileViewModeTabsIsland`, `DesktopSidebarNavIsland`, `MobileNavCapsuleAndMenu`, and
`SearchSpotlightIsland` — using the custom `client:home` Astro directive (`src/lib/astro/homeClientDirective.ts`,
registered via `addClientDirective` in `server/assetsPipelineAstro.ts`) instead of `client:idle`, paired with pure
vanilla TS critical mounts (`HomeClientScript.astro` / `homePageClient.ts` / `warning/ageGateMount.ts`) and `ImageCopyrightNotice` (lazy-mounted
via `createRoot` on first `contextmenu` when confirmed). `client:home` gates islands by viewport media query (`desktop-sidebar` on `>= 64rem`, `mobile-menu`/`mobile-tabs` on
`< 64rem`), and wakes shell islands strictly
on intent rather than post-LCP idle at `scrollY === 0` — user `scroll` after HTML parsing prefetches `load()` immediately via `preloadOnce()`, resets
the `140ms` quiet debounce timer on both `scroll` and `scrollend` (since Chromium emits `scrollend` between discrete
programmatic steps), and keeps scroll listeners attached to re-check scroll quietness inside the
final idle slice before committing hydration (direct pointer/touch/focus/click cancels the timer and reuses the warm
promise), while deep-scroll restores (`scrollY > 0`) wait for the LCP priority image (`img[fetchpriority="high"]`, when promoted) to
load and `decode()` before hydrating in staggered `requestIdleCallback` slices. Pre-hydration desktop sidebar
disclosure clicks (`sidebarPendingLocaleOpen` / `sidebarPendingArchivedOpen`) replay once on mount, and pre-hydration
view-switch links in both `MobileViewModeTabs.astro` and `DesktopSidebarNav.astro` preserve `?q=` (with `mobile-tabs`
waking immediately on `?q=` and `home:search-active-change`). Closed-modal / mobile-only CSS (`searchSpotlight.css`,
`mobileNavCapsuleAndMenu.css`) is imported via Vite `?inline` and injected synchronously on client hydration via
`src/lib/dom/injectLazyStyle.ts` (leaving only `searchStrip.css` in SSR `<head>` so `<head>` stays inside TCP IW10),
and offscreen commission cards (`data-offscreen-cv="true"`, everything after the first two `priority`/`eager` cards)
plus `[data-archived-sections-placeholder="true"]` use `content-visibility: auto` so Frame 0 skips offscreen layout
and never pulls unused offscreen font weights (such as `IBM Plex Sans 600`) ahead of the LCP image.
`mountCommissionListHydration.ts` loads only via dynamic `import()` on user intent (`pointer`/`touch`/`focus`/`click`/
search shortcuts, `HOME_LOCALE_SWITCHED_EVENT`, archived expand/collapse, `OPEN_COMMISSION_SEARCH_PANEL_EVENT`,
`popstate`, initial `?q=`, or pending pre-hydration state — zero automatic idle fetch or `hydrateRoot` on cold start),
fetches the exact immutable
`/catalog/home-display-catalog.<v>.json` matching `data-catalog-version` / `data-catalog-schema-version` (never mixing
v2 catalog onto v1 HTML; on 404/offline it sets `data-commission-list-hydrated="failed"` and leaves SSR HTML untouched
so real `<a href>` view links degrade cleanly to static navigation), snapshots pre-hydration DOM state
(`[data-loaded]`, `data-archived-visibility`, early interest clicks, and returning-voter `localStorage` buttons synced
pre-paint by `markInterestButtonRecordedDom` without `data-pending-interest`), disposes vanilla `imageFadeIn` on takeover,
and wraps `hydrateRoot` in `startTransition` with `onRecoverableError` logging and zero `suppressHydrationWarning`. `astro.config.ts` splits React
(`vendor-react`), Tabler icons (`vendor-icons`), Combobox / Floating UI positioning (`vendor-search-ui`), remaining Base UI/utility packages (`vendor-ui`), and pure-TS critical boot modules (`home-critical`,
importing listing string constants only from `listing/listingConstants.ts` so `listingDisplayModel.ts` stays in the
lazy hydration chunk, avoiding fragmented `<link rel="modulepreload">` requests) into dedicated chunks and sets
`build.inlineStylesheets: 'always'` to eliminate render-blocking CSS requests. `HomePage.astro`'s `head-start` inline script runs immediately after
`<meta name="viewport">`, synchronously checks age confirmation, and injects the per-view LCP `<link rel="preload" as="image" ... fetchpriority="high">`
(resolved by `resolvePriorityImageFromCatalog` in `@lib/home/homePriorityImage` from `HomeDisplayCatalog` for `character` and `timeline` separately, encoded via `commissionImageKey.ts`) only for confirmed returning visitors / Lighthouse (zero static `<link rel="preload" as="image">` in default-locked SSR HTML), while `BaseLayout.astro` disables `<Font preload={false} />` (keeping `@font-face` `font-display: swap`, Astro's
metric-adjusted `Arial` / `Courier New` fallbacks, and Linux metric-adjusted `@font-face` fallbacks in `globals.css`
listed before generic `sans-serif` / `ui-monospace` in `astro.config.ts` — keep `'sans-serif'` rather than `'system-ui'`
as the trailing fallback because Astro's `system-ui` table omits weight `700` — so Chromium's `FontPreloadManager` never
holds cold-start first paint for 120–170ms, cold visits/dev never stay stuck on fallback fonts, and headless Linux
environments like PSI stay at ~0 CLS). `server/assetsPipelineAstro.ts` (`server/modulePreload.ts`)
injects `<link rel="modulepreload">` tags at build time (`astro:build:done`) right after the early `<link rel="preload" as="image">` tag or `<meta name="viewport">` in `<head>` (falling back to before `</head>` when absent) only for external `/_astro/*.js` entry
scripts and their static imports (never lazy `import(...)` / `__vite__mapDeps` chunks, so `vendor-react`, `vendor-ui`,
`vendor-search`, full `homeLocale`, and list hydration never enter critical `<link rel="modulepreload">`).

- **Island & store boundaries:** `src/features/home/store/homeUiStoreCore.ts` (pure vanilla TS, zero React imports) is
  split from `homeUiStore.ts` (React `useSyncExternalStore` hook + `HomeUiStoreProvider`). Vanilla entry scripts
  (`HomeClientScript.astro`, `homePageClient.ts`, `commissionImageNoticeClient.ts`, navigation/scroll helpers) must
  import only `homeUiStoreCore.ts` so `vendor-react` and `vendor-ui` stay out of `<link rel="modulepreload">` ahead of
  the LCP image; React islands and `CommissionListView` import `homeUiStore.ts` / `homeUiStoreCore.ts` with
  route-specific immutable SSR initial snapshots (`createInitialHomeUiSnapshot`).
- **Unified routing, history & in-place switching (no `<ClientRouter />`):** all URL parsing/building flows through
  `@lib/navigation/homeLocation.ts` (`parseHomeLocation` / `buildHomeLocation`) and single transaction coordinator
  `@lib/navigation/homeNavigationTransaction.ts` (monotonic async sequence tokens, locale/view `pushState`, debounced
  search `replaceState`, immediate search-clear `replaceState`, BFCache-safe `pagehide`/`pageshow`). Static builds emit
  full SSR HTML for all 6 routes (SEO, per-view `canonical`/`og:url`/`<title>`, zero-JS `<a href>` links), while
  client language switches intercept unmodified primary clicks via `i18n/localeSwitchTrigger.ts` (lazy-importing
  `i18n/clientLocaleSwitch.ts` + `homeLocale.ts` on demand) and update `homeUiStore.setLocale(locale, messages)` for
  all React islands and `CommissionListView`, patching only outer chrome/hero/footer `[data-i18n]` nodes in place.
  Once hydrated (`data-commission-list-hydrated="true"`), view-switch `<a href>` links switch Character ↔ Timeline in
  place while preserving `?q=` and work-level `#hash` (filtering out section/year hashes across views). Active view
  switches follow one unified scroll contract (`@lib/navigation/viewSwitchScroll.ts`): inline tabs
  (`MobileViewModeTabs`) and shallow switches where `#--------Commissions--------` top `>= 0` preserve `scrollY`
  (`0px` drift, clamped only if the new view is shorter); deep switches from the desktop sidebar or mobile hamburger
  menu (which closes synchronously before commit to unlock `html.overflow-hidden` prior to the 220ms fade-out) land
  cleanly at `#commission-search` minus `24px` (skipping the Introduction prose) on the matching target-view
  `home:commission-list-committed` commit; pre-hydration / 404 native `<a href>` fallbacks pass a one-shot
  `home:view-switch-scroll-intent` via `sessionStorage` consumed synchronously before first paint in `HomePage.astro`;
  and Browser Back/Forward (`popstate`) + Reload retain per-entry `anchorPublicId + anchorOffset` snapshot restoration.
  `HomeClientScript.astro` mounts once on DOM ready (preserving listeners across BFCache
  `pagehide.persisted`). Do not reintroduce `<ClientRouter />`.
- **No colliding `.astro`/`.tsx` basenames:** never place `.astro` and `.tsx` files with the same basename in the same
  directory (use `*Island.tsx` suffixes such as `MobileViewModeTabsIsland.tsx`, `DesktopSidebarNavIsland.tsx`,
  `SearchSpotlightIsland.tsx`, or distinct names) so Astro/Vite module resolution never collides.
- **Shared UI & Tailwind `@source`:** `src/styles/globals.css` imports `@commission-index/ui/styles/theme.css`, scopes
  Tailwind v4 to `source('../')` (excluding `*.test.{ts,tsx}`, non-UI dirs `lib/`, `config/`, `features/home/i18n/`,
  `features/home/store/`, pure logic modules `commissionImageKey.ts`, `ageGate.ts`, `ageGateMount.ts`, closed-modal / client-only components `ImageCopyrightNotice.tsx`,
  `MobileNavMenuDialog.tsx`, `SearchSpotlightDialog.tsx`, and `/404`'s `NotFoundPage.astro`), and declares explicit
  `@source` entries for only SSR-rendered `packages/ui` files (`cn`, `badge`, `button`, `collapsible`, `tabs`).
  Closed-modal utilities (`combobox`, `dialog`, `toggle` + the 3 lazy dialog/notice components) compile
  into `src/styles/lazyUi.css` (injected synchronously via `src/styles/injectLazyUiStyle.ts` when any lazy island loads),
  and `/404` imports `src/components/shared/notFound.css` directly — guarded by `src/styles/globals.test.ts` so Admin-only
  and closed-modal utilities never inflate Web's inlined `<head>` CSS. `@commission-index/ui`
  exposes explicit subpath exports only (no barrel `index.ts`); icons use `@tabler/icons-react` with `stroke={1.8}`.
- **Listing, archived sections & 7 anchor formats:** every character section on Character routes and every dated year
  section on Timeline routes is server-rendered; archived sections sit in `[data-archived-sections-container]`
  (`hidden` until shown). `CommissionListView.tsx` owns archived visibility via `homeUiStore` (bridging
  `ARCHIVED_CHARACTERS_*_REQUEST_EVENT` and dispatching `ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT` /
  `ARCHIVED_CHARACTERS_COLLAPSED_EVENT` in `useLayoutEffect` strictly after React commits `.hidden` /
  `data-archived-visibility` to the DOM). The inline pre-paint script in `HomePage.astro` expands archived before paint
  when a Character-route `#hash` targets an archived entry. `homeHashTarget.ts` and `lib/navigation/hashAnchor.ts` own
  the 4-state hash lifecycle (`pending` | `resolved` | `unknown` | `failed`) across all 7 anchor formats
  (`#<sectionId>`, `#title-<sectionId>`, `#<sectionId>-<shortHash>`, `#<sectionId>-commission-<uuid>` with rename
  fallback, `#<sectionId>-YYYYMMDD` sibling `<span>` deduped per character/day, `#timeline-year-YYYY`,
  `#title-timeline-year-YYYY`): `clearHashIfTargetOffscreen` never strips `pending` or `failed` (search-filtered)
  hashes, and `CommissionListView` renders an inline localized clear-filter notice when `?q=` hides an explicit `#hash`
  target. Search filters non-destructively (toggling `.hidden` on mounted cards/sections so typing never unmounts
  `<img>` nodes) and treats entries inside the collapsed archived container as hidden matches.
- **Search index & display catalog files:** `/search/home-search-entries.<hash>.json` and
  `/catalog/home-display-catalog.<hash>.json` are content-hashed (`contentHash`, `lib/utils/contentHash.ts`, served
  `Cache-Control: public, max-age=31536000, immutable`). Search entries carry `sectionId`, `status`, and `yearKey` (zero
  `fileName`, zero `Hidden`, zero internal integer `id`) so search projection needs zero DOM queries. The search
  version `v` is rendered onto `#--------Commissions--------[data-search-index-version]` and served at
  `/search/home-search-version.json` (`Cache-Control: no-cache`); the catalog version `v` and schema version are
  rendered onto `data-catalog-version` / `data-catalog-schema-version` and exact-version-locked for hydration.
- **DOM contracts:** `data-*` attributes drive search/nav/hash/locale/hydration updates — preserve attribute names.
  `data-archived-visibility` (on the character panel) = archived group expanded; `data-commission-list-hydrated`
  (`true` | `failed`) signals in-place view switching readiness.
- **No load or scroll-reveal animations:** the intro block, desktop sidebars and commission entries all render at full opacity and scale with native 1:1 scrolling (hero fade dropped 2026-11-16; entry `.animate-reveal-up` and CSS `animation-timeline: view()` scroll-entry reveals both dropped 2026-12-07 — triggered reveals flashed against fast scrolling and doubled up with image fade-in, while scrubbed `view()` reveals either barely register on compact `2.44:1` strips or leave lower-viewport artwork dimmed when pausing to read). The removed 200ms hero fade never showed on iOS Safari, because WebKit starts a CSS animation's clock when the element is styled during parsing, not at first paint (~190 of 200ms gone by the first frame), while in Chrome it pushed the LCP of the intro paragraph from 1.1 s to 2.0–3.8 s (Chrome counts text fading in from opacity 0 only once the fade ends). Do not reintroduce load-time or scroll-entry animations on the hero or commission entries
- **Image fade-in:** `commission/imageFadeIn.ts` (mounted in `criticalMounts`) reveals `[data-commission-image] > img` over `340ms var(--ease-enter)` (`opacity: 0 → 1` and `scale(1.015 → 1)` clipped inside `overflow-hidden`, scale disabled under `prefers-reduced-motion`) after `load` + `img.decode()` (so `decoding="async"` bitmaps never pop mid-fade; rejected `decode()` and `error` still mark `data-loaded` so broken images never stay invisible). Fail open: CSS hides images only under `html[data-image-fade=on]`, which the mount sets after marking already-`complete` images `data-loaded`, so no-JS and cached reloads never flash. The LCP image (`priority`) is server-rendered with `data-loaded`, `decoding="async"`, and `fetchpriority="high"`: Chrome ignores `opacity: 0` paints for LCP, and async decoding avoids stalling Frame 0 paint behind main-thread WebP decode. Non-priority images (`eager` and `lazy`) carry `fetchpriority="low"` so below-the-fold images yield bandwidth to the LCP artwork. The second visible entry sets `loading="eager"` (`eager`) with `fetchpriority="low"` so the first scroll past the fold avoids a gray flash. `load`/`error` do not bubble, so the listeners are document-level capture. Dispose removes listeners, guards pending `decode()` callbacks, and leaves `data-image-fade`.
- **Shared nav clicks:** the sidebar, mobile tabs, and the hamburger share the view-mode toggle (`handleViewModeLinkClick`
  in `nav/homeNavClick.ts`, with `source` + `beforeSwitch` so the mobile menu closes and unlocks scroll synchronously
  before commit, and pre-hydration fallbacks persist a one-shot scroll intent), the character-link click (archived
  reveal, `aria-disabled`, timeline intercept) and `sidebar_nav_used` tracking; only the
  hash-clear frame (sidebar) and `closeMenu()` (hamburger) stay at the call sites.
- **Generated-data getters:** `data/cachedOutsideDev.ts` is the one "re-read in dev, cache in a build" wrapper; use it
  for a plain getter and keep bespoke caches (per-limit, path/mtime keyed) as they are.
- **Deferred mounts:** `homePageClient.ts` mounts the critical pure-TS group statically and loads React list hydration
  (`mountCommissionListHydration`) strictly on intent via dynamic `import()` (early pointer/touch/focus/click, search
  shortcuts, `HOME_LOCALE_SWITCHED_EVENT`, archived requests, `OPEN_COMMISSION_SEARCH_PANEL_EVENT`, `popstate`, initial
  `?q=`, or pending pre-hydration state — zero automatic idle fetch or `hydrateRoot` on cold start; `DesktopSidebarNavIsland`,
  `MobileNavCapsuleAndMenu`, `MobileViewModeTabsIsland`, and `SearchSpotlightIsland` use `client:home`).
  A teardown before a deferred chunk resolves skips the mount. Do not import a deferred module statically from a critical
  one, or the chunk split is lost.
- **Floating buttons auto-hide:** below `lg` the bottom-center dual-slot floating capsule (`[data-mobile-hamburger="true"]` in `MobileHamburgerMenu.astro`, `bottom-[max(1.25rem,env(safe-area-inset-bottom))]`, left `Tags` opening `#search-browse-popover` and right `Menu` opening `#mobile-character-menu`, sharing one single frosted glass shell `[data-mobile-floating-shell="true"]` that contracts `6rem -> 2.5rem` into the centered `×` close button `[data-mobile-hamburger-close="true"]` with asymmetric icon timing so glass rings never stack mid-transition) gets `data-floating-hidden` (`nav/hamburger/floatingButtonsAutoHide.ts`, mounted from `MobileNavCapsuleAndMenu`) while scrolling down; never hidden near the top/bottom, while the menu is open, or keyboard focus is inside (while the bottom AgeGate dock is locked or exiting, mobile Option A exclusive bottom slot suppresses the closed capsule via CSS + `inert` and keeps `data-floating-hidden` cleared so it rises cleanly on unlock). CSS-only hide (no `aria-hidden`/`inert` for scroll auto-hide). The root also sets `data-floating-search-visible` until `#search-browse-trigger` (falling back to `#commission-search`) scrolls past the top edge (`rect.bottom <= 0`, clearing while `data-mobile-hamburger-open="true"` via `HAMBURGER_MENU_OPEN_CHANGE_EVENT`, or when keyboard-focused) so the capsule never collides with the first-screen search/tag/tab rows on any mobile viewport height; on the first screen `<lg`, the masthead inline trigger beside `<h1>` (`[data-mobile-hamburger-inline-toggle="true"]` in `Description.astro`) opens the same menu (an inline script queues pre-mount clicks via `data-pending-open` and `homePageClient.ts` starts deferred loading immediately when set, and `[data-mobile-floating-shell]` stays `2.5rem` while `data-floating-search-visible` + `data-mobile-hamburger-mounted="true"` so first-screen open/close glides as a pure 40px circle without expanding to 96px). Keep auto-hide transforms on `[data-mobile-hamburger-toggle-wrap="true"]`, never on `[data-mobile-hamburger]`, so the `fixed inset-0` panel/backdrop never inherit a transformed containing block; never put `pointer-events-auto` directly on `[data-mobile-floating-capsule]` or its buttons.
  It stays hidden while the reader pauses and returns on ~8px of upward travel, like iOS Safari's toolbar (owner ruled
  2026-11-02): a pause is when the reader is looking at the artwork under it, and scroll-pause-scroll reading would
  flash an idle reveal in and out. Do not add a show-on-idle timer.
- **Mobile hamburger menu:** `MobileHamburgerMenu.astro` wraps the `client:idle` `MobileNavCapsuleAndMenu.tsx` island
  (Base UI `Dialog` `variant="fullscreen-menu"` with pre-hydration capsule tap capture) as a full-screen frosted panel
  styled after apple.com's mobile menu (every link one
  28px/600 tier in the page's heading ink `gray-800`/`gray-100`, hovered only by the site link opacity via
  `data-link-style` — no color hover or `transition-colors`, which would stack on it; group labels are the quiet `text-sm` gray-500/400 sentence-case label and never hover-recolor, rows staggered in via `--i` on `[data-mobile-hamburger-row]`). The panel is
  `z-65`, below the toggle wrap's `z-70` inside the root's stacking context, so the centered `×` stays clickable on top of it.
  Link rows size from `--menu-rows` (utilities + active characters): rows and the three group gaps (`--menu-gap`, 0.6
  row) shrink together from 28px toward ~17px so the default view, language row included, fits one screen, then
  scroll. Change the panel padding, section labels or language row and the `18.25rem` in its scoped CSS must follow.
  Language is the last group (~1% of mobile sessions switch it): the current locale is marked by ink and weight only,
  since a trailing mark would shift the row.
  The Active/Archived lists use Base UI `Collapsible` (`keepMounted`, `hidden={false}` so `[data-collapsed]`
  owns collapse as a `0fr` grid row plus `visibility: hidden`, not `hidden`; a test or script must read that
  attribute). The layout snaps and `MobileNavCapsuleAndMenu.tsx` slides the lists (FLIP via
  `element.animate`, transform/opacity only via `mobileMenuSectionFlip.ts`),
  so on a close `data-collapsed` lands when the slide settles, not on the
  tap. Never animate a layout property (height, `grid-template-rows`) in this panel: WebKit cannot hand it to Core
  Animation, so on iPhone it lays out and repaints the full-screen panel on the main thread every frame (~60Hz) and
  visibly stutters while desktop Chrome looks clean. Never put a WAAPI transform on a `[data-mobile-hamburger-row]`
  (its CSS transform transition drives the open stagger); move its children instead. The panel scrolls, so FLIP
  measures in scroll-content coordinates: snapping to a shorter layout clamps `scrollTop`, and the slide restores it and
  carries the panel content down by the clamp so the clamp at settle does not jump.
  Opening moves focus to the first enabled control in the panel after the mount frame; dismissing returns it to the
  trigger that opened the menu (`lastOpener`, falling back to the floating toggle), while nav link jumps hand focus to
  the landed section instead of pulling keyboard users back to the top. Crossing `min-width: 64rem` (`lg`) while open
  closes the menu and releases `<html>` scroll lock. The panel is `inert` whenever it is not open, the close transition included. The search
  action runs on `click` (pointerdown only prevents default), so a touch that becomes a scroll never fires it.
  `STYLES.floatingButton` (blur included; no inline `backdrop-filter`) is shared by the desktop back-to-top button and as the base geometry for `[data-browse-close]`
  (every 40px round button, icons `size-5`, dark surface `gray-900/80` like the menus); `STYLES.floatingCapsule` and `STYLES.floatingCapsuleSlot` share the same neutral frosted material for `[data-mobile-floating-shell]` (which contracts to 40px and shifts to the soft-gray solid sheet-close disc `gray-200/95` / dark `gray-700/92` with a 48px `::after` hit area when `[data-mobile-hamburger-open="true"]`, matching `[data-browse-close]`). Its hairline ring plus a tight
  and a wide shadow keep the controls apart from artwork behind them; do not soften them back. Only `listItem` belongs
  to this menu.
- **Desktop sidebars:** `DesktopSidebarNav.astro` wraps the `client:idle` `DesktopSidebarNavIsland.tsx` island (Base UI
  `Collapsible` + `sidebarDisclosureSlide.ts`). Landmark section ids are `#home-controls` and `#character-list`. Both sidebars are left-aligned, so `#character-list` (and its back-to-top wrapper) keep `pl-[clamp(1rem,calc(50vw-31rem),3rem)]` to preserve the `4rem` (`64px`) optical gap from `<main>` at `>= 1088px` while scaling down to `1rem` at `1024px` without clipping. Every link and toggle is one ink, `gray-700`/`gray-200` (the selected view toggle
  `gray-900`/white, kept in sync by `DesktopSidebarNavIsland.tsx` via `homeUiStore`), hovered only by the site link opacity; same no-color-hover
  rule as the hamburger. The ink sits on each `li` (or wrapper), because the base `p, li` rule beats an inherited
  color; anchors inherit it. The base link rule sets no color of its own (`dark:text-inherit`), so never restate a
  parent's ink on an `<a>`.
- **Hover:** two kinds only. Text links, labels, toggles and icon buttons fade by the site link opacity (`hover:opacity-70`,
  or `data-link-style`); rows and buttons inside a `menu-glass` surface take one background, `gray-900/6` (dark
  `white/10`), like the selected suggestion. Those rows share one geometry, `rounded-sm px-3 py-2` (36px touch
  height at `text-sm`). No color hovers on text. Keyword chips and the floating buttons keep
  their own surface hovers.
- **Focus:** one style, `focus-visible:outline-2 outline-offset-2 outline-gray-500` with `dark:` `outline-gray-400`;
  no rings. Never pair it with `outline-none`: Tailwind 4 `outline-none` sets `--tw-outline-style: none`, which the
  `outline-2` variant reads, so the focus outline never draws.
- **Palette:** `gray-*` is aliased to Tailwind's achromatic neutral `oklch` scale in `@commission-index/ui/styles/theme.css`
  (imported by `src/styles/globals.css`) so it matches
  the `#171717` page. Write `gray-*`; never reintroduce blue-tinted grays, Apple system greys (`rgb(29 29 31)`) or
  `backdrop-saturate-*` on frosted surfaces, and no other hue family (`stone`, `zinc`, `slate`) for neutral UI. Image
  placeholders share one static matte fill, `gray-100`/`gray-800`, with no pulse or shimmer sweep. Light-mode
  screenshots cannot see palette drift (it is under the pixel threshold); check dark mode by eye.
- **Type and stacking tokens:** 11px text is `text-2xs` (`--text-2xs` in `@commission-index/ui/styles/theme.css`, font size only, so
  line-height still comes from the element), and 13px auxiliary text is `text-caption` (`--text-caption: 0.8125rem`); do not write `text-[11px]`. The `2xs` token is `11px`, not rem, in both apps so
  it means one thing (admin's mobile nav relies on it not scaling). z-index uses bare Tailwind steps (`z-70`), never
  `z-[70]`; current layers: page 10–30 (image overlay, suggestion list, sidebars, back-to-top), image notice 50,
  hamburger backdrop/panel/toggle 60/65/70, non-modal age-gate dock 75, floating capsule root 80, search spotlight 85.
- **Menu material and motion:** every floating menu (unified search/tags popover, language disclosures, image copyright notice) uses the
  `menu-glass` utility in `@commission-index/ui/styles/theme.css`; do not restate its classes. A breakpoint or variant utility layered on top
  wins over its `dark:` tint, so put per-breakpoint tints in scoped CSS with a dark override (the mobile browse panel does).
  Motion uses the `@theme static` tokens in `@commission-index/ui/styles/theme.css`: `--ease-enter` (`cubic-bezier(0.22,1,0.36,1)`),
  `--ease-exit` (`ease-in`), and `--ease-apple-spring` (`cubic-bezier(0.32,0.72,0,1)`). Popovers open in 180ms enter and close in
  120ms exit; sidebar disclosures open in 240ms enter and close in 120ms exit. The desktop/tablet Spotlight search
  modal (`>= 48rem`, `#search-browse-popover` inside `SearchSpotlightIsland.tsx`) uses 210ms `--ease-enter` open and 155ms `cubic-bezier(0.32,0.72,0,1)`
  close so the larger modal surface settles cleanly alongside its frosted `::backdrop`. The mobile hamburger panel and rows are excluded: they keep apple.com's curve and stagger. The
  full-screen browse panel below `48rem` is excluded too: it fades like the hamburger panel (220ms ease-out both ways),
  its close driven by `SearchSpotlightIsland.tsx` (via `createSpotlightTransition` in `search/browsePopoverClose.ts`) because WebKit cuts a closing popover.
  The sidebar disclosures (`Collapsible` in `DesktopSidebarNavIsland.tsx`) slide through `nav/sidebarDisclosureSlide.ts`: the trigger click
  is intercepted, the list in `[data-sidebar-disclosure-clip]` slides by transform/opacity and the following
  siblings ride along. `DesktopSidebarNavIsland.tsx` keeps `<Collapsible open={open || isClosing}>` unhidden throughout
  the 120ms close WAAPI and defers `animation.cancel()` via `onFinish(cancel)` + a one-shot `MutationObserver` on
  `CollapsiblePanel`'s `hidden` attribute (with `useEffect` fallback, zero `flushSync`) alongside
  `[data-sidebar-disclosure-clip][data-closing] { display: block !important }` defense-in-depth against Tailwind
  Preflight `[hidden]`. Never animate their height or a `grid-template-rows`
  row: WebKit lays that out every frame, the hamburger gotcha above. Tailwind 4 `scale-*`/`translate-*` set the
  `scale`/`translate` properties: transition those, not `transform`. Preserve all §3 signature motion contracts in
  `docs/ui-system-plan.md` across island edits.
- **Vite 8 / LightningCSS production CSS gotchas:** `astro dev` serves unminified CSS while `astro build` runs Vite 8's LightningCSS minifier. Never declare standalone `translate` alongside `transform` in the same scoped rule (LightningCSS downlevels `translate` into `transform`, letting the later `transform` overwrite it — center fixed dialogs with `inset: <top> 0 auto 0; margin: 0 auto;` instead of `left: 50%; translate: -50% 0`), and never place `-webkit-backdrop-filter` _after_ standard `backdrop-filter` (LightningCSS deduplicates in declaration order and drops the unprefixed `backdrop-filter`, breaking blur in Chrome/Firefox). Always inspect `apps/web/dist/index.html` after editing scoped modal/backdrop CSS.
- **Reload restore failsafe & stream order:** when reloading at a non-zero offset (or deep pre-hydration view switch), the inline `<head>` script in `HomePage.astro` sets `html[data-home-scroll-restoring="true"]` (hiding `body` with a 1.5 s delayed `forwards` failsafe animation), injects `<link rel="expect" href="#home-scroll-restore-ready" blocking="render" data-home-scroll-expect="true">` so Chrome/Safari hold the previous painted frame until the synchronous inline restore script scrolls and reveals before Frame 0, and arms a `220 ms` JS hard timeout (`__homeScrollRestoreExpectTimer`) that removes the blocking `expect` link, clears `data-home-scroll-restoring`, marks `data-home-scroll-restore-timed-out="true"`, and cancels any late forced scroll so slow-network / discarded-tab reloads never stall behind byte 437 KB. `<DesktopSidebarNav>` renders ahead of `[data-home-scroll-restore-shell]` so all three desktop columns paint atomically on Frame 0, while the closed `<MobileHamburgerMenu>` stays after `[data-home-scroll-restore-shell]` so `<CommissionDescription>` (`<h1>`) and `#--------Commissions--------` stay as early as possible in the HTML stream.
- **Hash cleanup:** a hash left in the address bar wins over the saved scroll position on reload. `clearHashIfTargetOffscreen`
  drops it once the target's top edge leaves the viewport, not when the whole target does: character sections span
  many screens.
- **Analytics events are decision-driven:** `@lib/analytics/events.ts` keeps only events a pending question or a
  standing signal reads (first-screen actions, nav usage, `age_gate` `shown`/`confirmed`, unpublished interest). Drop
  an event once its question is answered instead of keeping it "just in case" (`scroll_depth_reached` was removed on
  2026-12-20 after 50 days of post-Nov-1 data confirmed strong scroll retention past 5%). `age_gate` has no `left`
  action: the leave button navigates away immediately, so the event would be lost; derive it as `shown − confirmed`.
- **Analytics properties are filter dimensions:** Rybbit's event list only counts events and breaks each property
  down on its own; per-session counts with exact property filters come from Goals and Funnels. So properties stay
  low-cardinality and shared: home events use `view_mode` and `layout` (`desktop`/`mobile` at `lg`); never add
  counts, ids or names that change with content (`total_entries`, `character_name` were removed for fragmenting
  breakdowns). Renaming an event or changing a property's values breaks comparison with older data; adding or removing
  a property does not.
- **Search entry points:** `search_used.source` is `input`, `keyword` (featured row or browse popover) or
  `url_query`. Before 2026-11-01 it was always `url_query` (the model never got the real source), so older values
  are meaningless. `popular_keyword_clicked.from` is `row` (featured chips) or `all` (browse popover), added
  2026-11-01. Typed search was ~0.5% of sessions over Aug–Oct 2026, versus ~2.4% for keyword chips; invest in click
  entry points, not query syntax. The shuffle ("I feel lucky") button was removed on 2026-11-01 after
  `shuffle_clicked` reached 0.28% of sessions over the same window.
- **Commission image alt:** the `<img>` alt is the character, creator (or the localised anonymous label), date and
  part shown beside it (`commission/commissionImageAlt.ts`). The copyright line lives only in `data-commission-alt`,
  which the image notice reads; as alt it made screen readers repeat "©… & Crystallize" for every entry.
- **Unpublished interest:** the "want this" button keys its localStorage flag and `i_want_to_see_it { commission }`
  on `commission.publicId`; admin joins vote counts on that id (`GET /api/admin/interest`). Never key it on
  character name or date — same-day works collided and renames orphaned the votes.
- **Age gate (default-locked frosted plates + 0-CLS bottom dock):** SSR always renders the listing locked (zero raw `<img src>`/`srcset`, zero static `<link rel="preload" as="image">`, neutral localized `alt`, adult external links omitting `href` with `data-locked-href` + `aria-disabled="true"` / `tabIndex={-1}`, and reader-mode-safe `data-img-k` / `data-img-s` keys via `commission/commissionImageKey.ts` with no `/` or `.webp` so Readability/Reader never auto-promotes images). Build-time `sampleImageFrostPalette.ts` samples a 2×2 desaturated ambient hex palette (`--lq-a`..`--lq-d`, returning `undefined` on read failure so CSS falls back cleanly to theme surface) per image into `.commission-frost-veil` (zero per-card `backdrop-filter`, borderless 13px sans `eye-off 18+` indicator with light-mode adaptive `data-frost-tone="dark"` contrast and `220ms` cross-fade on `[data-commission-image][data-loaded]` so unlock never flashes an empty gray frame). `HomePage.astro`'s `head-start` inline script runs ahead of inline CSS: confirmed returning visitors / Lighthouse get `html[data-age-confirmed="true"]` + `data-age-confirmed-initial="true"` (hiding dock & veils before Frame 0 with 0 CLS) and synchronous hero `<link rel="preload" as="image">`, and the post-listing inline script promotes all DOM images/links before paint without React hydration. `AgeGateScript.astro` renders the pure-static `position: fixed` `menu-glass` bottom floating dock (`z-75`, `688px` desktop / `inset-x-4` mobile, `56px` inner height across locales, inline pre-boot click capture so Tap 1 confirms immediately even before `HomeClientScript` loads, `150ms` exit overlapped at `60ms` by the mobile capsule's `200ms` Apple-spring reveal while keeping the closed capsule `inert` from SSR through exit — cleared pre-hydration by `MobileHamburgerMenu.astro` for returning confirmed visits); `mountAgeGateController` (`warning/ageGateMount.ts`) re-verifies storage when adopting early taps (preventing cross-tab revocation bypass), keeps `onConfirm` idempotent, coordinates plate-click nudge cue (`900ms` full-opacity `2px` offset ruby `outline` ring on `[data-age-gate-confirm]::before` with stationary dock and zero focus stealing, static ring under reduced motion), cross-tab `storage` sync/re-lock, and `homeUiStore.setAgeGateOpen` (mirrored into `mountCommissionListHydration.ts` `initialAgeConfirmed` pre-hydration snapshot for 0 React hydration mismatch). `isImageActuallyLoaded` guards against HTML's src-less `img.complete === true` false positive in `imageFadeIn.ts`, `CommissionImage.tsx`, `AnalyticsScript.astro`, and `homeClientDirective.ts`.
- **Age gate persistence is best-effort:** unreadable or unwritable `localStorage` shows the gate on every full load (the inline head script and the module agree). A confirmation that cannot be persisted is remembered in memory via the `window[CONFIRMED_IN_MEMORY_FLAG]` flag (`warning/ageGate.ts`), which survives in-place language switches and resets on a full load.
- **Hidden DOM + observers:** sections rendered with `display: none` must not be marked "entered viewport"
  by visibility observers; toggling visibility must let observers pick up newly laid-out elements without
  interleaving per-element geometry reads and style writes.
- **Scroll stability:** never lazy-load content above an anchor target on the navigation path — browser
  scroll restoration and lazy injection fight each other. Verify scroll position after expand/inject, not
  just visibility
- **Search index freshness:** the search rebuild snapshot key must include the search mode and the archived
  visibility, so toggling archived never leaves a stale index or briefly shows unfiltered entries

Update this section when search hash inputs, the hashed filename builder, `_headers` cache policy for the search
JSON / HTML, or the archived toggle / hash navigation contract change.

## Search UX

- Search UI is owned by `CommissionSearchIsland.astro` wrapping `SearchSpotlightIsland.tsx` (`client:idle`, Base UI
  `Dialog` `variant="spotlight"` + `Combobox`) with inline pre-hydration capture (`document.documentElement.dataset.searchPendingKeyword`,
  `document.documentElement.dataset.searchPendingOpen`, `Cmd/Ctrl+K`, `/`), preserving `searchBarTransition.ts` (`260ms/280ms` strip clip morph), the
  `720px` desktop GPU Spotlight (`210ms/155ms` + mid-flight reversal + 1-rAF deferred card filter), and the `< 48rem`
  full-screen frosted sheet + `[data-browse-close]` morph. Search UI must be layout-stable on first paint — no
  shell-to-content swaps.
- Production search index: `/search/home-search-entries.<v>.json` (not DOM metadata), `v` from the root `data-search-index-version` attribute (`#--------Commissions--------`); a 404 retries once with `v` from `/search/home-search-version.json` (`no-cache`); no unversioned index route exists
- The index is fetched only when needed: on `SearchSpotlightIsland.tsx` mount for a `?q=` load or when there are no
  featured keywords (the keyword row is built from the entry pool), otherwise on the first search interaction
  (input focus/pointerdown/typing, chip click, unified search/tags Spotlight open, `Cmd/Ctrl+K` or `/`) or a `popstate`
  onto `?q=`. Pre-hydration interactions on `CommissionSearchIsland.astro` queue `data-pending-keyword` and/or
  `data-pending-open` and replay in sequence on `client:idle` hydration. A query applied while the index is in flight is
  held, not run against an empty index (that would hide every entry and announce no results); a failed load keeps the
  full commission list visible and surfaces a retry action in the Spotlight panel.
- Published works render valid `http(s)` links from any host in `linkDisplay.ts` (known platforms prioritized first, remaining valid hosts rendered after)
- Search locale labels resolve from `homeSearchControls.ts` (not the full `homeLocale` graph)
- `?q=` mirrors the applied query: written via `replaceState(history.state, …)` ~300 ms after it is applied (never `pushState`), removed on clear; a self-write fires no location-change event; a `popstate` that changes `?q=` makes the address win over typed text, a hash-only one keeps it
- Link-click interceptors (sidebar, hamburger, hash) must bail on `!isUnmodifiedPrimaryClick(event)` (`lib/navigation/hashAnchor.ts`) so modified/middle clicks open normally
- Matcher rules (CJK/kana vs JS `\b`) live in the root `AGENTS.md`

## Production `/admin` verification

CI runs these checks after every web deploy (the smoke step in `.github/actions/deploy-web-snapshot`), together with
`/api/admin/health` and a `build-info.json` revision match; the manual check below is for ad-hoc verification.

The public deployment is static-only. `/admin` and `/api/admin/*` must return 404 via
`assets.not_found_handling = "404-page"` (`public/_redirects` holds only public redirects). After
deploy, all of these must be `404` (`vite preview` does not reproduce edge status behavior):

```bash
curl -I https://<your-domain>/admin
curl -I https://<your-domain>/admin/aliases
curl -I https://<your-domain>/api/admin/bootstrap
```
