# Web Architecture & Runtime Reference (`apps/web`)

Technical runtime reference for the Astro 7 static public site (`crystallize.cc`), covering fact-source isolation, 6 static routes, hydration boundaries, CSS/font budgets, navigation/hash contracts, search index, analytics, and production edge checks.

Related docs:

- Design system, motion contracts & trilingual glossary: [`docs/web-design-system.md`](./web-design-system.md)
- Pitfalls, root causes & postmortems: [`docs/web-pitfalls-and-postmortems.md`](./web-pitfalls-and-postmortems.md)
- Product context: [`apps/web/PRODUCT.md`](../apps/web/PRODUCT.md)
- Workspace day-1 guardrails: [`apps/web/AGENTS.md`](../apps/web/AGENTS.md)

---

## 1. Static Output, Fact-Source & Astro 7 Contracts

- **Static-only & fact-source boundary:** `generated/*` is the sole build input; never read SQLite or `data/images/*` directly. Reject stale, duplicate-ID, or malformed generated input at the read boundary.
- **Public identity (`publicId`):** Fact-source schema v3 uses `publicId` for anchors, search, RSS, opening plate curation, unpublished interest, and update summaries; integer `id` is internal only.
- **Character section IDs:** Derived exclusively from `getCharacterSectionId` (`lib/characters/nav.ts`; title IDs, hashes, entry anchors via `getCommissionEntryAnchorId`, and RSS links derive from it). Keeps ASCII slugs for public deep links and falls back to `character-<id>` for all-CJK or colliding slugs. Never re-slug with `kebabCase`.
- **Source image resolution & Astro 7 `getImage()`:** Never parse `fileName` for metadata or identity. Source images resolve strictly by integer `id` through the generated manifest (exact match; missing images render as missing, never a neighbor). All `getImage()` calls run inside Astro's prerendered page/endpoint asset-collection context (`hidden-source-image-stub` guarantees zero raw `Hidden: true` assets in `dist/_astro/`). Explicitly extract raw `src`, `srcSet.attribute`, `width`, `height` primitives.
- **Multi-part & legacy series:** Multi-part works (`workGroupId`/`partNumber`) stay separate across lists, search, and RSS. Legacy preview markers come from exporter-derived `legacySeriesKind`/`seriesOrder`, never filename parsing.
- **Zero repo/identity leakage:** Public output must never contain commit SHAs, repo URLs, or the GitHub owner name. `/build-info.json` always sets `codeSha: null` (`createPublicBuildInfo`).
- **Path aliases & shared domain:** Imports use `@layouts/*`, `@features/*`, `@lib/*`, `@config/*` from `apps/web/tsconfig.json` (synced with `config/vitest.config.ts`). Search matching and timeline sorting live in `@commission-index/domain` (Web omits `fileName` from `buildCommissionSearchMetadata`).
- **Locales:** Single source of truth in `src/config/locales.ts` (`WEB_LOCALES`: `en`, `zh-tw`, `ja`).
- **Astro 7 settings:** Keep `i18n.routing.redirectToDefaultLocale` explicit; keep `src/content.config.ts` present even when empty; do not enable CSP (analytics uses `https://sight.crystallize.cc`); never place colliding `.astro`/`.tsx` basenames in the same directory.

---

## 2. Home Page Architecture (6 Static Routes + Afterlight Shell)

### 2.1 Routes, Curated Opening Plate & SSR

