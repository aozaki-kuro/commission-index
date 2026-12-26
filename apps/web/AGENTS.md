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

## Home Page Architecture (Astro-first)

Static artwork listing markup (`StaticCommissionSections.astro`, `CommissionEntries.astro`, `IllustratorInfo.astro`,
`ProtectedCommissionImage.astro`) stays pure zero-hydration Astro templates. Interactive UI runs as `@astrojs/react`
`client:idle` islands over `@commission-index/ui` (`@base-ui/react`) — `AgeGateDialog`, `MobileViewModeTabsIsland`,
`DesktopSidebarNavIsland`, `MobileNavCapsuleAndMenu`, and `SearchSpotlightIsland` — plus `ImageCopyrightNotice`
(lazy-mounted via `createRoot` on first `contextmenu`), paired with vanilla TS DOM effectors (`HomeClientScript.astro` /
`homePageClient.ts`). `astro.config.ts` splits React (`vendor-react`) and Base UI/icon/utility packages (`vendor-ui`)
into dedicated chunks and sets `build.inlineStylesheets: 'always'` to eliminate render-blocking CSS requests.
`BaseLayout.astro` emits the LCP `<link rel="preload" as="image" ... fetchpriority="high">` immediately after
`<meta name="viewport">` ahead of `<Font>` preloads, and `server/assetsPipelineAstro.ts` (`server/modulePreload.ts`)
injects `<link rel="modulepreload">` tags at build time (`astro:build:done`) only for external `/_astro/*.js` entry
scripts and their static imports (never lazy `import(...)` / `__vite__mapDeps` chunks).

- **Island & store boundaries:** `src/features/home/store/homeUiStoreCore.ts` (pure vanilla TS) is split from
  `homeUiStore.ts` (React `useSyncExternalStore` hook). Vanilla entry scripts (`HomeClientScript.astro`,
  `homePageClient.ts`, `commissionImageNoticeClient.ts`, DOM effectors) must import only `homeUiStoreCore.ts` so
  `vendor-react` and `vendor-ui` stay out of `<link rel="modulepreload">` ahead of the LCP image; React islands import
  `homeUiStore.ts`. On `astro:before-swap`, `mountHomeUiStoreBridge` runs `teardownForSwap()` to reset transient
  overlay open states, flush registered swap cleanups (timers, `requestIdleCallback`, WAAPI animations), release
  `<html>`/`<body>` scroll locks, and remove stray `inert` attributes.
- **No colliding `.astro`/`.tsx` basenames:** never place `.astro` and `.tsx` files with the same basename in the same
  directory (use `*Island.tsx` suffixes such as `MobileViewModeTabsIsland.tsx`, `DesktopSidebarNavIsland.tsx`,
  `SearchSpotlightIsland.tsx`, or distinct names) so Astro/Vite module resolution never collides.
- **Shared UI & Tailwind `@source`:** `src/styles/globals.css` imports `@commission-index/ui/styles/theme.css` and
  declares `@source '../../../../packages/ui/src/**/*.{ts,tsx}';` (4 levels up from `apps/web/src/styles/`) so
  Tailwind v4 emits all utilities used by shared `@commission-index/ui` components. `@commission-index/ui` exposes
  explicit subpath exports only (no barrel `index.ts`); icons use `@tabler/icons-react` with `stroke={1.8}`.
