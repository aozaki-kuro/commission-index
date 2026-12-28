# Admin SPA Architecture & Testing Reference (`apps/admin`)

On-demand technical reference for the React 19 + Vite 8 admin SPA (`admin.crystallize.cc`) and its Playwright test suite (`apps/admin/test/`).

Related docs:

- Product & visual context: [`apps/admin/PRODUCT.md`](../apps/admin/PRODUCT.md), [`apps/admin/.impeccable.md`](../apps/admin/.impeccable.md)
- Shared UI system: [`docs/ui-system-plan.md`](./ui-system-plan.md)
- Worker API contracts: [`docs/admin-worker-reference.md`](./admin-worker-reference.md), [`docs/api-reference.md`](./api-reference.md), [`docs/ai-agent-guide.md`](./ai-agent-guide.md)

---

## 1. Core Boundaries, Styling & Security Headers

- Talks exclusively to `apps/admin-worker` via `ADMIN_API_BASE_URL`; routes are rooted at `/` (zero `/admin/*` coupling with public Web).
- Every in-app link uses client-side history navigation (including in-page quick/tail links); native `<a href>` navigation loses SPA state.
- Uses `@commission-index/ui` (`@base-ui/react`) primitives exclusively — never downgrade to native controls or reintroduce `@radix-ui/*`.
- `src/lib/cn.ts` re-exports `@commission-index/ui/cn` (`clsx` + `extendTailwindMerge` aware of `text-2xs`/`text-caption`); call sites size buttons via `min-w-*`, never fixed width.
- `src/styles/globals.css` imports `@commission-index/ui/styles/theme.css` and declares `@source '../../../../packages/ui/src/**/*.{ts,tsx}';` (4 levels up): Web-led `#ffffff` / `#171717` neutral `oklch` palette (no `#000000` canvas), `menu-glass`, `bg-card`, `gray-200/800` hairlines, `gray-300/700` control borders, `32px/36px` (`h-8`/`h-9`) desktop controls expanding to `44px` on both axes via `pointer-coarse:min-h-11` / `pointer-coarse:size-11`.
- Focus: `focus-visible:outline-2 outline-offset-2` colored by `:where(:focus-visible)` (`gray-500` / dark `gray-400`); never `ring-*` and never `outline-none` beside `outline-2`.
- Typography & icons: `text-caption` (`0.8125rem`) for secondary counts/captions; `text-2xs` (`11px` fixed, intentional for mobile nav & cropper hint pill at 200% zoom); `@tabler/icons-react` always sets `stroke={1.8}`; no press-scale or image hover-zoom; only `AdminLayout` animates page entry; 404/error cards span shell width.
- `public/_headers` sets `X-Frame-Options`, `frame-ancestors`, `nosniff`, `Referrer-Policy`, `Cache-Control: public, max-age=31536000, immutable` for `/assets/*`, `max-age=86400` for `/favicon.svg`, and `no-cache` for HTML routes (`/`, `/index.html`, `/edit`, `/aliases`, `/suggestion`). `vite.config.ts` preloads Latin IBM Plex Sans `400`/`500`/`600` `.woff2` and pre-bundles `@commission-index/ui > ...` transitive deps in `optimizeDeps.include`. No script/style CSP.

---

## 2. Key Module Map

