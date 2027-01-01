# Commission Index — AI Agent Integration Guide

Non-obvious behaviour, footguns, and retry strategy for the admin API. Endpoint contracts
(paths, bodies, status codes, `curl` examples) live in `api-reference.md` (AR); this file does not
repeat them. Read both before writing automation.

---

## 1. Environment

- The frontend resolves its base URL in `getAdminApiBaseUrl()`: `ADMIN_API_BASE_URL` if set, else
  `http://127.0.0.1:8787` in dev, else same-origin. Production is behind Zero Trust, so external
  scripts must present an Access token.
- The local worker (`pnpm run dev:admin`) talks to the **real remote D1/R2**. There is no mock or
  dev database; use a dedicated test character and clean up afterwards.
- Read endpoints assume migrations `0001`–`0008` are applied. They no longer probe core schema per
  request, so a D1 missing `commissions.keyword`, `characters.name_ja` / `name_zh_tw` /
  `search_aliases`, or an alias / featured-keyword table returns `500`
  instead of degrading to empty data (the opening-plate tables `home_opening_plate` /
  `home_opening_plate_pool` lazily self-heal and seed slot 0 from legacy `home_opening_plate` when
  absent). Apply migrations before deploying a worker that reads them.

---

## 2. Retry Strategy

`fetchAdminJsonWithRetry` (frontend, **GET only**) makes up to 4 attempts with a linear backoff of
250 ms x attempt number (250, 500, 750 ms before attempts 2-4) and an 8 000 ms per-request abort.
Any non-ok response, 4xx included, throws and is retried.

- Reads: retrying is safe. Do not retry 4xx on principle; they will not change.
- **Mutations: single attempt only.** The frontend sends them with plain `fetch`. Retrying
  `POST /commissions` re-uploads the image and creates another orphaned object, and a lost response
  may hide a committed write. After an ambiguous failure, re-read the data (§8) before deciding.
- `POST /rebuild` is also single attempt (the frontend uses a plain `fetch`).

---

## 3. Commission Identity and `fileName`

- Identity is the numeric `id` (admin API) or `publicId` (public site). `commissionDate` and
  `creatorName` are explicit fields; editing them never renames, moves, or deletes an R2 object.
- `fileName` (in bootstrap rows and character commission rows) is an internal asset key, assigned
  by the worker as `commission-<uuid>` on create. Never send it, parse it, or build URLs from it.
- The only validation applied to the asset key (`getSourceImageFileNameValidationError`): non-empty,
  at most 180 characters, no `/`, `\`, `..`, or control characters. Legacy file-name conventions
  (`YYYYMMDD_creator`, CJK handling, forbidden-character lists) are **not enforced** and must not
  be used to derive date, creator, or identity.
- `GET .../source-image` resolves by commission `id` through `source_images.commission_id`, and
  falls back to `source_images.commission_file_name = commissions.file_name`. A missing row means
  no image (404); nothing is probed in the bucket.

---

## 4. Serialization Quirks

**`links`.** Writes take a newline-separated **string**; the worker splits, trims, drops blanks, and
stores a JSON array. Do not send an array to `PATCH`: the worker applies `String()`, so
`["a","b"]` becomes the single link `"a,b"`. Reads differ by endpoint: `GET /bootstrap` returns the
**raw stored JSON string** in `commissionSearchRows[].links` (you must `JSON.parse` it), while
`GET /characters/:id/commissions` returns a parsed `string[]`. Every link must be an absolute
`http://` or `https://` URL (`400` otherwise, e.g. `javascript:` or a bare `example.com`); links are
never auto-prefixed. `design` is a link too: a non-empty value must be an absolute `http(s)` URL (a free-text
label such as `Casual` is a `400`); empty clears it. Rows stored before this rule may still hold free text, and
because `PATCH` re-validates the whole body, every edit of such a row fails until `design` is replaced by a URL or
cleared.

**`hidden`.** `PATCH` coerces with `Boolean()`, so the string `"false"` or `"0"` becomes `true`.
Send a real boolean. FormData hides only on the exact value `"on"`.

**`keyword`.** Normalized on every create/`PATCH` write (rules in AR "Field Reference"). It does not
consult the keyword alias table: `normalizeKeywordAliases` in `packages/domain` only splits, trims,
collapses whitespace, and dedupes case-insensitively. When parsing a returned `keyword`, split on
`,` only; the wider separator set is for input.

**`PATCH /commissions/:id` is a full replace.** Omitting `design`, `description`, `keyword`, or
`links` clears them, and omitting `hidden` sets `false`. `creatorName`, `workGroupId`, and
`partNumber` keys must be present (use `null`). Always read-modify-write from the current row.
Work groups: `workGroupId: "new"` creates a fresh group; sending it again on a later `PATCH` of an
already-grouped part moves that part to yet another new group, so reuse the existing UUID to keep it.