- **6 static HTML entrypoints:** Character routes (`/`, `/zh-tw/`, `/ja/`) and Timeline routes (`/timeline/`, `/zh-tw/timeline/`, `/ja/timeline/`). Each page renders a **single** active commission panel with globally unique DOM IDs.
- **Legacy `/?view=timeline` redirect:** Earliest inline `<head>` script on Character routes redirects `?view=timeline` via `location.replace()` to the localized `/timeline/` path, stripping only `view` while preserving `?q=`, other params, and `#hash` (with anti-loop protection).
- **Curated Opening Lead Plate (`OpeningLeadPlate.tsx`, `#opening-plate`):**
  - Resolves 1–5 curated rotation slots (`openingPlatePool` from generated fact-source `home_opening_plate`), accepting any active or archived public work with an image, falling back deterministically to the newest visible dated work (`sortCommissionsByDate`).
  - Rendered above `#directory` as the sole `fetchpriority="high"` LCP image (active slot chosen and preloaded pre-paint by `HomePage.astro`'s `head-start` age-confirmed script). Gallery rooms below retain all works with zero deduplication.
- **Server-rendered commission list (`renderCommissionListServer`):** `HomePage.astro` renders `<CommissionListView />` via `renderToString` over `HomeDisplayCatalog` (built via `@lib/pipeline/homeDisplayCatalog`) and strips React 19's auto-emitted `<link rel="preload" as="image">` tags so `head-start` remains the sole image preload owner. Never pass the full catalog through `<astro-island props>`.

### 2.2 Pure-SSR Chrome vs. Intent-Driven React Hydration

- **Zero Frame-0 React on `scrollY === 0`:**
  - Static Astro shell: `Description.astro`, `Update.astro`, `ExhibitionDirectory.astro`, `IndexSheetDialog.astro`, `CornerTriggers.astro`, `Footer.astro`, `AgeGateScript.astro`.
  - Pure vanilla TS critical runtime: `HomeClientScript.astro` → `homePageClient.ts`, `afterlightChromeClient.ts`, `afterlightCoreMotion.ts`, `warning/ageGateMount.ts`, `commission/imageFadeIn.ts`. All vanilla entry scripts import **only** `homeUiStoreCore.ts` (zero React) so `vendor-react` never enters critical `<link rel="modulepreload">`.
  - Opening `#index-dialog` (mobile `Index` / desktop spine `Index`) is 100% pure SSR + vanilla TS — it never hydrates React or fetches catalog/search JSON. FLIP and search choreography (`afterlightFlipMotion.ts`, `afterlightSearchMotion.ts`) stay lazy-loaded off the boot path.
- **Deferred React islands & dynamic hydration:**
  - `SearchSpotlightIsland.tsx` (`client:home` directive in `src/lib/astro/homeClientDirective.ts`, registered in `server/assetsPipelineAstro.ts`): sole `<astro-island>` on the home page; wakes strictly on Find click, `Cmd/Ctrl+K`, `/`, `?q=`, or pre-boot replay (`window.__homePreBootQueue` captured before the first interactive element).
  - `mountCommissionListHydration.ts`: loaded strictly via dynamic `import()` on user intent (view/locale switch, search, archived expand, unresolved archived hash, `popstate`, `?q=`, or early interest click — never automatic idle fetch on cold start).
    - Fetches the exact version-locked immutable `/catalog/home-display-catalog.<v>.json` matching `data-catalog-version` and `data-catalog-schema-version` (never mixing versions; on 404/offline sets `data-commission-list-hydrated="failed"` and leaves SSR HTML + native `<a href>` navigation intact).
    - Snapshots pre-hydration DOM state (`[data-loaded]`, `data-archived-visibility`, `initialAgeConfirmed`, early interest clicks, returning-voter `localStorage`), disposes vanilla `imageFadeIn`, and runs `hydrateRoot` inside `startTransition` with `onRecoverableError` logging and zero `suppressHydrationWarning`.
  - `commissionImageNoticeClient.ts`: pure vanilla DOM toast (`~0.8 KB` br, zero React) lazy-loaded on first `contextmenu` over an unlocked `[data-commission-image]`.

### 2.3 Bundles, CSS Budget, Fonts & Preloads

- **`astro.config.ts`:** Configures `Shippori Mincho` (`400`/`500`) and `Zen Kaku Gothic New` (`400`/`500`) with `subsets: ['latin']`, `build.inlineStylesheets: 'always'`, and Rolldown manual chunks (`vendor-react`, `vendor-search`, `home-critical` grouping ~30 vanilla boot modules into one chunk to avoid HTTP/2 request fragmentation). `@base-ui/react`, `@tabler/icons-react`, and `@floating-ui/*` are completely absent from `apps/web` production bundles.
- **Critical CSS & selective font preloads:** `src/styles/globals.css` is pure Afterlight semantic CSS (zero `@import "tailwindcss"` scan and zero `@commission-index/ui` theme bleed; guarded by `src/styles/globals.test.ts`), imported only by `HomePage.astro` so `/404` stays isolated on `src/components/shared/notFound.css` without home fonts or CSS. `BaseLayout.astro` (`loadHomeFonts={true}` on home routes) selectively preloads only the two primary above-the-fold weights — `Shippori Mincho 500` (`26.5 KB`) and `Zen Kaku Gothic New 400` (`9.1 KB`, **`35.6 KB` total**) — while keeping the remaining two weights lazy, with `font-display: swap` and metric-adjusted fallbacks.
- **Offscreen layout skipping:** Below-the-fold cards (`data-offscreen-cv="true"`) use `content-visibility: auto` paired with `contain-intrinsic-size`, bypassed via `html[data-home-cv-bypass="true"]` prior to programmatic hash jumps.
- **Module preload filter:** `server/modulePreload.ts` (`astro:build:done`) emits `<link rel="modulepreload">` only for eager `/_astro/*.js` entries and their static imports (never lazy `import(...)` or `__vite__mapDeps` chunks).
- **Cache headers (`public/_headers`):** All 6 HTML routes + `/search/home-search-version.json` use `Cache-Control: no-cache`; `/_astro/*` and content-hashed `/search/home-search-entries.<v>.json` + `/catalog/home-display-catalog.<v>.json` use `Cache-Control: public, max-age=31536000, immutable`.

---

## 3. Routing, History, Scroll Restore & 7 Hash Formats

- **No `<ClientRouter />`.** All URL parsing, building, and history writes flow through `@lib/navigation/homeLocation.ts` and `@lib/navigation/homeNavigationTransaction.ts` (monotonic sequence tokens, locale/view `pushState`, debounced `?q=` `replaceState`, immediate clear `replaceState`, BFCache-safe `pagehide`/`pageshow`).
- **In-place locale switching (`i18n/localeSwitchTrigger.ts` + `clientLocaleSwitch.ts`):** Intercepts unmodified primary clicks (`isUnmodifiedPrimaryClick`), lazy-loads `homeLocale.ts`, updates `homeUiStore.setLocale(locale, messages)`, patches `[data-i18n]` / `[data-i18n-control]` / `<head>` metadata / AgeGate `role="region"` `aria-label` in place without unmounting `<img>` nodes.
- **View switching (`nav/homeNavClick.ts` + `viewSwitchScroll.ts`):** Preserves `?q=` and work-level `#hash` (dropping incompatible section/year hashes). Inline/shallow switches preserve `scrollY` (`<= 1px` drift); deep switches from spine or Index sheet land cleanly at listing entry. Pre-hydration or catalog-404 fallbacks pass a one-shot `home:view-switch-scroll-intent` via `sessionStorage` consumed pre-paint in `HomePage.astro`.
- **5-level scroll restore & render-blocking failsafe:** Priority order: (1) resolvable `#hash`, (2) Back/Forward `history.state` anchor snapshot (`anchorPublicId + anchorOffset`), (3) reload snapshot, (4) `?q=` search entry positioning, (5) top. On non-zero reload or deep pre-hydration switch, `HomePage.astro` inserts `<link rel="expect" href="#home-scroll-restore-ready" blocking="render">` guarded by a `220ms` JS hard timeout (`__homeScrollRestoreExpectTimer`) plus a `1.5s` CSS opacity failsafe. User scroll cancels late restore immediately.
- **Lazy archived sections (`CommissionListView.tsx`, `ArchivedDisclosure.tsx`):** On Character routes, collapsed SSR HTML leaves `[data-archived-sections-container]` empty & `hidden`, mounting archived rooms from `HomeDisplayCatalog` on demand and unmounting them on collapse (keeping catalog cached in memory). Expands strictly on explicit user click, archived deep-link hash, directory/Index archived link, or explicit reveal of hidden archived search matches — never implicit search auto-expand. Bridges `ARCHIVED_CHARACTERS_*_REQUEST_EVENT` and dispatches `ARCHIVED_CHARACTERS_STATE_CHANGE_EVENT` strictly in `useLayoutEffect` after commit.
- **7 supported hash anchor formats (`homeHashTarget.ts` + `hashAnchor.ts`):**
  1. `#<sectionId>` (character room)
  2. `#title-<sectionId>` (character heading)
  3. `#<sectionId>-<shortHash>` (current work anchor & RSS permalink)
  4. `#<sectionId>-commission-<uuid>` (legacy UUID anchor with rename fallback across `#opening-plate` + active panel)
  5. `#<sectionId>-YYYYMMDD` (legacy date anchor, deduped sibling `<span>` per character/day)
  6. `#timeline-year-YYYY` (timeline year group)
  7. `#title-timeline-year-YYYY` (timeline year heading)
- **Hash lifecycle:** Tracks `pending | resolved | unknown | failed`. When `?q=` hides an explicit `#hash` target, renders a localized clear-search notice instead of silently dropping the target. `dismissedArchivedHash` resets unconditionally on any new `hashchange`.

---

## 4. Search Index, Interest & Analytics

- **Search index:** Content-hashed immutable `/search/home-search-entries.<v>.json` keyed by `#--------Commissions--------[data-search-index-version]` with 404 recovery via `/search/home-search-version.json`. Fetches lazily on `?q=`, first Find interaction, or `popstate` onto `?q=`. Failed/degraded Fuse loads preserve the unfiltered list with a retry action.
- **Non-destructive filtering:** Toggles visibility without destroying mounted `<img>` nodes; `?q=` updates via debounced `replaceState` (~`300ms`) and clears immediately on reset. `onPopState` preserves uncommitted drafts on pure `#hash` changes.
- **Published links (`linkDisplay.ts`):** Allows valid `http(s)` links from any host (known platforms prioritized first).
- **Unpublished interest:** Keys `localStorage` and analytics event `i_want_to_see_it { commission }` on `commission.publicId` (joined in Admin `GET /api/admin/interest`).
- **Analytics (`@lib/analytics/events.ts`):** Decision-driven, low-cardinality properties only (`view_mode`, `layout` — never dynamic counts, IDs, or names). `age_gate` records `shown`/`confirmed` only.

---

## 5. Performance Refactor Record: Before vs. After (`#553`–`#611`)

Measured against the same real production fact-source snapshot (`148` total works: `147` public = `97` active across `5` characters + `50` archived across `8` characters, `1` hidden excluded). Pre-refactor baselines come from the `#552` architecture plan (`Node zlib`) and `#570` live-production cold-start audit; post-refactor numbers are measured directly from `astro build` at `#609`–`#611`.

### 5.1 Quantitative Comparison (`/`)

| Metric (`/`)                                    |                                 Pre-Refactor (`#552`) |                    Mid-Refactor Audit (`#570`) |                          Post-Refactor (`#609`) |                Delta (`#552` → `#609`) |
| :---------------------------------------------- | ----------------------------------------------------: | ---------------------------------------------: | ----------------------------------------------: | -------------------------------------: |
| Full HTML (raw)                                 |                              `675.1 KB` (`691,328 B`) |                       `439.7 KB` (`450,286 B`) |                    **`359.7 KB`** (`368,370 B`) |                           **`-46.7%`** |
| Full HTML (gzip / br q5 / br q11)               |                             `80.8 KB` / `53.4 KB` / — |            — / `58.5 KB` (wire br) / `45.5 KB` |           **`52.3 KB` / `45.1 KB` / `40.2 KB`** |       **`-35.3%` gz / `-15.5%` br q5** |
| Inline `<style>` (raw / br q4)                  |                           Tailwind v4 `source('../')` |        `70.7 KB` (`666` classes, `43%` unused) |     **`61.2 KB` (`11.4 KB` br q4)**, 0 Tailwind | **`-13.5%` vs `#570`**, zero dead scan |
| 1st `<img>` stream offset (raw)                 |                               After dual-panel chrome |                       `162.7 KB` (`166,619 B`) |     **`93.1 KB`** (`95,365 B`, `20.1 KB` br q4) |         **`-42.8%` earlier vs `#570`** |
| SSR `<img>` count                               |                                    `294` (dual panel) |                      `147` (active + archived) |        **`102`** (`97` active + `5` lead slots) |                           **`-65.3%`** |
| Duplicate DOM IDs                               |                                                 `288` |                                            `0` |                                         **`0`** |                            **`-100%`** |
| Archived entries in `/` SSR HTML                |                                          `50` (eager) |                                   `50` (eager) |                        **`0`** (lazy on demand) |                            **`-100%`** |
| `<astro-island>` count on `/`                   |                                   `5` (`client:idle`) |                            `5` (`client:home`) |         **`1`** (`SearchSpotlightIsland`, lazy) |                             **`-80%`** |
| Frame-0 eager JS (verified)                     |     React + UI + Icons + `<ClientRouter>` + 5 islands |                        Vanilla boot (no React) |     **`2` files: `88.5 KB` raw / `23.0 KB` br** |         **Zero React/UI/Icons/Router** |
| Frame-0 eager JS (unverified / AgeGate)         | React (`~217 KB`) + `vendor-ui` (`~155 KB`) + islands | React + Base UI `AgeGateDialog` (`19–22` reqs) | **Same `2` files (`23.0 KB` br, `0 KB` React)** |   **Zero React for 1st-time visitors** |
| `vendor-ui` / `vendor-icons` / `<ClientRouter>` |                            Shipped & hydrated on idle |                       Shipped (lazy / AgeGate) |                          **Eliminated (`0 B`)** |                            **`-100%`** |
| Initial `<link rel="preload\|modulepreload">`   |                      Unfiltered + 3+ fonts (`~69 KB`) |             Filtered + 3 fonts (`69 KB` on 4G) |  **`4` links (`2` JS + `2` fonts = `35.6 KB`)** |        **`-48.4%` font preload bytes** |

### 5.2 What Drove the Speedup (8 Compounding Improvements)

1. **Zero Frame-0 React & full UI/icon/Tailwind removal (`#569`, `#572`, `#579`, `#580`, `#606`, `#611`):** Replaced 5 `client:idle` React + `@base-ui/react` islands (`AgeGateDialog`, `DesktopSidebarNavIsland`, `MobileNavCapsuleAndMenu`, `MobileViewModeTabsIsland`, `SearchSpotlightIsland`) and React-mounted `ImageCopyrightNotice` with pure-SSR HTML + vanilla TS. Only `SearchSpotlightIsland` remains an `<astro-island>` (`client:home="search"`, pushed after `#opening-plate`), and `vendor-react` (`215.2 KB` raw / `57.2 KB` br) never downloads unless the visitor actively opens Find, switches view, expands archived rooms, or clicks Want This. `#611` finished decoupling `apps/web` by migrating `/404` to pure Afterlight semantic CSS (`dist/404.html`: `24 KB` → `11 KB`), removing `@tailwindcss/vite` and `scopeLazyCss.ts`, and dropping `@commission-index/ui` and `@tabler/icons-react` from `apps/web/package.json`.
2. **6 static routes + single-panel SSR + lazy archived sections (`#555`, `#578`):** Splitting `/timeline/` into dedicated static routes eliminated `288` duplicate DOM IDs and halved initial image/DOM payload (`294 → 147` `<img>`); deferring the `50` archived commissions (`8` characters) out of `/` SSR into on-demand rendering from immutable `/catalog/home-display-catalog.<v>.json` (`17.2 KB` br) cut `/` down to `102` `<img>` nodes and `-46.7%` raw HTML.
3. **Pre-paint LCP hero prioritization & zero load animations (`#572`, `#581`, `#599`, `#603`):** `#opening-plate` renders directly beneath `<h1>` (`42.8%` earlier in the HTML stream than `#570`), `head-start` synchronously injects strictly one `fetchpriority="high"` `<link rel="preload" as="image">` for the active opening-plate slot on verified visits, hero/cards paint at full opacity on Frame 0 (no load or scroll-reveal fades delaying LCP), and pre-paint scroll state prevents refresh corner/hero flashes.
4. **Tight 4-link HTTP/2 preload graph & consolidated boot chunk (`#560`, `#569`, `#597`, `#606`):** `home-critical` bundles ~30 shared vanilla boot modules into a single chunk (`22.5 KB` br) instead of ~9 tiny `modulepreload` requests competing with the LCP image on HTTP/2; `modulePreload.ts` strips lazy dynamic imports and `__vite__mapDeps`; selective font preloading fetches only the two primary above-the-fold Latin weights (`Shippori Mincho 500` + `Zen Kaku Gothic New 400`, `35.6 KB` total vs `69 KB` before) with `font-display: swap` and metric-adjusted fallbacks.
5. **Offscreen layout skipping & bounded render-blocking scroll restore (`#563`, `#571`, `#576`):** Below-the-fold cards apply `content-visibility: auto` + `contain-intrinsic-size` so Frame-0 layout only computes the visible viewport (temporarily bypassed via `data-home-cv-bypass` before programmatic anchor jumps). Reload scroll restoration caps `<link rel="expect" blocking="render">` with a `220 ms` JS hard timeout so slow-network or discarded-tab reloads never stall waiting on the tail of the HTML document.
6. **In-place navigation without `<ClientRouter />` (`#553`, `#555`):** Dropping Astro's `<ClientRouter />` removed client-router overhead and full-HTML fetches on language changes. Locale switching patches `[data-i18n]` copy and `<head>` metadata in place without unmounting decoded `<img>` nodes; view switching preserves mounted images and aligns scroll cleanly.
7. **Default-locked Scheme C AgeGate with zero blocking modal (`#572`, `#590`):** Replacing the blocking Base UI modal with Frame-0 static frosted plates + a fixed bottom dock + inline pre-boot click capture eliminated both the `~370 KB` unverified React/UI download and iOS cold-load two-tap latency while keeping restricted artwork 100% unrequested until confirmed.
8. **GPU-compositor interactions & split motion chunks (`#585`, `#588`, `#594`, `#606`):** Disclosure, drawer, and search transitions run strictly on `transform` and `opacity` (zero `height`/`grid-template-rows` main-thread layout thrash on WebKit), and non-boot choreography (`afterlightFlipMotion` `2.1 KB` br, `afterlightSearchMotion`) loads lazily off the critical path.

### 5.3 Remaining Measurable Headroom

- **`<head>` byte budget (`77.9 KB` raw / `16.3 KB` br q4):** `globals.css` (`58.0 KB` raw / `10.8 KB` br q4) is fully inlined and the 4 `is:inline` `<head>` scripts (`14.3 KB` raw / `4.6 KB` br q4) are unminified. Minifying inline `<head>` scripts or deferring dialog-only CSS is the clearest remaining lever if `<head>` needs to fit under `10 KB` br q4.
- **Returning-visit HTML revalidation (`Cache-Control: no-cache`):** On warm returning visits, `no-cache` still pays one edge revalidation RTT; changing to a short `stale-while-revalidate` window requires accepting bounded staleness when hiding/removing artworks.

### 5.4 Architectural Lessons & Stack Boundaries

- **Match the UI stack to the surface (don't share one stack blindly across opposite apps):** `apps/web` is a read-first illustrated archive where most visits only open, pass AgeGate, scroll artwork, and jump via directory/anchors. Shipping Tailwind v4 scanning, `@base-ui/react`, icon packs, `<ClientRouter />`, and eager `client:idle` React islands on Frame 0 traded ~`370 KB` JS and `70.7 KB` scanned inline CSS for chrome that native `<dialog>`, `<details>`, `<a>`, and `<button>` handle at zero framework cost. Conversely, `apps/admin` + `packages/ui` is a dense CRUD workbench with cached external CSS where Base UI + shadcn + Tailwind v4 remains the right tool.
- **Keep React strictly behind the dynamic-reconciliation boundary:** In `apps/web`, static chrome (AgeGate, spine, directory, `#index-dialog`, theme toggle, image fade, copyright notice) stays pure SSR + vanilla TS (`0 B` React on Frame 0 for both verified and first-time visitors). React stays lazy-loaded strictly for genuinely stateful reconciliation (`SearchSpotlightIsland` and intent-hydrated `CommissionListView` for search filtering, view/locale switching, archived mounting, and `Want This`) instead of rewriting a reactive list engine in imperative DOM code.
- **Prefer modular modern CSS over utility scanners on inline-styled editorial sites:** Editorial typography and state-machine styling (`writing-mode: vertical-rl`, ancestor `data-*` selectors, `::backdrop`, `::view-transition-*`, `inlineStylesheets: 'always'`) conflict with text-scanning utility frameworks and risk polluting `<head>` with unused classes. Maintainability scales via native CSS features already compiled by Vite 8 LightningCSS (custom-property tokens, `@layer`, native nesting, `light-dark()`, `color-mix()`), splitting `globals.css` by domain, and colocating component-only rules in Astro scoped `<style>` or Vite `*.module.css` rather than adding another CSS framework.

---

## 6. Build Integrity & Production `/admin` 404 Verification

- `pnpm -C apps/web run verify:dist` asserts static output integrity (6 routes, unique DOM IDs, zero `Hidden` or raw source leaks, single `fetchpriority="high"` LCP image per page, zero static image preloads, zero eager React/UI `modulepreload`, and matching catalog/search versions).
- CI verifies `/admin` isolation in `.github/actions/deploy-web-snapshot` alongside `/api/admin/health` and `/build-info.json`. Manual check against live Cloudflare (`vite preview` does not replicate edge 404 handling):

```bash
curl -I https://<your-domain>/admin
curl -I https://<your-domain>/admin/aliases
curl -I https://<your-domain>/api/admin/bootstrap
```

All three must return `404` via `assets.not_found_handling = "404-page"`.
