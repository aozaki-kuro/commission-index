# Web Afterlight Redesign (`apps/web`)

> **Status:** Implemented in `apps/web` (**光の余白 / Afterlight**); temporary `design-demos/` prototypes removed.
> **Supersedes:** All prior IBM Technical Report / Catalogue Raisonné redesign drafts (`docs/web-catalogue-redesign.md` and uncommitted catalogue prototypes are deprecated and discarded).
> **Scope:** Public site (`apps/web`, `crystallize.cc`) only. `apps/admin` and `apps/admin-worker` remain completely untouched.
> **Related Technical Contracts:** [`apps/web/AGENTS.md`](../apps/web/AGENTS.md), [`apps/web/PRODUCT.md`](../apps/web/PRODUCT.md), [`docs/web-architecture.md`](./web-architecture.md), [`docs/web-agegate-redesign-postmortem.md`](./web-agegate-redesign-postmortem.md)

---

## 1. Aesthetic Direction & Core Principles

**Concept:** **光の余白 (Afterlight)** — a contemporary Japanese illustration solo-exhibition micro-site (日系插画个展特设站).

`crystallize.cc` is a personal collection of 147 commissioned 18+ anime illustrations where every single preview shares an exact **2.44:1 panoramic strip proportion (`1280×525` / `2048×840`)**. Rather than forcing a personal art archive into a technical documentation sheet or a Silicon Valley SaaS app shell, the entire site behaves like a sunlit Tokyo gallery room where **the illustrations carry all the vivid color and emotional gravity**, while typography and generous negative space frame them quietly.

### Non-Negotiable Design Principles

1. **Zero App Shell ("去班味儿").** No sticky 56px SaaS navbar, no hamburger icon (`☰` / `=`), no magnifying-glass toolbar icon, no `Search... ⌘K` capsule input, and no segmented control pills. Navigation lives organically inside the exhibition typography: bare corner text triggers on mobile, a fixed `60px` vertical Japanese book-spine rail along the left edge on desktop, and a borderless in-flow directory right beneath the opening plate.
2. **Zero Technical-Doc Clutter.** No dot-leaders (`leader-dots`), no `<dl>` spec tables, no monospace metadata walls, no decorative `01`/`02` numbering, no uppercase tracked eyebrow kickers, and no nested card-in-card boxes.
3. **Strict Zero Middle-Dot Discipline.** Never use `·` or `･` anywhere in UI chrome, metadata rows, titles, or copy. Separate semantic peers using pure whitespace (`gap`), typographic weight/color contrast, or `/` only for explicit parallel switches.
4. **Mobile-First (`390×844`), Desktop-Elevated (`1280px+`).** Optimize opening hierarchy, thumb reach, single-hand scanning, and `44×44px` coarse touch targets for phones first, then expand naturally into the left-spine gallery spread on desktop.
5. **Preserve Every Production Runtime Invariant.** Static 6-route Astro 7 SSR, default-locked AgeGate (zero raw NSFW `<img src>` before confirmation, build-time 2×2 Sharp ambient veils, 0-CLS bottom confirm bar), zero frame-0 React hydration on `scrollY === 0`, IW10 inline CSS budget, 7 legacy/current hash anchor formats, and zero `/admin` / `Hidden` leakage.

---

## 2. Visual System

### 2.1 Color Palette (Light `昼の展示室` & Dark `閉館後`)

Implemented via `<meta name="color-scheme" content="light dark">`, `:root { color-scheme: light dark; }`, and `light-dark()` (with `@media (prefers-color-scheme: dark)` fallback and optional manual theme override).