**Bad bodies and cross-origin writes.** The worker entry (`index.ts`) wraps every `/api/admin/*` call: a
body that is not valid JSON returns `400` (`Request body is not valid JSON.`), malformed/non-multipart upload
bodies return `400` (`Request body is not valid multipart/form-data.`), JSON payloads over 1 MiB return `413`
(`readJsonBody`), and any other uncaught worker fault returns `500` (`Admin worker request failed.`), all
with the JSON envelope and CORS headers. String and array bounds (names/aliases <= 200, descriptions/keywords
<= 1000, URLs <= 2048 without whitespace/control characters, links <= 20, batch rows <= 1000, per-row aliases
<= 100, featured keyword inputs <= 200) return `400`. Both non-GET write checks and CORS headers require
`ALLOW_LOCAL_ORIGINS=1` (set by `dev`, never in production) to allow `localhost` / `*.localhost` / `127.0.0.1`
origins; non-GET requests from any other `Origin` return `403` before any handler runs, while requests without
`Origin` (curl, service-token clients) are unaffected.

---

## 5. Alias Batches

**Alias batch endpoints replace per row, not "replace all".** (Contract: AR "Alias Mutations".)

- To delete an entry you must send it with empty `aliases` (`[]` or `""`). Omitting it leaves it
  intact. Partial submissions are safe: only send changed rows.
- A deletion row for a name that never existed is a harmless no-op.
- Use the right endpoint per type: `POST /aliases/batch` (creators, keyed by `creatorName`),
  `POST /keyword-aliases/batch` (keywords, keyed by `baseKeyword`), and
  `PATCH /characters/names` (character `nameJa`, `nameZhTw`, `searchAliases`, keyed by numeric
  `id` with `Object.hasOwn` partial updates per row; the legacy `POST /character-aliases/batch`
  endpoint was removed and returns `404`).
- Matching is by normalized name for creators/keywords (AR table) and by numeric `id` for
  characters. Creator aliases dedupe case-sensitively; character `searchAliases` and keyword aliases
  dedupe case-insensitively and keep the first casing (and character `searchAliases` automatically
  strip collisions with `name`, `nameJa`, and `nameZhTw`). Example: keyword aliases
  `"full body, FullBody , full body"` are stored as `["full body", "FullBody"]`; `baseKeyword`
  `"Full Body"` and `"full body"` address the same row: saving either replaces every stored row with
  that key by one row under the name you sent (its aliases replace the old ones, they are not
  merged), and an empty list deletes them all. Creator names stay case-sensitive; only a trailing
  ` (part N)` is folded, so `Q (part 2)` and `Q` are one row but `q` is another.
- `GET /aliases/bootstrap` returns `characterAliases` keyed by `id` (ordered by `sortOrder`, then
  `id`) and hides creator/keyword rows that collide with any character's `name`, `nameJa`, or
  `nameZhTw` (or higher-priority creator names), so a name you just saved under one type may not
  show up in that list.
- `POST /aliases/suggest` is read-only/single-attempt: it returns suggestions for `character` (official Japanese display name, capped at 1), `creator`, or `keyword` (`items` <= 20) without modifying D1. When `ALIAS_LLM_API_KEY` is unset, it returns `200` in `deterministic_only` mode (local link-handle and kana hints for creators). If `web_search` is rejected upstream, it retries once without tools (`webSearchFallback: true`). Only requested terms, allowlisted link handles/platforms, pure-kana hints, and unmasked same-kind style examples leave the worker — never images, masked style examples, or commission descriptions.
- `POST /suggestion` is the opposite: it is a **full replace** of the featured list (empty list
  clears it, duplicates are dropped before the cap of 6). A body without a `keywords` array (or a
  `keywordsJson` array string), such as a mistyped key, is a `400` and keeps the current list.
- `PUT /home-opening-plate` writes the ordered `0–5` work pool in `home_opening_plate_pool`
  (`0` rows = `Auto`, `1` = fixed single, `2–5` = random rotation pool on public site) and mirrors
  slot 0 (or deletes when empty) in legacy `home_opening_plate` (`singleton_id = 1`) in the same
  atomic D1 batch. Send `{ "commissionIds": number[] }` (`0..5` unique positive integers) or legacy
  `{ "commissionId": <positive int> | null }` strictly — string IDs, `0`, duplicates, `>5` items,
  or missing keys return `400`. Optionally include `expectedCommissionIds` (`0..5` unique positive
  integers) to guard against stale concurrent overwrites: if the current ordered pool in D1 differs,
  the batch aborts with `409` and returns `{ status: "error", message, error, homeOpeningPlate }`.
  Eligibility (`exists`, `hidden = 0`, and a D1 `source_images` row)
  is enforced atomically inside the write batch (never by probing R2). Hiding a curated commission
  via `PATCH /commissions/:id` or deleting it/its character atomically removes it from
  `home_opening_plate_pool` and mirrors the next remaining eligible slot (or `Auto`) into
  `home_opening_plate`, so hidden works never resurrect on un-hide. Public exports emit both
  `openingPlatePublicIds: string[]` and `openingPlatePublicId: string | null` (always present,
  never integer `id` or `updated_at`) so `meta.revision` stays deterministic, with read-only
  fallback to `home_opening_plate` on unmigrated remote D1 instances.

