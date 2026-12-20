# home/search

Vanilla TS search for the home page. Goals: stable first paint, precise filtering, minimal interaction regression.

## Rules

- Pure logic modules must not read `window`/`document`; only DOM sync and renderers may.
- Keep one state owner. Controller-local state lives in `commissionSearchController.ts`; query derivation in `commissionSearchModel.ts`. Do not add a second store.
- New pure derivation goes in `commissionSearchIndex.ts`, not in a renderer.
- Do not duplicate the filter algorithm here; use `@lib/search`.
- Locale labels resolve from `../i18n/homeSearchControls.ts`.
- Keep search box, dropdown and stale hint DOM structure and classNames stable to avoid layout jumps.
- Combobox is the ARIA 1.2 pattern: `role="combobox"`, `aria-expanded`, `aria-controls`, `aria-autocomplete` and
  `aria-activedescendant` sit on `#commission-search-input` (the wrapper div only positions). Suggestions are
  `<li role="option">` direct children of `#search-suggestion-list`; the load-archived option sits in a
  `<li role="presentation">` divider wrapper. Code finds options by `[role="option"]`, never by tag or child index.
- First-screen strip (`#commission-search`): swaps cleanly in place between the idle single-row discovery strip (`#search-popular-keywords`: unified `rounded-lg` `#search-browse-trigger` with `Search & Tags ⌘K` on desktop / `Tags` on mobile + server-rendered `rounded-full` featured chips `#search-keyword-list`) and the active full-width restrained `rounded-lg` search bar (`#search-active-bar`: full-column neutral bar `#search-active-edit` containing query text `#search-active-query-text` + IBM Plex Sans `tabular-nums` match count `#search-active-count`, plus concentric `rounded-md` sibling `#search-clear`). Clicking `#search-clear` while the popover is closed contracts `#search-browse-trigger` smoothly right-to-left (`280ms`, `searchBarTransition.ts`, `overflow-x: clip; contain: layout style` so the listing below never reflows) while revealing `#search-keyword-list` behind the contracting edge; clicking a featured row chip expands `[data-search-active-pill]` smoothly left-to-right (`260ms`), both skipped under `prefers-reduced-motion`. There is no permanent first-screen `<input>`, `+ Filter` pill, share/copy-URL button (`?q=` syncs live in the address bar), or separate `?` syntax help popover.
- Unified Search + Tags command palette (`#search-browse-popover`): houses both the borderless `#commission-search-input` header (`h-12` / `px-6` / `15px` medium on desktop aligned with the chip wall & footer rail, `16px` on mobile to prevent iOS zoom, with live `#search-panel-count` and `#search-panel-clear`) and the scrollable body that switches between `[data-browse-sections]` (the `3fr 2fr` desktop / single-field mobile Characters + Co-appearance `w/` + Tags | Artists chip wall, highlighting currently active terms via `data-browse-active` / `aria-pressed`) and in-flow `#search-suggestion-list` live suggestions when actively typing (`isTypingInPanel`). Single-clicking a tag chip, clicking a suggestion, or pressing `Enter` closes the panel immediately (single-clicking the sole active chip clears it); desktop `Shift`/`Cmd`/`Ctrl`-clicking chips stacks or toggles AND terms while keeping the panel open, and pressing `Tab` on a highlighted non-archived suggestion completes it in place with a trailing space while keeping the panel open. Clicking `#search-active-edit` places the desktop cursor at the end (`focusCursor: 'end'`) for appending while keeping the chip wall visible; `Cmd/Ctrl+K` / `/` selects all (`focusCursor: 'select'`) for quick replacement. At `>= 48rem` (desktop & tablet), EVERY entry point (`Search & Tags ⌘K`, active bar, `Cmd/Ctrl+K`, `/`, sidebar `Search`, or tablet floating capsule) opens the exact same centered Spotlight window (`rounded-2xl` / `1rem`, `720px` wide with `px-6` aligning to the `672px` column spine, `top: clamp(4.5rem, 13dvh, 7.5rem)`, near-opaque neutral achromatic surface with hairline border, soft shadow, and `backdrop-filter: none` so Safari never resamples blur while scaling) over an achromatic frosted `blur(14px)` `::backdrop` veil (no hue tint or `saturate`) while the underlying page & search row stay honestly in place behind the bokeh. Desktop footer carries the single-line monospace syntax hint (`space AND · | OR · ! exclude`) and keyboard hint. On mobile (`< 48rem`), opening via `Tags`, the active bar, or the floating capsule never auto-focuses `#commission-search-input` so the virtual keyboard does not cover the chip wall; tapping the header input focuses normally.
- Featured chips are server-rendered from `computeFeaturedKeywordChips` (`commissionSearchIndex.ts`), the same function the controller runs, so hydration
  seeds its last-rendered key from the chips' `data-keyword` and keeps the nodes; chip clicks are delegated on
  `#search-keyword-list`. A chip tapped before the controller chunk loads is queued by `commissionSearchIsland.ts`,
  which loads the controller at once and passes it `pendingKeyword` (still `from: 'row'`). The chips paint before
  `astro:page-load` mounts the island, so an inline script after the list stores an earlier tap in
  `data-pending-keyword`, which the mount adopts instead of scheduling idle. Only the entry-pool
  fallback is client-rendered, and only then does the row stay `invisible` until filled. The browse chip wall is server-rendered from
  `buildKeywordBrowseGroups` (`@lib/home/keywordBrowseGroups`): characters in sidebar order (active, then archived),
  each with its keywords (aliases collapsed). A keyword naming another listed character (or its
  character alias) is a co-appearance: it renders first as `w/ Name` with `data-browse-scope` and searches both
  characters (`Lucia "Kanaut Nishe"`), because the bare name would return everything of the other character.
  Artists (`buildCreatorBrowseTerms`) close the field: creators across all characters by work count, part suffixes
  folded, each searching its bare name.
  At every width it is one field of chips (scoped CSS; owner ruled 2026-11-01, reversing the earlier mobile-only chip
  field and the desktop type-only hierarchy): the sidebar and the hamburger already list characters to jump to, so the
  panel is filters. A character with terms takes a full row led by its tinted name chip, name-only characters
  (`data-browse-name-only`, set server-side) share rows, and Artists leads its group with a non-interactive tinted
  category chip (quieter type, default cursor, so it does not pass for a character filter). Every row must stay all tinted, one tinted plus outlined, or all outlined, so the tinted/outlined
  contrast must stay obvious in both themes. The Active/Archived labels are `sr-only`; archived characters stay in the
  field. Outlined chips hover like the featured row's chips (`KEYWORD_CHIP_SURFACE_CLASS`); character chips darken their
  tint (the link opacity fade barely shows on a tinted chip, and owner read them as unclickable).
  At `48rem` and up the field splits into two `[data-browse-column]`s, characters | artists at `3fr 2fr`, with 13px
  chips matching the featured row and `0.75rem` rows, inset `1.5rem` on all four sides (owner ruled 2026-11-02: a 1rem top and bottom pressed the chips against the
  frame). The Spotlight width matches the `672px` page column plus `1.5rem` a side (`720px`) so the `px-6` inner rail aligns cleanly with the page column underneath while clearing both sidebars at 1280px.
  Below `48rem` it is a full-screen frosted sheet (not a bottom sheet, which promises swipe-down to dismiss), fading like the hamburger menu (220ms ease-out both
  ways, opacity only: `--ease-enter` is a third done in the first frame, which over a full screen reads as a cut),
  with no separate backdrop. The panel
  locks page scroll with `html:has(#search-browse-popover:popover-open)` (a popover never does, and a drag out of a short list scrolls
  the listing), needs `height: auto` (the UA popover height is `fit-content`) and closes from a bottom-center `×` matching the
  hamburger panel's centered close button (`STYLES.floatingButton`, `bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2`). Below `48rem`, the full-screen frosted backdrop and opacity fade live on `[data-browse-surface]` so `[data-browse-close]` stays opaque from frame 0, morphing `6rem <-> 2.5rem` (or rising as a 40px circle when opened from the first-screen `All` chip under `data-floating-search-visible`) with a `-45deg -> 0deg` icon bloom while `[data-mobile-hamburger-toggle-wrap]` hides via `visibility: hidden` (non-transitioned) for the entire open + `[data-closing]` window so glass surfaces never double up.
  Opening, outside-click light-dismiss, and closing go through `browsePopoverClose.ts` on both desktop and mobile (the X, Esc, outside/backdrop pointerdown, term/suggestion selection, Enter submit): once hydrated, `#search-browse-popover` switches from `auto` to `manual` (restored on teardown) so desktop outside and `::backdrop` clicks also run smooth exit animations in Safari/Firefox (which lack CSS `overlay` transitions). Desktop Spotlight open/close uses pure GPU-composited WAAPI (`transform + opacity` only, no layout properties): `210ms` open (`translateY(-7px) scale(0.978) -> none`, `cubic-bezier(0.22, 1, 0.36, 1)`) and `155ms` unified-layer close (`opacity: 1 -> 0`, `translateY(-4px) scale(0.985)`, `cubic-bezier(0.32, 0.72, 0, 1)`, never fading inner content ahead of the shell) in lockstep with `::backdrop`, while `requestImmediateRecompute` defers by one animation frame during `isClosing()` or strip transition so GPU frames commit cleanly before filtering 400+ cards underneath and `data-closing` freezes inner DOM (`isPanelInnerFrozen`) so the chip wall never flashes mid-exit. The next `beforetoggle` (`open`) or `openPanel` resets and syncs the inner view before frame 0 paints (and reverses mid-flight transitions from computed `transform`/`opacity`). Closed popovers take no pointer events. `#--------Commissions--------` only keeps `min-height: 100dvh` while `#search-browse-popover:popover-open` is active so typing cannot clamp scroll, then collapses cleanly to natural height when closed so 1-match result sets have no trailing empty void.
  The left slot of the mobile floating capsule (`[data-mobile-keyword-trigger="true"]` in `nav/hamburger/MobileHamburgerMenu.astro`) opens it from outside this island, so index
  warm-up (which also starts the index fetch) runs on the popover's `beforetoggle`. The body scrolls inside `[data-search-panel-body]` while `[data-browse-surface]` isolates the mobile full-screen frosted backdrop and opacity fade from `[data-browse-close]`. It sits outside `#search-popular-keywords`, because that row is `invisible` until populated in the entry-pool fallback and `hidden` while a filter is active. A term click closes the popover before applying the query.
