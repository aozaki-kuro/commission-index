# admin-worker

Cloudflare Worker admin API + D1/R2 export/sync scripts. Read [`docs/admin-worker-reference.md`](../../docs/admin-worker-reference.md), [`docs/api-reference.md`](../../docs/api-reference.md), and [`docs/ai-agent-guide.md`](../../docs/ai-agent-guide.md) before editing; sync the API docs on any `/api/admin/*` change.

## Non-Negotiable Guardrails

- **Auth & security:** production auth is Cloudflare Zero Trust (no worker-side auth or public routes); `ALLOW_LOCAL_ORIGINS=1` is dev `--var` only (never in `wrangler.jsonc`); type image uploads by magic bytes only (`<= 10 MiB`), cap JSON mutations at `1 MiB`, and validate `http(s)` URLs + `UTC+14` non-future dates.
- **D1 & R2 safety:** never run `migrations apply` (`d1:migrate`) blindly against populated remote D1 (inspect real schema/counts first; remote commands need explicit approval); respect D1's 100-parameter statement cap; resolve source images only via `source_images` (never probe R2 by filename); keep `ensure*Table` DDL in sync with `migrations/`.
- **Scripts & tests:** `exportWebFactSource.ts` is read-only and never derives `objectKey` from `relativePath` (or bare `404` matching on Wrangler output); API/persistence tests assert state & rollback invariants against `test/sqliteD1.ts` (never SQL string matching).
