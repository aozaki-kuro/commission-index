# Shared `@commission-index/ui` & Admin UI System (`packages/ui`, `apps/admin`)

Reference specification for `@commission-index/ui` (`packages/ui`) and its consumer `apps/admin` (`admin.crystallize.cc`).

> **Scope note:** Public Web (`apps/web`, `crystallize.cc`) uses its own editorial exhibition design system (**Afterlight / 光の余白**) documented in [`docs/web-design-system.md`](./web-design-system.md) and [`docs/web-architecture.md`](./web-architecture.md). This document governs **`packages/ui`** and **`apps/admin`** exclusively.

Related docs:

- Admin SPA architecture & workflows: [`docs/admin-architecture.md`](./admin-architecture.md), [`apps/admin/AGENTS.md`](../apps/admin/AGENTS.md), [`apps/admin/.impeccable.md`](../apps/admin/.impeccable.md)

---

## 1. Package Architecture (`packages/ui`)

- Built on **`@base-ui/react`** (`shadcn/ui` `base-nova` primitive pattern) + `@tabler/icons-react` (`stroke={1.8}`) + `class-variance-authority` + `clsx` + `extendTailwindMerge`.
- **Zero `@radix-ui/*` dependencies** across `packages/ui` and `apps/admin`.
- **Explicit subpath exports only** (`@commission-index/ui/<component>`, zero barrel `index.ts`) so bundlers tree-shake cleanly.
- **Peer dependencies:** `react` and `react-dom` (`^19.3.1`) stay `peerDependencies` so workspaces share a single React 19 runtime; modules must remain SSR-safe (no top-level `window`/`document` reads).

### Subpath Inventory

| Subpath                                  | Base Primitive                       | Purpose in `apps/admin`                                                                                                                                                                                                            |
| :--------------------------------------- | :----------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `./styles/theme.css`                     | Tailwind v4 `@theme` + CSS vars      | Achromatic `oklch` `gray-*`, semantic variables, `menu-glass`, motion tokens, focus outline                                                                                                                                        |
| `./cn`                                   | `clsx` + `extendTailwindMerge`       | Merge helper aware of `text-2xs` and `text-caption` font-size tokens                                                                                                                                                               |
| `./button`                               | `@base-ui/react/button`              | Variants (`default`, `secondary`, `outline`, `ghost`, `destructive`, `ghost-destructive`, `link`, `unstyled`); sizes (`default` `h-9`, `sm` `h-8`, `xs` `h-7`, `lg` `h-10`, `icon*`, `none`) with `pointer-coarse:` 44px expansion |
| `./input`, `./input-group`, `./textarea` | `@base-ui/react/input`               | `h-9` (`sm:text-sm text-base`), `focus-visible:outline-2`, `aria-invalid` border states                                                                                                                                            |
| `./field`                                | `@base-ui/react/field` + `/fieldset` | `FieldGroup`, `Field`, `FieldLabel`, `FieldDescription`, `FieldError`, `FieldSet`, `FieldLegend`                                                                                                                                   |
| `./dialog`                               | `@base-ui/react/dialog`              | Variants: `default` (Create/Edit & CharacterManager centered modals), `crop` (scale-free open for `ImageCropDialog`), `spotlight`, `fullscreen-menu`                                                                               |
| `./alert-dialog`                         | `@base-ui/react/alert-dialog`        | Delete & dirty-form discard confirmations (`ConfirmAlertDialog`, `z-80`)                                                                                                                                                           |
| `./popover`                              | `@base-ui/react/popover`             | Anchored `menu-glass` popovers (`AliasSuggestionPopover`, DatePicker container)                                                                                                                                                    |
| `./dropdown-menu`                        | `@base-ui/react/menu`                | Overflow toolbar action menus (`[ ⋯ ]`)                                                                                                                                                                                            |
| `./select`                               | `@base-ui/react/select`              | Character filter, form character select, work-group part picker                                                                                                                                                                    |
| `./combobox`                             | `@base-ui/react/combobox`            | Autocomplete listbox & creator/keyword suggestion inputs                                                                                                                                                                           |
| `./tabs`                                 | `@base-ui/react/tabs`                | `variant="line"` and `variant="segmented"` (Overview, Aliases, Featured views)                                                                                                                                                     |
| `./toggle`, `./toggle-group`             | `@base-ui/react/toggle*`             | Two-state toggle buttons & roving-focus toggle groups (`ToggleGroupContext`)                                                                                                                                                       |
| `./toolbar`                              | `@base-ui/react/toolbar`             | Roving-focus action toolbars                                                                                                                                                                                                       |
| `./collapsible`                          | `@base-ui/react/collapsible`         | Collapsible disclosure panels                                                                                                                                                                                                      |
| `./checkbox`, `./switch`                 | `@base-ui/react/checkbox` / `switch` | Hidden toggle, Part opt-in, overflow crop options                                                                                                                                                                                  |
| `./calendar`                             | `react-day-picker` + `./popover`     | `CommissionDateField` (roving tabindex, local-today recompute on open)                                                                                                                                                             |
| `./toast`, `./alert`                     | `@base-ui/react/toast`               | Top-right `z-90` transient toasts (`data-slot="toast-root"`) & inline `DialogNoticeSlot` alerts                                                                                                                                    |
| `./badge`, `./separator`, `./skeleton`   | Semantic primitives                  | Tag chips (`Badge variant="chip"`), section dividers, loading skeletons                                                                                                                                                            |

