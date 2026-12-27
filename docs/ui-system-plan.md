# Unified UI System & `shadcn/ui` (Base UI) Migration Plan

> **Status:** Implemented (Route A — Astro 7 Static Core + `@astrojs/react` Islands + Shared `packages/ui` on `@base-ui/react`; Phase 5 verification & review)
> **Design Benchmark:** `apps/web` (`crystallize.cc`) gallery aesthetic leads both `apps/web` and `apps/admin`

---

## 1. Architectural Verdict & Goals

1. **Keep Astro 7 as `apps/web`'s zero-hydration static foundation**:
   - The 400+ artwork entries (`StaticCommissionSections.astro`, `CommissionEntries.astro`, `IllustratorInfo.astro`), Sharp Lanczos-3 Q92 WebP multi-width pipeline (`768/1080/1280`), `hidden-source-image-stub` privacy isolation, inline CSS (`inlineStylesheets: 'always'`), LCP `<link rel="preload" as="image" fetchpriority="high">`, i18n static routes (`/`, `/ja`, `/zh-tw`), `/rss.xml`, `/build-info.json`, and `/search/home-search-entries.<hash>.json` remain 100% static Astro output with **zero per-card React hydration**.
2. **Establish a single shared `@commission-index/ui` (`packages/ui`) component package**:
   - Built on **`shadcn/ui` + `@base-ui/react`** (`base` primitive architecture) + `@tabler/icons-react` (`stroke={1.8}`) + `class-variance-authority` + `clsx` + `extendTailwindMerge`.
   - Replaces ~120 KB of hand-rolled vanilla TS focus-trap/ARIA/overlay state machines in `apps/web` **and** replaces the ad-hoc `@radix-ui/*` wrappers, chunky `44px` desktop controls, `FloatingNotice`, and hand-rolled form/tab plumbing in `apps/admin`.
3. **Unify both frontends onto `apps/web`'s editorial gallery design language**:
   - `apps/web` is the single aesthetic source of truth; `apps/admin` retires its `#000000` pitch-black Vercel-tool skin and oversized `44px` desktop controls, adopting Web's `#ffffff` / `#171717` achromatic `oklch` neutral scale, `menu-glass` frosted floating layers, refined `32px–36px` desktop control proportions (expanding on `pointer-coarse` touch devices), and `2px` neutral focus outlines.
4. **Preserve every painstakingly tuned signature animation in `apps/web`**:
   - Switching to `shadcn/ui` + Base UI replaces brittle focus/ARIA/portal/state plumbing—**never** flattening Web's signature Apple/Spotlight motion choreography (documented with exact curves, timings, and WebKit GPU rules in §3).

---

## 2. Unified Design System Specification (Web-Led)

### 2.1 Color & Surface Tokens (`packages/ui/src/styles/theme.css`)

- **Achromatic Neutral Scale (`gray-*` aliased to pure `oklch(L% 0 0)` neutral, zero blue/cool hue drift)**:
  - `gray-50`: `oklch(98.5% 0 0)`
  - `gray-100`: `oklch(97% 0 0)`
  - `gray-200`: `oklch(92.2% 0 0)`
  - `gray-300`: `oklch(87% 0 0)`
  - `gray-400`: `oklch(70.8% 0 0)`
  - `gray-500`: `oklch(55.6% 0 0)`
  - `gray-600`: `oklch(43.9% 0 0)`
  - `gray-700`: `oklch(37.1% 0 0)`
  - `gray-800`: `oklch(26.9% 0 0)`
  - `gray-900`: `oklch(20.5% 0 0)` (`#171717` dark page canvas)
  - `gray-950`: `oklch(14.5% 0 0)`