- `src/lib/websiteRebuild.ts` & `src/lib/pendingRebuildSignal.ts` — shared rebuild request/pending state + revision tracking
- `src/app/routePreload.ts` & `src/main.tsx` — starts route chunk + API JSON preloads (`preloadAdminJson` / `preloadAdminAnalytics`) before `createRoot`; `AdminInternalLink` prefetches chunks on hover/focus and data on pointerdown; preloaded promises (`preferPreloaded` in `adminApi.ts`) are single-use
- `src/hooks/useHasOpened.ts` — one-way open latch keeping closed Base UI dialogs lazy until first open while preserving exit animations
- `src/hooks/useAdminResource.ts` — fetch-with-cache state (`[state, reload]`) shared by Aliases and Suggestion
- `src/hooks/useBootstrapFreshness.ts` — shared `/api/admin/bootstrap` freshness & deferred waiter tracker for Edit and Overview
- `src/hooks/useCharacterManager.ts` & `src/components/edit/CharacterManagerDialog.tsx` — centered character management `Dialog` (`h-dvh` `<sm`, `sm:max-w-xl sm:max-h-[85dvh]`, not right-side `Sheet`) backed by a single FIFO serial write queue
- `src/hooks/useAdminCommissionSearch.ts` — flattened gallery rows + local save/delete overlay, deferring index construction and `fuse.js` until search is used
- `src/lib/sourceImagePreview.ts` — admin source-image URL (`?v=<sha256>` immutable cache-busting overridden by per-tab preview bump `?v=<version>`)
- `src/components/FloatingNotice.tsx` & `src/hooks/useToast.ts` — 3-zone out-of-flow notices (top-right `z-90` transient toasts `data-slot="toast-root"`, inline `DialogNoticeSlot` `@commission-index/ui/alert`, bottom-right `z-40` `menu-glass` page notices)
- `src/components/image/LazyImageCropDialog.tsx` — **only** entry point forms may import for cropping (never static-import `ImageCropDialog.tsx` / `cropperjs`); `ImageCropWorkspace.tsx` (Cropper.js bridge), `src/lib/imageCrop.ts` (geometry/export authority), `src/lib/sourceImagePassthrough.ts` (lightweight passthrough checks)
- `src/components/edit/CommissionSheetDrawer.tsx` — centered Create/Edit `Dialog` (`h-dvh` `<sm`, `sm:max-w-3xl sm:max-h-[85dvh]`, `z-70`) with dirty-form discard guard (`ConfirmAlertDialog`, `z-80`, Cancel focused by default)
- `src/components/edit/KeywordReplaceDialog.tsx` — controlled centered `Dialog` from the `/edit` toolbar menu

---

## 3. Source Image Editing & Cropper Invariants

- **Direct passthrough:** Create and replacement uploads share `tryDirectPassthroughSourceImage`: opaque `1280×525` JPG/PNG (`<= 10 MiB`, default EXIF orientation) bypasses `LazyImageCropDialog` (Create keeps `sourceFile` for on-demand re-crop; Edit uploads immediately). Non-compliant or transparent images open the cropper.
- **Lazy loading:** Failed lazy chunk loads show a dismissible error and are not cached so the next pick retries.
- **Export format:** `1280×525 image/jpeg` at 100% quality (4:4:4 chroma subsampling; transparent pixels flattened onto white or matched overflow fill; warn on upscaling) with separable Lanczos-3 downsampling. Identity-confirmed opaque `1280×525` JPG/PNG passes through untouched. Fixed aspect ratio with resizable edges and continuous rotation.
- **Decode caps:** Refuse originals over `MAX_SOURCE_IMAGE_FILE_BYTES` (`100 MiB`, pre-mount) or `MAX_SOURCE_IMAGE_PIXELS` (`100 MP`, post-load natural size).
- **Geometry authority:** `imageCrop.ts` (not Cropper.js bounding boxes) checks rotated corner coverage. Opening fit scales tightly (`getInitialCropImageMatrix`); 2px edge bleed applies only to non-axis-aligned rotations (`0°/±90°/±180°` use `0` bleed to avoid `1.0076×` upscale).
- **Overflow ("Extend") mode:** Keeps exact containment on one image-local axis and relaxes the other via `getCropOverflowAxis` (convex handle bisection); relaxed axis keeps frame center over the image; explicit Fit fits the kept axis; "Match edges" fills with per-channel median of 2% bordering strips; turning overflow off refits only uncovered frames.
- **Dialog & lifecycle rules:**
  - Toolbar fits with zero horizontal overflow at `390px` and 200% text (secondary labels icon-only `<sm`, action group wraps with `sm:min-w-28` on Save, workspace height `>= 160px`).
  - `variant="crop"` uses opacity-only transitions (no scale/translate on open so container geometry measures accurately) with `disablePointerDismissal`; closing flips `isOpen` false first and flushes queued cancel/confirm in `onOpenChangeComplete(false)` (`closeSessionRef`).
  - `CropEditorState` stores absolute image center (not Cropper translate); Reset drops `initialState`.
  - Never read geometry or handle Cropper `change`/`transform` before `image.$ready()` resolves.
  - `ResizeObserver` re-fits (`initializeEditor`) only before first user edit (`userEditedRef`), then migrates selection/matrix proportionally around canvas center.
  - Defer and cancel Object URL revocation across StrictMode replays; revoke on true unmount.