| Token     | Light (`昼の展示室`)   | Dark (`閉館後`)           | Role                                                                                                                                    |
| :-------- | :--------------------- | :------------------------ | :-------------------------------------------------------------------------------------------------------------------------------------- |
| `--paper` | `#F7F8FB`              | `#141720`                 | Primary gallery wall / page background (luminous cool porcelain / deep indigo-slate night)                                              |
| `--wall`  | `#EEF0F5`              | `#1C202C`                 | Recessed plate placeholder surface before image load                                                                                    |
| `--ink`   | `#262C3A`              | `#E9ECF4`                 | Primary text, exhibition titles, artist signatures (WCAG AAA contrast)                                                                  |
| `--mist`  | `#646D80`              | `#939CB1`                 | Secondary metadata, dates, counts, colophon copy (`>= 4.8:1` WCAG AA)                                                                   |
| `--water` | `#456485`              | `#9AB8DA`                 | Interactive exhibition links (`Pixiv >`, `Twitter >`, `Fantia >`, `Design >`, recent updates)                                           |
| `--rose`  | `#9D3757`              | `#D46689`                 | Brand thread (`SiteMeta.themeColor`): active view dot, active language underline, `Want this` action, AgeGate confirm rule & nudge ring |
| `--rule`  | `rgb(38 44 58 / 0.10)` | `rgb(233 236 244 / 0.11)` | Whisper-thin structural dividers (left spine, directory floor, colophon)                                                                |

### 2.2 Typography (Strictly 2 Families, 3 Body Scale Steps)

- **Display & Exhibition Serif:** `Shippori Mincho` (weights `400`, `500`; CJK fallback `Hiragino Mincho ProN`, `Yu Mincho`, `Noto Serif CJK TC`, `Georgia`). Used for page title, vertical exhibition seal, chapter names, character directory links, artist signatures, and full-paper Find input.
- **UI & Body Sans:** `Zen Kaku Gothic New` (weights `400`, `500`; fallback `Hiragino Sans`, `PingFang TC`, `Noto Sans CJK JP`, `sans-serif`). Used for body prose, dates, counts, external links, and footer. **Never add a 3rd monospace font** — use `font-variant-numeric: tabular-nums` on all dates, counts, and year ranges.
- **Body Scale (3 steps only; `<h1>` and vertical exhibition seal exempt):**
  - `--text-sm`: `0.8125rem` (`13px`) — metadata counts, language switcher, spine/corner chrome, colophon (strict `13px` minimum above the fold).
  - `--text-base`: `0.9375rem` (`15px`) — unified wall labels (serif character/artist names + baseline-aligned sans work title, date, and links), directory names, body prose (`<= 60ch`, `line-height: 1.75`).
  - `--text-lg`: `1.375rem` (`22px`) — chapter headings (`<h2>`) on mobile (scales fluidly to `2rem` on desktop via `clamp()`).
- Use sentence case everywhere; zero tracked-out `ALL CAPS` micro-labels; apply `text-wrap: balance` to headings and `text-wrap: pretty` to body paragraphs.

---

## 3. Spatial Architecture

### 3.1 Mobile-First Layout (`390×844`)

1. **Corner Bare Typography (No Header Bar):**
   - Top-left (`position: fixed`, pure bare text with transparent background and `0px` radius at scroll-top; subtle translucent paper wash once scrolled): localized `Index` / `目錄` / `目録`. Hidden via `IntersectionObserver` on `#directory` while the inline borderless directory is already on screen (giving Screen 1 clean negative space), then revealed on upward scroll deep in the gallery to open the pure-SSR adaptive-height **Index sheet** (`#index-dialog`, zero React hydration, zero search input, zero virtual keyboard).
   - Top-right (`position: fixed`): localized `Find` / `搜尋` / `探す` (opens the full-paper **Find workbench** `#find-dialog` with search input focused; when a query is active, shows the tabular `--rose` match count beside it, e.g. `Find 31`) + minimal `◐` theme toggle.
   - Zero full-width sticky bar, zero icons replacing words, zero border/pill boxes.
