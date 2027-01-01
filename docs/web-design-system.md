# Web Design System — Afterlight (`光の余白`, `apps/web`)

Single source of truth for the public site's visual language, spatial proportions, interactive surfaces, AgeGate Scheme C, motion choreography, and trilingual (`en` / `zh-tw` / `ja`) copy contract.

Related docs:

- Runtime & SSR architecture: [`docs/web-architecture.md`](./web-architecture.md)
- Engineering pitfalls & postmortems: [`docs/web-pitfalls-and-postmortems.md`](./web-pitfalls-and-postmortems.md)
- Product context: [`apps/web/PRODUCT.md`](../apps/web/PRODUCT.md)
- Workspace day-1 guardrails: [`apps/web/AGENTS.md`](../apps/web/AGENTS.md)

---

## 1. Aesthetic Ethos & Non-Negotiable Principles

**Concept:** **光の余白 (Afterlight)** — a contemporary Japanese illustration solo-exhibition micro-site (`crystallize.cc`).

Every preview in the collection shares an exact **2.44:1 panoramic strip ratio (`1280×525`)**. The interface recedes into a sunlit Tokyo gallery wall so the illustrations carry all vivid color and emotional weight.

1. **Zero App Shell ("去班味儿").** No sticky 56px SaaS navbar, no hamburger icon (`☰` / `=`), no magnifying-glass toolbar icon, no `Search... ⌘K` capsule input, and no segmented control pills. Navigation lives in bare exhibition typography: corner text triggers on mobile, a `60px` vertical Japanese book spine on desktop, and a borderless in-flow directory beneath the opening plate.
2. **Zero Technical-Doc Clutter.** No dot leaders, no `<dl>` spec tables, no monospace metadata walls, no decorative `01`/`02` counters, no tracked-out `ALL CAPS` kickers, and no card-in-card chrome.
3. **Strict Zero Middle-Dot Discipline.** Never use `·`, `･`, or `・` anywhere in public UI chrome, metadata rows, titles, or copy. Separate peers with whitespace (`gap`), weight/color contrast, or `/` only for explicit parallel switches (e.g. `EN / 繁 / 日`).
4. **Mobile-First (`390×844`), Desktop-Elevated (`1280px+`).** Optimize opening hierarchy, single-hand scanning, and `>= 44×44px` coarse touch targets for phones first, then expand into the left-spine gallery spread on desktop.
5. **No Decorative Link Underlines.** Text links communicate interactivity via `--water` ink (with `--rose` reserved strictly for active view dot, current-room/filter underline, `Want This` action, and AgeGate). Never apply default `text-decoration: underline` across body/exhibition links.

---

## 2. Color & Surface System

Implemented with `<meta name="color-scheme" content="light dark">`, `:root { color-scheme: light dark; }`, `light-dark()`, `@media (prefers-color-scheme: dark)` fallback, and manual `html[data-theme='light' | 'dark']` override.

| Token          | Light (`昼の展示室`)    | Dark (`閉館後`)           | Role                                                                                                                                             |
| :------------- | :---------------------- | :------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------- |
| `--paper`      | `#F7F8FB`               | `#141720`                 | Primary gallery wall / canvas (cool porcelain / deep indigo-slate)                                                                               |
| `--wall`       | `#EEF0F5`               | `#1C202C`                 | Recessed plate placeholder surface before image decode                                                                                           |
| `--ink`        | `#262C3A`               | `#E9ECF4`                 | Primary text, titles, chapter headings, artist signatures (WCAG AAA)                                                                             |
| `--mist`       | `#646D80`               | `#939CB1`                 | Secondary metadata, dates, counts, archived toggle, colophon (`>= 4.6:1` AA — do not lighten further in light mode)                              |
| `--water`      | `#1E5B94`               | `#8ABCF0`                 | Interactive links (`Design`, `Pixiv`, `Twitter`, `Fantia` with inline SVG chevron `.label-link-arrow`, character anchor links, `Recent updates`) |
| `--rose`       | `#9D3757`               | `#D46689`                 | Brand thread (`SiteMeta.themeColor`): active view dot, current-room/filter underline, `Want This` action, AgeGate wash & hairline                |
| `--rule`       | `rgb(38 44 58 / 0.10)`  | `rgb(233 236 244 / 0.11)` | Whisper-thin structural hairlines (book spine, directory floor, colophon)                                                                        |
| `--plate-edge` | `rgb(38 44 58 / 0.065)` | `rgb(233 236 244 / 0.08)` | Whisper-thin 1px inset plate edge overlay (`.art-surface::after`) keeping white-margin manga and pale/dark edges crisp against `--paper`         |