- **Static listing:** every character and timeline section is server-rendered; there is no deferred batch, manifest
  or section fetch. Archived sections sit in `[data-archived-sections-container]` (`hidden` until shown).
  `commission/archivedCharactersToggle.ts` owns show/collapse (class `hidden` on the container, divider and
  placeholder, `data-archived-visibility` on the character panel, the state-change event and the session
  persistence pair; state and events in `commission/archivedCharactersState.ts`) and answers show requests
  synchronously, so callers subscribe before requesting and can scroll in the same frame. It reads the panel
  attribute on mount: the inline script in `StaticCommissionSections.astro` already expanded archived before paint
  when the hash (character view) targets an archived entry. `homeHashTarget.ts` owns the URL hash (on
  load, on `hashchange` and on a re-click of the current hash): it resolves it via `getHashTarget`, expands archived
  when needed and scrolls; sidebar and hamburger resolve their own clicks through the same helpers. Entry ids are
  `<sectionId>-<shortHash>` (`getCommissionEntryAnchorId`, 7+ hex chars disambiguated across visible commissions and
  reserved DOM IDs, with legacy `<sectionId>-commission-<publicId>` fallback via `data-commission-search-key`) and the
  same id appears in both the character and timeline panels;
  `getHashTarget` (`lib/navigation/hashAnchor.ts`) picks the copy in the active panel, so never resolve with a
  bare `getElementById`. The `?view=timeline` pre-paint script there gets the three view-mode toggle class tables
  from `nav/viewModeToggleClasses.ts` via `define:vars`, the same tables the sidebar, hamburger and mobile-tab mount
  code toggles; change classes there, never in the script. Search treats entries inside the collapsed container as hidden matches (the "load
  archived" notice), not visible ones.
- **Search index file:** `/search/home-search-entries.<hash>.json` is the only hashed artifact. The hash is a truncated
  SHA-256 (`contentHash`, `lib/utils/contentHash.ts`) over the final serialized payload, so editing one commission, a localized message or an
  alias changes only the affected filename. Its version `v` is built once by `lib/pipeline/homeSearchEntries.ts`,
  rendered onto the root `data-search-index-version` and served at `/search/home-search-version.json`
  (`Cache-Control: no-cache`); they cannot disagree. The entries file is served `Cache-Control: immutable`.
- **DOM contracts:** `data-*` attributes drive search/nav/hash navigation — preserve attribute names.
  `data-archived-visibility` (on the character panel) = archived group expanded.
- **Soft navigation lifecycle:** `<ClientRouter />` never fires `pagehide` and runs bundled module scripts once.
  Client islands mount via `bindSoftNavMount` (`@lib/astro/softNavMount`) on `astro:page-load` and dispose on
  `astro:before-swap`; never mount from top-level module code
- **No load or scroll-reveal animations:** the intro block, desktop sidebars and commission entries all render at full opacity and scale with native 1:1 scrolling (hero fade dropped 2026-11-16; entry `.animate-reveal-up` and CSS `animation-timeline: view()` scroll-entry reveals both dropped 2026-12-07 — triggered reveals flashed against fast scrolling and doubled up with image fade-in, while scrubbed `view()` reveals either barely register on compact `2.44:1` strips or leave lower-viewport artwork dimmed when pausing to read). The removed 200ms hero fade never showed on iOS Safari, because WebKit starts a CSS animation's clock when the element is styled during parsing, not at first paint (~190 of 200ms gone by the first frame), while in Chrome it pushed the LCP of the intro paragraph from 1.1 s to 2.0–3.8 s (Chrome counts text fading in from opacity 0 only once the fade ends). Do not reintroduce load-time or scroll-entry animations on the hero or commission entries
- **Image fade-in:** `commission/imageFadeIn.ts` (mounted in `criticalMounts`) reveals `[data-commission-image] > img` over `340ms var(--ease-enter)` (`opacity: 0 → 1` and `scale(1.015 → 1)` clipped inside `overflow-hidden`, scale disabled under `prefers-reduced-motion`) after `load` + `img.decode()` (so `decoding="async"` bitmaps never pop mid-fade; rejected `decode()` and `error` still mark `data-loaded` so broken images never stay invisible). Fail open: CSS hides images only under `html[data-image-fade=on]`, which the mount sets after marking already-`complete` images `data-loaded`, so no-JS and cached reloads never flash. The LCP image (`priority`) is server-rendered with `data-loaded` and `fetchpriority="high"`: Chrome ignores `opacity: 0` paints for LCP. The second visible entry sets `loading="eager"` (`eager`) without `fetchpriority="high"` so the first scroll past the fold avoids a gray flash. `load`/`error` do not bubble, so the listeners are document-level capture. Dispose removes listeners, guards pending `decode()` callbacks, and leaves `data-image-fade`; ClientRouter resets `<html>` attributes on swap and the next mount sets it again
- **Shared nav clicks:** the sidebar and the hamburger share the view-mode toggle, the character-link click (archived
  reveal, `aria-disabled`, timeline intercept) and `sidebar_nav_used` tracking through `nav/homeNavClick.ts`; only the
  hash-clear frame (sidebar) and `closeMenu()` (hamburger) stay at the call sites.
- **Generated-data getters:** `data/cachedOutsideDev.ts` is the one "re-read in dev, cache in a build" wrapper; use it
  for a plain getter and keep bespoke caches (per-limit, path/mtime keyed) as they are.
- **Deferred mounts:** `homePageClient.ts` mounts the critical group statically and loads the deferred vanilla mounts
  (`mountMobileViewModeTabs`, `mountUnpublishedInterestButtons`, `mountFloatingButtonsAutoHide`)
  from `homePageDeferredMounts.ts` through one `import()` at idle, so they stay out of the eager entry
  chunk (`DesktopSidebarNavIsland`, `MobileNavCapsuleAndMenu`, and `SearchSpotlightIsland` hydrate directly via Astro
  `client:idle`). A teardown before the chunk resolves skips the mounts; order lives in `DEFERRED_MOUNT_ORDER`. Do not
  import a deferred module statically from a critical one, or the chunk split is lost.
- **Floating buttons auto-hide:** below `lg` the bottom-center dual-slot floating capsule (`[data-mobile-hamburger="true"]` in `MobileHamburgerMenu.astro`, `bottom-[max(1.25rem,env(safe-area-inset-bottom))]`, left `Tags` opening `#search-browse-popover` and right `Menu` opening `#mobile-character-menu`, sharing one single frosted glass shell `[data-mobile-floating-shell="true"]` that contracts `6rem -> 2.5rem` into the centered `×` close button `[data-mobile-hamburger-close="true"]` with asymmetric icon timing so glass rings never stack mid-transition) gets `data-floating-hidden` (`nav/hamburger/floatingButtonsAutoHide.ts`, mounted from `homePageClient.ts`) while scrolling down; never hidden near the top/bottom, while the menu is open, keyboard focus is inside, or the age gate is open. CSS-only hide (no `aria-hidden`/`inert`). The root also sets `data-floating-search-visible` until `#search-browse-trigger` (falling back to `#commission-search`) scrolls past the top edge (`rect.bottom <= 0`, clearing while `data-mobile-hamburger-open="true"` via `HAMBURGER_MENU_OPEN_CHANGE_EVENT`, or when keyboard-focused) so the capsule never collides with the first-screen search/tag/tab rows on any mobile viewport height; on the first screen `<lg`, the masthead inline trigger beside `<h1>` (`[data-mobile-hamburger-inline-toggle="true"]` in `Description.astro`) opens the same menu (an inline script queues pre-`astro:page-load` clicks via `data-pending-open` and `homePageClient.ts` starts deferred loading immediately when set, and `[data-mobile-floating-shell]` stays `2.5rem` while `data-floating-search-visible` + `data-mobile-hamburger-mounted="true"` so first-screen open/close glides as a pure 40px circle without expanding to 96px). Keep auto-hide transforms on `[data-mobile-hamburger-toggle-wrap="true"]`, never on `[data-mobile-hamburger]`, so the `fixed inset-0` panel/backdrop never inherit a transformed containing block; never put `pointer-events-auto` directly on `[data-mobile-floating-capsule]` or its buttons.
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
  The Active/Archived lists collapse with `data-collapsed` (grid row 0fr plus `visibility: hidden`), not `hidden`; a
  test or script must read that attribute. The layout snaps and `MobileNavCapsuleAndMenu.tsx` slides the lists (FLIP via
  `element.animate`, transform/opacity only; legacy `mobileHamburgerMenu.ts` is retained only for compatibility/tests),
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
  `gray-900`/white, kept in sync by `DesktopSidebarNavIsland.tsx` via `homeUiStore`; legacy `sidebarNavEnhancer.ts` is
  retained only for compatibility/tests), hovered only by the site link opacity; same no-color-hover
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
  hamburger backdrop/panel/toggle 60/65/70, floating capsule root 80, age gate 90.