- **Semantic `shadcn/ui` Variables Mapped to Web Neutral Scale**:
  - Light canvas (`--background`): `#ffffff` (`gray-950`/`gray-800` ink); elevated cards/inputs (`--card` / `--surface`): `#ffffff` on subtle `gray-50`/`#ffffff` layering with `gray-200`/`gray-300` hairlines.
  - Dark canvas (`--background`): `#171717` (`gray-900`, retiring Admin's `#000000`); elevated cards/drawers/inputs (`--card` / `--popover`): `gray-900` / `oklch(23.5% 0 0)` with `gray-800` / `white/10` hairlines so surfaces step cleanly off `#171717` without pitch-black harshness.
  - Primary action (`--primary`): `gray-900` fill + `white` text in light; `gray-100` fill + `gray-950` text in dark.
  - Secondary / Outline: subtle `gray-900/5` (`dark:white/8`) or crisp surface with `gray-300/80` (`dark:gray-700`) hairline border.
  - Destructive: reserved strictly for destructive actions (delete/error alerts), never decorative buttons (Age Gate retires legacy `bg-blue-100` / `bg-red-100` pastel fills).
  - Brand accent: Crystal mark SVG (`#9D3757` / `#C15779` / `#F7EEF1`) in Age Gate and favicon; neutral `selection:bg-gray-400/25` text selection across both apps.
- **Floating Material (`menu-glass`)**:
  - Shared utility across floating menus, toasts, image copyright notice, popovers, and Admin sticky bars/floating notices:
    `rounded-xl border border-gray-200/80 bg-white/80 shadow-[0_10px_30px_rgba(0,0,0,0.12)] backdrop-blur-xl dark:border-gray-800 dark:bg-gray-900/80` (with `@media (prefers-reduced-transparency: reduce)` opaque fallback; never `backdrop-saturate-*`).

### 2.2 Typography, Control Sizing & Focus Language

- **Fonts**:
  - `--font-sans`: `'IBM Plex Sans', sans-serif` (tabular numerals `tabular-nums` for counts, dates, IDs, and metrics).
  - `--font-mono`: `'Berkeley Mono', ui-monospace, SFMono-Regular, Menlo, ...` (used for Web artwork attribution rows, keyboard shortcut hints `<kbd>`, search syntax legend, and literal code/IDs).
- **Custom Type Tokens**:
  - `--text-2xs: 11px` (kept in `px` intentionally so compact badges/nav labels preserve 320px @ 200% zoom geometry).
  - `--text-caption: 0.8125rem` (13px auxiliary metadata, chips, compact buttons).
- **Refined Desktop Sizing + Coarse-Pointer Expansion**:
  - Default control height (`Button`, `Input`, `SelectTrigger`): **`36px` (`h-9`)** on fine-pointer desktop; compact variant **`32px` (`h-8`)** (`size="sm"` for Web search trigger, dense toolbar actions, chip triggers); extra-small **`28px` (`h-7`)** (`size="xs"` for inline clear/icon actions).
  - Touch accessibility: interactive controls under `44px` expand on coarse pointers via **`pointer-coarse:min-h-11`** (and icon buttons expand **both axes** via **`pointer-coarse:size-11`** or an invisible `48px` `::after` hit target) so fine-pointer desktop stays crisp while mobile/tablet meets 44px WCAG touch targets.
  - Mobile inputs (`< 40rem`) keep `text-base` (`16px`) where focusable by virtual keyboard to prevent iOS Safari auto-zoom, stepping down to `sm:text-sm` / `text-caption` on desktop.
- **Unified Focus Rule**:
  - `focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:focus-visible:outline-gray-400`.
  - **Never** use `ring-*` / `ring-offset-*` halos, and **never** pair `outline-none` with `focus-visible:outline-2` (Tailwind v4 `outline-none` sets `--tw-outline-style: none`, suppressing `outline-2`).

---

## 3. Preserved Signature Motion Contracts (Zero-Regression)

Every crafted animation below is an explicit product requirement and **must survive the `shadcn/ui` + Base UI refactor intact** (with full `@media (prefers-reduced-motion: reduce)` instant fallback):

### 3.1 Mobile Bottom Floating Dual-Slot Capsule (`6rem <-> 2.5rem` Morph & Scroll Auto-Hide)

- **Single Continuous Glass Shell (`[data-mobile-floating-shell]`)**:
  - Rest state: `width: 6rem` (`96px`), `h-10` (`40px`), `rounded-full`, frosted glass (`bg-white/80 dark:bg-gray-900/80 backdrop-blur-[12px]`), hairline ring (`ring-1 ring-black/8 dark:ring-white/15`) + dual tight/wide elevation shadow so it separates cleanly over artwork.
  - Open state (when `#mobile-character-menu` opens): contracts `6rem -> 2.5rem` (`40px` circle) over `300ms` (`260ms` on return) with Apple deceleration curve `cubic-bezier(0.32, 0.72, 0, 1)`, shifting surface fill to the soft-gray solid close disc (`color-mix(in oklab, var(--color-gray-200) 95%, transparent)` in light / `var(--color-gray-700) 92%` in dark) with `::after { inset: -0.25rem }` `48px` hit target.
- **Asymmetric Icon Choreography (Zero Ring/Icon Stacking)**:
  - Outgoing `Search` (left) and `Menu` (right) slot buttons pull inward (`translate: 7px 0` and `-7px 0`, `scale: 0.78`, `opacity: 0`) in `100ms–110ms ease-out 0ms`; center `1px` divider collapses (`scale: 1 0.3`, `opacity: 0`, `90ms–100ms`).
  - Incoming `×` close button (`[data-mobile-hamburger-close-icon]`) blooms from `scale: 0.72; rotate: -45deg; opacity: 0` to `scale: 1; rotate: 0deg; opacity: 1` over `260ms cubic-bezier(0.32, 0.72, 0, 1)` with `60ms–75ms` delay; reverses cleanly on close (`70ms` delay on returning slot icons).
- **First-Screen Masthead Trigger Mode (`data-floating-search-visible`)**:
  - While `#search-browse-trigger` is still on screen (`rect.bottom > 0`) and menu is closed, the floating capsule hides below viewport (`translate-y-[calc(100%+2rem)] opacity-0 pointer-events-none`) so it never collides with first-screen controls, and snaps its inner shell to `2.5rem` with `transition: none`. Tapping the masthead inline menu button beside `<h1>` glides the `40px` close disc smoothly into place without shrinking mid-flight from `96px`.
- **Scroll-Down Auto-Hide (`floatingButtonsAutoHide.ts`)**:
  - Auto-hide transform stays strictly on `[data-mobile-hamburger-toggle-wrap="true"]` (`200ms transition-[opacity,translate]`), never on the root (preserving fixed containing blocks).
  - Hides when scrolling down (except near top/bottom, while menu/age-gate is open, or when keyboard focus is inside); **stays hidden while paused** (when the reader is viewing artwork) and reappears on `~8px` of upward scroll travel. Never add an idle timer.
- **Mobile Search/Tags Sheet Close Button (`[data-browse-close]`)**:
  - Shares the exact `6rem <-> 2.5rem` morph and `-45deg -> 0deg` `×` bloom at `bottom-[max(1.25rem,env(safe-area-inset-bottom))]` while `[data-mobile-hamburger-toggle-wrap]` hides via non-transitioned `visibility: hidden` for the entire open + closing window so two glass pills never overlap.

### 3.2 Mobile Full-Screen Hamburger Menu Expansion & Section FLIP Slide

- **Panel Fade & Row Cascade**:
  - Full-screen frosted panel (`bg-white/90 dark:bg-gray-900/80 backdrop-blur-xl`, `z-65` beneath `z-70` close button): opens over `400ms cubic-bezier(0.4, 0, 0.6, 1)` and closes flat over `220ms ease-out`.
  - Top-to-bottom row stagger (`[data-mobile-hamburger-row]`): `opacity: 0; transform: translateY(-8px)` -> `opacity: 1; transform: none` over `240ms cubic-bezier(0.4, 0, 0.6, 1)` with `transition-delay: calc(80ms + min(var(--i, 0), 12) * 25ms)`.
  - Dynamic row clamp (`--menu-row: clamp(2rem, (100dvh - 18.25rem) / (var(--menu-rows) + 1.8), 3.25rem)`) preserved so default utilities + active characters + language row fit one viewport cleanly before scrolling.
- **WebKit GPU-Only Active/Archived List Collapse**:
  - Active/Archived lists collapse via `data-collapsed` (`grid-template-rows: 0fr; visibility: hidden`) with **no CSS layout transition**, animated exclusively via GPU-composited WAAPI FLIP (`320ms` transform / `240ms` opacity, `cubic-bezier(0.4, 0, 0.6, 1)`), compensating `scrollTop` clamping and animating children of following staggered rows rather than `[data-mobile-hamburger-row]` itself.

### 3.3 Search Strip Clip Transition & Spotlight / Mobile Sheet Choreography

- **First-Screen Search Strip (`searchBarTransition.ts`)**:
  - Preserves smooth `260ms` left-to-right active bar expansion (`animateExpandToActive`) and `280ms` right-to-left contraction (`animateContractToIdle`) using `cubic-bezier(0.32, 0.72, 0, 1)` with `overflow-x: clip; contain: layout style` so the artwork listing below never reflows.
- **Desktop/Tablet (`>= 48rem`) Centered `720px` Spotlight**:
  - Pure-GPU `210ms` enter (`translateY(-7px) scale(0.978) -> none`, `cubic-bezier(0.22, 1, 0.36, 1)`) and `155ms` unified-layer exit (`opacity: 1 -> 0`, `translateY(-4px) scale(0.985)`, `cubic-bezier(0.32, 0.72, 0, 1)`) in lockstep with `blur(14px)` achromatic frosted backdrop (`backdrop-filter: none` on the Spotlight surface itself so Safari never resamples blur while scaling).
  - Supports mid-flight interruption/reversal from computed `transform`/`opacity`, freezes inner DOM (`data-closing`) during exit so the chip wall never flashes, and defers 400-card DOM filter recompute by 1 animation frame while closing or animating the strip.
- **Mobile (`< 48rem`) Full-Screen Frosted Browse Sheet**:
  - `220ms ease-out` opacity fade isolated on `[data-browse-surface]` so `[data-browse-close]` remains opaque from frame 0; bottom scroll mask (`mask-image`) clears scrolling chips ahead of the close disc; opening via `Tags` / active bar / floating capsule never auto-focuses the `<input>` on mobile so the virtual keyboard does not cover the tag wall.

### 3.4 Desktop Sidebar Disclosures, View Indicators & Artwork Decode Fade-In

- **Desktop Sidebars (`sidebarDisclosureSlide.ts`)**:
  - Remains pure-text chromeless (`hover:opacity-70` only, no pill background); Language and Archived disclosures slide via counter-translated clip + content + sibling followers (`240ms cubic-bezier(0.22, 1, 0.36, 1)` open / `120ms ease-in` close, `transform + opacity` only).
  - Active locale dot and view-mode arrow badge transition via `duration-300 transition-[opacity,scale]`.
- **Mobile View Mode `Tabs` (`variant="line"`)**:
  - Hairline bottom border with sliding/scaling active underline indicator (`duration-200 transition-[scale,opacity] origin-left`).
- **Artwork Decode Fade-In (`imageFadeIn.ts`)**:
  - `340ms var(--ease-enter)` (`opacity: 0 -> 1`, `scale(1.015 -> 1)` clipped inside `overflow-hidden`) triggered only after `load` + `img.decode()`; LCP priority image pre-rendered with `data-loaded` and `fetchpriority="high"`.

---

## 4. Surface-by-Surface Component Mapping

### 4.1 Shared `packages/ui` (`@commission-index/ui`) Inventory

Explicit subpath exports (`@commission-index/ui/<component>`, **no** barrel `index.ts` to guarantee zero unused code in Astro islands):

| Subpath                                    | Base Primitive                       | Purpose Across Web & Admin                                                                                                                                                                                                                         |
| :----------------------------------------- | :----------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `./styles/theme.css`                       | Tailwind v4 `@theme` + CSS vars      | Shared `oklch` `gray-*`, semantic tokens, `menu-glass`, motion tokens, focus outline                                                                                                                                                               |
| `./cn`                                     | `clsx` + `extendTailwindMerge`       | Custom merge aware of `text-2xs` and `text-caption` font-size tokens                                                                                                                                                                               |
| `./button`                                 | `@base-ui/react/button`              | Variants: `default`, `secondary`, `outline`, `ghost`, `destructive`, `ghost-destructive`, `link`, `unstyled`; sizes: `default` (`h-9`), `sm` (`h-8`), `xs` (`h-7`), `lg` (`h-10`), `icon`, `icon-sm`, `icon-xs`, `none` (`pointer-coarse:size-11`) |
| `./input` / `./input-group` / `./textarea` | `@base-ui/react/input`               | `h-9` (`sm:text-sm text-base`), `focus-visible:outline-2`, `aria-invalid` border states                                                                                                                                                            |
| `./field`                                  | `@base-ui/react/field` + `/fieldset` | Completed: `FieldGroup`, `Field`, `FieldLabel`, `FieldDescription`, `FieldError`, `FieldSet` (defaults to `<fieldset>`), `FieldLegend`                                                                                                             |
| `./dialog`                                 | `@base-ui/react/dialog`              | Variants: `default` (incl. Admin Create/Edit & CharacterManager centered modals), `spotlight` (Web 720px / mobile sheet), `crop` (Admin scale-free open), `fullscreen-menu`                                                                        |
| `./alert-dialog`                           | `@base-ui/react/alert-dialog`        | Web Age Gate (crystal SVG + monochrome buttons); Admin delete & dirty-form discard confirmations                                                                                                                                                   |
| `./popover`                                | `@base-ui/react/popover`             | Anchored `menu-glass` popovers (Admin `AliasSuggestionPopover`, DatePicker container)                                                                                                                                                              |
| `./dropdown-menu`                          | `@base-ui/react/menu`                | Replaces Admin hand-rolled `action-menu.tsx` (`[ ⋯ ]` toolbar actions)                                                                                                                                                                             |
| `./select`                                 | `@base-ui/react/select`              | Admin character filter, form character select, work-group part picker                                                                                                                                                                              |
| `./combobox`                               | `@base-ui/react/combobox`            | Search/autocomplete listbox & Admin creator/keyword suggestion inputs                                                                                                                                                                              |
| `./tabs`                                   | `@base-ui/react/tabs`                | `variant="line"` (Web mobile `By character / By date` & Admin Overview/Aliases tabs) and `variant="segmented"`                                                                                                                                     |
| `./toggle`                                 | `@base-ui/react/toggle`              | Achromatic two-state toggle button (`segmented`, `ghost`, `outline`, `unstyled`; sizes `default`, `sm`, `xs`, `none`); inherits `ToggleGroupContext`                                                                                               |
| `./toggle-group`                           | `@base-ui/react/toggle-group`        | Shared-state roving-focus toggle group (`segmented`, `plain`); provides `ToggleGroupContext` from `./toggle`                                                                                                                                       |
| `./toolbar`                                | `@base-ui/react/toolbar`             | Roving-focus action toolbar (`Toolbar`, `ToolbarButton`, `ToolbarGroup`, `ToolbarSeparator`, `ToolbarLink`)                                                                                                                                        |
| `./collapsible`                            | `@base-ui/react/collapsible`         | Web desktop sidebar disclosures & mobile menu character sections (paired with GPU WAAPI slide hook)                                                                                                                                                |
| `./checkbox` / `./switch`                  | `@base-ui/react/checkbox` / `switch` | Admin Hidden toggle, Part opt-in, overflow crop options                                                                                                                                                                                            |
| `./calendar`                               | `react-day-picker` + `./popover`     | Admin `CommissionDateField` (roving tabindex, local-today recompute on open)                                                                                                                                                                       |
| `./toast` / `./alert`                      | `@base-ui/react/toast`               | Replaces Admin `FloatingNotice` top-right toasts & inline `DialogNoticeSlot` alerts; Web right-click image copyright notice                                                                                                                        |
| `./badge` / `./separator` / `./skeleton`   | Semantic primitives                  | Tag chips (incl. `Badge variant="chip"`), section dividers, geometry-neutral Admin loading skeletons                                                                                                                                               |

### 4.2 `apps/web` Migration Boundaries

- **Remains Pure Static Astro + Lean Vanilla TS**:
  - `BaseLayout.astro`, `HomePage.astro`, `Description.astro`, `Update.astro`, `Footer.astro`, `NotFoundPage.astro`.
  - `StaticCommissionSections.astro`, `Listing.astro`, `TimelineView.astro`, `CommissionEntries.astro`, `ProtectedCommissionImage.astro`, `IllustratorInfo.astro` (keeping the exact `Berkeley Mono` attribution line and delegated `unpublishedInterestClient.ts` `Want this` link).
  - Static DOM effectors: `commissionSearchDomSync.ts`, `commissionViewModeDomSync.ts`, `archivedCharactersToggle.ts`, `homeHashTarget.ts`, `homeScrollRestore.ts`, `imageFadeIn.ts`.
- **Shared Client Store (`apps/web/src/features/home/store/homeUiStoreCore.ts` + `homeUiStore.ts`)**:
  - Split into vanilla `homeUiStoreCore.ts` (imported by `HomeClientScript.astro` and DOM effectors so React stays out of eager `<link rel="modulepreload">` ahead of the LCP image) and React `homeUiStore.ts` (`useSyncExternalStore` for islands), reset cleanly via `teardownForSwap()` on `astro:before-swap`: owns `viewMode`, `archivedVisible`, `searchQuery`, `searchOpen`, `mobileMenuOpen`, `ageGateOpen`, and `floatingSearchVisible`.
- **React + `@commission-index/ui` Islands**:
  1. **`AgeGateDialog`** (`AlertDialog`): static HTML/CSS pre-paint shield (`html[data-age-gate-initial='open']`) renders opaque at frame 0 when unconfirmed; React island adopts state on mount, locks focus via Base UI `AlertDialog`, and clears static pre-paint attribute seamlessly with zero flash. Monochrome primary (`Confirm`) + secondary/outline (`Leave`) buttons beneath the crystal SVG.
  2. **`ImageCopyrightNotice`**: lazy-mounted only on first `contextmenu` over `[data-commission-image]`, rendering a positioned `menu-glass` notice (`role="status"`, `180ms` fade, `2200ms` auto-hide).
  3. **`MobileViewModeTabs`** (`client:idle` with server-rendered initial HTML + pre-hydration click capture): `@commission-index/ui/tabs` (`variant="line"`) driving `viewMode`.
  4. **`DesktopSidebarNav`** (`client:idle` enhancing SSR landmark HTML `#home-controls` & `#character-list`): preserves chromeless pure-text styling (`hover:opacity-70`), `pl-[clamp(1rem,calc(50vw-31rem),3rem)]` optical gap, scroll-spy active character highlighting, and `240ms/120ms` GPU counter-translate disclosure slide on Base UI `Collapsible`.
  5. **`MobileNavCapsuleAndMenu`** (`client:idle` with pre-hydration inline masthead click replay `data-pending-open`): Base UI `Dialog` (modal focus management, Esc/backdrop dismiss, `lg` breakpoint auto-close) driving the preserved `6rem <-> 2.5rem` capsule morph, `floatingButtonsAutoHide`, `--i` staggered rows, and GPU FLIP section collapse.
  6. **`SearchSpotlightIsland`** (`client:idle` with pre-hydration chip tap `data-pending-keyword`, early input/shortcut capture `Cmd/Ctrl+K` & `/`): first-screen trigger/featured-chips <-> active bar (`searchBarTransition.ts`) + Base UI `Dialog` & `Combobox` listbox powering the `720px` desktop Spotlight / `< 48rem` full-screen frosted sheet, `3fr 2fr` hanging-indent `Characters (w/ co-appearance) | Artists` chip wall, `Shift/Cmd/Ctrl` multi-tag AND stacking, `Tab` completion, and lazy `/search/home-search-entries.<v>.json` index fetch.

### 4.3 `apps/admin` Migration Boundaries

- **Theme & Layout Alignment**:
  - `apps/admin/src/styles/globals.css` imports `@commission-index/ui/styles/theme.css`, replacing `#000000` / `#0a0a0a` dark mode with Web's `#171717` neutral dark canvas + stepped surface hierarchy and `menu-glass` floating bars/overlays while preserving `.crop-workspace` custom styles and `1600px` `@container/workspace` shell width.
  - `src/app/ui.ts` retired in favor of `@commission-index/ui/button`, `./input`, `./field`, etc. (`h-9` / `h-8` desktop controls + `pointer-coarse:` 44px 2-axis touch sizing).
- **Component Upgrades**:
  - `src/components/ui/{dialog,select,action-menu}.tsx` retired in favor of direct `@commission-index/ui/{dialog,alert-dialog,select,dropdown-menu,popover}` imports + `src/components/edit/ConfirmAlertDialog.tsx` (`asChild` -> Base UI `render` prop, `nativeButton={false}` on non-button triggers).
  - `CommissionSheetDrawer.tsx` & `CharacterManagerDialog.tsx`: use centered `@commission-index/ui/dialog` (`h-dvh` `<sm`, `sm:max-w-3xl sm:max-h-[85dvh]` desktop for Create/Edit and `sm:max-w-xl sm:max-h-[85dvh]` desktop for CharacterManager — per user preference, **not** right-side `Sheet`) + `ConfirmAlertDialog` (`@commission-index/ui/alert-dialog`, `z-80`) with unified dirty-form discard interception across close button, backdrop, and `Escape` via Base UI `onOpenChange(open, eventDetails)` (nested `Select` / `Popover` / `AlertDialog` outside-press & Esc automatically stay scoped to the topmost layer).
  - `ImageCropDialog.tsx`: uses `Dialog` `variant="crop"` (zero scale animation on open so `ImageCropWorkspace` measures true container geometry immediately) and Base UI `onOpenChangeComplete(open)` (checking `open === false` with `closeSessionRef` guard) to replace `DialogExitWatcher`.
  - `FloatingNotice.tsx` & `useToast.ts`: migrated to `@commission-index/ui/toast` (top-right `z-90` transient toasts surviving dialog unmount, `data-slot="toast-root"`) and `./alert` for inline `DialogNoticeSlot` warnings/errors, plus bottom-right `menu-glass` page notices (`z-40`). Because Base UI `ToastRoot` carries `role="dialog"`, Playwright modal assertions scope to `[role="dialog"]:not([data-slot="toast-root"])`.
  - `AdminOverviewPage.tsx`, `AdminAliasesDashboard.tsx`, `AliasPanel.tsx`, `AdminSuggestionDashboard.tsx`, `CommissionFormFields.tsx`, `CharacterManagerDialog.tsx`, `KeywordReplaceDialog.tsx`: migrated to `@commission-index/ui` `Tabs` (`variant="line"` & `variant="segmented"`), `FieldGroup`/`Field`, `Input`/`InputGroup`, `Select`, `Popover`, `Calendar`, `Checkbox`/`Switch`, `DialogFooter`, `Alert`, `Badge` (`variant="chip"`), `Skeleton`.
  - Remove `@radix-ui/react-dialog`, `@radix-ui/react-popover`, and `@radix-ui/react-select` from `apps/admin/package.json` once zero imports remain.

---

## 5. Engineering Guardrails (Astra Review Findings Baked In)

1. **LCP & Preload Isolation (`apps/web/server/modulePreload.ts`)**:
   - Keep React islands off `<script type="module" src="...">` eager head entry paths (`client:idle` + lightweight inline early-event capture + `homeUiStoreCore.ts` / `homeUiStore.ts` split) so `modulePreload.ts` never injects `<link rel="modulepreload">` for `vendor-react`/`vendor-ui` ahead of or alongside the LCP artwork image. Never share `.astro` and `.tsx` basenames in the same directory.
2. **Tailwind v4 `@source` & `extendTailwindMerge`**:
   - Declare explicit 4-level relative `@source` paths in `apps/admin/src/styles/globals.css` (`../../../../packages/ui/src/**/*.{ts,tsx}`) and `apps/web/src/styles/globals.css` (`source('../')` + explicit `@source` entries for only the `packages/ui` files Web imports, guarded by `apps/web/src/styles/globals.test.ts`) so `@tailwindcss/vite` emits all shared component & `pointer-coarse:` utilities without inflating Web's inlined `<head>` CSS.
   - Configure `extendTailwindMerge({ extend: { classGroups: { 'font-size': [{ text: ['2xs', 'caption'] }] } } })` in `packages/ui/src/lib/cn.ts` (exported at `@commission-index/ui/cn`, with unit tests proving `cn('text-caption text-gray-600', 'text-gray-900')` keeps `text-caption`).
3. **Vite 8 / LightningCSS Gotchas**:
   - Never combine standalone `translate` with `transform` in the same rule; always declare standard `backdrop-filter` **after** `-webkit-backdrop-filter` (or rely on Tailwind's `backdrop-blur-*`).
4. **Astro `<ClientRouter />` Soft-Navigation Hygiene**:
   - On `astro:before-swap`, tear down any open Base UI portals, release `<html>` scroll locks (`overflow-hidden`, `touch-none`), clear `inert` attributes, cancel pending WAAPI animations / timers / `requestIdleCallback`, and reset transient overlay open states in `homeUiStore`.
5. **Single React 19 Runtime & SSR Safety**:
   - `packages/ui` declares `react` and `react-dom` (`^19.3.1`) as `peerDependencies`; zero top-level `window`/`document` reads at module evaluation so Astro SSR renders island initial markup cleanly.
6. **Workspace Tooling & Test Isolation**:
   - Update `config/eslint.config.ts` so React lint rules cover `packages/ui/**/*.{ts,tsx}`, `apps/web/**/*.{ts,tsx}`, and `apps/admin/**/*.{ts,tsx}`.
   - Update `config/vitest.config.ts` so `*.test.tsx` in `packages/ui` and `apps/web` run in the `isolate: true` project (preventing Portal/React root/global listener leakage across workers), while pure `.test.ts` modules stay in `unit` (`isolate: false`).
   - Never run `pnpm install` / `lint` / `typecheck` / `test` / `build` concurrently in the same checkout.
7. **Responsive & Accessibility Gates**:
   - Playwright checks cover `320px` width, `200%` root text zoom, and `pointer: coarse` (verifying both width >= 44px and height >= 44px on touch controls, zero horizontal overflow `scrollWidth <= clientWidth + 1`, intact focus outlines, and dark-mode visual parity).

---

## 6. Phased Execution Roadmap

### Phase 1 — Shared `packages/ui` Foundation & Toolchain Wiring (Complete)

- Created `packages/ui` (`@commission-index/ui`) with explicit subpath exports (zero barrel), `tsconfig.json`, `components.json` (`base-nova`, `@tabler/icons-react`), `src/styles/theme.css`, `src/lib/cn.ts` (`@commission-index/ui/cn`), and `@base-ui/react` primitives.
- Added `@astrojs/react`, `react`, `react-dom` to `apps/web` and wired `@commission-index/ui` into `apps/web` and `apps/admin` (including `@source '../../../../packages/ui/src/**/*.{ts,tsx}';` and `apps/admin/vite.config.ts` transitive `optimizeDeps.include`).
- Updated `config/eslint.config.ts` (React rules across `packages/ui`, `apps/web`, `apps/admin`) and `config/vitest.config.ts` (`ui-tsx` `isolate: true` project).

### Phase 2 — `apps/web` Store, Age Gate, Copyright Notice, Mobile Tabs & Desktop Sidebars (Complete)

- Implemented `homeUiStoreCore.ts` / `homeUiStore.ts` split + `<ClientRouter />` `teardownForSwap()` integration.
- Migrated `AgeGateDialog`, `ImageCopyrightNotice`, `MobileViewModeTabsIsland`, and `DesktopSidebarNavIsland` with zero eager `vendor-react`/`vendor-ui` preloads ahead of the LCP image.

### Phase 3 — `apps/web` Signature Mobile Capsule/Hamburger & Search Spotlight Islands (Complete)

- Migrated `MobileNavCapsuleAndMenu` and `SearchSpotlightIsland` onto React + Base UI `Dialog` / `Combobox` / `Collapsible` / `Badge` (`variant="chip"`), preserving all §3 motion contracts and pre-hydration event replay, and retired the 4 legacy Web vanilla controllers (`mobileHamburgerMenu.ts`, `sidebarNavEnhancer.ts`, `commissionSearchController.ts`, `commissionSearchIsland.ts`).

### Phase 4 — `apps/admin` Aesthetic Alignment & Full Base UI Migration (Complete)

- Switched `apps/admin/src/styles/globals.css` to `@commission-index/ui/styles/theme.css` (`#ffffff` / `#171717` `oklch` canvas, `menu-glass` overlays, `32px/36px` desktop controls + `pointer-coarse:` 44px 2-axis touch targets).
- Migrated Admin modals (`CommissionSheetDrawer` and `CharacterManagerDialog` as centered `Dialog` with `DialogFooter` — `h-dvh` `<sm`, `sm:max-w-3xl sm:max-h-[85dvh]` / `sm:max-w-xl sm:max-h-[85dvh]` desktop, **not** right-side `Sheet` — plus `ImageCropDialog` `variant="crop"` with `onOpenChangeComplete`, `AliasSuggestionsDialog`, `KeywordReplaceDialog`), menus/selects/date-picker, Overview & Aliases `Tabs` (`line` & `segmented`), forms (`Field`/`Input`/`InputGroup`/`Checkbox`/`Switch`), and `Toast`/`Alert` notices to `@commission-index/ui`.
- Removed unused `@radix-ui/*` dependencies from `apps/admin/package.json` and scoped Playwright modal selectors to `[role="dialog"]:not([data-slot="toast-root"])`.

### Phase 5 — Visual Baselines, Docs Sync & Independent Review Gate (In Progress)

- Inspect light & dark mode across desktop and mobile (`320px` / `390px` / `1280px` / `1440px` + `200%` text zoom), refresh affected Playwright visual snapshots under `test/visual/`, and run full `lint:ci`, `typecheck`, `check`, `test`, `test:admin-ui`, `test:visual`, `build:all`.
- Synced `AGENTS.md`, `apps/web/AGENTS.md`, `apps/admin/AGENTS.md`, `apps/admin/.impeccable.md`, `docs/agent-reference.md`, and `docs/ui-system-plan.md` to the implemented `@commission-index/ui` architecture and Web-led design tokens.
- Run mandatory independent `gpt-6.3-astra` review on `git diff` and resolve all blocking/important findings before opening PR(s).