---

## 3. Typography & Unified Wall Label 1B

- **Strictly 2 Font Families (zero 3rd monospace family):**
  - **Exhibition Serif (`--font-serif`):** `Shippori Mincho` (`400`, `500`, `subsets: ['latin']`, CJK fallback `Hiragino Mincho ProN`, `Yu Mincho`, `Noto Serif CJK TC`, `Georgia`). Used for `<h1>`, vertical seal `委託索引`, chapter `<h2>`, directory character names, wall-label character & artist names, and Find `<input>`.
  - **UI & Body Sans (`--font-sans`):** `Zen Kaku Gothic New` (`400`, `500`, `subsets: ['latin']`, fallback `Hiragino Sans`, `PingFang TC`, `Noto Sans CJK JP`, `sans-serif`). Used for body prose, work titles, dates, counts, external links, and footer.
  - **Tabular Numerals:** Apply `font-variant-numeric: tabular-nums` (`.num`) to all dates, work counts, and year ranges instead of adding a monospace font.
  - **Never use `font-size-adjust`:** Because both web fonts load Latin subsets only, CJK characters fall back to OS fonts with different cap-heights; `font-size-adjust` scales Latin and CJK unevenly across macOS/Windows/Linux.
- **3 Body Scale Steps (`<h1>` and vertical seal exempt):**
  - `--text-sm`: `0.8125rem` (`13px`) — metadata counts, language links, spine/corner chrome, colophon (strict `13px` minimum above the fold).
  - `--text-base`: `0.9375rem` (`15px`) — unified wall labels, directory character links, body prose (`<= 60ch`, `line-height: 1.75`).
  - `--text-lg`: `1.375rem` (`22px`) — mobile chapter `<h2>`, scaling fluidly to `2rem` on desktop via `clamp()`.
- **Unified Wall Label 1B (`figcaption.wall-label`):**
  - Single unified `15px` (`--text-base`) scale throughout with a 3-part flex row (`.label-left`, `.label-date`, `.label-links`) aligned on `align-items: baseline` (`line-height: 1.35`, `gap: 0 0.75rem`) while coarse-pointer anchors preserve non-overlapping `>= 44×44px` touch targets.
  - **Left (`.label-left`, `gap: 0.125rem 0.875rem`, `margin-inline-end: auto`):** optional character link (`Shippori Mincho 400`, `--water`, links to localized Character route `#<sectionId>`) + artist name (`Shippori Mincho 500`, `--ink`) + optional work title (`Zen Kaku Gothic New 400`) + optional `Part N`. Wide `0.875rem` column gap ensures Japanese readers never misread `Lucia  もけ太` as a single full name.
  - **Date (`.label-date.num`) & Links (`.label-links`, `gap: 0 0.625rem`):** `tabular-nums` date permalink (`YYYY` in Character view and `#opening-plate`, `MM/dd` in Timeline view, full `yyyy/MM/dd` during active search; abbreviated dates keep full ISO `<time dateTime>` plus `title`/`aria-label="yyyy/MM/dd"`). Followed by `.label-links` (`Design` when present + platform links `Pixiv`, `Twitter`, `Fantia`, etc., each paired with an `8×12` `1px`-stroke inline SVG chevron `.label-link-arrow` optically aligned to `0.44cap` with a `2px` `translateX` hover nudge under `prefers-reduced-motion: no-preference`, or unpublished `Want This` / `Noted` button in `--rose`). On narrow viewports where a title + links exceed one row, `.label-date` stays anchored flush-right on row 1 while `.label-links` wraps cleanly left-aligned onto row 2.

---

## 4. Spatial Geometry & Responsive Rules

### 4.1 Exact `640px` Retina Plate Lock & `128px` Integer Stagger

