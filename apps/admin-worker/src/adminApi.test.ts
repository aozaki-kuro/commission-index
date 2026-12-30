import type { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, vi } from 'vitest'
import { seedAdminReadFixture } from '../test/adminReadSeed'
import { createSQLiteD1 } from '../test/sqliteD1'
import { handleAdminApiRequest } from './adminApi'
import { handleAdminReadRequest } from './adminData'

const baseUrl = 'http://127.0.0.1:8787'
const uuidV4Pattern = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/
const flatPngKeyPattern = /^source-images\/[a-f0-9]{64}-[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}\.png$/
const flatJpgKeyPattern = /^source-images\/[a-f0-9]{64}-[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}\.jpg$/

function jsonReq(path: string, method: string, body?: unknown) {
  return new Request(`${baseUrl}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string'
      ? body
      : JSON.stringify(body),
  })
}

function imageBytes(kind: 'jpg' | 'png' | 'webp', tail = 'body') {
  const header = {
    jpg: [0xFF, 0xD8, 0xFF, 0xE0],
    png: [
      0x89,
      0x50,
      0x4E,
      0x47,
      0x0D,
      0x0A,
      0x1A,
      0x0A,
    ],
    webp: [
      0x52,
      0x49,
      0x46,
      0x46,
      0,
      0,
      0,
      0,
      0x57,
      0x45,
      0x42,
      0x50,
    ],
  }[kind]
  return new Uint8Array([
    ...header,
    ...new TextEncoder().encode(tail),
  ])
}

function commissionFormReq(fields: Record<string, string | File> = {}, path = '/api/admin/commissions') {
  const formData = new FormData()
  for (const [key, value] of Object.entries({
    characterId: '7',
    commissionDate: '2025-03-01',
    links: '',
    ...fields,
  })) {
    formData.set(key, value)
  }
  return new Request(`${baseUrl}${path}`, { method: 'POST', body: formData })
}

function patchCommissionBody(overrides: Record<string, unknown> = {}) {
  return {
    characterId: 7,
    commissionDate: '2025-03-01',
    creatorName: 'artist',
    workGroupId: null,
    partNumber: null,
    links: '',
    hidden: false,
    ...overrides,
  }
}

function createR2Object(body: ArrayBuffer, options: { contentType?: string, httpEtag?: string, size?: number } = {}) {
  return {
    httpMetadata: { contentType: options.contentType },
    httpEtag: options.httpEtag,
    size: options.size ?? body.byteLength,
    body: new Response(body).body,
    async arrayBuffer() { return body },
  }
}

function createImagesBucket() {
  const put = vi.fn(async (_key: string, _value: ArrayBuffer, _options?: { httpMetadata?: { contentType?: string } }) => ({}))
  const deleteObject = vi.fn(async (_keys: string | string[]) => ({}))
  const get = vi.fn(async (_key: string) => null)
  return {
    bucket: { delete: deleteObject, get, put },
    deleteObject,
    get,
    put,
  }
}

function insertCharacter(database: DatabaseSync, id: number, name: string, status = 'active', sortOrder = id) {
  database.prepare('INSERT INTO characters (id, name, status, sort_order) VALUES (?, ?, ?, ?)').run(id, name, status, sortOrder)
}

function insertCommission(database: DatabaseSync, row: {
  id: number
  characterId: number
  fileName: string
  commissionDate?: string
  creatorName?: string
  workGroupId?: string | null
  partNumber?: number | null
  links?: string
  design?: string | null
  description?: string | null
  keyword?: string | null
  hidden?: number
}) {
  database.prepare(`
    INSERT INTO commissions (
      id, character_id, file_name, commission_date, creator_name, work_group_id, part_number,
      links, design, description, keyword, hidden
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    row.id,
    row.characterId,
    row.fileName,
    row.commissionDate ?? '2025-03-01',
    row.creatorName ?? 'sample-piece',
    row.workGroupId ?? null,
    row.partNumber ?? null,
    row.links ?? '[]',
    row.design ?? null,
    row.description ?? null,
    row.keyword ?? null,
    row.hidden ?? 0,
  )
}

function insertSourceImage(database: DatabaseSync, commissionFileName: string, commissionId: number | null, objectKey: string) {
  database.prepare(`
    INSERT INTO source_images (commission_file_name, commission_id, object_key, mime_type, byte_size, sha256)
    VALUES (?, ?, ?, 'image/jpeg', 3, 'hash')
  `).run(commissionFileName, commissionId, objectKey)
}

function seedDeletableCharacter(database: DatabaseSync, objectKeys: string[]) {
  database.exec('BEGIN')
  insertCharacter(database, 7, 'Alice')
  objectKeys.forEach((objectKey, index) => {
    const id = 1000 + index
    insertCommission(database, { id, characterId: 7, fileName: `alice-${index}` })
    insertSourceImage(database, `alice-${index}`, id, objectKey)
  })
  insertCharacter(database, 8, 'Bystander')
  insertCommission(database, { id: 800, characterId: 8, fileName: 'bystander' })
  insertSourceImage(database, 'bystander', 800, 'source-images/bystander.jpg')
  database.exec('COMMIT')
}

describe('admin worker API validation and security', () => {
  it('validates character name, required sourceImage, dates, and workGroup/partNumber rules before persistence', async () => {
    const prepare = vi.fn()
    const { bucket, put } = createImagesBucket()
    const env = {
      DB: { prepare },
      IMAGES: bucket,
    }

    const emptyChar = await handleAdminApiRequest(jsonReq('/api/admin/characters', 'POST', { name: '   ' }), env)
    expect(emptyChar.status).toBe(400)
    expect(await emptyChar.json()).toEqual({ status: 'error', message: 'Character name is required.' })

    const missingImgForm = new FormData()
    missingImgForm.set('characterId', '7')
    missingImgForm.set('commissionDate', '2025-03-01')
    const missingImg = await handleAdminApiRequest(new Request(`${baseUrl}/api/admin/commissions`, { method: 'POST', body: missingImgForm }), env)
    expect(missingImg.status).toBe(400)
    expect(await missingImg.json()).toEqual({ status: 'error', message: 'Source image is required for new commission entries.' })

    // Verify POST shares validateCommissionFields wiring once, then test all field error branches on PATCH.
    const postBadWorkGroup = await handleAdminApiRequest(commissionFormReq({
      workGroupId: 'not-a-uuid',
      partNumber: '1',
      sourceImage: new File([
        imageBytes('png'),
      ], 'test.png', { type: 'image/png' }),
    }), env)
    expect(postBadWorkGroup.status).toBe(400)
    expect(await postBadWorkGroup.json()).toEqual({ status: 'error', message: 'Work group must be a lowercase UUID v4.' })

    const patchCases: Array<[Record<string, unknown>, string]> = [
      [
        { commissionDate: '2025-02-30' },
        'Commission date must be a real calendar date.',
      ],
      [
        { commissionDate: '2999-12-31' },
        'Commission date cannot be in the future.',
      ],
      [
        { workGroupId: 'a1b2c3d4-e5f6-4789-a012-3456789abcde', partNumber: null },
        'Work group and part number must be set together.',
      ],
      [
        { workGroupId: null, partNumber: 2 },
        'Work group and part number must be set together.',
      ],
      [
        { workGroupId: 'invalid-uuid', partNumber: 1 },
        'Work group must be a lowercase UUID v4.',
      ],
      [
        { workGroupId: 'a1b2c3d4-e5f6-4789-a012-3456789abcde', partNumber: 0 },
        'Part number must be a positive integer.',
      ],
      [
        { workGroupId: 'a1b2c3d4-e5f6-4789-a012-3456789abcde', partNumber: 1.5 },
        'Part number must be a positive integer.',
      ],
    ]
    for (const [overrides, message] of patchCases) {
      const response = await handleAdminApiRequest(
        jsonReq('/api/admin/commissions/19', 'PATCH', patchCommissionBody(overrides)),
        env,
      )
      expect(response.status).toBe(400)
      expect(await response.json()).toEqual({ status: 'error', message })
    }

    expect(prepare).not.toHaveBeenCalled()
    expect(put).not.toHaveBeenCalled()
  })

  it('validates http(s) links and design URLs on create and PATCH', async () => {
    const { database, db } = createSQLiteD1()
    insertCharacter(database, 7, 'Alice')
    insertCommission(database, {
      id: 19,
      characterId: 7,
      fileName: 'existing',
      design: 'https://design.example/old',
    })
    const { bucket, put } = createImagesBucket()

    // Verify POST wiring once for invalid link and invalid design, then check all invalid schemes on PATCH.
    const postBadLink = await handleAdminApiRequest(
      commissionFormReq({
        links: 'javascript:alert(1)',
        sourceImage: new File([
          imageBytes('jpg'),
        ], 'a.jpg', { type: 'image/jpeg' }),
      }),
      { DB: db, IMAGES: bucket },
    )
    expect(postBadLink.status).toBe(400)
    expect(await postBadLink.json()).toEqual({ status: 'error', message: 'Link "javascript:alert(1)" must be an http(s) URL.' })

    const postBadDesign = await handleAdminApiRequest(
      commissionFormReq({
        design: 'javascript:alert(1)',
        sourceImage: new File([
          imageBytes('jpg'),
        ], 'a.jpg', { type: 'image/jpeg' }),
      }),
      { DB: db, IMAGES: bucket },
    )
    expect(postBadDesign.status).toBe(400)
    expect(await postBadDesign.json()).toEqual({ status: 'error', message: 'Design "javascript:alert(1)" must be an http(s) URL.' })

    for (const links of ['javascript:alert(1)', 'example.com', 'https://ok.example\nftp://x.example']) {
      const updated = await handleAdminApiRequest(
        jsonReq('/api/admin/commissions/19', 'PATCH', patchCommissionBody({ links })),
        { DB: db, IMAGES: bucket },
      )
      expect(updated.status).toBe(400)
      expect(await updated.json()).toEqual({
        status: 'error',
        message: expect.stringMatching(/^Link ".+" must be an http\(s\) URL\.$/),
      })
    }

    for (const design of ['Casual', 'javascript:alert(1)', 'example.com/design']) {
      const updated = await handleAdminApiRequest(
        jsonReq('/api/admin/commissions/19', 'PATCH', patchCommissionBody({ design })),
        { DB: db, IMAGES: bucket },
      )
      expect(updated.status).toBe(400)
      expect(await updated.json()).toEqual({ status: 'error', message: `Design "${design}" must be an http(s) URL.` })
    }
    expect(put).not.toHaveBeenCalled()
    expect(database.prepare('SELECT design FROM commissions WHERE id = 19').get()).toEqual({ design: 'https://design.example/old' })

    // Accept http(s) design on create and clear when PATCH sends empty or omitted design.
    expect((await handleAdminApiRequest(
      commissionFormReq({
        design: ' http://design.example/a ',
        sourceImage: new File([
          imageBytes('jpg'),
        ], 'a.jpg', { type: 'image/jpeg' }),
      }),
      { DB: db, IMAGES: bucket },
    )).status).toBe(200)
    expect(database.prepare('SELECT design FROM commissions WHERE id != 19').get()).toEqual({ design: 'http://design.example/a' })

    expect((await handleAdminApiRequest(jsonReq('/api/admin/commissions/19', 'PATCH', patchCommissionBody({ design: 'https://design.example/b' })), { DB: db })).status).toBe(200)
    expect(database.prepare('SELECT design FROM commissions WHERE id = 19').get()).toEqual({ design: 'https://design.example/b' })
    expect((await handleAdminApiRequest(jsonReq('/api/admin/commissions/19', 'PATCH', patchCommissionBody({ design: '' })), { DB: db })).status).toBe(200)
    expect(database.prepare('SELECT design FROM commissions WHERE id = 19').get()).toEqual({ design: null })
    expect((await handleAdminApiRequest(jsonReq('/api/admin/commissions/19', 'PATCH', patchCommissionBody({ design: 'https://design.example/c' })), { DB: db })).status).toBe(200)
    expect((await handleAdminApiRequest(jsonReq('/api/admin/commissions/19', 'PATCH', patchCommissionBody()), { DB: db })).status).toBe(200)
    expect(database.prepare('SELECT design FROM commissions WHERE id = 19').get()).toEqual({ design: null })
  })

  it('sniffs upload magic bytes, rejects oversized/bad uploads before R2 put, and prechecks Content-Length', async () => {
    const { database, db } = createSQLiteD1()
    insertCharacter(database, 7, 'Alice')
    insertCommission(database, { id: 19, characterId: 7, fileName: 'existing' })
    const { bucket, put } = createImagesBucket()

    // WebP disguised as .jpg -> 400
    const badCreate = await handleAdminApiRequest(
      commissionFormReq({
        sourceImage: new File([
          imageBytes('webp'),
        ], 'a.jpg', { type: 'image/jpeg' }),
      }),
      { DB: db, IMAGES: bucket },
    )
    expect(badCreate.status).toBe(400)
    expect(await badCreate.json()).toEqual({ status: 'error', message: 'Only JPG and PNG uploads are supported.' })

    // WebP on replacement -> 400
    const badReplaceForm = new FormData()
    badReplaceForm.set('sourceImage', new File([
      imageBytes('webp'),
    ], 'a.png', { type: 'image/png' }))
    const badReplace = await handleAdminApiRequest(
      new Request(`${baseUrl}/api/admin/commissions/19/source-image`, { method: 'POST', body: badReplaceForm }),
      { DB: db, IMAGES: bucket },
    )
    expect(badReplace.status).toBe(400)

    // Oversized actual body -> 400
    const oversized = new File([
      imageBytes('jpg'),
      new Uint8Array(10 * 1024 * 1024),
    ], 'a.jpg', { type: 'image/jpeg' })
    const bigRes = await handleAdminApiRequest(commissionFormReq({ sourceImage: oversized }), { DB: db, IMAGES: bucket })
    expect(bigRes.status).toBe(400)
    expect((await bigRes.json() as { message: string }).message).toContain('10 MiB')

    // Declared Content-Length precheck on both upload routes before reading body
    for (const path of ['/api/admin/commissions', '/api/admin/commissions/19/source-image']) {
      const req = new Request(`${baseUrl}${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'multipart/form-data; boundary=x',
          'Content-Length': String(12 * 1024 * 1024),
        },
        body: 'unread',
      })
      const precheck = await handleAdminApiRequest(req, { DB: db, IMAGES: bucket })
      expect(precheck.status).toBe(400)
      expect(await precheck.json()).toEqual({ status: 'error', message: 'Uploaded image must be 10 MiB or smaller.' })
      expect(req.bodyUsed).toBe(false)

      // Malformed multipart body returns 400 (never 500).
      const badMultipart = await handleAdminApiRequest(
        new Request(`${baseUrl}${path}`, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain' },
          body: 'not multipart',
        }),
        { DB: db, IMAGES: bucket },
      )
      expect(badMultipart.status).toBe(400)
      expect(await badMultipart.json()).toEqual({
        status: 'error',
        message: 'Request body is not valid multipart/form-data.',
      })
    }
    expect(put).not.toHaveBeenCalled()

    // PNG bytes named .jpg -> stored under .png key with image/png
    const pngAsJpg = await handleAdminApiRequest(
      commissionFormReq({
        sourceImage: new File([
          imageBytes('png'),
        ], 'a.jpg', { type: 'image/jpeg' }),
      }),
      { DB: db, IMAGES: bucket },
    )
    expect(pngAsJpg.status).toBe(200)
    expect(put.mock.calls[0]?.[0]).toMatch(flatPngKeyPattern)
    expect(put.mock.calls[0]?.[2]).toEqual({
      httpMetadata: { contentType: 'image/png' },
    })
  })

  it('enforces S-7 JSON body cap (413) and field/batch payload bounds', async () => {
    const { db } = createSQLiteD1()

    const declaredOversized = new Request(`${baseUrl}/api/admin/characters`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': String(1024 * 1024 + 1),
      },
      body: '{"name":"ok"}',
    })
    const declaredRes = await handleAdminApiRequest(declaredOversized, {})
    expect(declaredRes.status).toBe(413)
    expect(declaredOversized.bodyUsed).toBe(false)

    const streamedChunk = new TextEncoder().encode(JSON.stringify({
      name: 'a'.repeat(1024 * 1024 + 32),
    }))
    const streamedRes = await handleAdminApiRequest(
      new Request(`${baseUrl}/api/admin/characters`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: new ReadableStream({
          start(c) {
            c.enqueue(streamedChunk)
            c.close()
          },
        }),
        duplex: 'half',
      } as RequestInit),
      {},
    )
    expect(streamedRes.status).toBe(413)

    const tooLongName = 'x'.repeat(201)
    for (const res of [
      await handleAdminApiRequest(jsonReq('/api/admin/characters', 'POST', { name: tooLongName }), {}),
      await handleAdminApiRequest(jsonReq('/api/admin/characters/1', 'PATCH', { name: tooLongName, status: 'active' }), {}),
    ]) {
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ status: 'error', message: 'Character name must be 200 characters or fewer.' })
    }

    const patchBounds: Array<[Record<string, unknown>, string]> = [
      [
        {
          creatorName: 'c'.repeat(201),
        },
        'Creator name must be 200 characters or fewer.',
      ],
      [
        {
          description: 'd'.repeat(1001),
        },
        'Description must be 1000 characters or fewer.',
      ],
      [
        {
          keyword: 'k'.repeat(1001),
        },
        'Keywords must be 1000 characters or fewer.',
      ],
      [
        {
          links: Array.from({ length: 21 }, (_, i) => `https://example.com/${i}`).join('\n'),
        },
        'At most 20 links are allowed.',
      ],
      [
        { links: `https://example.com/${'a'.repeat(2040)}` },
        'Each link must be 2048 characters or fewer.',
      ],
      [
        { design: `https://example.com/${'b'.repeat(2040)}` },
        'Design URL must be 2048 characters or fewer.',
      ],
      [
        { links: 'https://example.com/a b' },
        'Link "https://example.com/a b" must be an http(s) URL.',
      ],
      [
        { design: 'https://example.com/\u0007' },
        'Design "https://example.com/\u0007" must be an http(s) URL.',
      ],
    ]
    for (const [patch, message] of patchBounds) {
      const res = await handleAdminApiRequest(jsonReq('/api/admin/commissions/19', 'PATCH', patchCommissionBody(patch)), {})
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ status: 'error', message })
    }

    const batchBounds: Array<[string, unknown, string]> = [
      [
        '/api/admin/aliases/batch',
        {
          rows: Array.from({ length: 1001 }, (_, i) => ({ creatorName: `c${i}`, aliases: [] })),
        },
        'At most 1000 alias rows may be updated per request.',
      ],
      [
        '/api/admin/character-aliases/batch',
        {
          rows: [
            {
              characterName: 'Alice',
              aliases: Array.from({ length: 101 }, (_, i) => `a-${i}`),
            },
          ],
        },
        'At most 100 aliases may be submitted per row.',
      ],
      [
        '/api/admin/keyword-aliases/batch',
        {
          rows: [
            {
              baseKeyword: 'k'.repeat(201),
              aliases: ['ok'],
            },
          ],
        },
        'Alias key must be 200 characters or fewer.',
      ],
      [
        '/api/admin/keyword-aliases/batch',
        {
          rows: [
            {
              baseKeyword: 'maid',
              aliases: [
                'a'.repeat(201),
              ],
            },
          ],
        },
        'Each alias must be 200 characters or fewer.',
      ],
      [
        '/api/admin/suggestion',
        {
          keywords: Array.from({ length: 201 }, (_, i) => `kw-${i}`),
        },
        'At most 200 featured keywords may be submitted.',
      ],
      [
        '/api/admin/suggestion',
        {
          keywords: [
            'f'.repeat(201),
          ],
        },
        'Each featured keyword must be 200 characters or fewer.',
      ],
    ]
    for (const [path, body, message] of batchBounds) {
      const res = await handleAdminApiRequest(jsonReq(path, 'POST', body), { DB: db })
      expect(res.status).toBe(400)
      expect(await res.json()).toEqual({ status: 'error', message })
    }
  })

  it('handles 404 unknown/removed routes and 503 missing DB/IMAGES bindings', async () => {
    expect((await handleAdminApiRequest(new Request(`${baseUrl}/api/admin/unknown`), {})).status).toBe(404)
    expect((await handleAdminApiRequest(new Request(`${baseUrl}/api/admin/assets/refresh`, { method: 'POST' }), {})).status).toBe(404)

    expect((await handleAdminApiRequest(jsonReq('/api/admin/suggestion', 'POST', {
      keywords: ['maid'],
    }), {})).status).toBe(503)
    expect((await handleAdminApiRequest(new Request(`${baseUrl}/api/admin/bootstrap`), {})).status).toBe(503)

    const missingImages = await handleAdminApiRequest(
      commissionFormReq({
        sourceImage: new File([
          imageBytes('png'),
        ], 'sample.png', { type: 'image/png' }),
      }, '/api/admin/commissions/19/source-image'),
      { DB: createSQLiteD1().db },
    )
    expect(missingImages.status).toBe(503)
    expect(await missingImages.json()).toEqual({ status: 'error', message: 'Admin worker IMAGES binding is required for this route.' })
  })
})