---

## 4. Commission Forms & Layout Stability

- Never infer work-group relationships from matching fields; only explicit selection changes them. Unchecking Part stops submitting the number; re-checking restores the draft.
- Display 7-char `formatCommissionPublicId` for UI only (once in Edit header character row); full UUID stays in title/accessible name and API keys.
- Unknown creators render as `Anon`; Create sends empty `creatorName`, Edit PATCH sends `null` (`adminActions.ts`).
- Date picker focuses selected date (or recomputed local today) on open without changing value, with roving tabindex across in-month days.
- Design field is `type="url"` (`https://example.com` placeholder); legacy free-text values must be cleared/replaced before saving.
- Mutations are single-attempt; `useUnsavedChangesGuard` registers `beforeunload` only while dirty against baseline (no in-app route blocker).
- Create Artwork drop target bypasses `<input type="file">` straight into passthrough/cropper; keeps `sourceFile` until save/unmount for lossless re-crop; filename suggestion runs only on new source confirmation (never re-crop); character mismatch keeps selected character and warns in `DialogNoticeSlot`.
- **Filename parser (`commissionFileDetails.ts`):** Accepts `YYYYMMDD_<creator>[ (part N)]` and `<character>_<segments…>_YYYYMMDD[ex][_NN[ex]]` (`_NN` and `ex` ignored). Classifies segments by data, never position (known keyword -> keywords; known creator/alias -> stored creator; first unknown non-sort-code like `SC02` -> creator; remaining unknowns dropped; character matches full name then word with `*` single-char wildcard; ambiguous selects nothing; fills only empty fields).
- **Layout stability & notices:**
  - Fix drift at root (no empty reserved slots or removing animations). Verify normal and reduced motion.
  - Three out-of-flow notice zones: top-right `z-90` toasts (`[data-notice-viewport="toast"]`, ignored by Base UI outside-press, `role="dialog"` + `data-slot="toast-root"` — always scope modal selectors to `[role="dialog"]:not([data-slot="toast-root"])`), bottom-right `z-40` page notices, and inline `DialogNoticeSlot` above dialog footer inside focus trap.
  - Single window scroll container; shared shell width across pages; `DialogTitle` (`<h2>`) accepts phrasing content only; dialog max-heights use `dvh`; skeletons share layout contracts (`gridStyles`, `@container/thumbnails`, rem breakpoints).

---

## 5. `/edit`, Overview, Publish, Suggestion & Aliases

