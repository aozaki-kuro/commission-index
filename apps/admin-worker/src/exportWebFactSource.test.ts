import type { GeneratedFactSourceContent, GeneratedSourceImageManifest } from '@commission-index/domain'
import { spawn, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  buildSourceImageFileRecord,
  createSnapshot,
  factSourceSnapshotSql,
  getLocalImageName,
  main,
  resolveReusableSourceImageRecord,
  verifyExistingSnapshot,
} from '../scripts/exportWebFactSource'
import { resolveOfflineFactSourceTarget } from '../scripts/offlineFactSourceTarget'
import { createSQLiteD1 } from '../test/sqliteD1'

vi.mock('node:child_process', () => ({
  spawnSync: vi.fn(),
  spawn: vi.fn(),
}))

const temporaryDirectories: string[] = []
function temporaryDirectory() {
  const directory = mkdtempSync(path.join(tmpdir(), 'fact-source-test-'))
  temporaryDirectories.push(directory)
  return directory
}

function fixture() {
  const meta = {
    schemaVersion: 3 as const,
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
    characterAliases: [],
    keywordAliases: [],
    featuredSearchKeywords: ['old'],
  }
  const manifest: GeneratedSourceImageManifest = { meta, files: [], missing: [] }
  return { content, manifest }
}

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
      status: 'active',
      sortOrder: 1,
    },
  ],
  commissions = [
    {
      id: 1,
      characterId: 1,
      commissionDate: '2024-04-21',
      creatorName: 'creator',
      fileName: '20240421',
      links: '[]',
      hidden: 0,
    },
  ],
  imageRows = [],
}: {
  characters?: Array<Record<string, unknown>>
  commissions?: Array<Record<string, unknown>>
  imageRows?: Array<Record<string, unknown>>
} = {}) {
  const row = Object.fromEntries(Array.from({ length: 7 }, (_, index) => [`table${index}`, '[]']))
  row.table0 = JSON.stringify(characters)
  row.table1 = JSON.stringify(commissions)
  row.table6 = JSON.stringify(imageRows)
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
  const mock = vi.mocked(spawnSync)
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
    return
  }
  for (const row of rows) mock.mockReturnValueOnce(format(row))
}

function mockR2Download(handle: (args: string[], child: EventEmitter & { stderr: PassThrough }) => void) {
  vi.mocked(spawn).mockImplementation(((_command: string, args: string[]) => {
    const child = Object.assign(new EventEmitter(), {
      stdout: new PassThrough(),
      stderr: new PassThrough(),
    })
    queueMicrotask(() => handle(args, child))
    return child
  }) as unknown as typeof spawn)
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('CLOUDFLARE_API_TOKEN', '')
  vi.stubEnv('CLOUDFLARE_ACCOUNT_ID', '')
  vi.stubEnv('FACT_SOURCE_USE_EXISTING_SNAPSHOT', '')
  vi.stubEnv('WEB_BUILD_CACHE_TOKEN', '')
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
})