- Unified popover positioning: native `popover` does not position or animate itself. Its desktop centered Spotlight positioning (`>= 48rem`), mobile full-screen frosted sheet (`< 48rem`), `::backdrop` veil, and fallback transitions live together in the scoped CSS of `CommissionSearchIsland.astro` (no CSS Anchor Positioning or scroll-dependent mode branching).
  No per-row entrance stagger on the browse popover: it is opened repeatedly while picking tags, so a cascade reads
  as lag (apple.com also cascades only on a cold open). The mobile hamburger menu keeps its stagger.
- Browse popover chip looks and hovers live in the scoped CSS; a color-hover or `transition-colors` utility on these
  buttons overrides it and must stay off.
- Any suggestion, stale or timeline interaction change needs regression test updates.
- Lifecycle: ClientRouter soft navigation never fires `pagehide` and runs bundled module scripts only once. Mount
  through `bindSoftNavMount` (`@lib/astro/softNavMount`) on `astro:page-load` and tear down on `astro:before-swap`.
  A mount that defers work (idle callback, dynamic import) must cancel it in its teardown and check a disposed flag
  after the import resolves.
  The controller keeps every rAF/timer id and cancels them on teardown, and its index `.then`, recompute and
  schedulers check `disposed`: a pass that outlived a soft navigation would filter the next page and `replaceState`
  `?q=` onto it. A failed controller-chunk import resets the island's `loading` and retries on the next chip tap or
  focus inside the search root. Without `requestIdleCallback` the island waits 180 ms (the home deferred-mount
  fallback), not 1 ms, so the controller chunk does not compete with first paint.
- Recompute: immediate requests collapse to one rAF per frame. A request made while a pass runs (a synchronous
  archived reveal notifies the panel-state subscriber mid-pass) reruns it once in the same frame, which is what keeps
  an archived-only keyword filtered on its first painted frame; do not reintroduce a second scheduling call for it.
  Every suggestion-panel close clears the listbox's active option (`listboxCtrl.clear()`, not `reset()`: the closing
  options stay in the DOM until the transition ends) and again when the closed list empties.
  Auto-expanding archived is gated solely by `model.shouldAutoShowArchived` (complete queries: trailing space,
  shared `?q=` load, or exact/masked suggestion match) and remembered per normalized query in `commissionSearchModel.ts`,
  so partial mid-typing queries stay collapsed (showing the dropdown archived notice) and a manual sidebar collapse
  stays collapsed for the same query. Auto-jump to `#commission-search` runs only for an initial `?q=` load, never
  when `scheduleAddressSync()` mirrors typed input into `?q=`.