- **Menu material and motion:** every floating menu (unified search/tags popover, language disclosures, image copyright notice) uses the
  `menu-glass` utility in `@commission-index/ui/styles/theme.css`; do not restate its classes. A breakpoint or variant utility layered on top
  wins over its `dark:` tint, so put per-breakpoint tints in scoped CSS with a dark override (the mobile browse panel does).
  Motion uses the `@theme static` tokens in `@commission-index/ui/styles/theme.css`: `--ease-enter` (`cubic-bezier(0.22,1,0.36,1)`),
  `--ease-exit` (`ease-in`), and `--ease-apple-spring` (`cubic-bezier(0.32,0.72,0,1)`). Popovers open in 180ms enter and close in
  120ms exit; sidebar disclosures open in 240ms enter and close in 120ms exit. The desktop/tablet Spotlight search
  modal (`>= 48rem`, `#search-browse-popover` inside `SearchSpotlightIsland.tsx`) uses 210ms `--ease-enter` open and 155ms `cubic-bezier(0.32,0.72,0,1)`
  close so the larger modal surface settles cleanly alongside its frosted `::backdrop`. The mobile hamburger panel and rows are excluded: they keep apple.com's curve and stagger. The
  full-screen browse panel below `48rem` is excluded too: it fades like the hamburger panel (220ms ease-out both ways),
  its close driven by `SearchSpotlightIsland.tsx` (legacy `search/browsePopoverClose.ts` is retained only for
  compatibility/tests) because WebKit cuts a closing popover.
  The sidebar disclosures (`Collapsible` in `DesktopSidebarNavIsland.tsx`, plus legacy `<details>` compatibility in
  `sidebarNavEnhancer.ts`) slide through `nav/sidebarDisclosureSlide.ts`: the trigger click
  is intercepted, the list in `[data-sidebar-disclosure-clip]` slides by transform/opacity and the following
  siblings ride along. `DesktopSidebarNavIsland.tsx` keeps `<Collapsible open={open || isClosing}>` unhidden throughout
  the 120ms close WAAPI and defers `animation.cancel()` via `onFinish(cancel)` + a one-shot `MutationObserver` on
  `CollapsiblePanel`'s `hidden` attribute (with `useEffect` fallback, zero `flushSync`) alongside
  `[data-sidebar-disclosure-clip][data-closing] { display: block !important }` defense-in-depth against Tailwind
  Preflight `[hidden]` (plus `::details-content` for `<details>`). Never animate their height or a `grid-template-rows`
  row: WebKit lays that out every frame, the hamburger gotcha above. Tailwind 4 `scale-*`/`translate-*` set the
  `scale`/`translate` properties: transition those, not `transform`. Preserve all §3 signature motion contracts in
  `docs/ui-system-plan.md` across island edits.
