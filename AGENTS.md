# AGENTS.md

Guidance for coding agents working in Commission Index (pnpm monorepo: Astro 7 public site, React 19 admin SPA, Cloudflare Worker admin API over remote D1/R2). Nested `AGENTS.md` files add per-directory rules.

> **Maintenance rule:** update this file, `docs/agent-reference.md`, or nested `AGENTS.md` in the same change when architecture, contracts, or non-obvious behavior change; update `docs/api-reference.md` and `docs/ai-agent-guide.md` on any `/api/admin/*` change. Record only durable mistake-preventing rules (no history narration or separate lessons/todo files).

## Commands

```bash
pnpm run dev                         # web Astro dev (:4321); offline: pnpm -C apps/web run dev:offline
pnpm run dev:admin                   # worker (:8787, remote D1/R2) + admin Vite (:4174)
pnpm run build / build:all           # build web / build web + admin
pnpm run lint                        # ESLint (incl. Markdown), --max-warnings=0 --cache (uncached CI: pnpm run lint:ci)
pnpm run check                       # Astro check (exports fact-source); offline: pnpm -C apps/web exec astro check .
pnpm run typecheck                   # pnpm -r typecheck + tools tsconfig
pnpm run test                        # Vitest unit tests (all workspaces)
pnpm run test:admin-ui               # Playwright admin frontend (API fixtures, no Worker)
pnpm run test:visual                 # cross-workspace Playwright visual regression (fixture-backed)
pnpm run web:fact-source:export      # read-only D1/R2 -> apps/web/generated/*
pnpm run web:fact-source:sync-images # fetch missing source images per manifest
```

**Never run pnpm install/lint/typecheck/test/build in parallel in the same checkout** — they race on `node_modules/.pnpm` and cause fake `.bin` ENOENT / `workerd` errors.

## Workspace Layout & Boundaries

- `apps/web` — Astro 7 + Tailwind 4 static public site (`crystallize.cc`): zero-hydration static Astro listing + `@astrojs/react` `client:idle` islands over `@commission-index/ui` + vanilla TS DOM effectors. Imports from `packages/*` only. Path aliases in `apps/web/tsconfig.json` and `config/vitest.config.ts` must stay in sync.
- `apps/admin` — React 19 + Vite 8 SPA (`admin.crystallize.cc`) over `@commission-index/ui` (`@base-ui/react`, zero `@radix-ui/*`). Reaches data only via `apps/admin-worker`. Uses relative imports (no `@/*` alias — do not run `shadcn add` blindly).
- `apps/admin-worker` — Cloudflare Worker CRUD over D1/R2; production auth is Cloudflare Zero Trust.
- `packages/domain` — pure shared domain helpers (`src/index.ts`: keyword aliases, popular keywords, D1 links parsing, search matcher, date/UUID helpers). Never imports from `apps/*`; import instead of re-implementing.
- `packages/ui` — shared `@commission-index/ui` component library (`@base-ui/react`, `@tabler/icons-react` `stroke={1.8}`, `class-variance-authority`, `clsx`, `extendTailwindMerge` aware of `text-2xs`/`text-caption` at `@commission-index/ui/cn`, Web-led `#ffffff`/`#171717` neutral `oklch` theme and `menu-glass` at `@commission-index/ui/styles/theme.css`). Explicit subpath exports only (zero barrel `index.ts`); `react`/`react-dom` are `peerDependencies`; never imports from `apps/*`; `apps/admin/src/styles/globals.css` scans `packages/ui/src/**/*.{ts,tsx}`, while `apps/web/src/styles/globals.css` uses `source('../')` + explicit `@source` entries for only the `packages/ui` files Web imports (guarded by `apps/web/src/styles/globals.test.ts`) to keep Web's inlined `<head>` CSS inside TCP IW10.
- `scripts/` & `config/` — Node 26 (mise) + pnpm 12; `.ts` scripts checked by `typecheck:tools`; `devAdminRemote.ts` `adminPort` must match `apps/admin/package.json`.
- `test/visual/` — committed cross-workspace Playwright baselines (fixture-only, never refreshed from live data).

## On-Demand Reference Routing

Read the relevant owner file **before** editing that area (do not guess from memory):