2. **Exhibition Opening (Screen 1):**
   - Asymmetric two-column opening (`1fr auto`): Left = `<h1>` (`Commission Index` / `コミッション一覧`, and in `zh-tw` `Commission Index` on left paired with the vertical seal so `委託索引` never duplicates) + clean single metadata row (`147 commissions   2020–2026   Recent updates`, separated by whitespace, zero `·`); Right = vertical Japanese exhibition seal (`委託索引`, `lang="ja"`, `writing-mode: vertical-rl`, `Shippori Mincho 500`, `margin-block-end: -0.28em` compensating trailing letter-spacing).
   - Directly below (well within Screen 1): the **Opening Lead Plate** (`#opening-plate`), curated via Admin (`openingPlatePublicId`, supporting both active and archived public works with an image, shared identically across Character and Timeline views) with a deterministic automatic fallback to the newest visible dated work with an image. Rendered full-bleed edge-to-edge on mobile (`390px` @ 3x = `1170px < 1280px` → crisp 3x Retina and strong gallery presence), carrying the sole `fetchpriority="high"` LCP image and its quiet wall label (interactive character link + artist + date linking to the canonical `#<sectionId>-<shortHash>` card in the gallery below + external links, with zero `Featured`/`Selected` badge and zero duplicate DOM IDs). Hidden during active search.
   - **Full Gallery Retention (Zero Deduplication):** Every character room and timeline year inside `#--------Commissions--------` renders all of its public works completely (accurate counts, intact multi-Part sequences, zero empty single-work rooms, canonical `#hash` anchors uniquely on gallery cards, and alternating `startSide` rhythm starting `'left'` on Room 1).
3. **Borderless Exhibition Directory (Between Plate 1 and Chapter Flow):**
   - Mode switch links (`<a href="..." aria-current="page">`): `By character` / `By date` (active item marked with a `5px` `--rose` geometric dot via `::before`, zero capsules or tabs).
   - Open borderless character index: 5 active characters (`Lucia 24`, `Kanaut Nishe 27`, `Studio K 41`, `Ak*shi Myu 3`, `MUS1CA 2`) + `Archived 8` inline disclosure button with a centered origami-fold `.disclosure-cue` (`∨ → — → ∧`), expanding the 8 archived characters directly in place (2-column grid on mobile, left-aligned wrapping row on desktop, pure GPU FLIP with zero height animation) so visitors can jump directly to any archived character without scrolling to the bottom first. In Timeline view, displays years (`2026` through `2020`) with counts.
   - Utility line: `<a aria-current="page">` locale links `EN  繁體中文  日本語` (active item underlined in `--rose`) on left; quiet `RSS` and `About` links on right.
4. **Gallery Plates & Alternating Bleed Rhythm:**
   - Each chapter `<section>` opens with `<h2>` (`Shippori Mincho 500`) left and `24  2023–2026` right (separated cleanly by spacing).
   - Subsequent plates (`aspect-ratio: 1280 / 525`, `0px` corners, zero borders/shadows) alternate gentle horizontal gallery bleed (`padding-inline: 0 1.25rem` vs `1.25rem 0`, `370px` @ 3x = `1110px < 1280px`) with generous `3rem` (`48px`) vertical breathing room so each illustration feels hung on a gallery wall.
   - **Wall Label (展签):** Single calm unified `15px` (`--text-base`) baseline-aligned line beneath every plate (no `font-size-adjust`, preserving `44×44px` coarse touch targets on interactive links): Left (`gap: 0.125rem 0.875rem`) = optional interactive character anchor link (`Shippori Mincho 400`, `--water`, links to `#char-*`) + Artist signature (`Shippori Mincho 500`, `--ink`) + optional work title (`Fallen Goddess`, `Zen Kaku Gothic New 400`) + optional `Part N`; Right (`align-items: baseline`, `gap: 0.25rem 0.875rem`) = Date permalink (`Zen Kaku Gothic New 400`, `tabular-nums`) + all external links directly on the label (`Design >` when present + all platform links `Pixiv >` / `Fantia >` / `Twitter >`, separated by whitespace, zero `·`) or unpublished `Want this` / `Recorded` button (underlined in `--rose`). Clicking an unlocked plate stays serene (no redundant lightbox modal); right-clicking an unlocked plate reveals an Apple frosted-glass bookmark slip (`栞`) copyright reminder, while clicking a locked plate nudges the bottom AgeGate confirmation bar.
5. **Archived 8 Characters (50 Works):**
   - Native `<details>` at the end of active chapters (`Archived (8)` left, `50` + centered origami-fold `.disclosure-cue` right), collapsed by default on SSR and lazy-hydrated on expand/deep-link/search reveal or when selecting an archived character from the `Archived 8` inline directory disclosure.

### 3.2 Desktop Elevation (`>= 64rem` / `1280px+`)