---

## 6. Character Order and Status

- `PUT /characters/order` only touches the IDs you send: it writes `sort_order` 1..n (active first,
  then archived continuing) and the status implied by the list. **Omitted characters keep their old
  `sort_order` and `status`**, so a partial list can produce duplicate or interleaved orders.
  Always send every character (read `/bootstrap`, split by status, sort by `sortOrder`, move IDs,
  PUT both full lists).
- Empty lists, or non-array fields (silently coerced to `[]`), are a successful no-op, so a typo in
  a key name looks like success.
- `POST /characters` defaults omitted `status` to `"active"` and rejects explicit invalid values
  with `400`. `PATCH /characters/:id` is a true partial update (`Object.hasOwn`) touching only the
  submitted columns (plus recomputed `search_aliases` when formal names collide): status-only updates
  run directly without reading names, omitting `status` preserves any concurrent `"archived"` status,
  missing/deleted IDs return `404`, and concurrent edits to name/alias columns return `409`.
- `PATCH /characters/names` applies `Object.hasOwn` partial updates per character row (`<= 1000`
  rows) touching only submitted columns in one atomic batch with optimistic per-row guards and
  `changes() = 1` abort checks: invalid/duplicate/unknown `id`s return `400` before writing, and any
  concurrent edit or deletion mid-batch rolls back all rows atomically and returns `409`. Send `""`
  or `null` to clear `nameJa`/`nameZhTw`, and `""` or `[]` to clear `searchAliases`.
- `sortOrder` set by `PATCH` is unchanged; new characters go to the end (`max + 1`, computed in the
  `INSERT`). Equal `sortOrder` values (possible after a partial order PUT) are read in `id` order by both
  the admin API and the public export.
- Any number of characters can be sent in one order PUT: each gets its own single-row `UPDATE` inside
  one atomic batch, so D1's 100-bound-parameter limit per statement does not apply to the list length.

---

## 7. Images and R2

R2 and D1 have no shared transaction. R2 objects are only deleted as a best-effort cleanup after a
D1 commit; the API never deletes an object that a live `source_images` row still references. (Key
format and image rules: AR "Source image storage".)

| Operation                              | D1 result                                                            | R2 result                                                                                                            |
| -------------------------------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `POST /commissions` succeeds           | rows inserted                                                        | new object                                                                                                           |
| `POST /commissions`, D1 step fails     | nothing (or ambiguous)                                               | uploaded object **kept** (orphan or live)                                                                            |
| `POST .../source-image` succeeds       | `object_key` switched                                                | new object; previous deleted best effort                                                                             |
| `POST .../source-image`, D1 step fails | unchanged (or ambiguous), old image still live                       | new object deleted on deterministic `Commission not found.`; kept as orphan on ambiguous D1 error; response is `400` |
| `DELETE /commissions/:id`              | commission + image row removed                                       | object orphaned                                                                                                      |
| `DELETE /characters/:id`               | **character, all its commissions, and all their image rows removed** | **all their objects deleted after the commit (best effort)**                                                         |

**Footgun: image bytes decide.** Uploads must really be JPEG or PNG: the worker sniffs the magic
bytes and ignores `Content-Type` and the file name, so renaming a WebP/HEIC to `.jpg` is a `400`, and a
PNG named `.jpg` is stored under a `.png` key. Files over 10 MiB are rejected with `400` before any R2
write; a request declaring `Content-Length` above 11 MiB is rejected before its body is read. An empty file
reports `Source image is required…`, not a separate "empty" error.

**Serving.** `GET .../source-image` only ever answers `image/jpeg` or `image/png` (stored type if it is one of
them, else from the key extension; anything else is a `500`), and every API response carries
`X-Content-Type-Options: nosniff`.

