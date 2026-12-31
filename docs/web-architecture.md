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
  - Resolves `openingPlatePublicId` from generated fact-source (`home_opening_plate`), accepting any active or archived public work with an image, falling back deterministically to the newest visible dated work (`sortCommissionsByDate`).
  - Rendered above `#directory` as the sole `fetchpriority="high"` LCP image (preloaded pre-paint by `HomePage.astro`'s `head-start` age-confirmed script). Gallery rooms below retain all works with zero deduplication.
- **Server-rendered commission list (`renderCommissionListServer`):** `HomePage.astro` renders `<CommissionListView />` via `renderToString` over `HomeDisplayCatalog` (built via `@lib/pipeline/homeDisplayCatalog`) and strips React 19's auto-emitted `<link rel="preload" as="image">` tags so `head-start` remains the sole image preload owner. Never pass the full catalog through `<astro-island props>`.

### 2.2 Pure-SSR Chrome vs. Intent-Driven React Hydration

- **Zero Frame-0 React on `scrollY === 0`:**
  - Static Astro shell: `Description.astro`, `Update.astro`, `ExhibitionDirectory.astro`, `IndexSheetDialog.astro`, `CornerTriggers.astro`, `Footer.astro`, `AgeGateScript.astro`.
  - Pure vanilla TS critical runtime: `HomeClientScript.astro` → `homePageClient.ts`, `afterlightChromeClient.ts`, `afterlightMotion.ts`, `warning/ageGateMount.ts`, `commission/imageFadeIn.ts`. All vanilla entry scripts import **only** `homeUiStoreCore.ts` (zero React) so `vendor-react`/`vendor-ui` never enter critical `<link rel="modulepreload">`.
  - Opening `#index-dialog` (mobile `Index` / desktop spine `Index`) is 100% pure SSR + vanilla TS — it never hydrates React or fetches catalog/search JSON.
- **Deferred React islands & dynamic hydration:**
  - `SearchSpotlightIsland.tsx` (`client:home` directive in `src/lib/astro/homeClientDirective.ts`, registered in `server/assetsPipelineAstro.ts`): wakes strictly on Find click, `Cmd/Ctrl+K`, `/`, `?q=`, or pre-boot replay (`window.__homePreBootQueue` captured before the first interactive element).
  - `mountCommissionListHydration.ts`: loaded strictly via dynamic `import()` on user intent (view/locale switch, search, archived expand, unresolved archived hash, `popstate`, `?q=`, or early interest click — never automatic idle fetch on cold start).
    - Fetches the exact version-locked immutable `/catalog/home-display-catalog.<v>.json` matching `data-catalog-version` and `data-catalog-schema-version` (never mixing versions; on 404/offline sets `data-commission-list-hydrated="failed"` and leaves SSR HTML + native `<a href>` navigation intact).
    - Snapshots pre-hydration DOM state (`[data-loaded]`, `data-archived-visibility`, `initialAgeConfirmed`, early interest clicks, returning-voter `localStorage`), disposes vanilla `imageFadeIn`, and runs `hydrateRoot` inside `startTransition` with `onRecoverableError` logging and zero `suppressHydrationWarning`.
  - `ImageCopyrightNotice`: lazy-mounted via `createRoot` on first `contextmenu` over an unlocked `[data-commission-image]`.

### 2.3 Bundles, CSS Budget, Fonts & Preloads

- **`astro.config.ts`:** Configures `Shippori Mincho` (`400`/`500`) and `Zen Kaku Gothic New` (`400`/`500`) with `subsets: ['latin']`, `build.inlineStylesheets: 'always'`, and Rolldown manual chunks (`vendor-react`, `vendor-search`, `home-critical` importing constants only from `listing/listingConstants.ts`).
- **IW10 inline CSS budget:** `src/styles/globals.css` scopes Tailwind v4 to `source('../')` (excluding tests, non-UI logic, and `/404`), guarded by `src/styles/globals.test.ts`. `BaseLayout.astro` selectively preloads only the two primary above-the-fold weights — `Shippori Mincho 500` and `Zen Kaku Gothic New 400` (`subsets: ['latin']`, ~35 KB total) — while keeping the remaining weights lazy, with `font-display: swap` and metric-adjusted fallbacks. `/404` loads `src/components/shared/notFound.css` directly.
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

## 5. Build Integrity & Production `/admin` 404 Verification

- `pnpm -C apps/web run verify:dist` asserts static output integrity (6 routes, unique DOM IDs, zero `Hidden` or raw source leaks, single `fetchpriority="high"` LCP image per page, zero static image preloads, zero eager React/UI `modulepreload`, and matching catalog/search versions).
- CI verifies `/admin` isolation in `.github/actions/deploy-web-snapshot` alongside `/api/admin/health` and `/build-info.json`. Manual check against live Cloudflare (`vite preview` does not replicate edge 404 handling):

```bash
curl -I https://<your-domain>/admin
curl -I https://<your-domain>/admin/aliases
curl -I https://<your-domain>/api/admin/bootstrap
```

All three must return `404` via `assets.not_found_handling = "404-page"`.
