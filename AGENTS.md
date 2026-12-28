# AGENTS.md

Commission Index monorepo: Astro 7 public site (`apps/web`), React 19 + Vite 8 admin SPA (`apps/admin`), Cloudflare Worker admin API over remote D1/R2 (`apps/admin-worker`), shared pure domain helpers (`packages/domain`), and shared `@base-ui/react` UI primitives (`packages/ui`).

> **Maintenance rule:** keep `AGENTS.md` files ultra-slim (durable day-1 guardrails + links only); put deep specs, motion contracts, and postmortems in `docs/`. Sync `docs/api-reference.md` and `docs/ai-agent-guide.md` on any `/api/admin/*` change.

## Commands

```bash
pnpm run dev                         # web Astro dev (:4321); offline: pnpm -C apps/web run dev:offline
pnpm run dev:admin                   # worker (:8787, remote D1/R2) + admin Vite (:4174)
pnpm run build / build:all           # build web / build web + admin
pnpm run lint                        # ESLint (incl. Markdown), --max-warnings=0 --cache (CI: pnpm run lint:ci)
pnpm run check                       # Astro check (exports fact-source); offline: pnpm -C apps/web exec astro check .
pnpm run typecheck                   # pnpm -r typecheck + tools tsconfig
pnpm run test                        # Vitest unit tests (all workspaces)
pnpm run test:admin-ui               # Playwright admin frontend (API fixtures, no Worker)
pnpm run test:visual                 # cross-workspace Playwright visual regression (fixture-backed)
```

**Never run pnpm install/lint/typecheck/test/build in parallel in the same checkout** — they race on `node_modules/.pnpm`.

## Workspace Boundaries

- `apps/web` — Static public site (`crystallize.cc`); imports `packages/*` only; keep path aliases in `apps/web/tsconfig.json` and `config/vitest.config.ts` in sync.
- `apps/admin` — Admin SPA (`admin.crystallize.cc`) over `@commission-index/ui` (`@base-ui/react`, zero `@radix-ui/*`); relative imports (no `@/*` alias — do not run `shadcn add` blindly).
- `apps/admin-worker` — Admin API Worker (Cloudflare Zero Trust auth; D1/R2 CRUD + export scripts).
- `packages/domain` — Pure domain helpers (`src/index.ts`); never imports `apps/*`; import instead of re-implementing.
- `packages/ui` — Explicit subpath exports only (zero barrel `index.ts`); `react`/`react-dom` are `peerDependencies`; never imports `apps/*`.
- `scripts/`, `config/`, `test/visual/` — Node 26 (mise) + pnpm 12; `devAdminRemote.ts` `adminPort` matches `apps/admin/package.json`; visual baselines are fixture-only.

## Knowledge Base (`docs/`) — Read Before Editing

- **Public Web (islands, CSS budget, motion, search, analytics):** `apps/web/AGENTS.md`, `docs/web-architecture.md`, `docs/web-listing-architecture-plan.md`
- **Cold-start audit, AgeGate redesign & reusable UI guardrails:** `docs/web-cold-start-agegate-audit.md`, `docs/web-agegate-redesign-postmortem.md`
- **Shared `@commission-index/ui` tokens & signature motion specs:** `docs/ui-system-plan.md`
- **Admin SPA (cropper, forms, `/edit`, Overview, Playwright):** `apps/admin/AGENTS.md`, `docs/admin-architecture.md`, `apps/admin/.impeccable.md`
- **Admin Worker (`/api/admin/*`, D1 migrations, R2 export/sync scripts):** `apps/admin-worker/AGENTS.md`, `docs/admin-worker-reference.md`, `docs/api-reference.md`, `docs/ai-agent-guide.md`
- **GitHub Actions CI, `protect-master` ruleset & deploy caches:** `.github/AGENTS.md`, `docs/ci-deploy-reference.md`
- **Vitest/jsdom/Playwright, config, pnpm/TS6/Vite8, Cloudflare, R2, D1:** `docs/agent-reference.md`
- **Verified open backlog:** `docs/open-issues.md`

## Always-On Guardrails

- **Toolchain:** Node 26 + pnpm 12; Vite 8/Rolldown (`build.rolldownOptions`); stay on TS 6.x until `@astrojs/check` + `typescript-eslint` support TS 7; do not switch to `vite-plus` / `oxlint` / `oxfmt`. Target workspaces with `pnpm -C <dir> run <script>`.
- **Search matcher (`packages/domain/src/search.ts`):** JS `\b` is ASCII-only — add boundaries only on ASCII word sides so CJK/kana match as substrings; `|` separates AND-groups; date tokens (`date_y_*`/`date_ym_*`) match strictly; ASCII words use exact/prefix/masked + Damerau-Levenshtein (length >= 4, incl. word-start prefixes & 2-char-anchored subsequences) and skip flat-string Fuse fallback.
- **Public privacy & static isolation:** `Hidden: true` originals stay out of Astro's module graph (`hidden-source-image-stub`); `/admin` and `/api/admin/*` must return `404` on public deploy.
- **Admin & shared UI gate:** edits under `apps/admin/src/**`, `apps/admin/test/**`, or `packages/ui/**` must pass `pnpm run test:admin-ui` and `pnpm exec playwright test -c config/playwright.config.ts --project admin`.
- **Independent review gate (large changes):** large/multi-file changes MUST get a context-free review from a higher-tier model (default: `gpt-6.3-astra` medium via Codex; high only for migrations/security/major refactors) by pasting `git diff` directly; resolve blocking/important findings (re-check fix diff at low reasoning) before opening/pushing a PR.
- **Shipping default (standing auth):** once feature-branch changes pass local checks + review gate, push, create a non-draft PR to `master`, and enable squash auto-merge (`pull_request_merge` `method: "squash", auto: true`) without extra confirmation (unless told to hold/draft). Squash-merge directly if required checks are already green.
- **Commits:** `type(scope): short imperative summary` (lowercase, <72 chars; `feat|fix|docs|refactor|chore|test|style|perf|build|ci|revert|data`).