- **Home listing, React islands, archived toggle, `/search/*`, Astro CSP/i18n:** `apps/web/AGENTS.md`
- **Admin UI, visual specs, design tokens:** `apps/admin/AGENTS.md`, `apps/admin/.impeccable.md`
- **Unified UI system & `@commission-index/ui` contracts:** `docs/ui-system-plan.md`
- **`/api/admin/*` endpoints, D1/R2 worker, export scripts:** `apps/admin-worker/AGENTS.md`, `docs/api-reference.md`, `docs/ai-agent-guide.md`
- **GitHub Actions CI, `protect-master`, deploy composite:** `.github/AGENTS.md`
- **Vitest/jsdom/Playwright rules, config layout, pnpm/TS6/Vite8/build scripts, Cloudflare deploy, R2 image pipeline, D1 migrations:** `docs/agent-reference.md`
- **Verified open backlog:** `docs/open-issues.md`

## Always-On Guardrails

- **Bundler & Toolchain:** Node 26 + pnpm 12; Astro/admin use Vite 8/Rolldown (`build.rolldownOptions`). Keep TS on 6.x until `@astrojs/check` and `typescript-eslint` support TS 7. Do not switch to `vite-plus` / `oxlint` / `oxfmt`. Target workspaces with `pnpm -C <dir> run <script>`.
- **Search matching (`packages/domain/src/search.ts`):** JS `\b` is ASCII-only — never wrap user terms in `\b…\b` (add boundaries only on ASCII word sides so CJK/kana match as substrings); `|` separates AND-groups on strict, word-fuzzy and Fuse paths; date tokens (`date_y_*` / `date_ym_*`) match strictly; ASCII word tokens use exact/prefix/masked matching plus word-level Damerau-Levenshtein (length >= 4, including word-start fuzzy prefixes and 2-char-anchored subsequences like `saza` -> `saizenrian` in both entry matching and suggestions) and skip flat-string Fuse fallback (Fuse stays for CJK/quoted/punctuated queries) so mid-word substrings never trigger false matches.
- **Public privacy & static isolation:** `Hidden: true` originals stay out of Astro's module graph (`hidden-source-image-stub`); `/admin` and `/api/admin/*` must return 404 on the public deployment.
- **Local Hooks (`prek`):** pre-commit runs `pnpm install --frozen-lockfile` (when `package.json`/`pnpm-lock.yaml` change) + `lint-staged`; pre-push runs `lint`, `typecheck`, `test`. Never put tracked files rewritten by `lint-staged` under unanchored directory ignore rules.
- **Admin & shared UI changes:** edits under `apps/admin/src/**`, `apps/admin/test/**`, or `packages/ui/**` must pass `pnpm run test:admin-ui` and `pnpm exec playwright test -c config/playwright.config.ts --project admin`.
- **Independent review gate (large changes):** any large or multi-file implementation change (new features, cross-module UI/lifecycle/API edits, or refactors) MUST undergo a fast, context-free independent review by a fresh higher-tier review model (default: `gpt-6.3-astra` at medium reasoning via Codex, or the corresponding top-tier review model when unavailable) before opening or updating a PR; refuse to open or push a PR for such changes without completing that review and resolving its blocking/important findings. Keep reviews lean: default to medium reasoning (reserve high reasoning for migrations, security boundaries, or major refactors), paste the text `git diff` directly into the prompt instead of asking it to read every file or inspect screenshots by default, and run any follow-up re-check only on the fix diff at low reasoning (e.g., `gpt-6.3-astra` at low reasoning).
- **Shipping & PR auto-merge default (standing auth):** once feature-branch changes pass local verification and any required independent review gate (and are ready to ship or the user asks to commit/push), automatically push the branch, create a non-draft PR to `master` (if none exists), and enable squash auto-merge (`pull_request_merge` with `method: "squash", auto: true`, or `gh pr merge <PR> --auto --squash`) without asking for extra confirmation — unless the user explicitly asks to hold, stay local, or open a draft. Re-enable auto-merge after pushes/conflict fixes that clear it; if required checks (`Validate & Build`) are already green (`CLEAN`), squash-merge directly.

## Commit Convention

`type(scope): short imperative summary` (lowercase, <72 chars). Allowed types: `feat`, `fix`, `docs`, `refactor`, `chore`, `test`, `style`, `perf`, `build`, `ci`, `revert`, `data`.
