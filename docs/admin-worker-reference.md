# Admin Worker & Export Scripts Reference (`apps/admin-worker`)

On-demand technical reference for the Cloudflare Worker admin API (`apps/admin-worker`) and D1/R2 export, sync, and orphan scripts (`apps/admin-worker/scripts/`).

Related docs:

- API contract & agent guide (must stay in sync on any `/api/admin/*` change): [`docs/api-reference.md`](./api-reference.md), [`docs/ai-agent-guide.md`](./ai-agent-guide.md)
- Infrastructure & R2/D1 basics: [`docs/agent-reference.md`](./agent-reference.md)

---

## 1. Key Worker Modules

- `src/index.ts` — entrypoint (CORS, asset serving, `X-Content-Type-Options: nosniff`, top-level error envelope)
- `src/adminApi.ts` — route dispatch, payload normalization, body/upload size caps, error envelopes
- `src/adminAliasSuggestions.ts` — deterministic link-handle/kana hints + OpenAI-compatible Responses API alias suggestions
- `src/adminInterest.ts` — Rybbit reads (vote counts & outbound link clicks)
- `src/adminData.ts` — read side (bootstrap, aliases, source-image GET)
- `src/adminPersistence.ts` — D1 write helpers & `queryBatch()`
- `src/commissionValidation.ts` — shared commission date (`UTC+14`) and work-group/part validation
- `src/adminSourceImages.ts` — R2 magic-byte validation and writes
- `migrations/` — ordered D1 schema migrations
- `test/sqliteD1.ts` — in-memory SQLite test double (`PRAGMA foreign_keys = ON`, ordered migrations, atomic batches, 100-param enforcement, failure injection)

---

## 2. API Behavior & Security Guardrails

- Production auth is Cloudflare Zero Trust; do not add worker-side auth or public-site routes here.
- Missing `DB`/`IMAGES` bindings return `503` via `missingDbBinding` / `missingDbAndImages`.
- Top-level entrypoint catches uncaught throws: malformed JSON -> `400`, other faults -> logged `500`, both as JSON envelopes with CORS headers. Every `/api/admin/*` response sets `X-Content-Type-Options: nosniff`.
- **CORS & forged-write protection:** Same-origin on every method; `localhost`, `*.localhost`, and `127.0.0.1` `Origin`s receive CORS headers (`getAllowedCorsOrigin`) and pass non-GET write checks (`isForgedWrite`) only when `ALLOW_LOCAL_ORIGINS=1` (`dev` `--var`; never add to `wrangler.jsonc`). Never infer local mode from `request.url` (`wrangler dev` reports the route host).
- **Input & payload limits:**
  - Numeric path/body IDs require `Number.isSafeInteger(id) && id > 0`.
  - JSON mutation bodies capped at `1 MiB` (`readJsonBody` checks both `Content-Length` and UTF-8 bytes -> `413`; invalid JSON -> `400`).
  - Field bounds: character/creator names `<= 200`, descriptions/keywords `<= 1000`, links `<= 20`, URLs `<= 2048`, alias batches `<= 1000` rows / `<= 100` aliases per row / `<= 200` chars per term, featured keyword inputs `<= 200` items / `<= 200` chars.
  - Commission `links` and non-empty `design` must be absolute `http(s)` URLs without whitespace or control chars (`validateCommissionFields`; `normalizeCommissionMutation` in `adminPersistence.ts` does not re-check URLs).
  - Create/PATCH take `commissionDate` + `creatorName`; `workGroupId` and `partNumber` are provided together or both `null` (`workGroupId: "new"` creates a group).
  - `commissionDate` cannot exceed today in `UTC+14` (`isFutureCommissionDate` in `@commission-index/domain`, enforced via `validateCommissionDate`).
- **Rybbit analytics endpoints (`adminInterest.ts`):**
  - `GET /api/admin/interest` and `GET /api/admin/link-clicks` match before D1/R2 access, require only `RYBBIT_API_KEY` (`503` if missing, `502` on upstream failure, single attempt, `10 s` timeout, never echo key), filter interest keys by canonical UUID on a null-prototype `counts` object, and return `Cache-Control: private, max-age=60` on `200 OK` (`no-store` on error). `POST /api/admin/rebuild` also uses a `10 s` timeout.
- **Suggestions & aliases:**
  - `GET /api/admin/suggestion` excludes hidden commissions (`WHERE commissions.hidden = 0`) when building `keywordOptions`.
  - `replaceAliasRowsAtomically` deletes every stored row matching the submitted normalized key before inserting one row (tables key on exact name while reads merge by normalized key; creator keys remain case-sensitive with only `(part N)` folded).
  - Renaming a character re-homes/merges its `character_aliases` row in the same atomic batch.
  - `POST /api/admin/aliases/suggest` suggests up to 2 aliases/term for `creator`/`keyword` (`items <= 20`; `character` rejected). Non-secret defaults (`ALIAS_LLM_BASE_URL`, `ALIAS_LLM_MODEL`, `ALIAS_LLM_WEB_SEARCH`) live in `wrangler.jsonc` `vars`; never commit/echo `ALIAS_LLM_API_KEY`. Unconfigured keys degrade to `200` `deterministic_only`; upstream `web_search` errors (`400`/`404`/`422`) retry once without tools; other upstream failures return `502`. Never send images, character names/aliases, descriptions, or non-allowlisted URLs upstream.