| Viewport                                    | Plate Width                            | Height (`1280/525`) | Layout Behavior                                                                                                                                                                                                                                                                                                                                                       |
| :------------------------------------------ | :------------------------------------- | :------------------ | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Mobile (`390×844`)** — Opening Lead Plate | `390px` (full bleed)                   | `160px`             | `390 × 3 = 1170px < 1280px` → crisp 3× Retina                                                                                                                                                                                                                                                                                                                         |
| **Mobile (`390×844`)** — Gallery Plates     | `370px` (`1.25rem` alternating bleed)  | `151.8px`           | `370 × 3 = 1110px < 1280px`; `48px` vertical breathing room                                                                                                                                                                                                                                                                                                           |
| **Desktop (`>= 64rem` / `1280px+`)**        | `--plate: 40rem` (`640px` fixed token) | `262.5px`           | Exact `2.0×` of `1280×525` source (`525` exact device px at 2× DPR; zero fractional resampling or lineart moiré). Inside `768px` inner track (`48rem`), `[data-side="right"] { margin-inline-start: auto; }` creates an exact `128px` (`1/5` plate) integer stagger. Wider monitors (`1440px+`) expand surrounding gallery wall whitespace without stretching plates. |

- Responsive image widths: `COMMISSION_INLINE_IMAGE_WIDTHS = [640, 960, 1280]`.
- `sizes`: `(min-width: 64rem) 640px, (min-width: 48rem) 768px, 100vw` (lead plate) and `(min-width: 64rem) 640px, calc(100vw - 20px)` (gallery plates).

### 4.2 Opening, Directory, Spine & Interactive Surfaces

1. **Opening Colophon (`Description.astro`) + Curated Opening Lead Plate (`OpeningLeadPlate.tsx`):**
   - Left column: `<h1 lang="en">Commission Index</h1>` + single metadata line (`147 works   2020–2026   Recent updates`). Right column: vertical seal `委託索引` (`lang="ja"`, `writing-mode: vertical-rl`, `margin-block-end: -0.28em`).
   - Directly beneath: `#opening-plate` selected via Admin (`openingPlatePublicId`, active or archived public work with an image) with deterministic fallback to the newest visible dated work (`sortCommissionsByDate`). Carries the sole `fetchpriority="high"` LCP image, zero `Featured` badge, and zero gallery deduplication (every room below retains 100% of its works and canonical `#hash` anchors). Hidden during active search.
2. **Inline Borderless Directory (`ExhibitionDirectory.astro`):**
   - Mobile (`< 64rem`) displays horizontal mode links (`By character` / `By date`) with a fixed-slot `5px` `--rose` `.mode-dot` to the **left** of the label (zero horizontal label drift). Desktop (`>= 64rem`) hides `.dir-modes` and `.dir-foot .lang-links` to avoid duplicating the spine and top-right cluster.
   - `#dir-names-character` renders active characters followed inline on the **same row** by `Archived N ∨` (`.dir-name-link.dir-archived-toggle`, `--mist`, centered origami-fold `.disclosure-cue`), matching `By date` single-row height so view switching never shifts the gallery vertically. Clicking expands `#dir-archived-list` inline directly below via GPU FLIP.
3. **Desktop `60px` Left Book Spine (`>= 64rem`):**
   - Fixed `3.75rem` rail (`border-right: 1px solid var(--rule)`, `z-index: 45`). Every interactive child uses physical `width: 100%` (never `inline-size: 100%` under `vertical-rl`).
   - Top: vertical `crystallize.cc` (`#top`). Center: vertical `<a aria-current="page">` links (`Characters` / `Chronology` · `角色` / `年表` · `キャラクター` / `年表`) with `--rose` active dot (`margin-inline-end` in `vertical-rl`). Bottom: localized `Index` / `目錄` / `目次` trigger (`#spine-index`, default `text-orientation: mixed`, toggling in place to `Close` / `關閉` / `閉じる` while `#index-dialog` is open).
   - Upper-right desktop cluster (`Find   EN / 繁 / 日   ◐`) is `position: absolute` so it scrolls away cleanly rather than floating over artwork.