**Footgun: `DELETE /characters/:id` cascades** to every commission and `source_images` row of that
character in one atomic batch. There is no confirmation and no undo. After the batch commits, the
character's R2 objects are deleted; if that cleanup fails the response is still `200` and the objects
are unreachable until reclaimed (see below). Requires `IMAGES` — without it the request is `503` and
nothing is deleted. Read `GET /characters/:id/commissions` first and confirm intent. `DELETE
/commissions/:id` on an unknown ID returns `200` and does nothing, so a success message does not
prove a row existed.

**Cleaning up orphans is an operator task** (`r2:list-orphans`, dry-run by default). The script lists R2
first and reads D1 afterwards (an upload committed in between is then referenced), only deletes orphans
whose listed upload time is at least 24 h old, refuses `--delete` when D1 returns no references, and aborts
on an unexpected D1 or R2 payload shape. Before deleting any object: confirm the backup and retention
policy. Never delete based on a single stale export snapshot, and
never delete after an ambiguous create until the D1 state is verified. The legacy root and
commission-folder R2 layouts were deleted and the migration tooling and backups removed; that is
**not rollbackable**. Do not assume any key layout: `object_key` is opaque, and historical keys are
simply read as stored.

---

## 8. Errors and Partial Failures

(Status codes and message catalogue: AR "Conventions" and each endpoint.)

- Check `response.status` first, then `body.status`. A `200` is always `"success"`; there is no
  `200` with `"status": "error"`.
- **Mutation failures are `400`, not `500`.** Every thrown error (validation, missing row, D1
  constraint, `D1 write operation failed.`) is wrapped into `400` with the raw message, so `400`
  does not imply a client mistake: a D1 outage also surfaces as `400`. `500` only comes from
  `GET` payload loaders.
- `503` means a missing binding (or rebuild token / `RYBBIT_API_KEY`) and will not heal on retry.
- Missing-row cases return `400` (`Character not found.` on `DELETE /characters/:id`,
  `Commission not found.`), except `PATCH /characters/:id` (`404`), `DELETE /commissions/:id`
  (`200` no-op), and `GET /characters/:id/commissions` (`200` with an empty list for an unknown
  character; check `/bootstrap` first if you need to tell the cases apart). Concurrent character
  name/alias edits or mid-batch deletions return `409` without partial writes.
- `GET .../source-image` returns **plain text** `Not Found` on 404. Call `.text()`, not `.json()`.
  Its error `500` and `503` are JSON.
- Validation precedes bindings for mutations, and `IMAGES` precedes the ID check for the
  source-image `GET`, so a `503` can mask a `400` and vice versa.
- `PATCH /commissions/:id` returns `200` even when nothing changed.
- Dates after today in UTC+14 are rejected on create and `PATCH`. Because `PATCH` re-validates the
  whole body, an old row with a future `commissionDate` fails every metadata edit (`400`) until the
  date is corrected (AR "Commission fields").
- After an ambiguous failure (timeout, dropped connection) on a mutation, re-read
  (`/bootstrap` or `/characters/:id/commissions`) instead of retrying blindly.
- `GET /interest` makes a single upstream attempt (no retry in the worker); `502` is Rybbit-side and may be
  retried by the caller. Its `counts` are Rybbit event counts, not sessions, and cover only events since
  `since` (`2026-10-31`); earlier votes carried no `commission` property and are not counted.
- `GET /link-clicks` behaves the same way upstream. Its `url` is the href exactly as the site rendered it at click
  time, so it can differ from today's D1 link (`twitter.com` vs `x.com`, case, trailing `/`); match on a
  normalized URL (`normalizeLinkUrl` in `apps/admin/src/lib/popularCommissions.ts`), and a link shared by several
  works belongs to each of them. Non-commission links (odaibako, creator profiles) appear in the list too.

---

## 9. Triggering a Rebuild

`POST /rebuild` is fire-and-forget: it returns `200` when GitHub accepts the dispatch, not when the
site is rebuilt (typically a few minutes). The web build exports D1/R2 once at build time, so admin
edits are not visible on the public site until a rebuild finishes. The admin does not treat the
dispatch as done: it polls the public `/build-info.json` for up to ~10 min and clears its pending
state only once the snapshot's `dataExportedAt` reaches the returned `dispatchedAt` (a 30 s
tolerance absorbs runner↔worker clock skew); on timeout or poll error it leaves the pending state
set and shows an "unconfirmed — check the workflow" notice. Treat `502` as "GitHub
unreachable or rejected" and `503` as a missing worker secret.

**Replace-image during an export.** The build reads one D1 snapshot up front, then downloads images
by `object_key`. A replace-image commits D1 before deleting the old object, so an export that already
read the pre-replacement snapshot can 404 on the old key; the exporter then re-reads D1 once and
retries against the fresh snapshot before failing the build. A build only fails if that fresh
snapshot still misses the object, so a single automatic retry is expected and not a defect.