- **Source images & R2 durability:**
  - Uploads are typed by **magic bytes only** (JPEG/PNG; ignore MIME/filename) and capped at `10 MiB` (`MAX_SOURCE_IMAGE_BYTES`); reject `Content-Length > cap + 1 MiB` before `request.formData()` buffers the body (`exceedsUploadBodyLimit`).
  - `POST /api/admin/commissions/:id/source-image` deletes the newly uploaded R2 object best-effort only on deterministic `Commission not found.` rejection; ambiguous D1 errors retain the R2 object.
  - `GET /api/admin/commissions/:id/source-image` resolves key and `sha256` from `source_images` (by `commission_id`, fallback `commission_file_name = c.file_name`), returning `404` when absent (never probe R2 by filename). Serves only `image/jpeg`/`image/png` (`getSourceImageMimeType`; unknown extension -> `500`). Accepts `W/`/`w/` weak ETag prefixes on `If-None-Match` (`onlyIf: requestHeaders`), returning `Cache-Control: private, max-age=31536000, immutable` when `?v=<sha256>` matches (`private, no-cache` otherwise).
  - Editing date/creator updates D1 only and never mutates R2 objects.
  - `DELETE /characters/:id` cascades commissions + `source_images` in D1, then best-effort deletes R2 objects (requires `IMAGES`; treat as data loss; orphans reclaimed via `r2:list-orphans`).
- **D1 query & migration safety:**
  - D1 caps statements at **100 bound parameters** (enforced by `sqliteD1.ts`); never bind one param per unbounded row. `db.batch()` counts as one query; read endpoints batch via `queryBatch()` and project `sourceImageHash`.
  - **Never run `migrations apply` (or `d1:migrate`) blindly against populated remote D1** (e.g., pending `0003_rename_stale_to_archived.sql` rebuilds `characters` and can cascade-delete `commissions`). `migrations list` shows only unapplied files — inspect real remote schema, applied migrations, row counts, and ID sets first (`commission-index-admin-data`, binding `DB`).
  - Remote commands are never part of local validation and require an explicit approval gate.
  - Keep inline `ensure*Table` DDL in `adminPersistence.ts` identical (including column order) to `migrations/` until removed. Read paths assume all migrations are applied.
  - D1 restore does not restore R2 bytes; prefer forward repair once new writes exist.
- **Tests:** Assert stored state and rollback invariants against `test/sqliteD1.ts`, not SQL text; mock R2 at the boundary.

---

## 3. Export, Sync & Orphan Scripts (`apps/admin-worker/scripts/`)

- **`lib/wrangler.ts` & `lib/concurrency.ts`:** Repo-local Wrangler runner (64 MiB `maxBuffer`, `CI=true`, routed via `childProcessRunner` for `isolate: false` Vitest spies), shared helpers (`CLOUDFLARE_API_BASE`, `encodeObjectKey`, `hashFile`, `buildRemoteD1ExecuteArgs`, `looksLikeMissingObject`), `downloadR2Object` (3 attempts; prefers direct R2 REST API `fetch` with `30 s` timeout and immediate 404 when `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` are set, else falls back to `wrangler r2 object get`), and `mapWithConcurrency` (`FACT_SOURCE_DOWNLOAD_CONCURRENCY`, default `8`, max `16`; stops scheduling on first error).
- **`exportWebFactSource.ts`:** Read-only D1/R2 export to `apps/web/generated/*` (single D1 SELECT snapshot; `canonicalJson` sorts keys by UTF-16 code units; reuses local images only on matching hash/size; every commission must have a `source_images` row). `objectKey` (opaque R2 ID) and `relativePath` (`source-images/<commissionFileName>.<ext>`) are never derived from each other. `exportedAt` is sampled right before the D1 read (not after R2 downloads) and excluded from `meta.revision`. Retries once on R2 not-found (re-reading D1 snapshot to close the replace-image window), aborts immediately on hash/size mismatch. `looksLikeMissingObject` strips key/path before checking Wrangler not-found text (never match bare `404` because dates like `20240421` contain `404`). Manifest `mimeType` comes from D1 so `meta.revision` never depends on local cache. `FACT_SOURCE_USE_EXISTING_SNAPSHOT=1` validates snapshot/bytes offline without Wrangler and enforces `WEB_BUILD_CACHE_TOKEN === meta.revision`.
- **`listR2Orphans.ts` (`pnpm -C apps/admin-worker run r2:list-orphans`):** Lists R2 `source-images/` via REST API (`30 s` timeout, `seenCursors` cycle guard) _before_ reading D1 `source_images.object_key` (so concurrent uploads stay referenced). Dry-run by default; `--delete` removes only orphans with `last_modified >= 24 h` old and refuses if D1 returns zero references.
- **`syncMissingSourceImages.ts`:** Reads manifest only, enforces `relativePath` containment inside `generatedRoot`, downloads to `.download` temp file, verifies `sha256`/`byteSize`, and atomically `renameSync`s.
- **`writeOfflineFactSource.ts`:** Writes committed `webVisualFixture.ts` snapshot (`databaseBinding: fixture`) to `<FACT_SOURCE_DIR>/fact-source` (refuses to overwrite non-fixture snapshots when `FACT_SOURCE_DIR` is unset). `FACT_SOURCE_PLACEHOLDER_IMAGES=1` (requires `FACT_SOURCE_DIR`) writes deterministic placeholder PNGs into `apps/web/generated/source-images/` for CI fixture `astro build` (refuses if non-placeholder files exist there).
