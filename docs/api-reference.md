# Commission Index — Admin API Reference

Endpoint contract for `apps/admin-worker`. Implicit behaviours, footguns, and retry strategy
live in `ai-agent-guide.md`; this file links there instead of repeating them.

**Base URL:** production `https://admin.crystallize.cc`, local dev `http://127.0.0.1:8787`.

## Conventions

**Auth.** `/api/admin/*` is protected by Cloudflare Zero Trust at the network boundary. The
worker performs no token validation. Local dev (direct to `127.0.0.1:8787`) needs no credentials.

**CORS.** `Access-Control-Allow-Origin` is set only when the request `Origin` is same-origin with
the request URL, or (when the worker runs with `ALLOW_LOCAL_ORIGINS=1` in dev) its hostname is `localhost`, `*.localhost`, or `127.0.0.1` (any port). Other
origins get no CORS headers. When allowed, responses carry `Access-Control-Allow-Methods:
GET, POST, PUT, PATCH, DELETE, OPTIONS`, `Access-Control-Allow-Headers` (echoes
`Access-Control-Request-Headers`, default `Authorization, Content-Type`), and `Vary: Origin`.
`OPTIONS /api/admin/*` (any path under the prefix) returns `204` with no body.

**Routing.** Paths outside `/api/admin/` are served by the static assets binding. Any
`/api/admin/*` request that matches no route (unknown path, wrong method, non-numeric `:id`) gets
`404` with the JSON envelope `{ "status": "error", "message": "Not Found" }`. Only
`GET /commissions/:id/source-image` uses a plain-text 404 (see its section).

**Response envelope (mutations and errors):**

```text
{ "status": "success" | "error", "message": "string" }
```

Every successful mutation is `200 OK` (no `201`/`204`). `GET` endpoints return their payload
directly. All JSON responses send `Cache-Control: no-store`, except `200 OK` on
`GET /api/admin/interest` and `GET /api/admin/link-clicks`, which send
`Cache-Control: private, max-age=60` (errors stay `no-store`). Every `/api/admin/*` response (including
`OPTIONS`, `403`, and the source image) sends `X-Content-Type-Options: nosniff`.

**Status codes.**

| Status | Meaning                                                                                                                                                                                                                  |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `400`  | Validation failure, **and** any failure inside a mutation (including D1 errors and missing rows)                                                                                                                         |
| `403`  | Non-GET request whose `Origin` header is not the worker's own origin (see below)                                                                                                                                         |
| `404`  | Unmatched route; unresolved source image; missing/deleted character on `PATCH /api/admin/characters/:id`                                                                                                                 |
| `409`  | Optimistic-concurrency conflict on `PUT /api/admin/home-opening-plate` (`expectedCommissionIds` mismatch) or concurrent character edit/delete on `PATCH /api/admin/characters/:id` / `PATCH /api/admin/characters/names` |
| `413`  | JSON request body exceeds 1 MiB (`Request JSON body must be 1 MiB or smaller.`)                                                                                                                                          |
| `500`  | Failure while loading a `GET` payload (bootstrap, aliases, suggestion, character commissions, source image); uncaught worker fault                                                                                       |
| `502`  | `POST /rebuild` could not reach or was rejected by GitHub; `GET /interest` / `GET /link-clicks` could not get a valid Rybbit answer; `POST /aliases/suggest` failed reaching or parsing the alias LLM API                |
| `503`  | Missing `DB` / `IMAGES` binding, or missing `GITHUB_DISPATCH_TOKEN` / `RYBBIT_API_KEY`                                                                                                                                   |

Mutation wrappers convert every thrown error into `400` with the error message (for example a D1
`UNIQUE` violation or `D1 write operation failed.`). A body that is not valid JSON returns `400`
(`Request body is not valid JSON.`), and a malformed or non-multipart body on an upload route returns `400`
(`Request body is not valid multipart/form-data.`); any other uncaught fault outside the wrappers returns
`500` (`Admin worker request failed.`). All keep the JSON envelope and CORS headers.

**Cross-origin writes (`403`).** Every non-GET `/api/admin/*` request that carries an `Origin` header must come
from the worker's own origin, otherwise it is rejected with `Cross-origin writes are not allowed.` before any
handler runs. Requests without `Origin` (curl, service-token clients) are unaffected. Local origins are accepted
only by a worker started with `ALLOW_LOCAL_ORIGINS=1` (the `dev` script).
See `ai-agent-guide.md` §8 for what to do with these.

**Binding errors (`503`).** Messages: `Admin worker DB binding is required for this route.`,
`Admin worker IMAGES binding is required for this route.`, or `Admin worker DB and IMAGES bindings
are required for this route.` Each endpoint lists its required bindings. For mutations the binding
check runs after request parsing and field validation, so a bad payload still gets `400` when
bindings are missing.

**Path IDs.** `:id` must be digits to match the route; `0` matches but is rejected with
`400 Invalid character identifier.` / `Invalid commission identifier.`

---

## Health & System

### `GET /api/admin/health`

No bindings required.

```json
{ "status": "ok", "message": "Admin worker D1/R2 runtime is responding." }
```

```bash
curl https://admin.crystallize.cc/api/admin/health
```

### `POST /api/admin/rebuild`

Sends a GitHub `repository_dispatch` (`event_type: "admin-data-changed"`) to trigger a web
rebuild. No request body. Requires the `GITHUB_DISPATCH_TOKEN` worker secret.

**`200`:** `{ "status": "success", "message": "Web rebuild dispatched to GitHub Actions.", "dispatchedAt": "2026-10-09T10:00:00.000Z" }` —
returned as soon as GitHub answers `204`, not when the build finishes. `dispatchedAt` is the UTC time immediately before the dispatch request and is also sent to the workflow as `fact_source_version`; the admin compares the public snapshot's export time against it before clearing its pending state.

