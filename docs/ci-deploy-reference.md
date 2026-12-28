# CI, Branch Protection & Deploy Reference (`.github/`)

On-demand technical reference for GitHub Actions workflows, the `protect-master` ruleset, release locks, and cache isolation.

---

## 1. CI Topology (PR Validation & `master` Releases)

1. **Parallel validation jobs:** `Lint` (uncached `pnpm run lint:ci`), `Typecheck & Build`, `Unit Tests`, and PR-only `Admin UI Tests`, aggregated by `Validate & Build` (required check).
   - `Admin UI Tests` runs `apps/admin/playwright.ui.config.ts` (API fixtures, no credentials) at `--workers=2` against `vite preview`, installs only Chromium headless shell (`playwright install chromium --only-shell`, no `apt-get --with-deps`), and caches `~/.cache/ms-playwright` by `@playwright/test` version (`playwright-chromium-shell-${{ runner.os }}-<version>`, warmed on `push: master` at the end of `Lint` via `lookup-only: true` check, with PR fallback save). Runs on PRs only.
2. **Shared setup (`.github/actions/setup`):** `actions/setup-node` + `pnpm/setup@v3` (`node-version-file: false`, `cache: true`, `require-lockfile: true`). Every job except `Lint` and `rebuild` passes `save-cache: 'false'` to avoid duplicate store-cache writes on one push.
3. **Offline fixture `Typecheck & Build`:** Writes `webVisualFixture.ts` via `writeOfflineFactSource.ts` into `FACT_SOURCE_DIR=generated-fixture`; on PRs sets `FACT_SOURCE_PLACEHOLDER_IMAGES=1` so `check:astro` and fixture `astro build` run without production credentials, then builds admin. Post-build PR assertions verify `apps/web/dist` contains zero commit SHAs and zero `Hidden: true` artwork images or `publicId`s (while requiring at least one public image).
4. **Direct `master` deploy dependencies:** `web` and `admin` deploy jobs depend directly on `lint`, `typecheck-build`, and `unit-tests` (which always run on `push: master`), avoiding `Validate & Build` runner cold-start delay while keeping `Validate & Build` running in parallel for PR gating and `rebuild.yml` validation reuse. Never switch them back to `needs: build` without `always() && !cancelled() && needs.build.result == 'success'` (or skipped PR-only `admin-ui` would cascade-skip deploys).
5. **Composite web deploy (`.github/actions/deploy-web-snapshot`):** Shared by `ci.yml` (`web` job, `validate-code: false`) and `rebuild.yml` (`validate-code: true`). Kept as a composite action (not reusable workflow) so job-level `concurrency` (`release-web-production`) spans the entire `export -> deploy -> smoke` window. Cloudflare secrets are passed explicitly via `with:` inputs.
   - Runs `check:astro` inside the lock only when `validate-code == 'true'` and upstream `Validate & Build` was not already reused.
   - Checks current `master` SHA before export and before deploy; stale candidates exit `success` with a step summary + `::notice::` citing the superseding SHA.
6. **Post-deploy smoke check (`deployed=true`):** Derives production origin from `apps/web/wrangler.jsonc` route `pattern` and asserts `404` on `/admin`, `/admin/aliases`, `/api/admin/bootstrap`, `/api/admin/health` plus `/build-info.json` `dataRevision === WEB_BUILD_CACHE_TOKEN` (up to 6 linear-backoff attempts, `10 s` timeout each). Runs _after_ cache save so transient smoke failures do not block cache writes.
7. **Job timeouts (`timeout-minutes`):** `lint` 10, `typecheck-build` 15, `unit-tests` 15, `admin-ui` 15, `build` 5, `web` 30, `rebuild` 35, `admin` 10.
8. **Renovate:** Pins third-party GitHub Actions to commit digests via `helpers:pinGitHubActionDigests` (do not hand-edit SHAs; minor/patch/digest automerge rules cover them).

---

## 2. `master` Protection (Ruleset `protect-master`, id `24860148`)

Configured in GitHub Settings → Rules (not versioned in code; verify via `gh api repos/{owner}/{repo}/rulesets`):

- Blocks branch deletion and non-fast-forward pushes; requires PR (`0` required approvals for single-maintainer repo) and required check **`Validate & Build`** (`strict_required_status_checks_policy: false`).
- Repo admin bypass is `pull_request` mode only — **never push directly to `master`**.
- Repo enables `allow_auto_merge` and `delete_branch_on_merge`. Default shipping flow: open non-draft PR and enable squash auto-merge (or squash-merge directly if `Validate & Build` is already green).
- Required check context must match `ci.yml`'s `build` job `name:` verbatim.
- `Web — Snapshot & Deploy` and `Admin — Deploy` run only on `push: master` and must **never** be added as required checks (would deadlock PRs).
- `GITHUB_TOKEN` has no bypass: workflows must never push directly to `master`.

---

## 3. Cache Isolation & Deploy Gotchas

- **Concurrency groups:** `ci.yml` Web and `rebuild.yml` share `release-web-production` (exporting fresh data inside the lock so queued runs never overwrite newer deploys); Admin uses `release-admin-production`.
- **Never skip `web` or `admin` deploy by `before..sha` single-push path diff:** Combined with stale-candidate skipping, a web commit superseded by an immediately following admin-only commit would drop the web deploy.
- **Inline Node scripts importing `@commission-index/*`:** Bare specifiers resolve from `cwd`; set `working-directory` to a workspace package declaring the dependency (e.g. `apps/admin-worker`).
- **Source-image cache (`web-source-images-v2-vis-<hash>`):** Scoped exclusively to `deploy-web-snapshot` under `release-web-production`. Keyed on visible (`Hidden == false`) `relativePath` + `sha256` hash so text-only updates skip re-uploading ~41 MB. Prunes non-allowlisted / `Hidden: true` images _after_ deploy (frozen snapshot check hashes everything pre-deploy) and skips save on exact key hit or failed deploy. Reused bytes are always re-verified against D1 snapshot `size`/`sha256`. Bump key prefix when changing cache contents.
- **Astro optimized assets cache (`web-astro-assets-v1-<pipeline-hash>-<assets-hash>`):** Caches `apps/web/.astro/assets`, isolated by `pipeline-hash` (`astro.config.ts` Sharp params + `astro`/`sharp` versions). Post-deploy prunes `.astro/assets` to files actually emitted in `apps/web/dist/_astro/` (excluding deleted/hidden works and retired widths) and saves by pruned filename-list hash (skipping save when unchanged).
