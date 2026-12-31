import type { GeneratedFactSourceContent, GeneratedSourceImageManifest } from '@commission-index/domain'
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  buildSourceImageFileRecord,
  createSnapshot,
  factSourceSnapshotSql,
  factSourceSnapshotSqlWithLegacyOpeningPlate,
  factSourceSnapshotSqlWithoutOpeningPlate,
  getLocalImageName,
  main,
  resolveReusableSourceImageRecord,
  verifyExistingSnapshot,
} from '../scripts/exportWebFactSource'
import { resolveOfflineFactSourceTarget } from '../scripts/offlineFactSourceTarget'
import {
  createTempDir,
  mockWranglerSpawn,
  spyOnWranglerSpawn,
  spyOnWranglerSpawnSync,
  stubNoRestR2Env,
} from '../test/scriptHelpers'
import { createSQLiteD1 } from '../test/sqliteD1'

const temporaryDirectory = () => createTempDir('fact-source-test-')

function fixture() {
  const meta = {
    schemaVersion: 4 as const,
    source: 'remote-admin-fact-source' as const,
    exportedAt: '2026-01-01T00:00:00Z',
    revision: 'fixture',
    databaseBinding: 'fixture',
    imagesBucket: 'fixture',
  }
  const content: GeneratedFactSourceContent = {
    meta,
    characters: [],
    creatorAliases: [],
    keywordAliases: [],
    featuredSearchKeywords: ['old'],
    openingPlatePublicId: null,
    openingPlatePublicIds: [],
  }
  const manifest: GeneratedSourceImageManifest = { meta, files: [], missing: [] }
  return { content, manifest }
}

const fixturePublicId = (n: number) => `${n.toString(16).padStart(4, '0')}0000-0000-4000-8000-${String(n).padStart(12, '0')}`

function saveFixture(directory: string, snapshot: ReturnType<typeof createSnapshot>) {
  const target = path.join(directory, 'fact-source')
  mkdirSync(target, { recursive: true })
  writeFileSync(path.join(target, 'content.json'), JSON.stringify(snapshot.content))
  writeFileSync(path.join(target, 'source-images-manifest.json'), JSON.stringify(snapshot.manifest))
}

function buildSnapshotRow({
  characters = [
    {
      id: 1,
      name: 'fixture',
      nameJa: 'フィクスチャ',
      nameZhTw: '測試角色',
      searchAliasesJson: '["Fix"]',
      status: 'active',
      sortOrder: 1,
    },
  ],
  commissions = [
    {
      id: 1,
      publicId: fixturePublicId(1),
      characterId: 1,
      commissionDate: '2024-04-21',
      creatorName: 'creator',
      workGroupId: null,
      partNumber: null,
      fileName: '20240421',
      links: '[]',
      hidden: 0,
    },
  ],
  imageRows = [],
  openingPlateRows = [],
}: {
  characters?: Array<Record<string, unknown>>
  commissions?: Array<Record<string, unknown>>
  imageRows?: Array<Record<string, unknown>>
  openingPlateRows?: Array<Record<string, unknown>>
} = {}) {
  const row = Object.fromEntries(Array.from({ length: 7 }, (_, index) => [`table${index}`, '[]']))
  row.table0 = JSON.stringify(characters)
  row.table1 = JSON.stringify(commissions)
  row.table5 = JSON.stringify(imageRows)
  row.table6 = JSON.stringify(openingPlateRows)
  return row
}

function singleImageRow(objectKey: string, mimeType: string, bytes: string) {
  return buildSnapshotRow({
    imageRows: [
      {
        commissionId: 1,
        commissionFileName: '20240421',
        objectKey,
        mimeType,
        byteSize: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      },
    ],
  })
}

function mockD1Snapshot(...rows: Array<Record<string, string>>) {
  const mock = spyOnWranglerSpawnSync().mockReset()
  const format = (row: Record<string, string>) => ({
    status: 0,
    stdout: JSON.stringify([
      {
        results: [row],
      },
    ]),
    stderr: '',
    pid: 0,
    signal: null,
    output: [],
  })
  if (rows.length === 1) {
    mock.mockReturnValue(format(rows[0]!))
    return mock
  }
  for (const row of rows) mock.mockReturnValueOnce(format(row))
  return mock
}