**Errors:** `503` token not configured (`GITHUB_DISPATCH_TOKEN is not configured on the worker.`);
`502` GitHub returned a non-204 status (`GitHub API returned <status>: <body>`); `502` network
failure reaching GitHub.

```bash
curl -X POST https://admin.crystallize.cc/api/admin/rebuild
```

### `GET /api/admin/interest`

Read-only proxy of Rybbit's `i_want_to_see_it` event properties: how many visitors asked to see each
unpublished commission. No `DB` / `IMAGES` required. Requires the `RYBBIT_API_KEY` worker secret.

**`200`:** `{ "since": "2026-10-31", "counts": { "<publicId>": 12 } }` (`Cache-Control: private, max-age=60`) — counts of events whose `commission`
property equals the commission's `publicId`, from `since` through today (UTC). Works with no votes are absent.

**Errors:** `503` key not configured (`RYBBIT_API_KEY is not configured on the worker.`); `502` Rybbit
returned a non-2xx status (`Rybbit API returned <status>`), a malformed body, or was unreachable
(`Could not reach Rybbit`).

```bash
curl https://admin.crystallize.cc/api/admin/interest
```

### `GET /api/admin/link-clicks`

Read-only proxy of Rybbit's automatic outbound-link clicks for the current calendar year to date (UTC). No `DB` / `IMAGES`
required. Requires the `RYBBIT_API_KEY` worker secret.

**`200`:** `{ "since": "2026-01-01", "until": "2026-10-31", "clicks": [{ "url": "https://…", "count": 42 }] }` (`Cache-Control: private, max-age=60`) —
raw href and click count, most clicked first, at most 1000 URLs (Rybbit's limit). URLs are not matched to
commissions here; the admin overview joins them to commission `links`.

**Errors:** same as `GET /interest`.

```bash
curl https://admin.crystallize.cc/api/admin/link-clicks
```

---

## Read Endpoints

All require `DB` unless noted. All can return `500` with `{ "status": "error", "message": ... }`
if the query fails.

### `GET /api/admin/bootstrap`

All characters, a flat commission row list for admin search, and creator alias data.

```typescript
{
  characters: Array<{
    id: number
    name: string
    nameJa: string | null
    nameZhTw: string | null
    searchAliases: string[]
    status: 'active' | 'archived'
    sortOrder: number
    commissionCount: number
  }> // ordered by sortOrder, then id
  creatorAliases: Array<{ creatorName: string; aliases: string[]; commissionCount: number }>
  commissionSearchRows: Array<{
    id: number
    publicId: string
    characterId: number
    characterName: string
    commissionDate: string | null
    creatorName: string | null
    workGroupId: string | null
    partNumber: number | null
    fileName: string // internal asset key; do not parse or use as identity
    sourceImageHash?: string | null // current source_images.sha256 for immutable ?v= cache-busting, when present
    links: string // RAW stored JSON string (e.g. '["https://a"]'), not an array
    design: string | null
    description: string | null
    keyword: string | null
    hidden: boolean
  }> // ordered by character sortOrder, character id, commissionDate desc, id desc
  homeOpeningPlate: {
    commissionId: number | null // slot 0 curated commission ID, or null when Auto
    commissionIds: number[] // ordered 0..5 curated visible commission IDs ([] = Auto, 1 = fixed single, 2..5 = rotation pool)
    updatedAt: string | null // ISO-8601 UTC timestamp of last save, or null when Auto
  }
}
```

```bash
curl https://admin.crystallize.cc/api/admin/bootstrap
```

### `GET /api/admin/aliases/bootstrap`

Character localized names/search aliases alongside creator and keyword alias data.

```typescript
{
  characterAliases: Array<{
    id: number
    name: string
    nameJa: string | null
    nameZhTw: string | null
    searchAliases: string[]
    status: 'active' | 'archived'
    sortOrder: number
    commissionCount: number
  }> // ordered by sortOrder, then id
  creatorAliases: Array<{ creatorName: string; aliases: string[]; commissionCount: number }>
  keywordAliases: Array<{ baseKeyword: string; aliases: string[]; commissionCount: number }>
}
```

`characterAliases` is ordered by `sortOrder`, then `id`. `creatorAliases` and `keywordAliases` are
sorted by name (`ja` locale collation). To avoid priority conflicts, creator rows whose normalized
key equals any character's `name`, `nameJa`, or `nameZhTw`, and keyword rows whose key equals any
character's `name`, `nameJa`, `nameZhTw`, or a creator name, are dropped (priority: character >
creator > keyword). This differs from the `creatorAliases` returned by `/bootstrap`, which is not
filtered.

```bash
curl https://admin.crystallize.cc/api/admin/aliases/bootstrap
```

### `GET /api/admin/suggestion`

```text
{
  featuredKeywords: string[] // saved featured keywords, in order, at most 6
  keywordOptions: string[]   // at most 240 candidates, most frequent first
}
```

`keywordOptions` is derived from **visible** (`hidden = 0`) commission search metadata (character
`name`, `nameJa`, `nameZhTw`, `searchAliases`, creator, and keyword terms including aliases). Dates
are excluded and only a commission's primary creator is counted.

```bash
curl https://admin.crystallize.cc/api/admin/suggestion
```

### `GET /api/admin/home-opening-plate`

Returns the current home page opening lead plate curation pool from `home_opening_plate_pool` ordered by `sort_order ASC` (`0` rows = `Auto`, `1` row = fixed single plate, `2–5` rows = random rotation pool on the public site). Requires `DB`.