- **Fixed Left Book-Spine (`60px` wide, `border-right: 1px solid var(--rule)`):**
  - Every spine item spans the full `60px` physical width (`width: 100%`, never `inline-size: 100%` which maps to height under `writing-mode: vertical-rl`) for effortless pointer hit targeting.
  - Top: quiet vertical domain link `crystallize.cc` (`writing-mode: vertical-rl`, `13px` `--text-sm` floor, `--mist`).
  - Center: vertical navigation links `<a href="..." aria-current="page">` (`Characters` / `Chronology`, localized `人物目錄` / `年表`, `人物目録` / `年表`) centered with a `5px` `--rose` active dot via `inline-flex` (`gap: 0.45rem`, no vertical-rl baseline drift).
  - Bottom: vertical upright total work count `147` (`text-orientation: upright`, opens the left-anchored pure-SSR **Index sheet** beside the `60px` book spine from any scroll depth, including order switching, chapter jumps, language links, and a desktop `Find` handoff button).
- **Top-Right Bare Text Cluster (`position: absolute`):** `Find   EN / 繁 / 日   ◐` anchored cleanly in the upper-right margin above the opening colophon (`padding-top: 4.5rem` clearance so it never collides with `委託索引` and scrolls away naturally instead of hovering over artwork).
- **Zero Desktop First-Screen Duplication:** `.dir-modes` and `.dir-foot .lang-links` hide at `>= 64rem` because the book spine (`Characters / Chronology`) and top-right margin (`EN / 繁 / 日`) already own those controls.
- **Exact `640px` Retina Plate Lock & `128px` Integer Stagger:**
  - `--plate: 40rem` (`640px` CSS = exact `2.0x` of `1280×525` source pixels → zero fractional subpixel resampling or anime lineart moiré; `262.5px` height = exact integer `525` device pixels at `2x` DPR).
  - `.gallery-canvas` uses `--gutter: clamp(2.5rem, 1rem + 3vw, 4.5rem); max-inline-size: calc(48rem + 2 * var(--gutter)); padding-inline: var(--gutter);` (`768px` inner track).
  - Plates use `inline-size: min(100%, var(--plate))` with `[data-side="right"] { margin-inline-start: auto; }` → exact `128px` (`1/5` plate) integer gallery stagger. Larger screens (`1440px+`) expand surrounding gallery wall whitespace while keeping artwork locked at crisp `640px`.
  - Production responsive image hints: `COMMISSION_INLINE_IMAGE_WIDTHS = [640, 960, 1280]` with `sizes="(min-width: 64rem) 640px, (min-width: 48rem) 768px, 100vw"` (lead plate) / `sizes="(min-width: 64rem) 640px, calc(100vw - 20px)"` (gallery plates).

---

## 4. Interactive Surfaces & Modern Web Guidance Compliance