4. **Pure-SSR Index Sheet (`IndexSheetDialog.astro`, `#index-dialog`):**
   - Orthogonal to Find: 100% pure Astro SSR `<dialog closedby="any">`, zero search `<input>`, zero React hydration on open.
   - Mobile (`< 64rem`): modal (`showModal()`) adaptive-height frosted glass top sheet (`max-block-size: 78dvh`, `backdrop-filter: var(--glass-blur)`), using the same aligned 2-column character / 3-column timeline grid (3-column / 4-column on tablets `42rem–63.99rem`) as `#directory` with flush-right `tabular-nums` counts and a full-width `.index-archived-toggle`. Desktop (`>= 64rem`): non-modal (`dialog.show()`) full-height `100dvh` solid `--paper` left book-TOC (`width <= 24rem`, `z-index: 42`) sliding out from beneath the live `60px` spine (`z-index: 45`) while `.index-sheet-scrim` (`z-index: 40`, `inset: 0 0 0 3.75rem`) blurs only the gallery canvas; hides redundant `.index-sheet-modes` and `#close-index-btn` (keeping `Find` at top-right and `Close` in place on the spine), marks `<main>` / `#corner-right` / `#colophon` `inert`, and keeps vertical single-column chapters with flush-right `tabular-nums` counts and top-ruled `13px` sans `.index-archived-toggle`.
   - Always resets `Archived` to collapsed on open (decoupled from `#directory`); marks `data-contains-current="true"` (`--rose` underline) when reading an archived room while collapsed.
5. **Find Workbench (`SearchSpotlightIsland.tsx`, `#find-dialog`):**
   - Full-paper frosted `<dialog closedby="any">` (`96% --paper` + `blur(18px)`) with `<search>` landmark and auto-focused underline `Shippori Mincho` input.
   - Browse hierarchy ordered by filter value (zero `Popular` duplication): **Artists** (with counts) → **Tags** (with counts) → collapsed **Characters** (`<details>`) → collapsed **Search tips** (`Lucia 七市`, `Lucia | 七市`, `Lucia !七市`).
   - Active filter shows tabular `--rose` match count beside top-right `Find` (`Find 13`) and inside `#index-dialog`.
6. **Archived Foldout Folio (`ArchivedDisclosure.tsx`, `#archived-sec`):**
   - Centered editorial `<details>` at the bottom of active rooms with zero outer horizontal padding (preserving exact `370px` mobile stagger widths): centered hairline → serif title (`Earlier works` / `往日作品` / `これまでの作品`) → whitespace-separated counts (`8 characters   50 works`) → borderless toggle (`Show works ∨` / `Hide works ∧`) + bottom `.archived-tail` collapse button that unmounts archived rooms and returns focus to `<summary>`.
7. **Copyright Bookmark Slip (`ImageCopyrightNotice`, `栞`):**
   - Appears strictly on right-click (`contextmenu`) over unlocked artwork plates (no redundant click-image lightbox). Apple frosted-glass slip (`10px` radius, `Shippori Mincho` `13px`, vertical `--rose` silk thread on `::before`, `-webkit-backdrop-filter` before `backdrop-filter`, `forced-colors` and `prefers-reduced-transparency` safe).
8. **Recent Updates Popover (`Update.astro`, `#updates-pop`):**
   - Native `[popover="auto"]` (`role="region"`, `aria-labelledby="updates-heading"`), frosted gallery paper surface (`94% --paper` + `blur(18px)` with `prefers-reduced-transparency` solid fallback), `1px solid var(--rule)`, `0px` sharp corners, subtle ambient elevation (`--pop-shadow`), hairline heading divider, and `Shippori Mincho` `15px` character names paired with `13px` tabular dates; anchored via CSS Anchor Positioning (`position-area: block-end span-inline-end`) with `@supports not` bottom-docked fallback.

---

## 5. AgeGate Scheme C (18+)