describe('admin worker native CRUD and R2 lifecycle', () => {
  it('handles character create, update, and order coercion natively', async () => {
    const { database, db } = createSQLiteD1()
    insertCharacter(database, 1, 'Existing', 'active', 4)

    expect((await handleAdminApiRequest(jsonReq('/api/admin/characters', 'POST', { name: '  Alice  ', status: 'archived' }), { DB: db })).status).toBe(200)
    expect(database.prepare('SELECT id, name, status, sort_order FROM characters ORDER BY sort_order').all()).toEqual([
      {
        id: 1,
        name: 'Existing',
        status: 'active',
        sort_order: 4,
      },
      {
        id: 2,
        name: 'Alice',
        status: 'archived',
        sort_order: 5,
      },
    ])

    expect((await handleAdminApiRequest(jsonReq('/api/admin/characters/2', 'PATCH', { name: '  Renamed  ', status: 'active' }), { DB: db })).status).toBe(200)
    expect((await handleAdminApiRequest(jsonReq('/api/admin/characters/order', 'PUT', {
      active: ['2', 1],
      archived: [],
    }), { DB: db })).status).toBe(200)
    expect(database.prepare('SELECT id, name, status, sort_order FROM characters ORDER BY sort_order').all()).toEqual([
      {
        id: 2,
        name: 'Renamed',
        status: 'active',
        sort_order: 1,
      },
      {
        id: 1,
        name: 'Existing',
        status: 'active',
        sort_order: 2,
      },
    ])
  })

  it('deletes character R2 objects (ID and legacy) after D1 commit and keeps 200 on R2 failure', async () => {
    const { database, db } = createSQLiteD1()
    seedDeletableCharacter(database, ['source-images/aaa-hash.jpg'])
    insertCommission(database, { id: 2000, characterId: 7, fileName: 'alice-legacy' })
    insertSourceImage(database, 'alice-legacy', null, 'source-images/bbb-hash.png')
    const { bucket, deleteObject } = createImagesBucket()
    const rowsAtDelete: number[] = []
    deleteObject.mockImplementation(async () => {
      rowsAtDelete.push((database.prepare('SELECT COUNT(*) as count FROM characters WHERE id = 7').get() as { count: number }).count)
      return {}
    })

    const res = await handleAdminApiRequest(new Request(`${baseUrl}/api/admin/characters/7`, { method: 'DELETE' }), { DB: db, IMAGES: bucket })
    expect(res.status).toBe(200)
    expect(deleteObject).toHaveBeenCalledTimes(1)
    expect((deleteObject.mock.calls[0]![0] as string[]).toSorted()).toEqual(['source-images/aaa-hash.jpg', 'source-images/bbb-hash.png'])
    expect(rowsAtDelete).toEqual([0])
    expect(database.prepare('SELECT id FROM characters').all()).toEqual([
      { id: 8 },
    ])
    expect(database.prepare('SELECT object_key FROM source_images').all()).toEqual([
      { object_key: 'source-images/bystander.jpg' },
    ])

    // R2 cleanup failure after D1 commit still returns 200.
    const second = createSQLiteD1()
    seedDeletableCharacter(second.database, ['source-images/aaa-hash.jpg'])
    const failBucket = createImagesBucket()
    failBucket.deleteObject.mockRejectedValue(new Error('R2 unavailable'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const failRes = await handleAdminApiRequest(new Request(`${baseUrl}/api/admin/characters/7`, { method: 'DELETE' }), { DB: second.db, IMAGES: failBucket.bucket })
    expect(failRes.status).toBe(200)
    expect(warn).toHaveBeenCalled()
    expect(second.database.prepare('SELECT id FROM characters').all()).toEqual([
      { id: 8 },
    ])
  })

  it('requires IMAGES binding (503) and batches >1000 R2 deletes on character delete', async () => {
    const missingEnv = createSQLiteD1()
    seedDeletableCharacter(missingEnv.database, ['source-images/aaa-hash.jpg'])
    const res503 = await handleAdminApiRequest(new Request(`${baseUrl}/api/admin/characters/7`, { method: 'DELETE' }), { DB: missingEnv.db })
    expect(res503.status).toBe(503)
    expect(missingEnv.database.prepare('SELECT COUNT(*) as c FROM characters').get()).toEqual({ c: 2 })

    const { database, db } = createSQLiteD1()
    const keys = Array.from({ length: 2500 }, (_, i) => `source-images/key-${i}.jpg`)
    seedDeletableCharacter(database, keys)
    const { bucket, deleteObject } = createImagesBucket()
    const res200 = await handleAdminApiRequest(new Request(`${baseUrl}/api/admin/characters/7`, { method: 'DELETE' }), { DB: db, IMAGES: bucket })
    expect(res200.status).toBe(200)
    expect(deleteObject.mock.calls.map(([batch]) => (batch as string[]).length)).toEqual([1000, 1000, 500])
  })

  it('handles create-commission, conflict rollback, update-commission, ungrouping, and delete-commission', async () => {
    const { database, db, batchCallCount } = createSQLiteD1()
    insertCharacter(database, 7, 'Alice')
    insertCharacter(database, 3, 'Gamma')
    const { bucket, get, put, deleteObject } = createImagesBucket()

    const created = await handleAdminApiRequest(commissionFormReq({
      characterId: '7',
      commissionDate: '  2025-03-01  ',
      creatorName: '  sample-piece  ',
      links: ' https://a.example \n\nhttps://b.example ',
      design: '  https://design.example/outfit  ',
      description: '  desc  ',
      keyword: '  tag  ',
      hidden: 'on',
      sourceImage: new File([
        imageBytes('png'),
      ], 'sample.png', { type: 'image/png' }),
    }), { DB: db, IMAGES: bucket })
    expect(created.status).toBe(200)
    expect(get).not.toHaveBeenCalled()
    expect(put).toHaveBeenCalledTimes(1)
    expect(put.mock.calls[0]?.[0]).toMatch(flatPngKeyPattern)
    expect(deleteObject).not.toHaveBeenCalled()

    const row = database.prepare('SELECT id, public_id, file_name, links, design, description, keyword, hidden FROM commissions').get() as { id: number, file_name: string }
    expect(row).toMatchObject({
      public_id: expect.stringMatching(uuidV4Pattern),
      file_name: expect.stringMatching(/^commission-[\w-]+$/),
      links: '["https://a.example","https://b.example"]',
      design: 'https://design.example/outfit',
      description: 'desc',
      keyword: 'tag',
      hidden: 1,
    })

    // Conflicting (workGroupId, partNumber) insert rolls back without deleting existing commission.
    const wg = 'a1b2c3d4-e5f6-4789-a012-3456789abcde'
    database.prepare('INSERT INTO commission_groups (id) VALUES (?)').run(wg)
    insertCommission(database, {
      id: 70,
      characterId: 7,
      fileName: 'existing-part-1',
      workGroupId: wg,
      partNumber: 1,
    })
    const conflict = await handleAdminApiRequest(commissionFormReq({
      characterId: '7',
      workGroupId: wg,
      partNumber: '1',
      sourceImage: new File([
        imageBytes('png'),
      ], 'sample.png', { type: 'image/png' }),
    }), { DB: db, IMAGES: bucket })
    expect(conflict.status).toBe(400)
    expect((await conflict.json() as { message: string }).message).toContain('UNIQUE constraint failed')
    expect(batchCallCount()).toBe(2)

    // PATCH updates fields and clears group/part when sending null.
    const updated = await handleAdminApiRequest(jsonReq('/api/admin/commissions/70', 'PATCH', {
      characterId: '3',
      commissionDate: '  2025-03-02  ',
      creatorName: '  updated  ',
      workGroupId: null,
      partNumber: null,
      links: ' https://one.example ',
      design: ' https://design.example/new ',
      description: '',
      keyword: ' glow ',
      hidden: true,
    }), { DB: db, IMAGES: bucket })
    expect(updated.status).toBe(200)
    expect(database.prepare('SELECT character_id, work_group_id, part_number, description, hidden FROM commissions WHERE id = 70').get()).toEqual({
      character_id: 3,
      work_group_id: null,
      part_number: null,
      description: null,
      hidden: 1,
    })

    // DELETE removes commission and cascades source_images while leaving others intact.
    expect((await handleAdminApiRequest(new Request(`${baseUrl}/api/admin/commissions/70`, { method: 'DELETE' }), { DB: db })).status).toBe(200)
    expect(database.prepare('SELECT id FROM commissions').all()).toEqual([
      { id: row.id },
    ])
  })

  it('replaces source image with distinct flat keys, deletes old after commit, and handles D1 errors safely', async () => {
    const { database, db } = createSQLiteD1()
    insertCharacter(database, 1, 'Alice')
    insertCommission(database, { id: 19, characterId: 1, fileName: '20250301_alice-maker' })
    const { bucket, put, deleteObject } = createImagesBucket()
    const keysAtDelete: unknown[] = []
    deleteObject.mockImplementation(async () => {
      keysAtDelete.push(database.prepare('SELECT object_key FROM source_images').all().map(r => r.object_key))
      return {}
    })

    for (let i = 0; i < 2; i += 1) {
      const form = new FormData()
      form.set('commissionFileName', 'stale-client-name')
      form.set('sourceImage', new File([
        imageBytes('png', 'same bytes'),
      ], 'sample.png', { type: 'image/png' }))
      const res = await handleAdminApiRequest(
        new Request(`${baseUrl}/api/admin/commissions/19/source-image`, { method: 'POST', body: form }),
        { DB: db, IMAGES: bucket },
      )
      expect(res.status).toBe(200)
    }

    const keys = put.mock.calls.map(c => c[0])
    expect(keys).toHaveLength(2)
    expect(keys[0]).not.toBe(keys[1])
    for (const k of keys) {
      expect(k).toMatch(flatPngKeyPattern)
      expect(k).not.toContain('20250301_alice-maker')
    }
    expect(database.prepare('SELECT commission_file_name, commission_id, object_key FROM source_images').all()).toEqual([
      { commission_file_name: '20250301_alice-maker', commission_id: 19, object_key: keys[1] },
    ])
    expect(deleteObject).toHaveBeenCalledTimes(1)
    expect(deleteObject).toHaveBeenCalledWith(keys[0])
    expect(keysAtDelete).toEqual([
      [keys[1]],
    ])

    // Deterministic Commission not found deletes newly uploaded R2 object.
    const delBucket = createImagesBucket()
    delBucket.put.mockImplementation(async () => {
      database.prepare('DELETE FROM commissions WHERE id = 19').run()
      return {}
    })
    const form2 = new FormData()
    form2.set('sourceImage', new File([
      imageBytes('png', 'bytes'),
    ], 's.png', { type: 'image/png' }))
    const notFoundRes = await handleAdminApiRequest(
      new Request(`${baseUrl}/api/admin/commissions/19/source-image`, { method: 'POST', body: form2 }),
      { DB: db, IMAGES: delBucket.bucket },
    )
    expect(notFoundRes.status).toBe(400)
    expect(delBucket.deleteObject).toHaveBeenCalledWith(delBucket.put.mock.calls[0]![0])

    // Ambiguous D1 error retains uploaded R2 object.
    insertCommission(database, { id: 20, characterId: 1, fileName: '20250302_alice-maker' })
    const ambBucket = createImagesBucket()
    const failingDb = {
      ...db,
      prepare(query: string) {
        const stmt = db.prepare(query)
        if (!query.includes('INSERT INTO source_images'))
          return stmt
        return {
          ...stmt,
          bind(...vals: unknown[]) {
            const bound = stmt.bind(...vals)
            return {
              ...bound,
              async all() { throw new Error('D1 connection lost after commit.') },
            }
          },
          all: async () => { throw new Error('D1 connection lost after commit.') },
        }
      },
    }
    const form3 = new FormData()
    form3.set('sourceImage', new File([
      imageBytes('jpg', 'rep'),
    ], 's.jpg', { type: 'image/jpeg' }))
    const ambRes = await handleAdminApiRequest(
      new Request(`${baseUrl}/api/admin/commissions/20/source-image`, { method: 'POST', body: form3 }),
      { DB: failingDb, IMAGES: ambBucket.bucket },
    )
    expect(ambRes.status).toBe(400)
    expect(ambBucket.put).toHaveBeenCalledTimes(1)
    expect(ambBucket.put.mock.calls[0]![0]).toMatch(flatJpgKeyPattern)
    expect(ambBucket.deleteObject).not.toHaveBeenCalled()
  })
})

describe('admin worker reads, source-image serving, writes, and proxies', () => {
  it('serves bootstrap, aliases, suggestion (excl. hidden), and character commissions in single batches with sourceImageHash', async () => {
    const { database, db, batchCallCount } = createSQLiteD1()
    seedAdminReadFixture(database)
    const statements: string[] = []
    const countingDb = {
      ...db,
      prepare(query: string) {
        statements.push(query)
        return db.prepare(query)
      },
    }

    const expectedCounts: Array<[string, number]> = [
      ['/api/admin/bootstrap', 4],
      ['/api/admin/aliases/bootstrap', 5],
      ['/api/admin/suggestion', 5],
    ]
    const payloads: Record<string, Record<string, unknown>> = {}
    let previousBatches = batchCallCount()
    for (const [path, count] of expectedCounts) {
      statements.length = 0
      const res = await handleAdminReadRequest(new Request(`${baseUrl}${path}`), { DB: countingDb })
      expect(res?.status).toBe(200)
      expect(statements).toHaveLength(count)
      expect(batchCallCount()).toBe(previousBatches + 1)
      previousBatches = batchCallCount()
      payloads[path] = await res!.json() as Record<string, unknown>
    }

    expect(payloads['/api/admin/bootstrap']!.characters).toHaveLength(2)
    expect(payloads['/api/admin/bootstrap']!.homeOpeningPlate).toEqual({
      commissionId: null,
      commissionIds: [],
      updatedAt: null,
    })
    expect((payloads['/api/admin/bootstrap']!.commissionSearchRows as Array<{ keyword: string }>).map(r => r.keyword)).toEqual(['maid, cafe', 'armor'])
    expect((payloads['/api/admin/bootstrap']!.commissionSearchRows as Array<{ sourceImageHash: string | null }>).map(r => r.sourceImageHash)).toEqual(['hash', null])
    expect(payloads['/api/admin/aliases/bootstrap']!.characterAliases).toContainEqual({
      characterName: 'Alice',
      aliases: ['Alicia'],
      commissionCount: 1,
    })
    expect(payloads['/api/admin/suggestion']).toEqual({
      featuredKeywords: ['maid', 'maker'],
      keywordOptions: [
        'Alice',
        'alice-maker',
        'Alicia',
        'cafe',
        'maid',
        'uniform',
      ],
    })

    const charRes = await handleAdminApiRequest(new Request(`${baseUrl}/api/admin/characters/1/commissions`), { DB: db })
    expect(charRes.status).toBe(200)
    expect((await charRes.json() as { commissions: Array<{ id: number, links: string[], sourceImageHash: string | null }> }).commissions[0]).toMatchObject({
      id: 10,
      links: ['https://alice.example/a', 'https://alice.example/b'],
      sourceImageHash: 'hash',
    })

    // Normalized-key character count summing and tied sort_order contiguity.
    const edge = createSQLiteD1()
    edge.database.exec(`
      INSERT INTO characters (id, name, status, sort_order) VALUES (1, 'Aria', 'active', 1), (2, 'aria ', 'active', 1);
      INSERT INTO commissions (id, character_id, file_name, links, commission_date) VALUES
        (10, 2, 'a', '[]', '2025-06-01'), (11, 1, 'b', '[]', '2025-01-01'), (12, 2, 'c', '[]', '2024-01-01');
    `)
    const aliasEdge = await (await handleAdminApiRequest(new Request(`${baseUrl}/api/admin/aliases/bootstrap`), { DB: edge.db })).json() as { characterAliases: Array<{ commissionCount: number }> }
    expect(aliasEdge.characterAliases).toEqual([
      expect.objectContaining({ commissionCount: 3 }),
    ])
    const bootEdge = await (await handleAdminApiRequest(new Request(`${baseUrl}/api/admin/bootstrap`), { DB: edge.db })).json() as { characters: Array<{ id: number }>, commissionSearchRows: Array<{ characterId: number }> }
    expect(bootEdge.characters.map(c => c.id)).toEqual([1, 2])
    expect(bootEdge.commissionSearchRows.map(c => c.characterId)).toEqual([1, 2, 2])
  })

  it('serves source images by ID, handles strong/weak ETags + body cancel, rejects missing keys, and validates MIME', async () => {
    const { database, db } = createSQLiteD1()
    seedAdminReadFixture(database)
    const body = new Uint8Array([1, 2, 3]).buffer

    // 200 GET (unversioned and wrong ?v= must revalidate; matching ?v=<sha256> is immutable)
    const get = vi.fn(async (key: string) => key === 'source-images/commission-opaque-key/hash.jpg'
      ? createR2Object(body, { contentType: 'image/jpeg', httpEtag: '"hash-etag"' })
      : null)
    const res200 = await handleAdminApiRequest(new Request(`${baseUrl}/api/admin/commissions/10/source-image`), {
      DB: db,
      IMAGES: { get },
    })
    expect(res200.status).toBe(200)
    expect(res200.headers.get('ETag')).toBe('"hash-etag"')
    expect(res200.headers.get('Cache-Control')).toBe('private, no-cache')
    expect(await res200.arrayBuffer()).toEqual(body)
    expect(get).toHaveBeenLastCalledWith('source-images/commission-opaque-key/hash.jpg')

    const immutableRes = await handleAdminApiRequest(new Request(`${baseUrl}/api/admin/commissions/10/source-image?v=hash`), {
      DB: db,
      IMAGES: { get },
    })
    expect(immutableRes.status).toBe(200)
    expect(immutableRes.headers.get('Cache-Control')).toBe('private, max-age=31536000, immutable')

    const wrongVersionRes = await handleAdminApiRequest(new Request(`${baseUrl}/api/admin/commissions/10/source-image?v=wrong`), {
      DB: db,
      IMAGES: { get },
    })
    expect(wrongVersionRes.status).toBe(200)
    expect(wrongVersionRes.headers.get('Cache-Control')).toBe('private, no-cache')

    // 304 with weak/strong ETag match + body cancellation, plus body-less R2 onlyIf hit
    let cancelled = false
    const conditionalGet = vi.fn(async () => ({
      httpMetadata: { contentType: 'image/jpeg' },
      httpEtag: '"hash-etag"',
      size: 3,
      body: new ReadableStream({
        cancel() { cancelled = true },
      }),
      async arrayBuffer() { return body },
    }))
    const weakRes = await handleAdminApiRequest(
      new Request(`${baseUrl}/api/admin/commissions/10/source-image`, {
        headers: { 'If-None-Match': 'W/"hash-etag"' },
      }),
      {
        DB: db,
        IMAGES: { get: conditionalGet },
      },
    )
    expect(weakRes.status).toBe(304)
    expect(cancelled).toBe(true)
    expect(conditionalGet).toHaveBeenCalledWith(
      'source-images/commission-opaque-key/hash.jpg',
      expect.objectContaining({
        onlyIf: expect.any(Headers),
      }),
    )

    const bodylessR2Hit = await handleAdminApiRequest(
      new Request(`${baseUrl}/api/admin/commissions/10/source-image`, {
        headers: { 'If-None-Match': '"hash-etag"' },
      }),
      {
        DB: db,
        IMAGES: {
          get: async () => ({
            httpMetadata: { contentType: 'image/jpeg' },
            httpEtag: '"hash-etag"',
            size: 3,
          }),
        },
      },
    )
    expect(bodylessR2Hit.status).toBe(304)

    const strongClientWeakStored = await handleAdminApiRequest(
      new Request(`${baseUrl}/api/admin/commissions/10/source-image`, {
        headers: { 'If-None-Match': '"hash-etag"' },
      }),
      {
        DB: db,
        IMAGES: {
          get: async () => createR2Object(body, { contentType: 'image/jpeg', httpEtag: 'W/"hash-etag"' }),
        },
      },
    )
    expect(strongClientWeakStored.status).toBe(304)

    // Missing metadata (commission 11) and missing R2 key -> 404 without probing root keys
    const probeGet = vi.fn(async () => createR2Object(body, { contentType: 'image/png' }))
    expect((await handleAdminApiRequest(new Request(`${baseUrl}/api/admin/commissions/11/source-image`), {
      DB: db,
      IMAGES: { get: probeGet },
    })).status).toBe(404)
    expect(probeGet).not.toHaveBeenCalled()

    const missingKeyGet = vi.fn(async () => null)
    expect((await handleAdminApiRequest(new Request(`${baseUrl}/api/admin/commissions/10/source-image`), {
      DB: db,
      IMAGES: { get: missingKeyGet },
    })).status).toBe(404)
    expect(missingKeyGet).toHaveBeenCalledWith('source-images/commission-opaque-key/hash.jpg')

    // MIME fallback and 500 on non-image key/contentType
    database.prepare('UPDATE source_images SET object_key = ? WHERE commission_id = 10').run('source-images/x.png')
    const mimeFallback = await handleAdminApiRequest(
      new Request(`${baseUrl}/api/admin/commissions/10/source-image`),
      {
        DB: db,
        IMAGES: {
          get: async () => createR2Object(body, { contentType: 'text/html' }),
        },
      },
    )
    expect(mimeFallback.status).toBe(200)
    expect(mimeFallback.headers.get('Content-Type')).toBe('image/png')

    database.prepare('UPDATE source_images SET object_key = ? WHERE commission_id = 10').run('source-images/x.html')
    const badMime = await handleAdminApiRequest(
      new Request(`${baseUrl}/api/admin/commissions/10/source-image`),
      {
        DB: db,
        IMAGES: {
          get: async () => createR2Object(body, { contentType: 'text/html' }),
        },
      },
    )
    expect(badMime.status).toBe(500)
  })

  it('writes featured keywords (and clears on []), validates malformed shapes, and handles creator alias batches', async () => {
    const { database, db } = createSQLiteD1()
    database.exec('INSERT INTO home_featured_search_keywords (keyword, sort_order) VALUES (\'stale\', 1)')

    for (const badBody of [
      {
        featuredKeywords: ['maid'],
      },
      { keywordsJson: '"maid"' },
      {
        keywords: { maid: true },
      },
    ]) {
      expect((await handleAdminApiRequest(jsonReq('/api/admin/suggestion', 'POST', badBody), { DB: db })).status).toBe(400)
    }
    expect(database.prepare('SELECT keyword FROM home_featured_search_keywords').all()).toEqual([
      { keyword: 'stale' },
    ])

    expect((await handleAdminApiRequest(jsonReq('/api/admin/suggestion', 'POST', {
      keywordsJson: JSON.stringify(['  Kanaut Nishe ', 'maid', 'kanaut   nishe']),
    }), { DB: db })).status).toBe(200)
    expect(database.prepare('SELECT keyword FROM home_featured_search_keywords ORDER BY sort_order').all()).toEqual([
      { keyword: 'Kanaut Nishe' },
      { keyword: 'maid' },
    ])

    expect((await handleAdminApiRequest(jsonReq('/api/admin/suggestion', 'POST', { keywords: [] }), { DB: db })).status).toBe(200)
    expect(database.prepare('SELECT keyword FROM home_featured_search_keywords').all()).toEqual([])

    expect((await handleAdminApiRequest(jsonReq('/api/admin/aliases/batch', 'POST', {
      rows: [
        {
          creatorName: 'Q (part 1)',
          aliases: ['Cue'],
        },
        {
          creatorName: 'Q (part 2)',
          aliases: ['cue'],
        },
      ],
    }), { DB: db })).status).toBe(200)
    const saved = database.prepare('SELECT creator_name, aliases FROM creator_aliases').all() as Array<{ creator_name: string, aliases: string }>
    expect(saved.map(r => r.creator_name)).toEqual(['Q'])
    expect(JSON.parse(saved[0]!.aliases)).toEqual(expect.arrayContaining(['Cue', 'cue']))

    database.exec('INSERT INTO creator_aliases (creator_name, aliases) VALUES (\'Other\', \'["o"]\')')
    expect((await handleAdminApiRequest(jsonReq('/api/admin/aliases/batch', 'POST', {
      rowsJson: JSON.stringify([
        { creatorName: 'Q (part 1)', alias: '' },
      ]),
    }), { DB: db })).status).toBe(200)
    expect(database.prepare('SELECT creator_name, aliases FROM creator_aliases').all()).toEqual([
      { creator_name: 'Other', aliases: '["o"]' },
    ])
  })

  it('serves and updates /api/admin/home-opening-plate pool (0-5 + legacy), wires bootstrap, and enforces hidden/delete resets', async () => {
    const { database, db } = createSQLiteD1()
    seedAdminReadFixture(database)
    insertCommission(database, {
      id: 12,
      characterId: 1,
      fileName: '20250302_no-image',
      hidden: 0,
    })
    for (const id of [13, 14, 15, 16, 17]) {
      insertCommission(database, {
        id,
        characterId: id % 2 === 0
          ? 1
          : 2,
        fileName: `2025030${id - 10}_extra`,
        hidden: 0,
      })
      insertSourceImage(database, `2025030${id - 10}_extra`, id, `source-images/extra-${id}.jpg`)
    }

    // Missing DB binding on GET returns 503; PUT validates payload before checking DB binding.
    expect((await handleAdminApiRequest(new Request(`${baseUrl}/api/admin/home-opening-plate`), {})).status).toBe(503)
    const invalidBodies: Array<[Record<string, unknown>, string]> = [
      [
        {},
        'Commission identifier must be a positive integer or null.',
      ],
      [
        { commissionId: '10' },
        'Commission identifier must be a positive integer or null.',
      ],
      [
        { commissionId: 0 },
        'Commission identifier must be a positive integer or null.',
      ],
      [
        { commissionId: -1 },
        'Commission identifier must be a positive integer or null.',
      ],
      [
        { commissionId: 1.5 },
        'Commission identifier must be a positive integer or null.',
      ],
      [
        { commissionId: true },
        'Commission identifier must be a positive integer or null.',
      ],
      [
        { commissionIds: '10' },
        'Opening plate commissionIds must be an array of up to 5 positive integers.',
      ],
      [
        {
          commissionIds: [10, 13, 14, 15, 16, 17],
        },
        'At most 5 commissions can be set in the opening plate pool.',
      ],
      [
        {
          commissionIds: [10, 0],
        },
        'Commission identifier must be a positive integer.',
      ],
      [
        {
          commissionIds: [10, -2],
        },
        'Commission identifier must be a positive integer.',
      ],
      [
        {
          commissionIds: [10, 1.5],
        },
        'Commission identifier must be a positive integer.',
      ],
      [
        {
          commissionIds: [10, '13'],
        },
        'Commission identifier must be a positive integer.',
      ],
      [
        {
          commissionIds: [10, 13, 10],
        },
        'Opening plate commissionIds must not contain duplicates.',
      ],
      [
        {
          commissionIds: [10],
          expectedCommissionIds: null,
        },
        'Opening plate expectedCommissionIds must be an array of up to 5 positive integers.',
      ],
      [
        {
          commissionIds: [10],
          expectedCommissionIds: [10, 13, 14, 15, 16, 17],
        },
        'At most 5 commissions can be set in the opening plate pool.',
      ],
      [
        {
          commissionIds: [10],
          expectedCommissionIds: [10, 0],
        },
        'Commission identifier must be a positive integer.',
      ],
      [
        {
          commissionIds: [10],
          expectedCommissionIds: [10, 10],
        },
        'Opening plate expectedCommissionIds must not contain duplicates.',
      ],
    ]
    for (const [invalidBody, expectedMessage] of invalidBodies) {
      const badRes = await handleAdminApiRequest(jsonReq('/api/admin/home-opening-plate', 'PUT', invalidBody), {})
      expect(badRes.status).toBe(400)
      expect(await badRes.json()).toEqual({
        status: 'error',
        message: expectedMessage,
      })
    }
    expect((await handleAdminApiRequest(jsonReq('/api/admin/home-opening-plate', 'PUT', { commissionId: null }), {})).status).toBe(503)
    expect((await handleAdminApiRequest(jsonReq('/api/admin/home-opening-plate', 'PUT', { commissionIds: [] }), {})).status).toBe(503)

    // Initial GET is Auto.
    const initialGet = await handleAdminApiRequest(new Request(`${baseUrl}/api/admin/home-opening-plate`), { DB: db })
    expect(initialGet.status).toBe(200)
    expect(await initialGet.json()).toEqual({
      commissionId: null,
      commissionIds: [],
      updatedAt: null,
    })

    // Reject missing, hidden (11), and image-less (12) commissions (both single and multi-item pool).
    const missingRes = await handleAdminApiRequest(jsonReq('/api/admin/home-opening-plate', 'PUT', {
      commissionIds: [10, 999],
    }), { DB: db })
    expect(missingRes.status).toBe(400)
    expect(await missingRes.json()).toEqual({ status: 'error', message: 'Commission not found.' })

    const hiddenRes = await handleAdminApiRequest(jsonReq('/api/admin/home-opening-plate', 'PUT', {
      commissionIds: [10, 11],
    }), { DB: db })
    expect(hiddenRes.status).toBe(400)
    expect(await hiddenRes.json()).toEqual({ status: 'error', message: 'Hidden commissions cannot be set as the opening plate.' })

    const noImageRes = await handleAdminApiRequest(jsonReq('/api/admin/home-opening-plate', 'PUT', { commissionId: 12 }), { DB: db })
    expect(noImageRes.status).toBe(400)
    expect(await noImageRes.json()).toEqual({ status: 'error', message: 'Opening plate commission must have a source image.' })

    // Legacy single-commission PUT ({ commissionId: 10 }) works and exposes both commissionId and commissionIds.
    const setRes = await handleAdminApiRequest(jsonReq('/api/admin/home-opening-plate', 'PUT', { commissionId: 10 }), { DB: db })
    expect(setRes.status).toBe(200)
    const setPayload = await setRes.json() as {
      status: string
      message: string
      commissionId: number | null
      commissionIds: number[]
      updatedAt: string | null
      homeOpeningPlate: { commissionId: number | null, commissionIds: number[], updatedAt: string | null }
    }
    expect(setPayload).toEqual({
      status: 'success',
      message: 'Home opening plate saved.',
      commissionId: 10,
      commissionIds: [10],
      updatedAt: expect.any(String),
      homeOpeningPlate: {
        commissionId: 10,
        commissionIds: [10],
        updatedAt: setPayload.updatedAt,
      },
    })

    const curatedGet = await handleAdminApiRequest(new Request(`${baseUrl}/api/admin/home-opening-plate`), { DB: db })
    expect(curatedGet.status).toBe(200)
    expect(await curatedGet.json()).toEqual(setPayload.homeOpeningPlate)

    // Ordered 5-item pool PUT preserves exact slot order and mirrors slot 0 to legacy home_opening_plate.
    const poolIds = [10, 15, 13, 16, 14]
    const poolRes = await handleAdminApiRequest(jsonReq('/api/admin/home-opening-plate', 'PUT', { commissionIds: poolIds }), { DB: db })
    expect(poolRes.status).toBe(200)
    const poolPayload = await poolRes.json() as typeof setPayload
    expect(poolPayload).toEqual({
      status: 'success',
      message: 'Home opening plate saved.',
      commissionId: 10,
      commissionIds: poolIds,
      updatedAt: expect.any(String),
      homeOpeningPlate: {
        commissionId: 10,
        commissionIds: poolIds,
        updatedAt: poolPayload.updatedAt,
      },
    })
    expect(database.prepare('SELECT commission_id FROM home_opening_plate WHERE singleton_id = 1').get()).toEqual({ commission_id: 10 })

    const bootAfterSet = await (await handleAdminApiRequest(new Request(`${baseUrl}/api/admin/bootstrap`), { DB: db })).json() as {
      homeOpeningPlate: { commissionId: number | null, commissionIds: number[], updatedAt: string | null }
    }
    expect(bootAfterSet.homeOpeningPlate).toEqual(poolPayload.homeOpeningPlate)

    // Optimistic concurrency guard: stale expectedCommissionIds returns 409 with latest pool and does not overwrite D1.
    const staleConflictRes = await handleAdminApiRequest(jsonReq('/api/admin/home-opening-plate', 'PUT', {
      commissionIds: [10],
      expectedCommissionIds: [10, 13],
    }), { DB: db })
    expect(staleConflictRes.status).toBe(409)
    expect(await staleConflictRes.json()).toEqual({
      status: 'error',
      message: 'Opening plate pool was updated elsewhere. Loaded the latest pool.',
      error: 'Opening plate pool was updated elsewhere. Loaded the latest pool.',
      homeOpeningPlate: poolPayload.homeOpeningPlate,
    })

    // Matching expectedCommissionIds succeeds.
    const matchedRes = await handleAdminApiRequest(jsonReq('/api/admin/home-opening-plate', 'PUT', {
      commissionIds: poolIds,
      expectedCommissionIds: poolIds,
    }), { DB: db })
    expect(matchedRes.status).toBe(200)

    // Hiding slot 0 (10) via PATCH atomically removes it from the pool and mirrors slot 1 (15) into legacy home_opening_plate.
    const hideRes = await handleAdminApiRequest(jsonReq('/api/admin/commissions/10', 'PATCH', {
      characterId: 1,
      commissionDate: '2025-03-01',
      creatorName: 'alice-maker',
      workGroupId: null,
      partNumber: null,
      links: 'https://alice.example/a\nhttps://alice.example/b',
      design: '',
      description: 'soft lighting',
      keyword: 'maid, cafe',
      hidden: true,
    }), { DB: db })
    expect(hideRes.status).toBe(200)
    expect(await (await handleAdminApiRequest(new Request(`${baseUrl}/api/admin/home-opening-plate`), { DB: db })).json()).toEqual({
      commissionId: 15,
      commissionIds: [15, 13, 16, 14],
      updatedAt: expect.any(String),
    })
    expect(database.prepare('SELECT commission_id FROM home_opening_plate WHERE singleton_id = 1').get()).toEqual({ commission_id: 15 })

    // Un-hiding 10 afterwards does not resurrect it into the pool.
    const unhideRes = await handleAdminApiRequest(jsonReq('/api/admin/commissions/10', 'PATCH', {
      characterId: 1,
      commissionDate: '2025-03-01',
      creatorName: 'alice-maker',
      workGroupId: null,
      partNumber: null,
      links: 'https://alice.example/a\nhttps://alice.example/b',
      design: '',
      description: 'soft lighting',
      keyword: 'maid, cafe',
      hidden: false,
    }), { DB: db })
    expect(unhideRes.status).toBe(200)
    expect(await (await handleAdminApiRequest(new Request(`${baseUrl}/api/admin/home-opening-plate`), { DB: db })).json()).toEqual({
      commissionId: 15,
      commissionIds: [15, 13, 16, 14],
      updatedAt: expect.any(String),
    })

    // DELETE current slot 0 (15) removes it from pool and promotes next item (13) in legacy home_opening_plate.
    expect((await handleAdminApiRequest(new Request(`${baseUrl}/api/admin/commissions/15`, { method: 'DELETE' }), { DB: db })).status).toBe(200)
    expect(await (await handleAdminApiRequest(new Request(`${baseUrl}/api/admin/home-opening-plate`), { DB: db })).json()).toEqual({
      commissionId: 13,
      commissionIds: [13, 16, 14],
      updatedAt: expect.any(String),
    })
    expect(database.prepare('SELECT commission_id FROM home_opening_plate WHERE singleton_id = 1').get()).toEqual({ commission_id: 13 })

    // Stale reset to Auto with mismatched expectedCommissionIds returns 409 and preserves current pool.
    const staleResetRes = await handleAdminApiRequest(jsonReq('/api/admin/home-opening-plate', 'PUT', {
      commissionIds: [],
      expectedCommissionIds: [13, 16],
    }), { DB: db })
    expect(staleResetRes.status).toBe(409)
    expect(await staleResetRes.json()).toEqual({
      status: 'error',
      message: 'Opening plate pool was updated elsewhere. Loaded the latest pool.',
      error: 'Opening plate pool was updated elsewhere. Loaded the latest pool.',
      homeOpeningPlate: {
        commissionId: 13,
        commissionIds: [13, 16, 14],
        updatedAt: expect.any(String),
      },
    })

    // Explicit reset via { commissionIds: [], expectedCommissionIds } clears both pool and legacy table.
    const resetPoolRes = await handleAdminApiRequest(jsonReq('/api/admin/home-opening-plate', 'PUT', {
      commissionIds: [],
      expectedCommissionIds: [13, 16, 14],
    }), { DB: db })
    expect(resetPoolRes.status).toBe(200)
    expect(await resetPoolRes.json()).toEqual({
      status: 'success',
      message: 'Home opening plate reset to automatic.',
      commissionId: null,
      commissionIds: [],
      updatedAt: null,
      homeOpeningPlate: {
        commissionId: null,
        commissionIds: [],
        updatedAt: null,
      },
    })
    expect(database.prepare('SELECT * FROM home_opening_plate').all()).toEqual([])

    // Re-curate single item then reset via legacy { commissionId: null } and verify DELETE of last item resets to Auto.
    expect((await handleAdminApiRequest(jsonReq('/api/admin/home-opening-plate', 'PUT', { commissionId: 10 }), { DB: db })).status).toBe(200)
    const resetLegacyRes = await handleAdminApiRequest(jsonReq('/api/admin/home-opening-plate', 'PUT', { commissionId: null }), { DB: db })
    expect(resetLegacyRes.status).toBe(200)
    expect(await resetLegacyRes.json()).toEqual({
      status: 'success',
      message: 'Home opening plate reset to automatic.',
      commissionId: null,
      commissionIds: [],
      updatedAt: null,
      homeOpeningPlate: {
        commissionId: null,
        commissionIds: [],
        updatedAt: null,
      },
    })

    expect((await handleAdminApiRequest(jsonReq('/api/admin/home-opening-plate', 'PUT', { commissionId: 10 }), { DB: db })).status).toBe(200)
    expect((await handleAdminApiRequest(new Request(`${baseUrl}/api/admin/commissions/10`, { method: 'DELETE' }), { DB: db })).status).toBe(200)
    expect(await (await handleAdminApiRequest(new Request(`${baseUrl}/api/admin/home-opening-plate`), { DB: db })).json()).toEqual({
      commissionId: null,
      commissionIds: [],
      updatedAt: null,
    })
  })

  it('handles rebuild dispatch, Rybbit interest/link-clicks proxies, and /aliases/suggest routing', async () => {
    const githubFetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', githubFetch)
    const rebuildRes = await handleAdminApiRequest(new Request(`${baseUrl}/api/admin/rebuild`, { method: 'POST' }), { GITHUB_DISPATCH_TOKEN: 'test-token' })
    const rebuildPayload = await rebuildRes.json() as { dispatchedAt: string }
    expect(rebuildRes.status).toBe(200)
    expect(JSON.parse(String(githubFetch.mock.calls[0]?.[1]?.body)).client_payload.fact_source_version).toBe(rebuildPayload.dispatchedAt)

    const id1 = '11111111-1111-4111-8111-111111111111'
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      data: [
        { propertyKey: 'commission', propertyValue: id1, count: 2 },
        { propertyKey: 'commission', propertyValue: ` ${id1} `, count: 3 },
        { propertyKey: 'commission', propertyValue: '__proto__', count: 9 },
        { propertyKey: 'commission', propertyValue: 'abc', count: 4 },
        { propertyKey: 'sub_event', propertyValue: 'old', count: 7 },
      ],
    })))
    const interestOk = await handleAdminApiRequest(new Request(`${baseUrl}/api/admin/interest`), { RYBBIT_API_KEY: 'rybbit-key' })
    expect(interestOk.status).toBe(200)
    expect(interestOk.headers.get('Cache-Control')).toBe('private, max-age=60')
    expect(await interestOk.json()).toEqual({
      since: '2026-10-31',
      counts: { [id1]: 5 },
    })

    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      data: [
        { url: 'https://www.pixiv.net/artworks/1', count: 12 },
        { url: '  ', count: 3 },
        { url: 'https://x.com/a', count: 'bad' },
      ],
    })))
    const clicksOk = await handleAdminApiRequest(new Request(`${baseUrl}/api/admin/link-clicks`), { RYBBIT_API_KEY: 'rybbit-key' })
    expect(clicksOk.status).toBe(200)
    expect(clicksOk.headers.get('Cache-Control')).toBe('private, max-age=60')
    expect((await clicksOk.json() as { clicks: unknown }).clicks).toEqual([
      { url: 'https://www.pixiv.net/artworks/1', count: 12 },
    ])

    const interestMissing = await handleAdminApiRequest(new Request(`${baseUrl}/api/admin/interest`), {})
    expect(interestMissing.status).toBe(503)
    expect(interestMissing.headers.get('Cache-Control')).toBe('no-store')
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('boom secret-key'))))
    const rybbitErr = await handleAdminApiRequest(new Request(`${baseUrl}/api/admin/link-clicks`), { RYBBIT_API_KEY: 'secret-key' })
    expect(rybbitErr.status).toBe(502)
    expect(rybbitErr.headers.get('Cache-Control')).toBe('no-store')
    expect(JSON.stringify(await rybbitErr.json())).not.toContain('secret-key')

    // /api/admin/aliases/suggest validation, DB binding, deterministic mode, and 502 mapping
    expect((await handleAdminApiRequest(jsonReq('/api/admin/aliases/suggest', 'POST', {
      kind: 'character',
      items: ['Lucia'],
    }), {})).status).toBe(400)
    expect((await handleAdminApiRequest(jsonReq('/api/admin/aliases/suggest', 'POST', { kind: 'creator', items: [] }), {})).status).toBe(400)
    expect((await handleAdminApiRequest(jsonReq('/api/admin/aliases/suggest', 'POST', {
      kind: 'keyword',
      items: Array.from({ length: 21 }, (_, i) => `k${i}`),
    }), {})).status).toBe(400)
    expect((await handleAdminApiRequest(jsonReq('/api/admin/aliases/suggest', 'POST', {
      kind: 'creator',
      items: ['アタ'],
    }), {})).status).toBe(503)

    const { db } = createSQLiteD1()
    const suggestOk = await handleAdminApiRequest(jsonReq('/api/admin/aliases/suggest', 'POST', {
      kind: 'creator',
      items: ['アタ (part 2)', 'アタ'],
    }), { DB: db })
    expect(suggestOk.status).toBe(200)
    expect(await suggestOk.json()).toMatchObject({
      kind: 'creator',
      mode: 'deterministic_only',
      suggestions: [
        {
          term: 'アタ',
          aliases: ['Ata'],
          source: 'kana',
        },
      ],
    })

    vi.stubGlobal('fetch', vi.fn(async () => new Response('upstream boom', { status: 500 })))
    expect((await handleAdminApiRequest(jsonReq('/api/admin/aliases/suggest', 'POST', {
      kind: 'keyword',
      items: ['Sekai'],
    }), { DB: db, ALIAS_LLM_API_KEY: 'k' })).status).toBe(502)
  })

  it('self-heals /api/admin/bootstrap and /api/admin/home-opening-plate when opening-plate tables do not exist yet and seeds from legacy home_opening_plate', async () => {
    const bootCase = createSQLiteD1()
    seedAdminReadFixture(bootCase.database)
    bootCase.database.exec('DROP TABLE home_opening_plate_pool; DROP TABLE home_opening_plate;')

    const bootRes = await handleAdminReadRequest(new Request(`${baseUrl}/api/admin/bootstrap`), { DB: bootCase.db })
    expect(bootRes?.status).toBe(200)
    const bootPayload = await bootRes!.json() as {
      characters: unknown[]
      homeOpeningPlate: { commissionId: number | null, commissionIds: number[], updatedAt: string | null }
    }
    expect(bootPayload.characters).toHaveLength(2)
    expect(bootPayload.homeOpeningPlate).toEqual({
      commissionId: null,
      commissionIds: [],
      updatedAt: null,
    })

    // Unmigrated 0006 DB (home_opening_plate populated, home_opening_plate_pool missing) self-heals and seeds slot 0.
    const plateCase = createSQLiteD1()
    seedAdminReadFixture(plateCase.database)
    plateCase.database.exec(`
      DROP TABLE home_opening_plate_pool;
      INSERT INTO home_opening_plate (singleton_id, commission_id, updated_at)
      VALUES (1, 10, '2026-08-01T00:00:00.000Z');
    `)

    const plateRes = await handleAdminReadRequest(new Request(`${baseUrl}/api/admin/home-opening-plate`), { DB: plateCase.db })
    expect(plateRes?.status).toBe(200)
    expect(await plateRes!.json()).toEqual({
      commissionId: 10,
      commissionIds: [10],
      updatedAt: '2026-08-01T00:00:00.000Z',
    })
    expect(plateCase.database.prepare('SELECT sort_order, commission_id, updated_at FROM home_opening_plate_pool').all()).toEqual([
      { sort_order: 0, commission_id: 10, updated_at: '2026-08-01T00:00:00.000Z' },
    ])
  })
})
