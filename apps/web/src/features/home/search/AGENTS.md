# home/search

Afterlight full-paper Find & Index `<dialog closedby="any">` overlay (`SearchSpotlightIsland.tsx` + `SearchSpotlightDialog.tsx`, wrapped by `CommissionSearchIsland.astro` with `client:home="search"`) and pure TS search model helpers.

## Rules

- Pure logic modules (`commissionSearchIndex.ts`, `commissionSearchModel.ts`, `searchQueryHelpers.ts`) must not read `window`/`document`; filtering flows declaratively through `homeUiStore` (`matchedPublicIds`, `visibleSectionIds`, `hasActiveSearch`, `searchIndexStatus`, `hiddenArchivedMatchedCount`) to `CommissionListView` and `afterlightChromeClient`.
- Keep one state owner (`SearchSpotlightIsland.tsx` bridged to `homeUiStore`), and delegate all query matching to `@lib/search` (`@commission-index/domain`).
- Split focus on open: `Index` / desktop spine `147` (`focusInput: false`) focuses the `<dialog>` container so mobile software keyboards never pop unexpectedly; `Find` / `Cmd+K` / `/` (`focusInput: true`) focuses the underline `<input type="search">`.
- Top-layer transitions use CSS `@starting-style` + `transition-behavior: allow-discrete` + `overlay`, with `paperDialogTransition.ts` (`supportsTopLayerExit()` + `data-closing` + Safari light-dismiss fallback). Never lock scroll via `overflow: hidden` on `html`/`body` (use `overscroll-behavior: contain` on `dialog:modal` and `dialog::backdrop`).
- Never use `·` or `･` middle dots anywhere in search labels or syntax hints; resolve localized copy from `../i18n/homeSearchControls.ts`.
- Index / Fuse / list-hydration failures surface recoverable retry controls without clearing visible SSR listings.