beforeEach(() => {
  stubNoRestR2Env()
  vi.stubEnv('FACT_SOURCE_USE_EXISTING_SNAPSHOT', '')
  vi.stubEnv('WEB_BUILD_CACHE_TOKEN', '')
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

describe('事实源快照导出', () => {
  it('revision 忽略导出时间且与缓存状态无关，业务内容或图片变化会使 revision 失效', async () => {
    const { content, manifest } = fixture()
    const first = createSnapshot(content, manifest)
    content.meta.exportedAt = '2026-02-01T00:00:00Z'
    const second = createSnapshot(content, manifest)
    expect(second.content.meta.revision).toBe(first.content.meta.revision)
    expect(second.content.meta.exportedAt).not.toBe(first.content.meta.exportedAt)

    const revA = createSnapshot({
      ...content,
      featuredSearchKeywords: ['new'],
    }, manifest).content.meta.revision
    const revB = createSnapshot({
      ...content,
      openingPlatePublicId: 'a0ed1441-77c3-4f23-9f81-6d7c3ac95431',
      openingPlatePublicIds: ['a0ed1441-77c3-4f23-9f81-6d7c3ac95431'],
    }, manifest).content.meta.revision
    const poolOrderA = createSnapshot({
      ...content,
      openingPlatePublicId: 'a0ed1441-77c3-4f23-9f81-6d7c3ac95431',
      openingPlatePublicIds: ['a0ed1441-77c3-4f23-9f81-6d7c3ac95431', 'b1ed1441-77c3-4f23-9f81-6d7c3ac95432'],
    }, manifest).content.meta.revision
    const poolOrderB = createSnapshot({
      ...content,
      openingPlatePublicId: 'b1ed1441-77c3-4f23-9f81-6d7c3ac95432',
      openingPlatePublicIds: ['b1ed1441-77c3-4f23-9f81-6d7c3ac95432', 'a0ed1441-77c3-4f23-9f81-6d7c3ac95431'],
    }, manifest).content.meta.revision
    const revImg = createSnapshot(content, {
      ...manifest,
      files: [
        {
          commissionId: 1,
          commissionFileName: '20260101',
          objectKey: 'k.png',
          relativePath: 'source-images/20260101.png',
          mimeType: 'image/png',
          byteSize: 1,
          sha256: 'changed',
        },
      ],
    }).content.meta.revision
    expect(revA).not.toBe(first.content.meta.revision)
    expect(revB).not.toBe(first.content.meta.revision)
    expect(poolOrderA).not.toBe(poolOrderB)
    expect(revImg).not.toBe(first.content.meta.revision)

    // Downloaded and reused snapshots agree on D1 mimeType regardless of extension.
    const directory = temporaryDirectory()
    mockD1Snapshot(singleImageRow('source-images/hash-uuid.jpg', 'image/png', 'image'))
    const spawnSpy = mockWranglerSpawn((args, child) => {
      writeFileSync(args[args.indexOf('--file') + 1]!, 'image')
      child.emit('close', 0)
    })
    const readManifest = () => JSON.parse(readFileSync(path.join(directory, 'fact-source/source-images-manifest.json'), 'utf8'))
    await main(['--output-root', directory])
    const downloaded = readManifest()
    await main(['--output-root', directory])
    const reused = readManifest()
    expect(spawnSpy).toHaveBeenCalledTimes(1)
    expect(downloaded.files[0].mimeType).toBe('image/png')
    expect(reused.meta.revision).toBe(downloaded.meta.revision)
  })

  it('远端 key 映射为本地固定路径，拒绝路径穿越并在本地哈希不匹配时不复用缓存', () => {
    const directory = temporaryDirectory()
    const filePath = path.join(directory, '20260101.png')
    writeFileSync(filePath, 'image')

    for (const objectKey of [
      '20260101.png',
      'source-images/20260101/sha-uuid.png',
      `source-images/${createHash('sha256').update('image').digest('hex')}-12345678-1234-4123-8123-123456789abc.png`,
    ]) {
      const record = buildSourceImageFileRecord('20260101', objectKey, filePath, 1)
      expect(record.relativePath).toBe('source-images/20260101.png')
      expect(record.objectKey).toBe(objectKey)
      expect(resolveReusableSourceImageRecord(directory, { ...record, byteSize: 5 })).toEqual(record)
      expect(getLocalImageName('20260101', objectKey)).toBe('20260101.png')
    }
    expect(() => getLocalImageName('../escape', 'source-images/a.png')).toThrow('Unsafe')

    const staleRow = {
      commissionId: 1,
      commissionFileName: '20260101',
      objectKey: 'source-images/20260101/new.png',
      mimeType: 'image/png',
      byteSize: 3,
      sha256: createHash('sha256').update('new').digest('hex'),
    }
    writeFileSync(filePath, 'old')
    expect(resolveReusableSourceImageRecord(directory, staleRow)).toBeNull()
  })

  it('快照复用校验两份 revision、期望版本和实际图片字节', async () => {
    const directory = temporaryDirectory()
    const { content, manifest } = fixture()
    content.characters = [
      {
        id: 1,
        name: 'fixture',
        nameJa: null,
        nameZhTw: null,
        searchAliases: [],
        status: 'active',
        sortOrder: 1,
        commissions: [
          {
            id: 1,
            publicId: fixturePublicId(1),
            commissionDate: '2026-01-01',
            creatorName: 'creator',
            workGroupId: null,
            partNumber: null,
            fileName: '20260101',
            Links: [],
          },
        ],
      },
    ]
    mkdirSync(path.join(directory, 'source-images'))
    const imagePath = path.join(directory, 'source-images/20260101.png')
    writeFileSync(imagePath, 'image')
    manifest.files = [
      buildSourceImageFileRecord('20260101', 'source-images/20260101/hash.png', imagePath, 1),
    ]
    const snapshot = createSnapshot(content, manifest)
    saveFixture(directory, snapshot)

    const revision = snapshot.content.meta.revision
    expect(verifyExistingSnapshot(directory, revision)).toBe(revision)
    expect(() => verifyExistingSnapshot(directory, 'old-version')).toThrow('revision')

    const spawnSyncSpy = spyOnWranglerSpawnSync()
    const spawnSpy = spyOnWranglerSpawn()
    vi.stubEnv('FACT_SOURCE_USE_EXISTING_SNAPSHOT', '1')
    vi.stubEnv('WEB_BUILD_CACHE_TOKEN', revision)
    await main(['--output-root', directory])
    expect(spawnSyncSpy).not.toHaveBeenCalled()
    expect(spawnSpy).not.toHaveBeenCalled()

    writeFileSync(imagePath, 'changed-image')
    expect(() => verifyExistingSnapshot(directory, revision)).toThrow('图片校验失败')
    saveFixture(directory, {
      ...snapshot,
      manifest: {
        ...snapshot.manifest,
        meta: { ...snapshot.manifest.meta, revision: 'different' },
      },
    })
    expect(() => verifyExistingSnapshot(directory)).toThrow('revisions do not match')

    // Reject stale v3 snapshot on reuse.
    const v3Snapshot = {
      content: {
        ...snapshot.content,
        meta: { ...snapshot.content.meta, schemaVersion: 3 },
      },
      manifest: {
        ...snapshot.manifest,
        meta: { ...snapshot.manifest.meta, schemaVersion: 3 },
      },
    }
    writeFileSync(path.join(directory, 'fact-source/content.json'), JSON.stringify(v3Snapshot.content))
    writeFileSync(path.join(directory, 'fact-source/source-images-manifest.json'), JSON.stringify(v3Snapshot.manifest))
    expect(() => verifyExistingSnapshot(directory)).toThrow('Unsupported generated fact-source schema version: 3')
  })

  it('单个 SQLite SELECT 读取完整快照并按 D1 object_key 下载图片，无 D1 写回', async () => {
    const { database } = createSQLiteD1()
    const objectKey = 'source-images/20260929/hash.png'
    const imageHash = createHash('sha256').update('image').digest('hex')
    database.exec(`
      INSERT INTO characters(id, name, name_ja, name_zh_tw, search_aliases, status, sort_order) VALUES
        (1, 'fixture', 'フィクスチャ', '測試角色', '["fixture","Fix"]', 'active', 1);
      INSERT INTO commissions(id, character_id, file_name, links, commission_date, creator_name) VALUES (1, 1, '20260929_artist_fixture', '[]', '2026-09-29', 'artist fixture');
      INSERT INTO source_images(commission_file_name, object_key, mime_type, byte_size, sha256, commission_id) VALUES ('20260929_artist_fixture', '${objectKey}', 'image/png', 5, '${imageHash}', 1);
      INSERT INTO home_featured_search_keywords(keyword, sort_order) VALUES ('new remote content', 1);
    `)
    const sqlRow = database.prepare(factSourceSnapshotSql).get() as Record<string, string>
    expect(JSON.parse(sqlRow.table0)).toEqual([
      {
        id: 1,
        name: 'fixture',
        nameJa: 'フィクスチャ',
        nameZhTw: '測試角色',
        searchAliasesJson: '["fixture","Fix"]',
        status: 'active',
        sortOrder: 1,
      },
    ])
    expect(JSON.parse(sqlRow.table1)[0]).toMatchObject({
      id: 1,
      publicId: expect.stringMatching(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/),
      commissionDate: '2026-09-29',
      creatorName: 'artist fixture',
      fileName: '20260929_artist_fixture',
    })
    expect(JSON.parse(sqlRow.table5)).toEqual([
      {
        commissionId: 1,
        commissionFileName: '20260929_artist_fixture',
        objectKey,
        mimeType: 'image/png',
        byteSize: 5,
        sha256: imageHash,
      },
    ])

    const spawnSyncSpy = mockD1Snapshot(sqlRow)
    const spawnSpy = mockWranglerSpawn((args, child) => {
      writeFileSync(args[args.indexOf('--file') + 1]!, 'image')
      child.emit('close', 0)
    })

    const directory = temporaryDirectory()
    await main(['--output-root', directory])
    expect(spawnSyncSpy).toHaveBeenCalledTimes(1)
    const syncArgs = spawnSyncSpy.mock.calls[0]![1] as string[]
    expect(syncArgs[syncArgs.indexOf('--command') + 1]).toBe(factSourceSnapshotSql)
    expect(factSourceSnapshotSql.trimStart()).toMatch(/^SELECT /)
    expect((spawnSpy.mock.calls[0]![1] as string[])[3]?.endsWith(`/${objectKey}`)).toBe(true)

    const exported = JSON.parse(readFileSync(path.join(directory, 'fact-source/content.json'), 'utf8'))
    expect(exported.meta.schemaVersion).toBe(4)
    expect(Object.hasOwn(exported, 'characterAliases')).toBe(false)
    expect(exported.characters[0]).toMatchObject({
      id: 1,
      name: 'fixture',
      nameJa: 'フィクスチャ',
      nameZhTw: '測試角色',
      searchAliases: ['Fix'],
    })
    expect(exported.featuredSearchKeywords).toEqual(['new remote content'])
    expect(Object.hasOwn(exported, 'openingPlatePublicId')).toBe(true)
    expect(exported.openingPlatePublicId).toBeNull()
    expect(exported.openingPlatePublicIds).toEqual([])
    expect(verifyExistingSnapshot(directory)).toBe(exported.meta.revision)
  })

  it('导出 ordered openingPlatePublicIds (0-5) 与兼容字段 openingPlatePublicId，排除隐藏/无图作品并保持 revision 确定性', async () => {
    const { database } = createSQLiteD1()
    const visiblePublicId = 'a0ed1441-77c3-4f23-9f81-6d7c3ac95431'
    const hiddenPublicId = 'b1ed1441-77c3-4f23-9f81-6d7c3ac95432'
    const noImagePublicId = 'c2ed1441-77c3-4f23-9f81-6d7c3ac95433'
    const secondVisiblePublicId = 'd3ed1441-77c3-4f23-9f81-6d7c3ac95434'
    const imageHash = createHash('sha256').update('image').digest('hex')
    database.exec(`
      INSERT INTO characters(id, name, status, sort_order) VALUES (1, 'fixture', 'active', 1);
      INSERT INTO commissions(id, public_id, character_id, file_name, links, commission_date, creator_name, hidden) VALUES
        (1, '${visiblePublicId}', 1, '20260929_visible', '[]', '2026-09-29', 'artist', 0),
        (2, '${hiddenPublicId}', 1, '20260930_hidden', '[]', '2026-09-30', 'artist', 1),
        (3, '${noImagePublicId}', 1, '20261001_noimg', '[]', '2026-10-01', 'artist', 0),
        (4, '${secondVisiblePublicId}', 1, '20261002_visible2', '[]', '2026-10-02', 'artist', 0);
      INSERT INTO source_images(commission_file_name, object_key, mime_type, byte_size, sha256, commission_id) VALUES
        ('20260929_visible', 'source-images/visible.png', 'image/png', 5, '${imageHash}', 1),
        ('20260930_hidden', 'source-images/hidden.png', 'image/png', 5, '${imageHash}', 2),
        ('20261002_visible2', 'source-images/visible2.png', 'image/png', 5, '${imageHash}', 4);
    `)

    // 1. Auto (0 rows) -> []
    expect(JSON.parse((database.prepare(factSourceSnapshotSql).get() as Record<string, string>).table6)).toEqual([])

    // 2. Hidden & image-less commissions excluded; visible items stay ordered by sort_order ASC; updated_at ignored.
    database.exec(`
      INSERT INTO home_opening_plate_pool(sort_order, commission_id, updated_at) VALUES
        (0, 2, '2026-01-01T00:00:00.000Z'),
        (1, 3, '2026-01-01T00:00:00.000Z'),
        (2, 4, '2026-01-01T00:00:00.000Z'),
        (3, 1, '2026-01-01T00:00:00.000Z');
    `)
    const sqlRowA = database.prepare(factSourceSnapshotSql).get() as Record<string, string>
    expect(JSON.parse(sqlRowA.table6)).toEqual([
      { publicId: secondVisiblePublicId },
      { publicId: visiblePublicId },
    ])
    database.exec('UPDATE home_opening_plate_pool SET updated_at = \'2026-09-09T12:34:56.000Z\'')
    expect((database.prepare(factSourceSnapshotSql).get() as Record<string, string>).table6).toBe(sqlRowA.table6)

    // 3. End-to-end export directly from SQLite snapshot (delete image-less #3 so manifest is complete).
    database.exec('DELETE FROM commissions WHERE id = 3')
    mockD1Snapshot(database.prepare(factSourceSnapshotSql).get() as Record<string, string>)
    mockWranglerSpawn((args, child) => {
      writeFileSync(args[args.indexOf('--file') + 1]!, 'image')
      child.emit('close', 0)
    })

    const directory = temporaryDirectory()
    await main(['--output-root', directory])
    const exported = JSON.parse(readFileSync(path.join(directory, 'fact-source/content.json'), 'utf8')) as GeneratedFactSourceContent
    expect(exported.openingPlatePublicIds).toEqual([secondVisiblePublicId, visiblePublicId])
    expect(exported.openingPlatePublicId).toBe(secondVisiblePublicId)
    expect(verifyExistingSnapshot(directory)).toBe(exported.meta.revision)
  })

  it('导出查询支持 legacy commission_id IS NULL 源图回退并拒绝借用其他作品拥有的 source_images 行', async () => {
    const { database } = createSQLiteD1()
    const legacyPublicId = 'd3ed1441-77c3-4f23-9f81-6d7c3ac95434'
    const ownerPublicId = 'e4ed1441-77c3-4f23-9f81-6d7c3ac95435'
    const bystanderPublicId = 'f5ed1441-77c3-4f23-9f81-6d7c3ac95436'
    const imageBytes = 'legacy-image-bytes'
    const imageHash = createHash('sha256').update(imageBytes).digest('hex')

    database.exec(`
      INSERT INTO characters(id, name, status, sort_order) VALUES (1, 'fixture', 'active', 1);
      INSERT INTO commissions(id, public_id, character_id, file_name, links, commission_date, creator_name, hidden) VALUES
        (1, '${legacyPublicId}', 1, '20240501_legacy', '[]', '2024-05-01', 'artist', 0),
        (2, '${ownerPublicId}', 1, '20240502_owner', '[]', '2024-05-02', 'artist', 0),
        (3, '${bystanderPublicId}', 1, '20240503_colliding', '[]', '2024-05-03', 'artist', 0);
      INSERT INTO source_images(commission_file_name, object_key, mime_type, byte_size, sha256, commission_id) VALUES
        ('20240501_legacy', 'source-images/opaque-legacy-key.png', 'image/png', ${imageBytes.length}, '${imageHash}', NULL),
        ('20240503_colliding', 'source-images/owned-by-2.png', 'image/png', ${imageBytes.length}, '${imageHash}', 2);
      INSERT INTO home_opening_plate_pool(sort_order, commission_id, updated_at) VALUES (0, 1, '2026-01-01T00:00:00.000Z');
    `)

    // Legacy unowned row resolves by file_name for commission 1; commission 3 must NOT borrow commission 2's row.
    const sqlRow = database.prepare(factSourceSnapshotSql).get() as Record<string, string>
    expect(JSON.parse(sqlRow.table5)).toEqual([
      {
        commissionId: 1,
        commissionFileName: '20240501_legacy',
        objectKey: 'source-images/opaque-legacy-key.png',
        mimeType: 'image/png',
        byteSize: imageBytes.length,
        sha256: imageHash,
      },
      {
        commissionId: 2,
        commissionFileName: '20240502_owner',
        objectKey: 'source-images/owned-by-2.png',
        mimeType: 'image/png',
        byteSize: imageBytes.length,
        sha256: imageHash,
      },
    ])
    expect(JSON.parse(sqlRow.table6)).toEqual([
      { publicId: legacyPublicId },
    ])

    // Pointing home_opening_plate_pool at commission 3 (whose file_name belongs to commission 2) must export [].
    database.exec('UPDATE home_opening_plate_pool SET commission_id = 3 WHERE sort_order = 0')
    expect(JSON.parse((database.prepare(factSourceSnapshotSql).get() as Record<string, string>).table6)).toEqual([])

    // End-to-end export with only the legacy-linked commission downloads its D1 object_key and emits openingPlatePublicIds.
    database.exec('DELETE FROM commissions WHERE id IN (2, 3)')
    database.exec('INSERT INTO home_opening_plate_pool(sort_order, commission_id, updated_at) VALUES (0, 1, \'2026-01-01T00:00:00.000Z\')')
    const legacyOnlyRow = database.prepare(factSourceSnapshotSql).get() as Record<string, string>
    mockD1Snapshot(legacyOnlyRow)
    const spawnSpy = mockWranglerSpawn((args, child) => {
      writeFileSync(args[args.indexOf('--file') + 1]!, imageBytes)
      child.emit('close', 0)
    })

    const directory = temporaryDirectory()
    await main(['--output-root', directory])
    expect(spawnSpy).toHaveBeenCalledTimes(1)
    expect((spawnSpy.mock.calls[0]![1] as string[])[3]).toBe('commission-index-images/source-images/opaque-legacy-key.png')
    const exported = JSON.parse(readFileSync(path.join(directory, 'fact-source/content.json'), 'utf8')) as GeneratedFactSourceContent
    expect(exported.openingPlatePublicIds).toEqual([legacyPublicId])
    expect(exported.openingPlatePublicId).toBe(legacyPublicId)
    expect(verifyExistingSnapshot(directory)).toBe(exported.meta.revision)
  })

  it('远程 D1 未迁移 0007 时只读回退到 legacy home_opening_plate，两表皆无时回退到 6 表快照', async () => {
    const { database } = createSQLiteD1()
    const curatedPublicId = '11111111-1111-4111-8111-111111111111'
    const imageBytes = new TextEncoder().encode('legacy-no-opening-table-bytes')
    const imageHash = createHash('sha256').update(imageBytes).digest('hex')
    database.exec(`
      DROP TABLE home_opening_plate_pool;
      INSERT INTO characters(id, name, status, sort_order) VALUES (1, 'Alice', 'active', 1);
      INSERT INTO commissions(id, public_id, character_id, commission_date, creator_name, file_name, links, hidden) VALUES
        (1, '${curatedPublicId}', 1, '2026-01-01', 'creator', '20260101_creator', '[]', 0);
      INSERT INTO source_images(commission_file_name, object_key, mime_type, byte_size, sha256, commission_id) VALUES
        ('20260101_creator', 'source-images/k1.png', 'image/png', ${imageBytes.length}, '${imageHash}', 1);
      INSERT INTO home_opening_plate(singleton_id, commission_id, updated_at) VALUES
        (1, 1, '2026-01-01T00:00:00.000Z');
    `)
    const errRes = (table: string) => ({ status: 1, stdout: '', stderr: `no such table: ${table}: SQLITE_ERROR` }) as never
    const okRes = (row: Record<string, string>) => ({
      status: 0,
      stdout: JSON.stringify([
        {
          results: [row],
        },
      ]),
      stderr: '',
    }) as never
    mockWranglerSpawn((args, child) => {
      writeFileSync(args[args.indexOf('--file') + 1]!, imageBytes)
      child.emit('close', 0)
    })

    // Case A: home_opening_plate_pool missing, legacy home_opening_plate exists -> preserves curated work.
    const legacyRow = database.prepare(factSourceSnapshotSqlWithLegacyOpeningPlate).get() as Record<string, string>
    spyOnWranglerSpawnSync().mockReset().mockReturnValueOnce(errRes('home_opening_plate_pool')).mockReturnValueOnce(okRes(legacyRow))
    const legacyDir = temporaryDirectory()
    await main(['--output-root', legacyDir])
    const exportedLegacy = JSON.parse(readFileSync(path.join(legacyDir, 'fact-source/content.json'), 'utf8')) as GeneratedFactSourceContent
    expect(exportedLegacy.openingPlatePublicIds).toEqual([curatedPublicId])
    expect(exportedLegacy.openingPlatePublicId).toBe(curatedPublicId)

    // Case B: neither table exists -> 7-table fallback emits Auto.
    database.exec('DROP TABLE home_opening_plate')
    const fallbackRow = database.prepare(factSourceSnapshotSqlWithoutOpeningPlate).get() as Record<string, string>
    spyOnWranglerSpawnSync().mockReset().mockReturnValueOnce(errRes('home_opening_plate_pool')).mockReturnValueOnce(errRes('home_opening_plate')).mockReturnValueOnce(okRes(fallbackRow))
    const directory = temporaryDirectory()
    await main(['--output-root', directory])
    const exported = JSON.parse(readFileSync(path.join(directory, 'fact-source/content.json'), 'utf8')) as GeneratedFactSourceContent
    expect(exported.openingPlatePublicIds).toEqual([])
    expect(exported.openingPlatePublicId).toBeNull()
    expect(exported.characters).toHaveLength(1)
  })

  it('缺少 source_images 行时按 ID 失败不泄密文件名，并上报 D1 spawnSync 错误', async () => {
    const directory = temporaryDirectory()
    const old = fixture()
    saveFixture(directory, createSnapshot(old.content, old.manifest))
    const oldManifest = readFileSync(path.join(directory, 'fact-source/source-images-manifest.json'), 'utf8')
    const spawnSpy = spyOnWranglerSpawn()

    mockD1Snapshot(buildSnapshotRow({
      commissions: ['20260101', '20260102_orphan', '20260103_orphan'].map((fileName, i) => ({
        id: i + 1,
        publicId: fixturePublicId(i + 1),
        characterId: 1,
        commissionDate: `2026-01-0${i + 1}`,
        creatorName: 'creator',
        workGroupId: null,
        partNumber: null,
        fileName,
        links: '[]',
        hidden: 0,
      })),
      imageRows: [
        {
          commissionId: 1,
          commissionFileName: '20260101',
          objectKey: '20260101.jpg',
          mimeType: 'image/jpeg',
          byteSize: 5,
          sha256: createHash('sha256').update('image').digest('hex'),
        },
      ],
    }))
    const failure = await main(['--output-root', directory]).then(() => null, (error: unknown) => String(error))
    expect(failure).toContain('#2, #3')
    expect(failure).not.toContain('orphan')
    expect(spawnSpy).not.toHaveBeenCalled()
    expect(readFileSync(path.join(directory, 'fact-source/source-images-manifest.json'), 'utf8')).toBe(oldManifest)

    const spawnSyncSpy = spyOnWranglerSpawnSync().mockReset().mockReturnValue({
      status: null,
      stdout: '[{"results":[{"table0":"[',
      stderr: '',
      pid: 0,
      signal: 'SIGTERM',
      output: [],
      error: Object.assign(new Error('spawnSync wrangler ENOBUFS'), { code: 'ENOBUFS' }),
    })
    await expect(main(['--output-root', directory])).rejects.toThrow('spawnSync wrangler ENOBUFS')
    expect(spawnSyncSpy.mock.calls[0]![2]).toMatchObject({ maxBuffer: 64 * 1024 * 1024 })
  })

  it('部分图片失败及重取后仍缺失时中止导出并完整保留旧快照', async () => {
    const directory = temporaryDirectory()
    const imagesDirectory = path.join(directory, 'source-images')
    mkdirSync(imagesDirectory)
    const { content, manifest } = fixture()
    const oldNames = ['20260101', '20260102']
    content.characters = [
      {
        id: 1,
        name: 'fixture',
        nameJa: null,
        nameZhTw: null,
        searchAliases: [],
        status: 'active',
        sortOrder: 1,
        commissions: oldNames.map((fileName, index) => ({
          id: index + 1,
          publicId: fixturePublicId(index + 1),
          commissionDate: `2026-01-0${index + 1}`,
          creatorName: 'c',
          workGroupId: null,
          partNumber: null,
          fileName,
          Links: [],
        })),
      },
    ]
    for (const [index, name] of oldNames.entries()) {
      const imagePath = path.join(imagesDirectory, `${name}.png`)
      writeFileSync(imagePath, `old-${name}`)
      manifest.files.push(buildSourceImageFileRecord(name, `source-images/${name}/old.png`, imagePath, index + 1))
    }
    const oldSnapshot = createSnapshot(content, manifest)
    saveFixture(directory, oldSnapshot)
    const oldContent = readFileSync(path.join(directory, 'fact-source/content.json'), 'utf8')
    const oldManifest = readFileSync(path.join(directory, 'fact-source/source-images-manifest.json'), 'utf8')

    const imageRows = oldNames.map((commissionFileName, index) => ({
      commissionId: index + 1,
      commissionFileName,
      objectKey: `source-images/new-${commissionFileName}.png`,
      mimeType: 'image/png',
      byteSize: 12,
      sha256: createHash('sha256').update(`new-${commissionFileName}`).digest('hex'),
    }))
    const spawnSyncSpy = mockD1Snapshot(buildSnapshotRow({
      commissions: oldNames.map((fileName, i) => ({
        id: i + 1,
        publicId: fixturePublicId(i + 1),
        characterId: 1,
        commissionDate: `2026-01-0${i + 1}`,
        creatorName: 'c',
        workGroupId: null,
        partNumber: null,
        fileName,
        links: '[]',
        hidden: 0,
      })),
      imageRows,
    }))
    vi.stubEnv('FACT_SOURCE_DOWNLOAD_CONCURRENCY', '1')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const spawnSpy = mockWranglerSpawn((args, child) => {
      if (args[3]?.endsWith(`/${imageRows[0]!.objectKey}`)) {
        writeFileSync(args[args.indexOf('--file') + 1]!, 'new-20260101')
        child.emit('close', 0)
        return
      }
      child.stderr.write('NoSuchKey')
      child.emit('close', 1)
    })

    await expect(main(['--output-root', directory])).rejects.toThrow('图片导出失败')
    expect(spawnSyncSpy).toHaveBeenCalledTimes(2)
    expect(spawnSpy).toHaveBeenCalledTimes(4)
    expect(readFileSync(path.join(directory, 'fact-source/content.json'), 'utf8')).toBe(oldContent)
    expect(readFileSync(path.join(directory, 'fact-source/source-images-manifest.json'), 'utf8')).toBe(oldManifest)
    expect(readdirSync(imagesDirectory).toSorted()).toEqual(['20260101.png', '20260102.png'])
    expect(verifyExistingSnapshot(directory)).toBe(oldSnapshot.content.meta.revision)
  })

  it('r2 not-found 时重取一次 D1 快照并成功，但哈希不匹配直接中止不重读 D1', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const directory = temporaryDirectory()
    const newBytes = 'new-bytes'
    const retrySyncSpy = mockD1Snapshot(
      singleImageRow('source-images/old-object.jpg', 'image/jpeg', newBytes),
      singleImageRow('source-images/new-object.jpg', 'image/jpeg', newBytes),
    )
    const missed: string[] = []
    mockWranglerSpawn((args, child) => {
      const requested = args[3]!
      if (requested.endsWith('/source-images/new-object.jpg')) {
        writeFileSync(args[args.indexOf('--file') + 1]!, newBytes)
        child.emit('close', 0)
        return
      }
      missed.push(requested)
      child.stderr.write('NoSuchKey')
      child.emit('close', 1)
    })

    await main(['--output-root', directory])
    expect(retrySyncSpy).toHaveBeenCalledTimes(2)
    expect(missed).toEqual(['commission-index-images/source-images/old-object.jpg'])
    expect(verifyExistingSnapshot(directory)).toBeTruthy()

    // Hash mismatch must abort without re-reading D1.
    const mismatchSyncSpy = mockD1Snapshot(singleImageRow('source-images/hash.jpg', 'image/jpeg', 'expected'))
    mockWranglerSpawn((args, child) => {
      writeFileSync(args[args.indexOf('--file') + 1]!, 'mismatch')
      child.emit('close', 0)
    })
    await expect(main(['--output-root', directory])).rejects.toThrow('图片导出失败')
    expect(mismatchSyncSpy).toHaveBeenCalledTimes(1)
  })

  it('resolveOfflineFactSourceTarget 拒绝覆盖真实生成目录或非 fixture 快照', () => {
    const webRoot = temporaryDirectory()
    const writeContent = (dir: string, databaseBinding: string) => {
      mkdirSync(path.join(dir, 'fact-source'), { recursive: true })
      writeFileSync(path.join(dir, 'fact-source', 'content.json'), JSON.stringify({
        meta: { databaseBinding },
      }))
    }

    expect(resolveOfflineFactSourceTarget(webRoot, undefined).directory).toBe(path.join(webRoot, 'generated', 'fact-source'))
    expect(resolveOfflineFactSourceTarget(webRoot, 'generated-fixture').directory).toBe(path.join(webRoot, 'generated-fixture', 'fact-source'))

    mkdirSync(path.join(webRoot, 'generated'))
    symlinkSync(path.join(webRoot, 'generated'), path.join(webRoot, 'alias'))
    for (const value of [
      'generated',
      path.join(webRoot, 'generated'),
      'alias',
      'generated/../generated',
    ]) {
      expect(() => resolveOfflineFactSourceTarget(webRoot, value)).toThrow(/real export/)
    }

    writeContent(path.join(webRoot, 'generated'), 'DB')
    expect(() => resolveOfflineFactSourceTarget(webRoot, undefined)).toThrow(/real snapshot/)
    writeContent(path.join(webRoot, 'other'), 'DB')
    expect(() => resolveOfflineFactSourceTarget(webRoot, 'other')).toThrow(/real snapshot/)
    writeContent(path.join(webRoot, 'fx'), 'fixture')
    expect(() => resolveOfflineFactSourceTarget(webRoot, 'fx')).not.toThrow()
  })
})