```typescript
{
  commissionId: number | null // slot 0 curated visible commission ID with a source image, or null when Auto
  commissionIds: number[] // ordered 0..5 unique visible commission IDs with source images
  updatedAt: string | null // ISO-8601 UTC timestamp of last save, or null when Auto
}
```

Any stored pool rows that no longer point to a visible commission with a `source_images` row are excluded; when no eligible rows remain, both this endpoint and `GET /api/admin/bootstrap` return `{ "commissionId": null, "commissionIds": [], "updatedAt": null }`. On an unmigrated D1 lacking `home_opening_plate_pool`, reads lazily create the table and seed slot 0 from legacy `home_opening_plate` (`singleton_id = 1`).

```bash
curl https://admin.crystallize.cc/api/admin/home-opening-plate
```

### `GET /api/admin/characters/:id/commissions`

All commissions of one character (hidden ones included), ordered by `commissionDate` desc, `id` desc.

```typescript
{
  commissions: Array<{
    id: number
    publicId: string
    characterId: number
    characterName: string
    commissionDate: string | null
    creatorName: string | null
    workGroupId: string | null
    partNumber: number | null
    fileName: string // internal asset key; do not parse or use as identity
    sourceImageHash?: string | null // current source_images.sha256 for immutable ?v= cache-busting, when present
    links: string[] // parsed array (contrast with /bootstrap, which returns a raw string)
    design: string | null
    description: string | null
    keyword: string | null
    hidden: boolean
  }>
}
```

**Errors:** `503` missing `DB` (checked first); `400 Invalid character identifier.` for ID `0`.
An unknown character ID yields `{ "commissions": [] }`, not 404.

```bash
curl https://admin.crystallize.cc/api/admin/characters/3/commissions
```

### `GET /api/admin/commissions/:id/source-image`

Streams the source image from R2. Requires `DB` + `IMAGES`.

The object key (and stored `sha256`) is resolved from `source_images` by `commission_id`; if no row has that
`commission_id`, it falls back to the row whose `commission_file_name` equals the commission's
internal `file_name` (`COALESCE` in `adminData.ts`). The stored `object_key` is opaque and read
as-is. A commission with no `source_images` row has no image; the bucket is never probed by
file name. Optional query parameter `?v=<sha256>` opts into immutable caching when `v` matches the
resolved `source_images.sha256`; a missing or mismatched `v` falls back to `no-cache`.

**`200`:** image bytes. `Content-Type` is always `image/jpeg` or `image/png`: the R2 object's stored
content type when it is one of those two, otherwise derived from the key's extension (`.png` ->
`image/png`, `.jpg`/`.jpeg` -> `image/jpeg`). Also sends `Content-Length` (when known),
`ETag` (when R2 provides one), and `Cache-Control: private, max-age=31536000, immutable` when `?v=<sha256>`
matches `source_images.sha256` (otherwise `Cache-Control: private, no-cache`).

**`304`:** empty body when `If-None-Match` (comma-separated list or `*`, ignoring optional `W/` weak prefixes,
forwarded to R2 via `onlyIf`) matches the `ETag`; `ETag` and `Cache-Control` are still sent. Clients may
cache bytes but must revalidate unless a matching `?v=<sha256>` was given.

**Errors** (checked in this order):

1. `503` — `IMAGES` binding missing (checked before the ID)
2. `400` — ID `0` or not a safe integer (`Invalid commission identifier.`)
3. `503` — `DB` binding missing
4. `404` — **plain-text** `Not Found` (not JSON): unknown commission, no `source_images` row, or
   object missing from R2
5. `500` — JSON envelope, lookup or R2 read failed, or the object is neither stored as JPEG/PNG nor
   keyed `.jpg`/`.jpeg`/`.png` (`Stored source image is not a JPEG or PNG.`)

```bash
curl -O https://admin.crystallize.cc/api/admin/commissions/12/source-image
```

---

## Character Mutations

All require `DB`. Request bodies are JSON. A body that is not a JSON object is treated as `{}`.

### `POST /api/admin/characters`

```text
{
  name: string                   // required; trimmed; empty -> 400 "Character name is required."; max 200 chars; no control chars
  status?: 'active' | 'archived' // omitted -> 'active'; any other explicit value -> 400
  nameJa?: string | null         // optional; whitespace-collapsed; empty/null -> null; max 200 chars; no control chars; may equal `name`
  nameZhTw?: string | null       // optional; same rules as `nameJa`
  searchAliases?: string[] | string // optional; string split on `, \n ， 、 ; ；`; max 100 items, <= 200 chars each, no control chars; formal names stripped
}
```

The new character gets `sortOrder = max(sort_order) + 1` regardless of status, computed inside the
`INSERT` so concurrent creates do not read the same maximum. Reads order by `sortOrder`, then `id`.

**`200`:** `{ "status": "success", "message": "Character \"Aria\" created." }`

```bash
curl -X POST https://admin.crystallize.cc/api/admin/characters \
  -H 'Content-Type: application/json' \
  -d '{"name":"Aria","status":"active","nameJa":"アリア"}'
```

### `PATCH /api/admin/characters/:id`

**Partial update (`Object.hasOwn`).** Accepts any non-empty subset of `{ name, status, nameJa,
nameZhTw, searchAliases }` and updates **only** the submitted columns (plus recomputed
`search_aliases` when formal names or `searchAliases` change), so omitting `status` never overwrites
a concurrent status change (including `'archived'`). Status-only updates execute a direct
`UPDATE characters SET status = ? WHERE id = ?`. Name/alias updates use an optimistic
`WHERE id = ? AND name = ? AND name_ja IS ? AND name_zh_tw IS ? AND search_aliases = ?` guard,
returning `409` if concurrently modified or `404` if deleted. Sending an empty object `{}` or an
explicit invalid `status` returns `400`. `""` or `null` clears `nameJa`/`nameZhTw` to `null`; `""`
or `[]` clears `searchAliases` to `[]`. `sortOrder` is not changed.

