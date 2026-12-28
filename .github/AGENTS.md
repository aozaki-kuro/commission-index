# .github

GitHub Actions CI and release workflows. Read [`docs/ci-deploy-reference.md`](../docs/ci-deploy-reference.md) before editing workflows, caches, or deploy actions.

## Non-Negotiable Guardrails

- **`protect-master` ruleset:** `master` requires PR + required check **`Validate & Build`** (exact job `name:`); never push directly to `master`, never make `Web — Snapshot & Deploy` / `Admin — Deploy` required checks, and never let `GITHUB_TOKEN` push `master`.
- **Deploy correctness:** keep `web`/`admin` deploy jobs depending directly on `lint`, `typecheck-build`, and `unit-tests` (do not depend on `build` without guarding skipped PR-only `admin-ui`); never skip `web` or `admin` deploys by single-push `before..sha` path diffs.
- **Caches & locks:** `ci.yml` Web and `rebuild.yml` share `release-web-production` via composite `.github/actions/deploy-web-snapshot`; prune `Hidden: true` / unused files from image & `.astro/assets` caches _after_ deploy; Renovate pins action digests (do not hand-edit SHAs).