- **Default-Locked SSR:** Zero raw `<img src>`/`srcset`, zero static `<link rel="preload" as="image">`, Reader-Mode-safe `data-img-k`/`data-img-s` (no `/` or `.webp`), neutral localized `alt`, adult links omitting `href` (`data-locked-href` + `aria-disabled="true"` + `tabIndex={-1}`), copyright slip disabled until confirmed.
- **Ambient Frost Veils:** Build-time 2×2 Sharp quadrant palette (`--lq-a`..`--lq-d`) rendered as serene CSS radial gradients over `--wall` with **zero repeated `18+` text** on the 147 plates. Cross-fades smoothly over `220ms` to decoded images (`isImageActuallyLoaded` guard).
- **Bottom Confirmation Bar (`AgeGateScript.astro`):**
  - Full-width `position: fixed` bar (`padding-bottom: max(0.875rem, env(safe-area-inset-bottom))`; on desktop `>= 64rem`, `inset-inline-start: 3.75rem` so the bar centers optically on the gallery canvas beside the spine).
  - Ultra-concise single-line copy across all 3 locales (`Artwork for ages 18+` / `插畫僅限年滿 18 歲者瀏覽` / `閲覧は18歳以上の方のみ` + confirm button `I’m 18 or older` / `我已滿 18 歲` / `18歳以上です`).
  - **Plate-click nudge (Scheme C):** Borderless rose atmospheric wash + `1px -> 3px` hairline bloom on the confirm action, keeping the bar completely stationary (zero bounce, zero programmatic `.focus()`), restarted via zero-layout `void getComputedStyle(el, pseudo).animationName`.
  - Inline pre-boot click capture directly beneath the bar guarantees first-tap confirmation on cold iOS loads. Never expose a public "re-lock" button.

---

## 6. Signature Motion Contracts

All motion respects `@media (prefers-reduced-motion: reduce)` case-by-case (never global `0.01ms` resets) and animates strictly compositor-safe properties (`transform`, `opacity`):

| Motion                                        | Implementation                                                                           | Contract                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| :-------------------------------------------- | :--------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Artwork Decode & Veil Cross-Fade**          | `imageFadeIn.ts`, `CommissionImage.tsx`                                                  | `340ms var(--ease-enter)` (`opacity: 0 → 1`, `scale(1.015 → 1)` inside overflow clip; scale disabled under reduced motion) paired with `220ms` ambient veil fade-out after `load` + `img.decode()`.                                                                                                                                                                                                                                                                                                                                                                                   |
| **Index Sheet Archived Curtain + Sheet FLIP** | `createIndexArchivedFlipController` (`afterlightMotion.ts`)                              | Counter-translated `.index-sheet-archived-clip` + `[data-index-archived-content]` (`280ms` enter / `200ms` exit, `transform + opacity` only, zero `height`/`grid-template-rows`). Desktop keeps `100dvh` height fixed; mobile translates `#index-dialog` and counter-translates top carriers so the frosted bottom edge glides in 1:1 lockstep with `.index-sheet-foot`. Samples live compositor transforms & opacity on mid-flight reversal, compensates `scrollShift`, sets `pointer-events: none` while animating, evacuates focus before hide, and marks collapsing list `inert`. |
| **Inline Directory Archived FLIP**            | `createArchivedDirectoryFlipController` (`afterlightMotion.ts`)                          | `300ms` enter / `190ms` exit GPU FLIP gliding `.dir-foot`, `#commission-search`, listing shell, and footer with mid-flight reversal.                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| **Search Enter / Clear Transitions**          | `createOpeningPlateFlipController` (`afterlightMotion.ts`) + `SearchSpotlightIsland.tsx` | `#opening-plate` GPU FLIP (`300ms` / `200ms`) with offscreen scroll compensation; `.filter-band` pre-removal height snapshot for zero-jump exit + `inert` and focus return to Find trigger; commission panel opacity dissolve (`240ms`).                                                                                                                                                                                                                                                                                                                                              |
| **View Switch & Theme Glyph**                 | `afterlightMotion.ts`                                                                    | Scoped `document.startViewTransition` (`html[data-vt-kind]`) for `afterlight-dir-strip` and light/dark switches; `360ms` `180deg` tactile flip on `#theme-corner-btn .theme-glyph`; lightweight panel dissolve (`260ms`) to avoid full-document GPU snapshots of 147 cards on mobile WebKit.                                                                                                                                                                                                                                                                                          |
| **Origami Disclosure Cue**                    | `.disclosure-cue` (`globals.css`)                                                        | Centered two-segment polyline (`∨ → — → ∧`) with `0px` vertical drift shared by inline directory, Index sheet, and Archived foldout folio.                                                                                                                                                                                                                                                                                                                                                                                                                                            |

---

## 7. Trilingual (`en` / `zh-tw` / `ja`) Copy & Glossary Contract