**`200`:** `{ "status": "success", "message": "Character \"Aria\" updated." }`

**Errors:** `400` ID `0`; `400 At least one character field must be provided.`; `400` invalid
field/status; `404 Character not found.`; `409 Character was updated elsewhere. Reload and try again.`

```bash
curl -X PATCH https://admin.crystallize.cc/api/admin/characters/3 \
  -H 'Content-Type: application/json' \
  -d '{"nameJa":"アリア","searchAliases":["アリアちゃん"]}'
```

### `PATCH /api/admin/characters/names`

Batch partial update of localized character names and search aliases, keyed by character `id`
(replaces the removed `POST /api/admin/character-aliases/batch`).

```text
{
  rows: Array<{
    id: number                        // required; positive safe integer; unique; must exist in `characters`
    nameJa?: string | null            // optional (`Object.hasOwn`); "" / null clears to null
    nameZhTw?: string | null          // optional (`Object.hasOwn`); "" / null clears to null
    searchAliases?: string[] | string // optional (`Object.hasOwn`); "" / [] clears to []
  }>
  rowsJson?: string                   // JSON-string fallback when `rows` is not an array
}
```

Semantics:

- Validates `rows.length <= 1000`, rejects invalid/duplicate/unknown `id` and invalid field values
  with `400` before writing anything.
- Applies `Object.hasOwn` partial updates touching only the submitted columns per row (plus
  re-normalized `search_aliases` when formal names collide) with optimistic per-row guards
  (`WHERE id = ? AND name = ? AND name_ja IS ? AND name_zh_tw IS ? AND search_aliases = ?`).