- **Unified `/edit`** (legacy `/create` redirects via `history.replaceState`): toolbar pairs `type="search"` + Character `Select` (`All` / `Active only` / `Archived only` / per-character; deleting filtered character falls back to `'all'`), `[ New entry ]`, and `[ ⋯ ]` (`Characters`, `Replace keywords`; empty state shows direct `New character`). Closed dialogs lazy-load behind `useHasOpened`.
- **Flattened gallery:** Borderless `<section>` per character (`data-character-section`, `data-character-id`, `data-character-status`, `data-total-commissions`) with hairline header + `size-11` `+` button above `CommissionThumbnailGrid` (`useNearViewport`, `@container/thumbnails`), separated by static `Archived (N)` divider (`data-stale-divider="true"`). Only Archived is marked (grey name + icon + sr-only label). Derived directly from bootstrap with no per-character fetches.
- **Freshness & edit drawer:** Clicking a thumbnail opens `CommissionEditDrawer` synchronously when bootstrap is fresh; otherwise awaits `ensureFreshBootstrap` (retrying prior failure) and drops superseded/closed selections. Save/delete updates local overlay immediately and refreshes bootstrap; write back from submitted snapshot, generate new work-group UUID once, never reopen a closed/switched dialog on late save, retry failed thumbnails only on activation/refresh.
- **Character write queue (`CharacterManagerDialog` / `useCharacterManager`):** Single FIFO serial queue where `reorder` coalesces only into an unstarted tail `reorder` and create/rename/delete act as barriers; unmount keeps draining accepted writes + firing `notifyDataUpdate()`/`markPendingRebuild()` while guarding React state (persisting unmounted error toasts `durationMs: 0`). Separate `isCharacterDataStale` locks writes on external/failed refresh without blocking rapid local reorders. Rename carries edit-session identity, keeps draft on error, never double-submits on blur, locks dismissal while any mutation is pending, restores focus via `fallbackReturnFocusRef` if empty-state trigger unmounts, and announces moves in a polite live region.
- **Keyword replace:** Sends full metadata including `workGroupId`/`partNumber`; partial success refreshes + marks pending rebuild and retries only unfinished rows.
- **Scroll restoration (`/edit`):** `App` sets `history.scrollRestoration = 'manual'` only on `/edit`; `reloadRestoreClaim.ts` guarantees only the first committing Edit mount uses reload storage; persist anchor on `beforeunload` (`pagehide` fallback only).
- **Publish & rebuild (`websiteRebuild.ts`):** Overview button replaces floating button (never both). `markPendingRebuild` bumps a revision on every save; `queueWebsiteRebuild` captures pre-dispatch live build-info snapshot in parallel, then polls up to ~10 min (backoff capped at 10 s) and clears only when `isBuildConfirmed` sees a newer snapshot within the 30 s clock-skew tolerance (`rebuildClockSkewToleranceMs`) or strictly `dataExportedAt >= dispatchedAt`.
- **Overview:** One "Commissions" panel with 3 mounted tabs (Latest, Most wanted, Popular) over 6 cards (`rankingLimit`), rendering progressively (`onPartial`, `aria-busy`). Cards reuse Edit's bootstrap-backed inline drawer (`toCommissionRow`, `useBootstrapFreshness`, `commissionEditDrawerLoader`, hover/focus prefetch, sequence-guarded cancellation, split overview vs analytics reload tokens so saves skip Rybbit refetches, `onCloseAutoFocus` returning to card or active tab). Fixed-string summary captions prevent Rebuild button shift at 320/390px.
  - **Most wanted (`GET /api/admin/interest`):** Unpublished = `parseCommissionLinks(row.links).length === 0` (raw D1 JSON can be `'[]'`, never test `links === ''`). `503` = Rybbit unconfigured (muted state, no retry); other failures retry twice.
  - **Popular (`GET /api/admin/link-clicks`):** Separate link clicks and votes columns (never summed; `—` when vote feed unavailable).
- **Suggestion:** Max 6, case-normalized dedupe, explicit save only (Enter in filter never submits), background refresh never clobbers dirty draft, move buttons preserve focus + polite sr-only announcement.
- **Aliases:** Three mounted tabs inside `@container/aliases` grid; dirty-only submit; empty string = explicit delete; stable baseline preserves search/filter rows while editing; Creator/Keyword support zero-CLS single-row `AliasSuggestionPopover` + batched `AliasSuggestionsDialog` (chunked by 5 with partial retry); top-sticky save toolbar.

---

## 6. Playwright Admin Test Rules (`apps/admin/test/`)

- Do not run builds or edit source while a browser geometry run is in progress (Vite HMR destroys test page context); run browsers serially after checks/builds.
- Geometry checks may use reduced motion; motion checks must restore normal motion and assert real animations/transitions.
- Sort fixtures must update the subsequent bootstrap response and wait for tab refresh before asserting.
- Fix overflow at layout root — never hide overflow to pass a test.
- Sheet/dialog drawers span full viewport width at `320px`, so backdrop clicks `(10, 10)` hit the dialog; verify backdrop dismissal at `>= 1280px` and use `Cancel`/`Escape` at `320px`.
- `apps/admin/tsconfig.json` includes `test/**/*.ts`, so type fixture rows with domain types so new required fields fail at `typecheck`.