Owned by [`homeLocale.ts`](../apps/web/src/features/home/i18n/homeLocale.ts), [`homeSearchControls.ts`](../apps/web/src/features/home/i18n/homeSearchControls.ts), [`listingContracts.ts`](../apps/web/src/features/home/listing/listingContracts.ts), [`siteMeta.ts`](../apps/web/src/config/siteMeta.ts), and [`rss.ts`](../apps/web/src/lib/rss.ts).

| Concept                  | English (`en`)               | 繁體中文 (`zh-tw`, Taiwan usage) | 日本語 (`ja`, collector voice)  |
| :----------------------- | :--------------------------- | :------------------------------- | :------------------------------ |
| Brand H1 (`lang="en"`)   | `Commission Index`           | `Commission Index`               | `Commission Index`              |
| Document `<title>`       | `Commission Index`           | `委託索引`                       | `Commission Index`              |
| Artist / Anonymous       | `Artist(s)` / `Anon`         | `繪師` / `匿名`                  | `作者` / `匿名`                 |
| Work count / Total       | `{n} work(s)`                | `{n} 件作品` / `共 {n} 件作品`   | `{n}点` / `全{n}点`             |
| Multi-part label         | `Part {n}`                   | `第 {n} 張`                      | `その{n}`                       |
| Design reference link    | `Design`                     | `Design`                         | `Design`                        |
| Unpublished interest     | `Want This` / `Noted`        | `想看這張` / `已記下`            | `見たい` / `記録済み`           |
| Archived / Foldout title | `Archived` / `Earlier works` | `已封存` / `往日作品`            | `アーカイブ` / `これまでの作品` |
| Spine views              | `Characters` / `Chronology`  | `角色` / `年表`                  | `キャラクター` / `年表`         |
| Inline mode links        | `By character` / `By date`   | `依角色` / `依日期`              | `キャラクター別` / `日付順`     |
| Index / Find / About     | `Index` / `Find` / `About`   | `目錄` / `搜尋` / `關於本站`     | `目次` / `探す` / `このサイト`  |
| AgeGate bar              | `Artwork for ages 18+`       | `插畫僅限年滿 18 歲者瀏覽`       | `閲覧は18歳以上の方のみ`        |

### Localization Invariants

- **Universal `Design` link:** Keep `Design` in English across all 3 locales so it matches sibling platform links (`Pixiv`, `Twitter`, `Fantia`, `Skeb`) and accurately covers outfit/costume designs as well as character sheets.
- **Taiwan Traditional Chinese:** Use `繪師`, `追蹤`, `已封存`, `共 N 件作品`, `標籤`, `電子郵件`; avoid mainland phrasing (`画师`, `关注`, `归档`, `关键词`, `停更角色`).
- **Concise anonymous attribution (`Anon` / `匿名` / `匿名`):** Keep the anonymous creator placeholder short across all 3 locales so `.wall-label` links stay on a single line on narrow viewports and `© {year} {creator} & Crystallize` reads naturally (never expand to verbose status phrases like `Artist undisclosed`, `繪師未公開`, or `作者名非公開`).
- **Natural Japanese collector voice:** Avoid translationese (`私はイラストレーターではなく…`, `コミッション一覧`, `人物目録`, `パート 2`); count artworks with `点` (`全147点`, `3点`) and use `作者` / `匿名`.
- **Zero CJK inter-sentence spaces:** Footer legal/policy text is rendered from a single `footer.notice` string (`data-i18n="footer.notice"`) joined with `' '` in English and `''` in `zh-tw`/`ja`.
- **Locale-aware `alt` & RSS:** `buildCommissionImageAlt` joins segments with `、` in `zh-tw`/`ja` and `, ` in `en`. RSS uses `<dc:creator>Anon</dc:creator>` and `<description><![CDATA[Artist: Anon...]]></description>` when the artist is anonymous.
- **Verified search examples:** Always keep syntax examples live-verified against real catalog data (`Lucia 七市`, `Lucia | 七市`, `Lucia !七市` — never `!Anon`, which matches 0 entries because undisclosed creators are blank in the search index).
- **Language switcher semantics:** Every locale `<a>` carries exact `lang` (`en` / `zh-Hant-TW` / `ja`) and full native `aria-label` (`English` / `繁體中文` / `日本語`) when compact labels (`EN` / `繁` / `日`) are rendered.