---

## 2. Design Tokens & Visual Language (`packages/ui/src/styles/theme.css`)

### 2.1 Achromatic Neutral Scale (`oklch(L% 0 0)`)

Pure achromatic neutrals with zero cool/blue tint drift (retiring Admin's legacy `#000000` pitch-black background):

- `gray-50` `oklch(98.5% 0 0)` · `gray-100` `oklch(97% 0 0)` · `gray-200` `oklch(92.2% 0 0)` · `gray-300` `oklch(87% 0 0)` · `gray-400` `oklch(70.8% 0 0)` · `gray-500` `oklch(55.6% 0 0)` · `gray-600` `oklch(43.9% 0 0)` · `gray-700` `oklch(37.1% 0 0)` · `gray-800` `oklch(26.9% 0 0)` · `gray-900` `oklch(20.5% 0 0)` (`#171717` dark canvas) · `gray-950` `oklch(14.5% 0 0)`.
- **Canvas & Surfaces:** Light `--background: #ffffff` with `gray-50` / `gray-200` hairlines; Dark `--background: #171717` (`gray-900`) with stepped `oklch(23.5% 0 0)` elevated cards/modals and `gray-800` / `white/10` hairlines.
- **Actions:** Primary uses `gray-900` + `white` (light) / `gray-100` + `gray-950` (dark). Destructive is reserved strictly for delete/error states.
- **Floating Material (`menu-glass`):** `rounded-xl border border-gray-200/80 bg-white/80 shadow-[0_10px_30px_rgba(0,0,0,0.12)] backdrop-blur-xl dark:border-gray-800 dark:bg-gray-900/80` (with `@media (prefers-reduced-transparency: reduce)` opaque fallback; never `backdrop-saturate-*`).

### 2.2 Typography, Sizing & Focus Rules

- **Fonts:** `--font-sans` (`IBM Plex Sans` + `tabular-nums` for metrics/IDs/dates) and `--font-mono` (`Berkeley Mono` / monospace for code, slugs, and keyboard hints). Custom type tokens: `--text-2xs: 11px` and `--text-caption: 0.8125rem` (`13px`).
- **Control Proportions + Touch Expansion:**
  - Desktop fine-pointer controls: `36px` (`h-9`) default, `32px` (`h-8`) compact (`sm`), `28px` (`h-7`) inline (`xs`).
  - Coarse-pointer touch accessibility: controls under `44px` expand via `pointer-coarse:min-h-11` (icon buttons expand **both axes** via `pointer-coarse:size-11` or `48px` `::after` hit target).
  - Mobile focusable inputs (`< 40rem`) stay `text-base` (`16px`) to prevent iOS Safari auto-zoom.
- **Focus Rule:** `focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-500 dark:focus-visible:outline-gray-400`. Never use `ring-*` halos, and **never** pair `outline-none` with `focus-visible:outline-2`.

---

## 3. Admin Modal & Tooling Guardrails

- **Centered Dialogs (not side Sheets):** `CommissionSheetDrawer` (`sm:max-w-3xl sm:max-h-[85dvh]`) and `CharacterManagerDialog` (`sm:max-w-xl sm:max-h-[85dvh]`) render as centered `@commission-index/ui/dialog` modals (`h-dvh` below `sm`), intercepting dirty-form discards across close button, backdrop, and `Escape` via Base UI `onOpenChange(open, eventDetails)` + `ConfirmAlertDialog` (`z-80`).
- **Scale-free Cropper Modal:** `ImageCropDialog` uses `Dialog variant="crop"` (zero open scale animation so `ImageCropWorkspace` measures exact container geometry immediately) and Base UI `onOpenChangeComplete(open)` with a `closeSessionRef` guard.
- **Playwright Toast vs. Modal Selectors:** Because Base UI `ToastRoot` carries `role="dialog"`, Admin Playwright modal assertions must scope to `[role="dialog"]:not([data-slot="toast-root"])`.
- **Tailwind `@source` & `extendTailwindMerge`:** `apps/admin/src/styles/globals.css` declares `@source '../../../../packages/ui/src/**/*.{ts,tsx}';`. `packages/ui/src/lib/cn.ts` extends `tailwind-merge` with `font-size: [{ text: ['2xs', 'caption'] }]` so `cn('text-caption text-gray-600', 'text-gray-900')` preserves `text-caption`.
- **Vitest & ESLint Isolation:** `config/vitest.config.ts` runs `*.test.tsx` in the `ui-tsx` project (`isolate: true`) to prevent Base UI portal leakage across workers; `config/eslint.config.ts` applies React lint rules across `packages/ui`, `apps/admin`, and `apps/web`.
- **Verification Gate:** Any edit under `packages/ui/**` or `apps/admin/{src,test}/**` must pass `pnpm run test:admin-ui` and `pnpm exec playwright test -c config/playwright.config.ts --project admin`.
