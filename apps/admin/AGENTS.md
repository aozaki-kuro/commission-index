# admin

React 19 + Vite 8 admin SPA (`admin.crystallize.cc`). Read [`docs/admin-architecture.md`](../../docs/admin-architecture.md), [`apps/admin/.impeccable.md`](./.impeccable.md), and [`docs/ui-system-plan.md`](../../docs/ui-system-plan.md) before editing; API contracts live in [`docs/admin-worker-reference.md`](../../docs/admin-worker-reference.md) and [`docs/api-reference.md`](../../docs/api-reference.md).

## Non-Negotiable Guardrails

- **Boundaries & navigation:** talk only to `apps/admin-worker` via `ADMIN_API_BASE_URL` (routes rooted at `/`); every in-app link uses client-side history navigation (never native `<a href>`).
- **UI primitives & tokens:** use `@commission-index/ui` (`@base-ui/react`, zero `@radix-ui/*`), Web-led `#ffffff`/`#171717` neutral `oklch` palette (no `#000000` canvas), `focus-visible:outline-2 outline-offset-2` (never `ring-*` or `outline-none`), `@tabler/icons-react` `stroke={1.8}`, and `pointer-coarse:min-h-11` / `pointer-coarse:size-11` on sub-44px controls.
- **Lazy cropper & modal discipline:** forms import only `LazyImageCropDialog` (never static `ImageCropDialog`); never read Cropper geometry before `image.$ready()`; scope modal selectors to `[role="dialog"]:not([data-slot="toast-root"])` (Base UI `ToastRoot` renders `role="dialog"`).
- **Data & testing gates:** never infer work-group links or test `links === ''` for unpublished works (`parseCommissionLinks(row.links).length === 0`); run `pnpm run test:admin-ui` and `pnpm exec playwright test -c config/playwright.config.ts --project admin` serially after builds (never edit/build while Playwright runs).