| Surface / Capability               | Modern Web Platform Primitive                                                                       | Behavior & Fallback                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| :--------------------------------- | :-------------------------------------------------------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Index Sheet (`目次笺`)**         | Native modal `<dialog closedby="any">` (`#index-dialog`, 100% pure Astro SSR, zero React)           | Adaptive-height top sheet on mobile (`max-block-size: 78dvh`, `1px solid var(--rule)` bottom edge) and left-anchored sheet beside the `60px` spine on desktop (`width <= 24rem`, with a `Find` handoff control beside `Close`). Strictly spatial navigation: `By character / By date`, optional active-query strip (`query  N works  Clear`), 100% anchor chapter jumps with `aria-current="location"` on the current room and inline `Archived N` expansion, plus `EN / 繁體中文 / 日本語` and `RSS / About`. Opening `Index` never wakes `SearchSpotlightIsland` or fetches the search index.                                                              |
| **Find Workbench**                 | Native modal `<dialog closedby="any">` + `<search>` landmark + `@starting-style` / `allow-discrete` | Full-paper frosted sheet (`96%` `--paper` + `blur(18px)`) dedicated strictly to filtering (`#find-dialog`, always focuses underline `Shippori Mincho` search `<input>`). Suppresses native WebKit blue `✕` cancel icon in favor of quiet text `Clear` beside live match count; active filters surface a `--rose` tabular count beside `Find` (`Find 31`). Browse sections ordered by filter value with zero `Popular` duplication: **Artists** (with tabular counts), **Tags** (non-character secondary tags with counts), collapsed **Characters** (`<details>` for compound queries), and collapsed **Search syntax** (`SPACE` AND, `\|` OR, `!` exclude). |
| **Copyright Bookmark Slip (`栞`)** | Right-click (`contextmenu`) Apple frosted glass surface (`ImageCopyrightNotice`)                    | Shown on right-clicking an unlocked artwork plate (disabled while locked). Translucent frosted glass (`10px` radius, `Shippori Mincho` `13px`, `tabular-nums`, vertical `--rose` silk thread on `::before`, `-webkit-backdrop-filter` before `backdrop-filter`, smooth `opacity`/`scale` transition guarded by `prefers-reduced-motion`, `@media (forced-colors: active)` and `prefers-reduced-transparency` safe). All platform/design links live directly on the wall label (`展签`) rather than a redundant click-image modal.                                                                                                                            |
| **Archived Characters**            | Native `<details>` + `<summary>` & inline directory disclosure                                      | Folded by default on Character routes (preserving SSR HTML size and lazy catalog hydration); shared centered origami-fold polyline `.disclosure-cue` (`∨ → — → ∧`, `0px` vertical drift) in both the directory's `Archived 8` inline disclosure and bottom `<details>` summary; auto-expands on deep-link hash targeting an archived work, directory archived character selection, or user reveal of hidden archived search matches.                                                                                                                                                                                                                         |
| **Recent Updates**                 | Native `[popover="auto"]` + `popovertarget` + CSS Anchor Positioning                                | Pure paper surface (`--paper`) with a `1px solid var(--rule)` hairline, `0px` radius, and zero drop shadow. Tethered natively via `@supports (position-area: block-end) { position-area: block-end span-inline-end; position-try-fallbacks: flip-block, flip-inline, flip-block flip-inline; }` with `@supports not` bottom-docked fallback and top-layer `@starting-style` transition.                                                                                                                                                                                                                                                                      |
| **Scroll-State Corner Auto-Hide**  | Passive scroll listener + CSS transform/opacity                                                     | On mobile (`< 64rem`), floating top corner triggers (`Index` / `Find`) sit as pure bare text at scroll-top, gain a subtle paper wash (`0px` radius) once scrolled, recede cleanly on downward scroll, and reappear immediately on upward scroll (staying visible on `:focus-within`).                                                                                                                                                                                                                                                                                                                                                                        |
| **Performance & Media**            | `fetchpriority="high"`, `loading="lazy"`, `content-visibility: auto`, `@container`                  | Only the opening LCP plate carries `fetchpriority="high"` (never combined with `loading="lazy"`). Second visible plate uses `loading="eager"`; below-the-fold plates use `loading="lazy"` and `content-visibility: auto` paired with `contain-intrinsic-size: auto none auto 240px`. `@container plate (inline-size >= 38rem)` governs wall-label alignment.                                                                                                                                                                                                                                                                                                 |
| **Accessibility & Theming**        | `color-scheme: light dark`, `light-dark()`, `pointer: coarse`, per-rule reduced motion              | All interactive targets meet `>= 44×44px` on touch devices (`@media (pointer: coarse)`), clear `2px` `:focus-visible` outlines (`>= 3:1` contrast), `env(safe-area-inset-*)` + `scroll-padding-bottom`, `scrollbar-gutter: stable`, `scrollbar-color`, `accent-color`, case-by-case `@media (prefers-reduced-motion: no-preference)` (never global `0.01ms` resets), and `@media (forced-colors: active)` safe indicators.                                                                                                                                                                                                                                   |

---

## 5. AgeGate (18+) & Functional Contract Mapping

All existing compliance and runtime invariants from [`docs/web-agegate-redesign-postmortem.md`](./web-agegate-redesign-postmortem.md) and [`docs/web-architecture.md`](./web-architecture.md) carry over verbatim:

1. **Default-Locked SSR:** Zero raw `<img src>`/`srcset`, zero static `<link rel="preload" as="image">`, Reader-Mode-safe `data-img-k`/`data-img-s` attributes, neutral localized `alt`, adult links omitting `href` (`data-locked-href` + `aria-disabled="true"` + `tabIndex={-1}`), copyright context-menu disabled until confirmed.
2. **Ambient Frost Veils:** Build-time 2×2 Sharp quadrant palette (`--lq-a`..`--lq-d`) rendered as serene pure CSS radial gradients over `--wall` (zero repeated `18+` text stamped across 147 plates — the single bottom bar states the 18+ requirement once, clearly). Cross-fades smoothly to the decoded image (`isImageActuallyLoaded` guard) with zero CLS.
3. **Exclusive Bottom Confirmation Bar:** `position: fixed` full-width bottom paper strip (`border-top: 1px solid var(--rule)`, `padding-bottom: max(0.875rem, env(safe-area-inset-bottom))`; on desktop `>= 64rem`, `inset-inline-start: 3.75rem` so the confirmation bar centers optically on the gallery canvas instead of overlapping the left book spine). Left: concise localized confirmation message; Right: serif action (`I’m 18 or older` / `我已滿 18 歲` / `18歳以上です`) underlined in `--rose`.
   - Clicking any locked plate keeps the bar stationary and triggers a `900ms` full-opacity `--rose` offset outline ring on `::before` restarted via zero-layout `void getComputedStyle(confirmButton, '::before').animationName` (never programmatic `.focus()`, never `rAF`/`offsetWidth`).
   - Inline pre-boot click capture directly beneath the bar ensures first-tap responsiveness on iOS cold loads.
   - `18+` state never exposes a "re-lock" button in public production chrome.
4. **Full Hotspot Parity:**
   - **Routes:** 6 static HTML entrypoints (`/`, `/zh-tw/`, `/ja/`, `/timeline/`, `/zh-tw/timeline/`, `/ja/timeline/`) + legacy `/?view=timeline` `<head>` redirect.
   - **7 Hash Anchor Formats:** `#<sectionId>`, `#title-<sectionId>`, `#<sectionId>-<shortHash>`, `#<sectionId>-commission-<uuid>`, `#<sectionId>-YYYYMMDD`, `#timeline-year-YYYY`, `#title-timeline-year-YYYY`.
   - **Search:** Shares `@commission-index/domain` matcher (`SPACE` AND, `|` OR, `!` exclude, CJK substring + ASCII fuzzy), `?q=` debounced `replaceState`, hidden-archived match notice with one-tap reveal.
   - **Unpublished Interest:** `Want this` → `Recorded` persisted per `publicId` in `localStorage` + `i_want_to_see_it` analytics event.
   - **Colophon Footer:** Preserves exact localized intro, RSS (`/rss.xml`), illustrator support note, `odaibako` + `email` contact links (with no-redistribution notice), Skeb copyright, obscured-names notice, and no-indexing notice.

---

## 6. Implementation Roadmap (`apps/web`)

1. **Phase 1 — Detail Sign-off (Completed):** Polished typography, light/dark parity, all 3 locales (`EN` / `繁體中文` / `日本語`), mobile + desktop proportions, and AgeGate locked/unlocked transitions before implementation.
2. **Phase 2 — Clean Up Legacy Redesign Artifacts (Completed):** Removed abandoned `web-catalogue-redesign` drafts and temporary `design-demos/` prototypes.
3. **Phase 3 — Theme & Font Pipeline (`apps/web`, Completed):** Configured `Shippori Mincho` + `Zen Kaku Gothic New` in `apps/web/astro.config.ts` (`<Font preload={false} />` within IW10 inline CSS budget) and defined Afterlight CSS tokens in `apps/web/src/styles/globals.css`.
4. **Phase 4 — Shell & Exhibition Components (Completed):** Replaced old `DesktopSidebarNav` / `MobileHamburgerMenu` / `MobileViewModeTabs` / `SearchSpotlight` with the Afterlight left vertical spine, corner bare triggers, borderless directory, full-paper Find `<dialog>`, Apple frosted-glass bookmark copyright slip, and alternating exhibition `<CommissionSection>` / `<CommissionCard>` while preserving `homeUiStoreCore.ts`, `client:home`, and `mountCommissionListHydration.ts` contracts.
5. **Phase 5 — Verification Gate (In Progress):** Run full serial checks (`pnpm run lint:ci`, `pnpm run typecheck`, `pnpm run test`, `pnpm -C apps/web exec astro check .`, `pnpm -C apps/web run build`, and Playwright visual/functional regression on mobile `390×844` + desktop `1280×800`).