- Executes in one atomic D1 batch paired with per-row `changes() = 1` abort guards (<= 8 bound
  parameters per statement, staying within D1's 100-parameter per-statement limit). Any concurrent
  modification or deletion rolls back the entire batch and returns `409` instead of committing
  partially. An empty `rows` array is a successful no-op.

**`200`:** `{ "status": "success", "message": "Character names saved." }`

**Errors:** `400` invalid/duplicate/unknown `id` or invalid field values; `409 One or more characters were modified or deleted elsewhere. Reload and try again.`

```bash
curl -X PATCH https://admin.crystallize.cc/api/admin/characters/names \
  -H 'Content-Type: application/json' \
  -d '{"rows":[{"id":3,"nameJa":"アリア","searchAliases":["アリアちゃん"]}]}'
```

### `PUT /api/admin/characters/order`

Assigns display order and status from two ID lists.

```text
{
  active: number[]   // ordered IDs to mark 'active'
  archived: number[] // ordered IDs to mark 'archived'
}
```

Semantics:

- Listed IDs get `sort_order` 1..n over `active`, then n+1.. over `archived`, and `status` from the
  list they appear in.
- **Omitted IDs are left untouched** (keep their old `sort_order` and `status`); they are not
  removed. Their old `sort_order` values may collide with the new sequence.
- Both lists empty (or not arrays — non-arrays are coerced to `[]`) is a no-op that still
  returns `200`.
- Entries are mapped with `Number()`. Each listed character gets its own single-row `UPDATE`, all in
  one atomic D1 batch, so the list length is not bound by D1's 100-parameters-per-statement limit.

**`200`:** `{ "status": "success", "message": "Character order updated." }`

**Errors (all `400`):**

- `Invalid character order payload.` — any entry is not a positive safe integer
- `Character order payload contains duplicate identifiers.` — duplicates within or across lists
- `Character order payload must include existing character identifiers only.` — unknown ID
  (nothing is written)

```bash
curl -X PUT https://admin.crystallize.cc/api/admin/characters/order \
  -H 'Content-Type: application/json' \
  -d '{"active":[2,1,3],"archived":[4]}'
```

### `DELETE /api/admin/characters/:id`

Deletes the character (including its stored `name_ja`, `name_zh_tw`, and `search_aliases`, leaving
zero orphan character aliases) **and all of its commissions and their `source_images` rows** in one atomic
D1 batch, removing any deleted commissions from `home_opening_plate_pool` and mirroring the
remaining first eligible pool item (or deleting when empty) in legacy `home_opening_plate`. After
the batch commits, the character's R2 image objects are deleted; a cleanup failure does not roll
back D1 or change the response (the surviving objects become orphans — reclaim them with
`r2:list-orphans`, see [Source image storage](#source-image-storage)). Requires `DB` and `IMAGES`;
without `IMAGES` it returns `503` and deletes nothing.

**`200`:** `{ "status": "success", "message": "Character deleted." }`

**Errors:** `400` ID `0`; `400 Character not found.`

```bash
curl -X DELETE https://admin.crystallize.cc/api/admin/characters/3
```

---

## Commission Mutations

### Commission fields

| Field            | Rule                                                                                                                                                                        |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `characterId`    | Required; positive safe integer (`Number.isSafeInteger(id) && id > 0`); must reference an existing character                                                                |
| `commissionDate` | Required; real calendar date `YYYY-MM-DD`, not later than today's date in UTC+14 at request time (see below)                                                                |
| `creatorName`    | Form: send empty string when unknown. JSON (`PATCH`): required, string or `null`. Trimmed; empty stores `null`; control chars (<= 0x1F) rejected; max 200 chars             |
| `workGroupId`    | `null`/empty for standalone works, else a lowercase UUID v4 (input is trimmed and lowercased), or the sentinel `new`                                                        |
| `partNumber`     | Positive integer; must be set if and only if `workGroupId` is set                                                                                                           |
| `links`          | Newline-separated string; trimmed, blank lines dropped, stored as a JSON array; max 20 entries, each <= 2048 chars, absolute `http(s)` URL without whitespace/control chars |
| `design`         | Trimmed; empty stores `null`; a non-empty value <= 2048 chars and must be an absolute `http(s)` URL without whitespace/control chars (rendered into a public `href`)        |
| `description`    | Trimmed; empty stores `null`; max 1000 chars                                                                                                                                |
| `keyword`        | Normalized on write (see [Keyword](#keyword)); empty stores `null`; raw trimmed input max 1000 chars                                                                        |
| `hidden`         | Boolean (see [Hidden](#hidden))                                                                                                                                             |

`workGroupId: "new"` (case-insensitive) makes the worker generate a fresh UUID v4 group and is
accepted on both create and `PATCH`. Parts keep separate commission rows, IDs, and images; the
group only expresses grouping and order. `fileName` is never accepted from callers.

Validation errors (`400`): `Character selection is required.`, `Commission date must use
YYYY-MM-DD format.`, `Commission date must be a real calendar date.`, `Creator name must be a
string or null.`, `Work group and part number must be set together.`, `Work group must be a
lowercase UUID v4.`, `Part number must be a positive integer.`, `Commission date cannot be in the future.`, `Link "<value>" must be an http(s) URL.`,
`Design "<value>" must be an http(s) URL.`

**Future dates.** `commissionDate` is rejected when it is later than the current calendar date in
UTC+14 (`packages/domain/src/commissionDate.ts`). This is an owner-approved assumption: the UTC+14
date is the latest possible "today" anywhere, so no legitimate same-day entry is blocked. It
applies to create and to every `PATCH`. Because `PATCH` re-validates the whole body, an existing
row with a future date fails any metadata edit until its `commissionDate` is corrected to a past or
current date.

### `POST /api/admin/commissions`

Creates a commission and uploads its source image. `multipart/form-data`. Requires `DB` + `IMAGES`.

```
characterId    string  Number() of this must be valid (see fields table)
commissionDate string  YYYY-MM-DD
creatorName    string  empty string when unknown
workGroupId    string  optional (see fields table)
partNumber     string  optional; required together with workGroupId
links          string  newline-separated URLs
design         string  optional; absolute http(s) URL
description    string  optional
keyword        string  optional
hidden         string  "on" hides; anything else / omitted = visible
sourceImage    File    JPEG or PNG, non-empty, with a file name
```

Order of operations: `Content-Length` precheck -> read the form -> validate fields -> check
`sourceImage` -> check bindings -> upload to R2 -> D1 insert. The worker assigns the internal asset key `commission-<uuid>`; the R2 key is
`source-images/<sha256>-<UUIDv4>.jpg|png` (see [Source image storage](#source-image-storage)).

**`200`:** `{ "status": "success", "message": "Commission dated 2024-03-15 added to Aria." }`

**Errors:**

- `400` — any field validation error above; `Source image is required for new commission entries.`
  (missing, unnamed, or empty file); `Only JPG and PNG uploads are supported.`; `Uploaded image must
be 10 MiB or smaller.` (also returned, before the body is read, when `Content-Length` exceeds 11 MiB)
- `400 Selected character does not exist.` — raised after upload, so the R2 object is orphaned
- `400` — any D1 failure after upload (uniqueness conflict, `D1 write operation failed.`); the
  uploaded object is kept
- `503` — missing `DB` or `IMAGES`

```bash
curl -X POST https://admin.crystallize.cc/api/admin/commissions \
  -F 'characterId=3' \
  -F 'commissionDate=2024-03-15' \
  -F 'creatorName=creator' \
  -F 'links=https://example.com/art1' \
  -F 'design=https://example.com/design/casual' \
  -F 'description=Summer outfit' \
  -F 'keyword=casual,summer' \
  -F 'sourceImage=@/path/to/image.jpg;type=image/jpeg'
  # To hide from public site: add -F 'hidden=on'
```

### `PATCH /api/admin/commissions/:id`

**Full replace of metadata.** Every field in the table is overwritten; there is no partial update.
Requires `DB`. Does not touch R2 or the image reference; use the source-image endpoint to change
bytes.

```text
{
  characterId: number        // required
  commissionDate: string     // required
  creatorName: string | null // required; string or null (omitted or any other type -> 400)
  workGroupId: string | null // key must be present; null for standalone
  partNumber: number | null  // key must be present; null for standalone
  links?: string             // newline-separated string, NOT an array; omitted -> []
  design?: string            // absolute http(s) URL; empty or omitted -> cleared (null)
  description?: string       // omitted -> cleared (null)
  keyword?: string           // omitted -> cleared (null)
  hidden?: boolean           // omitted -> false
}
```

If the new values equal the stored ones, nothing is written and the response is still `200`. When
`hidden` is set to `true`, any `home_opening_plate_pool` row pointing to this commission is
atomically removed in the same D1 batch and legacy `home_opening_plate` (`singleton_id = 1`) is
mirrored to the remaining first eligible pool item (or deleted when empty), so hidden works never
leak or resurrect if later un-hidden.

**`200`:** `{ "status": "success", "message": "Commission dated 2024-03-15 updated." }`

**Errors (`400`):** `Invalid commission identifier.` (ID `0`); `workGroupId and partNumber must be
present; use null for standalone commissions.`; field validation errors; `Commission not found.`
(checked before the character); `Selected character does not exist.`; D1 failures.

```bash
curl -X PATCH https://admin.crystallize.cc/api/admin/commissions/12 \
  -H 'Content-Type: application/json' \
  -d '{
    "characterId": 3,
    "commissionDate": "2024-03-15",
    "creatorName": "creator",
    "workGroupId": null,
    "partNumber": null,
    "links": "https://example.com/art1\nhttps://example.com/art2",
    "design": "https://example.com/design/casual",
    "description": "Summer outfit",
    "keyword": "casual,summer",
    "hidden": false
  }'
```

### `DELETE /api/admin/commissions/:id`

Deletes the commission row and its `source_images` row in one atomic D1 batch, removing it from
`home_opening_plate_pool` and mirroring the remaining first eligible pool item (or deleting) in
legacy `home_opening_plate`. The R2 object is kept (orphan). Requires `DB`.

**`200`:** `{ "status": "success", "message": "Commission deleted." }` — also returned when the
ID does not exist (no-op).

**Errors:** `400 Invalid commission identifier.` (ID `0`).

```bash
curl -X DELETE https://admin.crystallize.cc/api/admin/commissions/12
```

### `POST /api/admin/commissions/:id/source-image`

Replaces the image for an existing commission. `multipart/form-data` with one field
`sourceImage` (JPEG/PNG, non-empty, named). Requires `DB` + `IMAGES`.

Writes a new `source-images/<sha256>-<UUIDv4>.jpg|png` object, upserts the `source_images` row
(keeping the commission's internal asset key; creates the row if missing), then deletes the
previous object on a best-effort basis.

**`200`:** `{ "status": "success", "message": "Source image for commission 12 replaced." }`

**Errors:**

- `400 Invalid commission identifier.` (ID `0`); `400 Source image is required.` (missing, unnamed, or
  empty file); `400 Commission not found.`; `400 Only JPG and PNG uploads are supported.`; `400 Uploaded
image must be 10 MiB or smaller.` (also returned, before the body is read, when `Content-Length` exceeds
  11 MiB)
- `400` — the commission was deleted while the upload was in flight (`Commission not
found.`): no `source_images` row is written, the previous image stays active, and the newly uploaded object
  is deleted on a best-effort basis; on ambiguous D1 write errors the newly uploaded object is retained so a committed-but-lost write is not broken
- `503` — missing `DB` or `IMAGES`

If deleting the previous object fails after the D1 update, the request still returns `200` and
the old object is an orphan.

```bash
curl -X POST https://admin.crystallize.cc/api/admin/commissions/12/source-image \
  -F 'sourceImage=@/path/to/new-image.png;type=image/png'
```

---

## Alias Mutations

All endpoints below require `DB` and a JSON body. Malformed JSON is caught here and returned as
`400`. Character localized names and search aliases are updated via
[`PATCH /api/admin/characters/names`](#patch-apiadmincharactersnames) (the legacy
`POST /api/admin/character-aliases/batch` route was removed and returns `404`).

**Alias row semantics** (the two `*/batch` endpoints):

- **Replace per row; not a full replace of the table.** For each submitted row, every stored row whose
  name has the same normalized key (table below) is deleted, then non-empty aliases are written as one
  row under the submitted name (trimmed, spaces collapsed; creator `(part N)` stripped); an empty alias
  list leaves no row. Names not in the request are untouched. Everything is applied in one atomic
  batch. An empty `rows` is a successful no-op.
- Rows in one request with the same normalized name are merged (aliases unioned) first; rows with an
  empty name are skipped.
- `aliases` may be `string[]` or a single string split on `, \n ， 、 ; ；`. A row's singular `alias`
  string is an undocumented fallback used only when `aliases` is absent. Array elements are not split.
- `rows` must be an array to be used directly; otherwise the worker parses `rowsJson` (or, if
  absent, the `rows` value) with `JSON.parse(String(...))`. Use `rowsJson` only for clients that
  cannot send nested JSON. Bounds: at most 1000 rows per request, 100 aliases per row, and 200 characters per key or alias term.
- Normalization per type:

| Type    | Name key                                               | Alias normalization                                                |
| ------- | ------------------------------------------------------ | ------------------------------------------------------------------ |
| creator | trimmed, trailing ` (part N)` stripped; case-sensitive | trim, drop empty, case-sensitive dedupe                            |
| keyword | trim, collapse spaces, case-insensitive                | trim, collapse spaces, case-insensitive dedupe (first casing kept) |

**`200` messages:** `Creator aliases saved.`, `Keyword aliases saved.`

### `POST /api/admin/aliases/batch`

Row shape: `{ creatorName: string, aliases: string[] | string }`.

```bash
curl -X POST https://admin.crystallize.cc/api/admin/aliases/batch \
  -H 'Content-Type: application/json' \
  -d '{
    "rows": [
      {"creatorName": "creator_handle", "aliases": ["Creator Handle", "creator"]},
      {"creatorName": "another_creator", "aliases": []}
    ]
  }'
```

### `POST /api/admin/keyword-aliases/batch`

Row shape: `{ baseKeyword: string, aliases: string[] | string }`. Aliases let alternate terms
resolve to the canonical keyword in search.

```bash
curl -X POST https://admin.crystallize.cc/api/admin/keyword-aliases/batch \
  -H 'Content-Type: application/json' \
  -d '{"rows": [{"baseKeyword": "casual", "aliases": ["カジュアル", "everyday"]}]}'
```

### `POST /api/admin/aliases/suggest`

Suggests concise Japanese display names for `character` or concise aliases for `creator` / `keyword` terms (requires `DB`). Never persists anything to D1.

```text
{
  kind: 'character' | 'creator' | 'keyword' // required
  items: string[]                           // required, 1..20 non-empty strings, each trimmed <= 200 chars; deduped in order
}
```

- When `ALIAS_LLM_API_KEY` is configured on the worker, calls the OpenAI-compatible Responses API (`{ALIAS_LLM_BASE_URL}/responses`, `ALIAS_LLM_MODEL`, optional `web_search` tool when `ALIAS_LLM_WEB_SEARCH` is truthy), sending only `{ term }` (plus allowlisted creator link handles/platforms and pure-kana readings for `creator`) and up to 6 same-kind existing examples (excluding `*`-masked character names from `character` style examples). Never sends images, commission descriptions, or non-allowlisted URLs.
- If `web_search` is enabled and rejected upstream (`400`/`404`/`422` mentioning `web_search`/`tool`/`unsupported`), retries once without `tools`, sets `webSearchFallback: true`, `mode: "llm"`, and returns an explanatory `notice`.
- When `ALIAS_LLM_API_KEY` is unset, returns `200` with `mode: "deterministic_only"`, local link-handle / pure-kana hints for `creator` (`source: "link_handle" | "kana" | "none"`), and a `notice`.
- Post-processing drops self-matches, URLs, control characters, terms over 200 chars, and (for `creator`/`keyword`) collisions with higher-priority names/aliases (`character` `name`/`nameJa`/`nameZhTw`/`searchAliases` > `creator` > `keyword`), capping each entry at 1 canonical Japanese name for `character` or 2 aliases for `creator`/`keyword`.

**`200`:**

```typescript
{
  kind: 'character' | 'creator' | 'keyword'
  mode: 'llm_web_search' | 'llm' | 'deterministic_only'
  webSearchFallback: boolean
  notice: string | null
  suggestions: Array<{
    term: string
    aliases: string[]
    source: 'link_handle' | 'kana' | 'web_search' | 'llm' | 'none'
    reason: string
  }>
}
```

**Errors:** `400` invalid JSON, unsupported `kind`, or invalid/empty/oversized `items`; `413` body exceeds 1 MiB; `503` missing `DB`; `502` upstream LLM API unreachable, non-2xx, or unreadable output (never echoes `ALIAS_LLM_API_KEY`).

```bash
curl -X POST https://admin.crystallize.cc/api/admin/aliases/suggest \
  -H 'Content-Type: application/json' \
  -d '{"kind": "creator", "items": ["温野りょく", "アタ"]}'
```

### `POST /api/admin/suggestion`

**Full replace** of the home page featured keywords.

```text
{
  keywords: string[]    // ordered
  keywordsJson?: string // JSON-string fallback, same rule as rowsJson
}
```

Each keyword is converted with `String()`, whitespace-collapsed, empty values dropped, deduped
case-insensitively (first wins), then the first 6 unique keywords are kept (input accepts at most 200 entries, each <= 200 characters). An empty list clears
the featured keywords. A body with no `keywords` array and no `keywordsJson` (or `keywords`) string
that parses to a JSON array — a mistyped key, for example — is rejected with `400` ("Featured keywords
must be sent as a `keywords` array (or a `keywordsJson` JSON array string).") and changes nothing.

**`200`:** `{ "status": "success", "message": "Home featured keywords saved." }`

```bash
curl -X POST https://admin.crystallize.cc/api/admin/suggestion \
  -H 'Content-Type: application/json' \
  -d '{"keywords": ["casual", "summer", "winter", "fantasy"]}'
```

### `PUT /api/admin/home-opening-plate`

Sets or resets the curated home page opening lead plate pool (`0–5` ordered works) in `home_opening_plate_pool` while atomically mirroring slot 0 (or deleting when empty) in legacy `home_opening_plate` (`singleton_id = 1`). Requires `DB`.

```text
{
  commissionIds: number[]           // preferred: 0..5 unique positive safe integers ([] = Auto)
  expectedCommissionIds?: number[]  // optional optimistic-concurrency guard: current ordered pool IDs (0..5 unique positive safe integers)
}
// or legacy single-plate payload:
{
  commissionId: number | null       // positive safe integer to curate, or null to reset to Auto
  expectedCommissionIds?: number[]  // optional optimistic-concurrency guard
}
```

- When `commissionIds` is `[]` (or legacy `commissionId` is `null`), atomically clears both `home_opening_plate_pool` and `home_opening_plate` (`Auto`).
- When `commissionIds` has 1..5 unique positive integers, atomically validates in D1 inside the write batch that every commission exists, is visible (`hidden = 0`), and has a `source_images` row (ID-first with legacy `commission_file_name` fallback; never probes R2), then replaces `home_opening_plate_pool` in order and mirrors slot 0 into `home_opening_plate`.
- When `expectedCommissionIds` is provided, the write batch atomically verifies that the current ordered eligible pool IDs in D1 match `expectedCommissionIds` before writing; on mismatch, nothing is written and the worker returns `409` with the latest `homeOpeningPlate`. Omitting `expectedCommissionIds` preserves unconditional overwrite semantics.

**`200` (set):**

```json
{
  "status": "success",
  "message": "Home opening plate saved.",
  "commissionId": 12,
  "commissionIds": [12, 18],
  "updatedAt": "2026-10-09T10:00:00.000Z",
  "homeOpeningPlate": {
    "commissionId": 12,
    "commissionIds": [12, 18],
    "updatedAt": "2026-10-09T10:00:00.000Z"
  }
}
```

**`200` (reset):**

```json
{
  "status": "success",
  "message": "Home opening plate reset to automatic.",
  "commissionId": null,
  "commissionIds": [],
  "updatedAt": null,
  "homeOpeningPlate": {
    "commissionId": null,
    "commissionIds": [],
    "updatedAt": null
  }
}
```

**`409` (stale `expectedCommissionIds`):**

```json
{
  "status": "error",
  "message": "Opening plate pool was updated elsewhere. Loaded the latest pool.",
  "error": "Opening plate pool was updated elsewhere. Loaded the latest pool.",
  "homeOpeningPlate": {
    "commissionId": 12,
    "commissionIds": [12, 20],
    "updatedAt": "2026-10-09T10:01:00.000Z"
  }
}
```

**Errors:**

- `400` — invalid/missing payload (`Commission identifier must be a positive integer or null.`, `Opening plate commissionIds must be an array of up to 5 positive integers.`, `Opening plate expectedCommissionIds must be an array of up to 5 positive integers.`, `At most 5 commissions can be set in the opening plate pool.`, `Commission identifier must be a positive integer.`, `Opening plate commissionIds must not contain duplicates.`, `Opening plate expectedCommissionIds must not contain duplicates.`); unknown commission (`Commission not found.`); hidden commission (`Hidden commissions cannot be set as the opening plate.`); commission without a `source_images` row (`Opening plate commission must have a source image.`)
- `409` — optimistic-concurrency mismatch (`Opening plate pool was updated elsewhere. Loaded the latest pool.`), returning the latest `homeOpeningPlate` without mutating D1
- `413` — JSON body exceeds 1 MiB
- `503` — missing `DB`

```bash
curl -X PUT https://admin.crystallize.cc/api/admin/home-opening-plate \
  -H 'Content-Type: application/json' \
  -d '{"commissionIds": [12, 18]}'
```

---

## Exported Fact-Source Contract

`exportWebFactSource.ts` reads all tables in one D1 `SELECT`, validates the generated v4 snapshot
with `validateGeneratedFactSourceSnapshot`, and writes `content.json`
(`GeneratedFactSourceContent`, `meta.schemaVersion = 4`), including:

- `characters[]` — each character carries `nameJa: string | null`, `nameZhTw: string | null`, and
  `searchAliases: string[]` directly from `characters` (top-level `characterAliases` is removed in v4).
- `openingPlatePublicIds: string[]` — ordered `0..5` unique visible `publicId`s resolved by joining `home_opening_plate_pool` (`ORDER BY sort_order ASC LIMIT 5`) with `commissions` (`hidden = 0`) and `source_images` (ID-first with legacy `commission_file_name` fallback). Falls back read-only to legacy `home_opening_plate` (`singleton_id = 1`) on unmigrated remote D1 instances lacking `home_opening_plate_pool`, and to `[]` if neither table exists.
- `openingPlatePublicId: string | null` — always emitted as a key (`openingPlatePublicIds[0] ?? null` for backwards compatibility). Never contains internal integer `id` or `updated_at` timestamps so `meta.revision` stays deterministic.

---

## Field Reference

### Commission identity

- `id` is the internal integer key for the admin API and joins.
- `publicId` is an immutable lowercase UUID v4 per commission; public anchors, RSS, and search use
  it.
- `commissionDate` and `creatorName` are explicit fields, independent of any file name.
  `creatorName` is `null` when unknown (the public site renders `Anon` without storing it).
- `fileName` (returned by two read endpoints) is an internal asset key. Callers must not send
  it, parse it, derive identity from it, or build image URLs from it. New commissions get
  `commission-<uuid>`.

### `links`

| Where                                           | Format                                     |
| ----------------------------------------------- | ------------------------------------------ |
| `POST /commissions` (FormData), `PATCH` (JSON)  | newline-separated string, one URL per line |
| `GET /characters/:id/commissions`               | `string[]`                                 |
| `GET /bootstrap` `commissionSearchRows[].links` | raw JSON string of the array               |

### `keyword`

Normalized on write for create and `PATCH`: split on `, \n ， 、 ; ；`, trimmed with internal
whitespace collapsed, empty terms dropped, case-insensitive dedupe (first casing wins), joined
with `", "`. `"Full Body,  nsfw , solo, full body"` is stored as `"Full Body, nsfw, solo"`. If no
terms remain, `null` is stored. No alias-map lookup takes place. Reads return the stored string;
split it on `,`.

### `hidden`

| Where                          | Encoding                                               |
| ------------------------------ | ------------------------------------------------------ |
| `POST /commissions` (FormData) | `"on"` hides; omitted or any other value = visible     |
| `PATCH` (JSON)                 | JSON value coerced with `Boolean()`; omitted = `false` |
| Read responses                 | `boolean`                                              |

### Source image formats

Accepted by `POST /commissions` and `POST /commissions/:id/source-image`: the file must be
non-empty, have a non-empty name, and be at most 10 MiB. A request whose `Content-Length` exceeds
11 MiB (10 MiB plus 1 MiB for the other fields and multipart framing) is rejected before the body is
read; otherwise the whole multipart body is read and the file size checked before hashing or any R2
write. The type
is decided by the file's magic bytes only: JPEG (`FF D8 FF`) -> `.jpg`, PNG (`89 50 4E 47 0D 0A 1A
0A`) -> `.png`. `Content-Type` and the file name are ignored, so a PNG named `x.jpg` is stored as
`.png`. Anything else (including WebP/HEIC renamed to `.jpg`) is rejected with `Only JPG and PNG
uploads are supported.` The stored content type follows the sniffed type.

### Source image storage

- New uploads (create and replace) write `source-images/<sha256>-<UUIDv4>.jpg|png`, with a fresh
  UUID for every upload, including identical bytes. The key contains no date, creator, or
  commission name.
- The D1 `source_images.object_key` is opaque identity. Reads use it as stored; historical keys
  are read as-is. Do not infer keys from file names.
- R2 and D1 share no transaction. A create that fails after upload leaves an orphaned object (a failed
  replace removes its own upload when it can); deleting a commission, or replacing an image whose cleanup fails, also leaves orphans.
  `DELETE /characters/:id` deletes the character's objects after the D1 commit, but a cleanup
  failure still leaves orphans. Cleanup procedure: `r2:list-orphans` (see `ai-agent-guide.md` §7).