describe('事实源快照导出', () => {
  it('revision 忽略导出时间且与缓存状态无关，业务内容或图片变化会使 revision 失效', async () => {
    const { content, manifest } = fixture()
    const first = createSnapshot(content, manifest)
    content.meta.exportedAt = '2026-02-01T00:00:00Z'
    const second = createSnapshot(content, manifest)
    expect(second.content.meta.revision).toBe(first.content.meta.revision)
    expect(second.content.meta.exportedAt).not.toBe(first.content.meta.exportedAt)

    content.featuredSearchKeywords = ['new']
    expect(createSnapshot(content, manifest).content.meta.revision).not.toBe(first.content.meta.revision)
    content.featuredSearchKeywords = ['old']
    manifest.files = [
      {
        commissionId: 1,
        commissionFileName: '20260101',
        objectKey: 'k.png',
        relativePath: 'source-images/20260101.png',
        mimeType: 'image/png',
        byteSize: 1,
        sha256: 'changed',
      },
    ]
    expect(createSnapshot(content, manifest).content.meta.revision).not.toBe(first.content.meta.revision)

    // Downloaded and reused snapshots agree on D1 mimeType regardless of extension.
    const directory = temporaryDirectory()
    mockD1Snapshot(singleImageRow('source-images/hash-uuid.jpg', 'image/png', 'image'))
    mockR2Download((args, child) => {
      writeFileSync(args[args.indexOf('--file') + 1]!, 'image')
      child.emit('close', 0)
    })
    const readManifest = () => JSON.parse(readFileSync(path.join(directory, 'fact-source/source-images-manifest.json'), 'utf8'))
    await main(['--output-root', directory])
    const downloaded = readManifest()
    await main(['--output-root', directory])
    const reused = readManifest()
    expect(spawn).toHaveBeenCalledTimes(1)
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

    vi.stubEnv('FACT_SOURCE_USE_EXISTING_SNAPSHOT', '1')
    vi.stubEnv('WEB_BUILD_CACHE_TOKEN', revision)
    await main(['--output-root', directory])
    expect(spawnSync).not.toHaveBeenCalled()
    expect(spawn).not.toHaveBeenCalled()

    writeFileSync(imagePath, 'changed-image')
    expect(() => verifyExistingSnapshot(directory, revision)).toThrow('图片校验失败')
    saveFixture(directory, {
      ...snapshot,
      manifest: {
        ...snapshot.manifest,
        meta: { ...snapshot.manifest.meta, revision: 'different' },
      },
    })
    expect(() => verifyExistingSnapshot(directory)).toThrow('revision')
  })

  it('单个 SQLite SELECT 读取完整快照并按 D1 object_key 下载图片，无 D1 写回', async () => {
    const { database } = createSQLiteD1()
    database.exec(`
      INSERT INTO characters(id, name, status, sort_order) VALUES (1, 'fixture', 'active', 1);
      INSERT INTO commissions(id, character_id, file_name, links, commission_date, creator_name) VALUES (1, 1, '20260929_artist_fixture', '[]', '2026-09-29', 'artist fixture');
      INSERT INTO source_images(commission_file_name, object_key, mime_type, byte_size, sha256, commission_id) VALUES ('20260929_artist_fixture', 'source-images/20260929/hash.png', 'image/png', 5, 'sha256', 1);
      INSERT INTO home_featured_search_keywords(keyword, sort_order) VALUES ('new remote content', 1);
    `)
    const sqlRow = database.prepare(factSourceSnapshotSql).get() as Record<string, string>
    expect(JSON.parse(sqlRow.table0)).toEqual([
      {
        id: 1,
        name: 'fixture',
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
    expect(JSON.parse(sqlRow.table6)).toEqual([
      {
        commissionId: 1,
        commissionFileName: '20260929_artist_fixture',
        objectKey: 'source-images/20260929/hash.png',
        mimeType: 'image/png',
        byteSize: 5,
        sha256: 'sha256',
      },
    ])

    const objectKey = 'source-images/20260101/hash-uuid.jpg'
    mockD1Snapshot({
      ...sqlRow,
      table1: JSON.stringify([
        {
          id: 1,
          characterId: 1,
          commissionDate: '2026-01-01',
          creatorName: 'creator',
          fileName: '20260101',
          links: '[]',
          hidden: 0,
        },
      ]),
      table6: JSON.stringify([
        {
          commissionId: 1,
          commissionFileName: '20260101',
          objectKey,
          mimeType: 'image/jpeg',
          byteSize: 5,
          sha256: createHash('sha256').update('image').digest('hex'),
        },
      ]),
    })
    mockR2Download((args, child) => {
      writeFileSync(args[args.indexOf('--file') + 1]!, 'image')
      child.emit('close', 0)
    })

    const directory = temporaryDirectory()
    await main(['--output-root', directory])
    expect(spawnSync).toHaveBeenCalledTimes(1)
    const syncArgs = vi.mocked(spawnSync).mock.calls[0]![1] as string[]
    expect(syncArgs[syncArgs.indexOf('--command') + 1]).toBe(factSourceSnapshotSql)
    expect(factSourceSnapshotSql.trimStart()).toMatch(/^SELECT /)
    expect((vi.mocked(spawn).mock.calls[0]![1] as string[])[3]?.endsWith(`/${objectKey}`)).toBe(true)

    const exported = JSON.parse(readFileSync(path.join(directory, 'fact-source/content.json'), 'utf8'))
    expect(exported.featuredSearchKeywords).toEqual(['new remote content'])
    expect(verifyExistingSnapshot(directory)).toBe(exported.meta.revision)
  })

  it('缺少 source_images 行时按 ID 失败不泄密文件名，并上报 D1 spawnSync 错误', async () => {
    const directory = temporaryDirectory()
    const old = fixture()
    saveFixture(directory, createSnapshot(old.content, old.manifest))
    const oldManifest = readFileSync(path.join(directory, 'fact-source/source-images-manifest.json'), 'utf8')

    mockD1Snapshot(buildSnapshotRow({
      commissions: ['20260101', '20260102_orphan', '20260103_orphan'].map((fileName, i) => ({
        id: i + 1,
        characterId: 1,
        commissionDate: `2026-01-0${i + 1}`,
        creatorName: 'creator',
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
    expect(spawn).not.toHaveBeenCalled()
    expect(readFileSync(path.join(directory, 'fact-source/source-images-manifest.json'), 'utf8')).toBe(oldManifest)

    vi.mocked(spawnSync).mockReturnValue({
      status: null,
      stdout: '[{"results":[{"table0":"[',
      stderr: '',
      pid: 0,
      signal: 'SIGTERM',
      output: [],
      error: Object.assign(new Error('spawnSync wrangler ENOBUFS'), { code: 'ENOBUFS' }),
    })
    await expect(main(['--output-root', directory])).rejects.toThrow('spawnSync wrangler ENOBUFS')
    expect(vi.mocked(spawnSync).mock.calls[0]![2]).toMatchObject({ maxBuffer: 64 * 1024 * 1024 })
  })

  it('部分图片失败及重取后仍缺失时中止导出并完整保留旧快照', async () => {
    const directory = temporaryDirectory()
    const imagesDirectory = path.join(directory, 'source-images')
    mkdirSync(imagesDirectory)
    const { content, manifest } = fixture()
    const oldNames = ['20260101', '20260102']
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
    mockD1Snapshot(buildSnapshotRow({
      commissions: oldNames.map((fileName, i) => ({
        id: i + 1,
        characterId: 1,
        commissionDate: `2026-01-0${i + 1}`,
        creatorName: 'c',
        fileName,
        links: '[]',
        hidden: 0,
      })),
      imageRows,
    }))
    vi.stubEnv('FACT_SOURCE_DOWNLOAD_CONCURRENCY', '1')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockR2Download((args, child) => {
      if (args[3]?.endsWith(`/${imageRows[0]!.objectKey}`)) {
        writeFileSync(args[args.indexOf('--file') + 1]!, 'new-20260101')
        child.emit('close', 0)
        return
      }
      child.stderr.write('NoSuchKey')
      child.emit('close', 1)
    })

    await expect(main(['--output-root', directory])).rejects.toThrow('图片导出失败')
    expect(spawnSync).toHaveBeenCalledTimes(2)
    expect(spawn).toHaveBeenCalledTimes(4)
    expect(readFileSync(path.join(directory, 'fact-source/content.json'), 'utf8')).toBe(oldContent)
    expect(readFileSync(path.join(directory, 'fact-source/source-images-manifest.json'), 'utf8')).toBe(oldManifest)
    expect(readdirSync(imagesDirectory).toSorted()).toEqual(['20260101.png', '20260102.png'])
    expect(verifyExistingSnapshot(directory)).toBe(oldSnapshot.content.meta.revision)
  })

  it('r2 not-found 时重取一次 D1 快照并成功，但哈希不匹配或 key 含 404 的瞬时错误直接中止', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const directory = temporaryDirectory()
    const newBytes = 'new-bytes'
    mockD1Snapshot(
      singleImageRow('source-images/old-object.jpg', 'image/jpeg', newBytes),
      singleImageRow('source-images/new-object.jpg', 'image/jpeg', newBytes),
    )
    const missed: string[] = []
    mockR2Download((args, child) => {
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
    expect(spawnSync).toHaveBeenCalledTimes(2)
    expect(missed).toEqual(['commission-index-images/source-images/old-object.jpg'])
    expect(verifyExistingSnapshot(directory)).toBeTruthy()

    // Hash mismatch must abort without re-reading D1.
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockD1Snapshot(singleImageRow('source-images/hash.jpg', 'image/jpeg', 'expected'))
    mockR2Download((args, child) => {
      writeFileSync(args[args.indexOf('--file') + 1]!, 'mismatch')
      child.emit('close', 0)
    })
    await expect(main(['--output-root', directory])).rejects.toThrow('图片导出失败')
    expect(spawnSync).toHaveBeenCalledTimes(1)

    // Transient error with "404" in key/path retries 3 times and never re-reads D1.
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockD1Snapshot(singleImageRow('source-images/20240421-404.jpg', 'image/jpeg', 'image'))
    mockR2Download((args, child) => {
      child.stderr.write(`Downloading "${args[3]}" to "${args[args.indexOf('--file') + 1]}"\n✘ [ERROR] fetch failed: ECONNRESET`)
      child.emit('close', 1)
    })
    await expect(main(['--output-root', directory])).rejects.toThrow()
    expect(spawn).toHaveBeenCalledTimes(3)
    expect(spawnSync).toHaveBeenCalledTimes(1)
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