- **Vite 8 / LightningCSS production CSS gotchas:** `astro dev` serves unminified CSS while `astro build` runs Vite 8's LightningCSS minifier. Never declare standalone `translate` alongside `transform` in the same scoped rule (LightningCSS downlevels `translate` into `transform`, letting the later `transform` overwrite it — center fixed dialogs with `inset: <top> 0 auto 0; margin: 0 auto;` instead of `left: 50%; translate: -50% 0`), and never place `-webkit-backdrop-filter` _after_ standard `backdrop-filter` (LightningCSS deduplicates in declaration order and drops the unprefixed `backdrop-filter`, breaking blur in Chrome/Firefox). Always inspect `apps/web/dist/index.html` after editing scoped modal/backdrop CSS.
- **Reload restore failsafe:** `html[data-home-scroll-restoring]` hides the listing shell (inline head script in
  `HomePage.astro`) until the client clears it; a 1.5 s delayed `forwards` animation on the same rule shows it anyway if
  the runtime never runs. Clearing the attribute earlier unmatches the rule, so the normal path never sees it.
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
- **Age gate first frame:** an inline head script in `HomePage.astro` sets `html[data-age-gate-initial=open]` (and `data-age-gate-open`) before paint when `warning/ageGate.ts` says the gate must show. `AgeGateScript.astro` renders a static frame-0 pre-paint shield (`[data-age-gate-shield="true"]`, monochrome buttons + inline crystal `<svg>`) opaque with no animation so no extra image or eager React/Base UI preload fires ahead of the LCP image; `mountAgeGatePreHydrationShield` (`warning/ageGateMount.ts`, registered in `HomeClientScript.astro`) handles early shield clicks before the `client:idle` `AgeGateDialog` Base UI `AlertDialog` island adopts state, clears `data-age-gate-initial`, and takes over modal focus/inert handling with zero flicker. ClientRouter's `swapRootAttributes` resets `<html>` attributes from the server HTML on every swap, so the attribute cannot go stale.
- **Age gate persistence is best-effort:** unreadable or unwritable `localStorage` shows the gate on every full load (the inline head script and the module agree). A confirmation that cannot be persisted is remembered in memory via the `window[CONFIRMED_IN_MEMORY_FLAG]` flag (`warning/ageGate.ts`), which survives ClientRouter soft navigations (language switches) and resets on a full load. ClientRouter does not re-run an identical inline head script on swap, and the flag keeps the first frame closed even if it did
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
  `Dialog` `variant="spotlight"` + `Combobox`) with inline pre-hydration capture (`data-pending-keyword`,
  `data-pending-open`, `Cmd/Ctrl+K`, `/`), preserving `searchBarTransition.ts` (`260ms/280ms` strip clip morph), the
  `720px` desktop GPU Spotlight (`210ms/155ms` + mid-flight reversal + 1-rAF deferred card filter), and the `< 48rem`
  full-screen frosted sheet + `[data-browse-close]` morph. Search UI must be layout-stable on first paint — no
  shell-to-content swaps.
