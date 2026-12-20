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
- First-screen strip (`#commission-search`): swaps cleanly in place between the idle single-row discovery strip (`#search-popular-keywords`: unified `#search-browse-trigger` with `Search & Tags ⌘K` on desktop / `Tags` on mobile + server-rendered featured chips `#search-keyword-list`) and the active filter strip (`#search-active-bar`: inverted active pill `#search-active-edit` + `#search-clear`, `#search-add-filter`, match count `#search-active-count`, and `#search-copy-url`). There is no permanent first-screen `<input>` or separate `?` syntax help popover.
- Unified Search + Tags panel (`#search-browse-popover`): houses both the Apple-style borderless `#commission-search-input` header and the scrollable body that switches between `[data-browse-sections]` (the `3fr 2fr` desktop / single-field mobile Characters + Co-appearance `w/` + Tags | Artists chip wall) and in-flow `#search-suggestion-list` live suggestions when actively typing (`isTypingInPanel`). Opening with an existing filter keeps the chip wall immediately clickable for 1-click tag switching until the user types or opens via `#search-add-filter`. Desktop anchors below `#commission-search` (`anchor-name: --search-column`) on screen 1 and switches to centered Spotlight mode (`data-search-panel-mode="spotlight"`, with subtle `::backdrop`) when triggered mid-page via `Cmd/Ctrl+K`, `/`, or sidebar Search. Desktop footer carries the single-line monospace syntax hint (`space AND · | OR · ! exclude`) and keyboard hint. On mobile (`< 48rem`), opening via `Tags` or the floating capsule never auto-focuses `#commission-search-input` so the virtual keyboard does not cover the chip wall; tapping the header input focuses normally.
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
  At `48rem` and up the field splits into two `[data-browse-column]`s, characters | artists at `3fr 2fr`, with 12px
  chips (between the row's 11px and the panel's 14px; owner found both too small and too large there) and `0.75rem`
  rows, inset `1.5rem` on all four sides (owner ruled 2026-11-02: a 1rem top and bottom pressed the chips against the
  frame). The popover spans the page column (`anchor(--search-column)` on `#commission-search`) plus `1.5rem` a side:
  owner ruled a flush edge unattractive and wider covering the sidebars, and the overhang clears both at 1280px
  (61px left, 41px right). At 1280x800 the field is 432px against the `min(70dvh, 34rem)` cap, so it does not scroll;
  if it outgrows the cap, rebalance the column ratio before widening. It stays an anchored popover, not a modal: it
  filters the listing under it and is opened repeatedly, so the page stays visible.
  Below `48rem` it is a full-screen panel headed by a 28px "Tags" title (`browseKeywordsTitle`, `aria-hidden`: the
  dialog's `aria-label` names it), not a bottom sheet
  (a sheet promises swipe-down to dismiss, which is not built), fading like the hamburger menu (220ms ease-out both
  ways, opacity only: `--ease-enter` is a third done in the first frame, which over a full screen reads as a cut),
  with no backdrop or page curtain; wider screens get an anchored popover, so the search row stays crisp. The panel
  locks page scroll with `html:has(#search-browse-popover:popover-open)` (a popover never does, and a drag out of a short list scrolls
  the listing), needs `height: auto` (the UA popover height is `fit-content`) and closes from a bottom-center `×` matching the
  hamburger panel's centered close button (`STYLES.floatingButton`, `bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2`). Below `48rem`, the full-screen frosted backdrop and opacity fade live on `[data-browse-surface]` so `[data-browse-close]` stays opaque from frame 0, morphing `6rem <-> 2.5rem` (or rising as a 40px circle when opened from the first-screen `All` chip under `data-floating-search-visible`) with a `-45deg -> 0deg` icon bloom while `[data-mobile-hamburger-toggle-wrap]` hides via `visibility: hidden` (non-transitioned) for the entire open + `[data-closing]` window so glass surfaces never double up.
  Closing goes through `browsePopoverClose.ts` (the X, Esc on the document, a term click): WebKit has no `overlay`
  and cuts a closing popover to `display: none` on its first frame (Safari 27.2), so `[data-browse-surface]` fades out while still
  open under `data-closing` and hides when that opacity transition ends. Do not hide it directly or let the X's
  `popovertarget` run (its click is cancelled); a native close mid-fade only resets the state. Closed popovers take
  no pointer events, because Chromium keeps them in the top layer for the exit transition.
  The left slot of the mobile floating capsule (`[data-mobile-keyword-trigger="true"]` in `nav/hamburger/MobileHamburgerMenu.astro`) opens it from outside this island, so index
  warm-up (which also starts the index fetch) runs on the popover's `beforetoggle`. On tablet portrait (`48rem <= width < 64rem`), when scrolled past `#commission-search` and opened from the capsule (not Spotlight mode), `#search-browse-popover` pins above the bottom-center capsule instead of anchoring to the offscreen strip. The body scrolls inside `[data-search-panel-body]` while `[data-browse-surface]` isolates the mobile full-screen frosted backdrop and opacity fade from `[data-browse-close]`. It sits outside `#search-popular-keywords`, because that row is `invisible` until populated in the entry-pool fallback and `hidden` while a filter is active. A term click closes the popover before applying the query.
- Unified popover positioning: native `popover` does not position or animate itself. Its anchor positioning (`--search-column`), Spotlight fixed mode (`[data-search-panel-mode="spotlight"]`), 8px gap, collision fallbacks and transitions live together in the scoped CSS of `CommissionSearchIsland.astro`. Without CSS anchor support, keep the centered `m-auto` fallback.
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