- Production search index: `/search/home-search-entries.<v>.json` (not DOM metadata), `v` from the root `data-search-index-version` attribute (`#--------Commissions--------`); a 404 retries once with `v` from `/search/home-search-version.json` (`no-cache`); no unversioned index route exists
- The index is fetched only when needed: on `SearchSpotlightIsland.tsx` mount for a `?q=` load or when there are no
  featured keywords (the keyword row is built from the entry pool), otherwise on the first search interaction
  (input focus/pointerdown/typing, chip click, unified search/tags Spotlight open, `Cmd/Ctrl+K` or `/`) or a `popstate`
  onto `?q=` (legacy `commissionSearchController.ts` / `commissionSearchIsland.ts` helpers remain only for
  compatibility/tests). Pre-hydration interactions on `CommissionSearchIsland.astro` queue `data-pending-keyword` and/or
  `data-pending-open` and replay in sequence on `client:idle` hydration. A query applied while the index is in flight is
  held, not run against the index-less DOM (that would hide every entry and announce no results); a failed load falls
  back to the DOM index and retries on the next interaction.
- Published works render valid `http(s)` links from any host in `linkDisplay.ts` (known platforms prioritized first, remaining valid hosts rendered after)
- Search locale labels resolve from `homeSearchControls.ts` (not the full `homeLocale` graph)
- `?q=` mirrors the applied query: written via `replaceState(history.state, …)` ~300 ms after it is applied (never `pushState`; `null` state would wipe ClientRouter's), removed on clear; a self-write fires no location-change event; a `popstate` that changes `?q=` makes the address win over typed text, a hash-only one keeps it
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
