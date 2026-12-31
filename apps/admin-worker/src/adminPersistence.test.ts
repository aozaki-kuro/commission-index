import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  collectCharacterSearchTerms,
  mergeCharacterAliasRows,
  parseCharacterAliasesJson,
} from '@commission-index/domain'
import { describe, expect, it, onTestFinished } from 'vitest'
import { createSQLiteD1 } from '../test/sqliteD1'
import {
  CharacterConflictError,
  CharacterNotFoundError,
  createCharacter,
  createCommission,
  deleteCharacter,
  deleteCommission,
  ensureHomeOpeningPlateTable,
  getCommissionSourceImageTarget,
  HomeOpeningPlateConflictError,
  queryBatch,
  saveCharacterNamesBatch,
  saveCreatorAliasesBatch,
  saveHomeFeaturedSearchKeywords,
  saveHomeOpeningPlate,
  saveKeywordAliasesBatch,
  saveSourceImageMetadata,
  updateCharacter,
  updateCharacterOrder,
  updateCommission,
} from './adminPersistence'

function commissionInput(overrides: Record<string, unknown> = {}) {
  return {
    characterId: 1,
    commissionDate: '2025-03-02',
    creatorName: 'Fixture Creator',
    fileName: 'commission-test-key',
    links: [],
    ...overrides,
  }
}

function imageMeta(commissionFileName: string, objectKey: string, overrides: Record<string, unknown> = {}) {
  return {
    commissionFileName,
    objectKey,
    mimeType: 'image/jpeg',
    byteSize: 12,
    sha256: 'hash',
    ...overrides,
  }
}

describe('admin persistence and D1 transactions', () => {
  it('stores commission identity, binds source_images, and creates ordered multi-part groups', async () => {
    const { database, db } = createSQLiteD1()
    database.exec('INSERT INTO characters (id, name, status, sort_order) VALUES (1, \'Fixture\', \'active\', 1)')

    await createCommission(db, commissionInput({ workGroupId: 'new', partNumber: 1, fileName: 'part-one' }), imageMeta('part-one', 'source-images/part-one/hash.jpg'))
    const group = database.prepare('SELECT id, work_group_id, public_id, commission_date, creator_name FROM commissions WHERE file_name = ?').get('part-one') as {
      id: number
      work_group_id: string
      public_id: string
    }
    expect(group.public_id).toMatch(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/)
    expect(database.prepare('SELECT commission_id FROM source_images WHERE commission_file_name = ?').get('part-one')).toEqual({ commission_id: group.id })

    await createCommission(
      db,
      commissionInput({ workGroupId: group.work_group_id, partNumber: 2, fileName: 'part-two' }),
      imageMeta('part-two', 'source-images/part-two/hash.jpg'),
    )

    const records = database.prepare('SELECT public_id, work_group_id, part_number FROM commissions ORDER BY part_number').all()
    expect(records).toHaveLength(2)
    expect(records[0].public_id).not.toBe(records[1].public_id)
    expect(records[0].work_group_id).toBe(records[1].work_group_id)
    expect(records.map(r => r.part_number)).toEqual([1, 2])
  })

  it('rolls back batches atomically across commission conflicts, featured keywords, and character ordering', async () => {
    // 1. Commission insert conflict on unique source_images.object_key
    const c1 = createSQLiteD1()
    c1.database.exec(`
      INSERT INTO characters (id, name, status, sort_order) VALUES (1, 'Fixture', 'active', 1);
      INSERT INTO commissions (character_id, file_name, links) VALUES (1, '20250301_existing', '[]');
      INSERT INTO source_images (commission_file_name, object_key, mime_type, byte_size, sha256)
      VALUES ('20250301_existing', 'source-images/shared-key.png', 'image/png', 1, 'old-hash');
    `)
    await expect(createCommission(c1.db, commissionInput({ fileName: '20250302_new' }), imageMeta('20250302_new', 'source-images/shared-key.png'))).rejects.toThrow()
    expect(c1.batchCallCount()).toBe(1)
    expect(c1.database.prepare('SELECT file_name FROM commissions').all()).toEqual([
      { file_name: '20250301_existing' },
    ])

    // 1b. Commission insert conflict on commission_file_name owned by another commission rolls back;
    // unowned legacy rows (commission_id IS NULL) are still reclaimed cleanly.
    const c1b = createSQLiteD1()
    c1b.database.exec(`
      INSERT INTO characters (id, name, status, sort_order) VALUES (1, 'Fixture', 'active', 1);
      INSERT INTO commissions (id, character_id, file_name, links) VALUES (20, 1, 'owner-20', '[]');
      INSERT INTO source_images (commission_file_name, commission_id, object_key, mime_type, byte_size, sha256) VALUES
        ('owned-key', 20, 'source-images/owned-by-20.jpg', 'image/jpeg', 1, 'h1'),
        ('legacy-unowned', NULL, 'source-images/legacy-old.jpg', 'image/jpeg', 1, 'h2');
    `)
    await expect(createCommission(c1b.db, commissionInput({ fileName: 'owned-key' }), imageMeta('owned-key', 'source-images/new-key.jpg')))
      .rejects
      .toThrow(/UNIQUE constraint failed/)
    expect(c1b.database.prepare('SELECT id, file_name FROM commissions').all()).toEqual([
      { id: 20, file_name: 'owner-20' },
    ])
    expect(c1b.database.prepare('SELECT commission_id, object_key FROM source_images WHERE commission_file_name = ?').get('owned-key')).toEqual({
      commission_id: 20,
      object_key: 'source-images/owned-by-20.jpg',
    })

    await createCommission(c1b.db, commissionInput({ fileName: 'legacy-unowned' }), imageMeta('legacy-unowned', 'source-images/claimed.jpg'))
    const claimed = c1b.database.prepare('SELECT id FROM commissions WHERE file_name = ?').get('legacy-unowned') as { id: number }
    expect(c1b.database.prepare('SELECT commission_id, object_key FROM source_images WHERE commission_file_name = ?').get('legacy-unowned')).toEqual({
      commission_id: claimed.id,
      object_key: 'source-images/claimed.jpg',
    })

    // 2. Featured keywords batch failure
    const c2 = createSQLiteD1({ failAtBatchStatement: 2 })
    c2.database.exec('INSERT INTO home_featured_search_keywords (keyword, sort_order) VALUES (\'old-a\', 1), (\'old-b\', 2)')
    await expect(saveHomeFeaturedSearchKeywords(c2.db, ['new-a', 'new-b'])).rejects.toThrow('Injected batch')
    expect(c2.database.prepare('SELECT keyword FROM home_featured_search_keywords ORDER BY sort_order').all()).toEqual([
      { keyword: 'old-a' },
      { keyword: 'old-b' },
    ])

    // 3. Active + archived reorder failure
    const c3 = createSQLiteD1({ failAtBatchStatement: 2 })
    c3.database.exec(`
      INSERT INTO characters (id, name, status, sort_order) VALUES
        (1, 'Active A', 'active', 4), (2, 'Active B', 'active', 5), (3, 'Archived C', 'archived', 6);
    `)
    await expect(updateCharacterOrder(c3.db, {
      active: [2, 1],
      archived: [3],
    })).rejects.toThrow('Injected batch')
    expect(c3.database.prepare('SELECT id, status, sort_order FROM characters ORDER BY id').all()).toEqual([
      { id: 1, status: 'active', sort_order: 4 },
      { id: 2, status: 'active', sort_order: 5 },
      { id: 3, status: 'archived', sort_order: 6 },
    ])
  })

  it('returns only actually deleted R2 keys on character delete even if a commission transfers concurrently', async () => {
    const { database, db } = createSQLiteD1()
    database.exec(`
      INSERT INTO characters (id, name, name_ja, name_zh_tw, search_aliases, status, sort_order) VALUES
        (1, 'Doomed', '滅び', '毀滅', '["Doom"]', 'active', 1),
        (2, 'Survivor', NULL, NULL, '[]', 'active', 2);
      INSERT INTO commissions (id, character_id, file_name, commission_date, creator_name, links) VALUES
        (10, 1, 'deleted-piece', '2025-01-01', 'A', '[]'),
        (11, 1, 'transferred-piece', '2025-01-02', 'B', '[]'),
        (20, 2, 'kept-piece', '2025-01-03', 'C', '[]');
      INSERT INTO source_images (commission_file_name, commission_id, object_key, mime_type, byte_size, sha256) VALUES
        ('deleted-piece', 10, 'source-images/deleted.jpg', 'image/jpeg', 1, 'a'),
        ('transferred-piece', 11, 'source-images/transferred.jpg', 'image/jpeg', 1, 'b'),
        ('kept-piece', 20, 'source-images/kept.jpg', 'image/jpeg', 1, 'c');
    `)

    // Simulate a concurrent PATCH moving commission 11 to character 2 right before the delete batch commits.
    let transferred = false
    const racyDb = {
      ...db,
      async batch(statements: Parameters<NonNullable<typeof db.batch>>[0]) {
        if (!transferred) {
          transferred = true
          database.prepare('UPDATE commissions SET character_id = 2 WHERE id = 11').run()
        }
        return db.batch!(statements)
      },
    }

    expect(await deleteCharacter(racyDb, 1)).toEqual(['source-images/deleted.jpg'])
    expect(database.prepare('SELECT id, name, name_ja, name_zh_tw, search_aliases FROM characters ORDER BY id').all()).toEqual([
      {
        id: 2,
        name: 'Survivor',
        name_ja: null,
        name_zh_tw: null,
        search_aliases: '[]',
      },
    ])
    expect(database.prepare('SELECT id, character_id FROM commissions ORDER BY id').all()).toEqual([
      { id: 11, character_id: 2 },
      { id: 20, character_id: 2 },
    ])
    expect(database.prepare('SELECT object_key FROM source_images ORDER BY object_key').all()).toEqual([
      { object_key: 'source-images/kept.jpg' },
      { object_key: 'source-images/transferred.jpg' },
    ])
    await expect(deleteCharacter(db, 999)).rejects.toThrow('Character not found.')

    // A source_images row owned by another commission's commission_id must never be matched, overwritten, or
    // deleted through a historical commission_file_name collision.
    const conflict = createSQLiteD1()
    conflict.database.exec(`
      INSERT INTO characters (id, name, status, sort_order) VALUES (1, 'OwnerA', 'active', 1), (2, 'OwnerB', 'active', 2);
      INSERT INTO commissions (id, character_id, file_name, commission_date, creator_name, links) VALUES
        (10, 1, 'shared-key', '2025-01-01', 'A', '[]'),
        (20, 2, 'other-key', '2025-01-02', 'B', '[]');
      INSERT INTO source_images (commission_file_name, commission_id, object_key, mime_type, byte_size, sha256) VALUES
        ('shared-key', 20, 'source-images/owned-by-20.jpg', 'image/jpeg', 1, 'b');
    `)

    expect(await getCommissionSourceImageTarget(conflict.db, 10)).toEqual({
      fileName: 'shared-key',
      previousObjectKey: null,
    })
    await expect(saveSourceImageMetadata(conflict.db, imageMeta('shared-key', 'source-images/hijack.jpg')))
      .rejects
      .toThrow('Source image metadata belongs to a different commission.')
    expect(conflict.database.prepare('SELECT commission_id, object_key FROM source_images').all()).toEqual([
      { commission_id: 20, object_key: 'source-images/owned-by-20.jpg' },
    ])

    expect(await deleteCharacter(conflict.db, 1)).toEqual([])
    expect(conflict.database.prepare('SELECT commission_id, object_key FROM source_images').all()).toEqual([
      { commission_id: 20, object_key: 'source-images/owned-by-20.jpg' },
    ])
  })

  it('supports partial character updates, preserves archived status, and re-normalizes search_aliases on name changes', async () => {
    const { database, db } = createSQLiteD1()
    database.exec(`
      INSERT INTO characters (id, name, name_ja, name_zh_tw, search_aliases, status, sort_order) VALUES
        (1, 'Old Name', '旧名', NULL, '["New Name","新名","Alpha","Beta"]', 'archived', 1),
        (2, 'Other', NULL, NULL, '[]', 'active', 2);
    `)

    // Omitting status preserves 'archived'; renaming automatically strips the new formal name from search_aliases.
    await updateCharacter(db, { id: 1, name: 'New Name' })
    expect(database.prepare('SELECT name, name_ja, name_zh_tw, search_aliases, status FROM characters WHERE id = 1').get()).toEqual({
      name: 'New Name',
      name_ja: '旧名',
      name_zh_tw: null,
      search_aliases: '["新名","Alpha","Beta"]',
      status: 'archived',
    })

    // Updating nameJa strips colliding search_aliases while preserving status and other fields.
    await updateCharacter(db, { id: 1, nameJa: '  新名  ', nameZhTw: '新名繁中' })
    expect(database.prepare('SELECT name, name_ja, name_zh_tw, search_aliases, status FROM characters WHERE id = 1').get()).toEqual({
      name: 'New Name',
      name_ja: '新名',
      name_zh_tw: '新名繁中',
      search_aliases: '["Alpha","Beta"]',
      status: 'archived',
    })

    // Clearing localized names and search aliases explicitly.
    await updateCharacter(db, {
      id: 1,
      nameJa: '',
      nameZhTw: null,
      searchAliases: [],
    })
    expect(database.prepare('SELECT name_ja, name_zh_tw, search_aliases, status FROM characters WHERE id = 1').get()).toEqual({
      name_ja: null,
      name_zh_tw: null,
      search_aliases: '[]',
      status: 'archived',
    })

    // Equality with English name is allowed for nameJa/nameZhTw.
    await updateCharacter(db, {
      id: 1,
      nameJa: 'New Name',
      searchAliases: ['New Name', 'Gamma'],
    })
    expect(database.prepare('SELECT name_ja, search_aliases FROM characters WHERE id = 1').get()).toEqual({
      name_ja: 'New Name',
      search_aliases: '["Gamma"]',
    })

    // Empty patch and unique-name collision fail cleanly without mutating the row.
    await expect(updateCharacter(db, { id: 1 })).rejects.toThrow('At least one character field must be provided.')
    await expect(updateCharacter(db, { id: 1, name: 'Other' })).rejects.toThrow()
    expect(database.prepare('SELECT name, name_ja, status FROM characters WHERE id = 1').get()).toEqual({
      name: 'New Name',
      name_ja: 'New Name',
      status: 'archived',
    })

    // Status-only update succeeds directly without touching name columns, and missing ID throws CharacterNotFoundError.
    await updateCharacter(db, { id: 1, status: 'active' })
    expect(database.prepare('SELECT name, name_ja, status FROM characters WHERE id = 1').get()).toEqual({
      name: 'New Name',
      name_ja: 'New Name',
      status: 'active',
    })
    await expect(updateCharacter(db, { id: 999, status: 'archived' })).rejects.toBeInstanceOf(CharacterNotFoundError)

    // Concurrent status archive during a nameJa-only edit must NOT be reverted.
    let archivedMidFlight = false
    const concurrentArchiveDb = {
      ...db,
      prepare(query: string) {
        if (!archivedMidFlight && query.includes('UPDATE characters')) {
          archivedMidFlight = true
          database.prepare('UPDATE characters SET status = ? WHERE id = 1').run('archived')
        }
        return db.prepare(query)
      },
    }
    await updateCharacter(concurrentArchiveDb, { id: 1, nameJa: '同時編集テスト' })
    expect(database.prepare('SELECT name_ja, status FROM characters WHERE id = 1').get()).toEqual({
      name_ja: '同時編集テスト',
      status: 'archived',
    })

    // Concurrent edit to name_zh_tw during a nameJa edit triggers CharacterConflictError (409) without overwriting.
    let editedMidFlight = false
    const concurrentEditDb = {
      ...db,
      prepare(query: string) {
        if (!editedMidFlight && query.includes('UPDATE characters')) {
          editedMidFlight = true
          database.prepare('UPDATE characters SET name_zh_tw = ? WHERE id = 1').run('他タブ更新')
        }
        return db.prepare(query)
      },
    }
    await expect(updateCharacter(concurrentEditDb, { id: 1, nameJa: '古いタブ' })).rejects.toBeInstanceOf(CharacterConflictError)
    expect(database.prepare('SELECT name_ja, name_zh_tw, status FROM characters WHERE id = 1').get()).toEqual({
      name_ja: '同時編集テスト',
      name_zh_tw: '他タブ更新',
      status: 'archived',
    })

    // Concurrent deletion between read and UPDATE throws CharacterNotFoundError (404).
    let deletedMidFlight = false
    const concurrentDeleteDb = {
      ...db,
      prepare(query: string) {
        if (!deletedMidFlight && query.includes('UPDATE characters')) {
          deletedMidFlight = true
          database.prepare('DELETE FROM characters WHERE id = 2').run()
        }
        return db.prepare(query)
      },
    }
    await expect(updateCharacter(concurrentDeleteDb, { id: 2, nameJa: '消えた角色' })).rejects.toBeInstanceOf(CharacterNotFoundError)
  })

  it('batch-updates character names atomically within D1 100-param limits and rejects invalid/duplicate/unknown IDs', async () => {
    const { database, db, batchCallCount } = createSQLiteD1()
    database.exec('BEGIN')
    for (let id = 1; id <= 120; id += 1) {
      database.prepare('INSERT INTO characters (id, name, name_ja, name_zh_tw, search_aliases, status, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(id, `Character ${id}`, id === 1
          ? '旧一'
          : null, null, id === 1
          ? '["キャラ1","Nickname"]'
          : '[]', 'active', id)
    }
    database.exec('COMMIT')

    // Reject duplicate and unknown IDs before writing.
    await expect(saveCharacterNamesBatch(db, [
      { id: 1, nameJa: 'キャラ1' },
      { id: 1, nameZhTw: '角色1' },
    ])).rejects.toThrow('duplicate')
    await expect(saveCharacterNamesBatch(db, [
      { id: 1, nameJa: 'キャラ1' },
      { id: 999, nameJa: 'なし' },
    ])).rejects.toThrow('existing character identifiers only')
    expect(database.prepare('SELECT name_ja FROM characters WHERE id = 1').get()).toEqual({ name_ja: '旧一' })

    // 120 rows in one atomic batch (>100 rows, 4 params per statement): partial update strips colliding formal names.
    await saveCharacterNamesBatch(db, Array.from({ length: 120 }, (_, i) => (
      i === 0
        ? { id: 1, nameJa: 'キャラ1' }
        : {
            id: i + 1,
            nameJa: `キャラ${i + 1}`,
            nameZhTw: `角色${i + 1}`,
            searchAliases: [
              `Character ${i + 1}`,
              `キャラ${i + 1}`,
              `Alias ${i + 1}`,
            ],
          }
    )))
    expect(batchCallCount()).toBe(1)
    expect(database.prepare('SELECT name_ja, name_zh_tw, search_aliases FROM characters WHERE id = 1').get()).toEqual({
      name_ja: 'キャラ1',
      name_zh_tw: null,
      search_aliases: '["Nickname"]',
    })
    expect(database.prepare('SELECT name_ja, name_zh_tw, search_aliases FROM characters WHERE id = 120').get()).toEqual({
      name_ja: 'キャラ120',
      name_zh_tw: '角色120',
      search_aliases: '["Alias 120"]',
    })

    // Rollback atomicity when a mid-batch UPDATE fails.
    const rollbackCase = createSQLiteD1({ failAtBatchStatement: 3 })
    rollbackCase.database.exec(`
      INSERT INTO characters (id, name, name_ja, status, sort_order) VALUES
        (1, 'Alice', 'アリス', 'active', 1),
        (2, 'Beta', 'ベータ', 'active', 2);
    `)
    await expect(saveCharacterNamesBatch(rollbackCase.db, [
      { id: 1, nameJa: '新アリス' },
      { id: 2, nameJa: '新ベータ' },
    ])).rejects.toThrow('Injected batch')
    expect(rollbackCase.database.prepare('SELECT id, name_ja FROM characters ORDER BY id').all()).toEqual([
      { id: 1, name_ja: 'アリス' },
      { id: 2, name_ja: 'ベータ' },
    ])

    // Concurrent deletion of row 2 before batch commit rolls back row 1 atomically and throws CharacterConflictError.
    const deleteRace = createSQLiteD1()
    deleteRace.database.exec(`
      INSERT INTO characters (id, name, name_ja, status, sort_order) VALUES
        (1, 'Alice', 'アリス', 'active', 1),
        (2, 'Beta', 'ベータ', 'active', 2);
    `)
    let deletedBeforeBatch = false
    const deleteRaceDb = {
      ...deleteRace.db,
      async batch(statements: Parameters<NonNullable<typeof deleteRace.db.batch>>[0]) {
        if (!deletedBeforeBatch) {
          deletedBeforeBatch = true
          deleteRace.database.prepare('DELETE FROM characters WHERE id = 2').run()
        }
        return deleteRace.db.batch!(statements)
      },
    }
    await expect(saveCharacterNamesBatch(deleteRaceDb, [
      { id: 1, nameJa: '新アリス' },
      { id: 2, nameJa: '新ベータ' },
    ])).rejects.toBeInstanceOf(CharacterConflictError)
    expect(deleteRace.database.prepare('SELECT id, name_ja FROM characters ORDER BY id').all()).toEqual([
      { id: 1, name_ja: 'アリス' },
    ])

    // Concurrent edit on row 2 before batch commit rolls back row 1 atomically, while concurrent status archive on row 1 is preserved.
    const editRace = createSQLiteD1()
    editRace.database.exec(`
      INSERT INTO characters (id, name, name_ja, name_zh_tw, status, sort_order) VALUES
        (1, 'Alice', 'アリス', NULL, 'active', 1),
        (2, 'Beta', 'ベータ', NULL, 'active', 2);
    `)
    let mutatedBeforeBatch = false
    const editRaceDb = {
      ...editRace.db,
      async batch(statements: Parameters<NonNullable<typeof editRace.db.batch>>[0]) {
        if (!mutatedBeforeBatch) {
          mutatedBeforeBatch = true
          editRace.database.prepare('UPDATE characters SET name_zh_tw = ? WHERE id = 2').run('外部更新')
        }
        return editRace.db.batch!(statements)
      },
    }
    await expect(saveCharacterNamesBatch(editRaceDb, [
      { id: 1, nameJa: '新アリス' },
      { id: 2, nameJa: '新ベータ' },
    ])).rejects.toBeInstanceOf(CharacterConflictError)
    expect(editRace.database.prepare('SELECT id, name_ja, name_zh_tw FROM characters ORDER BY id').all()).toEqual([
      { id: 1, name_ja: 'アリス', name_zh_tw: null },
      { id: 2, name_ja: 'ベータ', name_zh_tw: '外部更新' },
    ])

    let archivedBeforeBatch = false
    const archiveBatchDb = {
      ...editRace.db,
      async batch(statements: Parameters<NonNullable<typeof editRace.db.batch>>[0]) {
        if (!archivedBeforeBatch) {
          archivedBeforeBatch = true
          editRace.database.prepare('UPDATE characters SET status = ? WHERE id = 1').run('archived')
        }
        return editRace.db.batch!(statements)
      },
    }
    await saveCharacterNamesBatch(archiveBatchDb, [
      { id: 1, nameJa: '新アリス' },
    ])
    expect(editRace.database.prepare('SELECT id, name_ja, status FROM characters WHERE id = 1').get()).toEqual({
      id: 1,
      name_ja: '新アリス',
      status: 'archived',
    })
  })

  it('upserts source-image metadata and rejects deleted commissions without orphans', async () => {
    const { database, db } = createSQLiteD1()
    database.exec(`
      INSERT INTO characters (id, name, status, sort_order) VALUES (1, 'Fixture', 'active', 1);
      INSERT INTO commissions (id, character_id, file_name, commission_date, creator_name, links) VALUES (7, 1, 'kept', '2025-03-02', 'Creator', '[]');
      INSERT INTO source_images (commission_file_name, commission_id, object_key, mime_type, byte_size, sha256)
        VALUES ('kept', 7, 'source-images/old.jpg', 'image/jpeg', 12, 'old-hash');
    `)

    await saveSourceImageMetadata(db, imageMeta('kept', 'source-images/new.png', { mimeType: 'image/png', byteSize: 34, sha256: 'new-hash' }))
    expect(database.prepare('SELECT commission_file_name, commission_id, object_key, mime_type, byte_size, sha256 FROM source_images').all()).toEqual([
      {
        commission_file_name: 'kept',
        commission_id: 7,
        object_key: 'source-images/new.png',
        mime_type: 'image/png',
        byte_size: 34,
        sha256: 'new-hash',
      },
    ])

    await expect(saveSourceImageMetadata(db, imageMeta('gone', 'source-images/x.png'))).rejects.toThrow('Commission not found.')
    expect(database.prepare('SELECT object_key FROM source_images').all()).toEqual([
      { object_key: 'source-images/new.png' },
    ])

    // Self-heals when commissions exists but source_images has not been created yet.
    database.exec('DROP TABLE source_images')
    const target = await getCommissionSourceImageTarget(db, 7)
    expect(target).toEqual({ fileName: 'kept', previousObjectKey: null })
    await saveSourceImageMetadata(db, imageMeta(target.fileName, 'source-images/healed.png', { mimeType: 'image/png' }))
    expect(database.prepare('SELECT commission_id, object_key FROM source_images').all()).toEqual([
      { commission_id: 7, object_key: 'source-images/healed.png' },
    ])
  })

  it('reorders 150 characters within the D1 100-param bound limit and rejects unknown IDs', async () => {
    const { database, db, batchCallCount } = createSQLiteD1()
    database.exec('BEGIN')
    for (let id = 1; id <= 150; id += 1) {
      database.prepare('INSERT INTO characters (id, name, status, sort_order) VALUES (?, ?, ?, ?)')
        .run(id, `Character ${id}`, id <= 75
          ? 'active'
          : 'archived', id)
    }
    database.exec('COMMIT')

    const archived = Array.from({ length: 75 }, (_, i) => 75 - i)
    const active = Array.from({ length: 75 }, (_, i) => 150 - i)
    await updateCharacterOrder(db, { active, archived })
    expect(batchCallCount()).toBe(1)
    expect(database.prepare('SELECT id, status FROM characters ORDER BY sort_order').all()).toEqual([
      ...active.map(id => ({ id, status: 'active' })),
      ...archived.map(id => ({ id, status: 'archived' })),
    ])

    await expect(updateCharacterOrder(db, {
      active: [...active, 999],
      archived,
    })).rejects.toThrow('Character order payload must include existing character identifiers only.')
  })

  it('assigns distinct sequential sort_order on concurrent and sequential character creates', async () => {
    const { database, db } = createSQLiteD1()
    database.exec('INSERT INTO characters (id, name, status, sort_order) VALUES (1, \'A\', \'active\', 7)')

    await Promise.all([
      createCharacter(db, { name: 'B', status: 'active' }),
      createCharacter(db, { name: 'C', status: 'archived' }),
    ])

    const rows = database.prepare('SELECT sort_order FROM characters ORDER BY sort_order').all() as Array<{ sort_order: number }>
    expect(rows.map(r => r.sort_order)).toEqual([7, 8, 9])
  })

  it('normalizes keyword keys on batch save/delete and keeps creator keys case-sensitive with (part N) folding', async () => {
    const { database, db } = createSQLiteD1()
    const rows = (table: string, key: string) =>
      database.prepare(`SELECT ${key} AS name, aliases FROM ${table} ORDER BY ${key}`).all()

    database.exec('INSERT INTO keyword_aliases VALUES (\'Full Body\', \'["a"]\'), (\'full body\', \'["b"]\'), (\'Other\', \'["o"]\')')
    await saveKeywordAliasesBatch(db, [
      {
        baseKeyword: 'full  body',
        aliases: ['c'],
      },
    ])
    expect(rows('keyword_aliases', 'base_keyword')).toEqual([
      { name: 'Other', aliases: '["o"]' },
      { name: 'full body', aliases: '["c"]' },
    ])
    await saveKeywordAliasesBatch(db, [
      { baseKeyword: 'FULL BODY', aliases: [] },
    ])
    expect(rows('keyword_aliases', 'base_keyword')).toEqual([
      { name: 'Other', aliases: '["o"]' },
    ])

    database.exec('INSERT INTO creator_aliases VALUES (\'Q (part 2)\', \'["old"]\'), (\'q\', \'["lower"]\')')
    await saveCreatorAliasesBatch(db, [
      {
        creatorName: 'Q',
        aliases: ['new'],
      },
    ])
    expect(rows('creator_aliases', 'creator_name')).toEqual([
      { name: 'Q', aliases: '["new"]' },
      { name: 'q', aliases: '["lower"]' },
    ])
    database.exec('INSERT INTO creator_aliases VALUES (\'Q (part 3)\', \'["stale"]\')')
    await saveCreatorAliasesBatch(db, [
      { creatorName: 'Q (part 1)', aliases: [] },
    ])
    expect(rows('creator_aliases', 'creator_name')).toEqual([
      { name: 'q', aliases: '["lower"]' },
    ])
  })

  it('enforces commissionValidation rules on direct persistence calls without writing', async () => {
    const { database, db } = createSQLiteD1()
    database.exec('INSERT INTO characters (id, name, status, sort_order) VALUES (1, \'Fixture\', \'active\', 1)')
    const meta = imageMeta('invalid', 'source-images/invalid.jpg')

    await expect(createCommission(db, commissionInput({ commissionDate: '2025-3-2' }), meta)).rejects.toThrow('Commission date must use YYYY-MM-DD format.')
    await expect(createCommission(db, commissionInput({ workGroupId: 'new' }), meta)).rejects.toThrow('Work group and part number must be set together.')
    expect(database.prepare('SELECT COUNT(*) AS count FROM commissions').get()).toEqual({ count: 0 })

    // queryBatch surfaces D1 statement failures instead of returning empty arrays.
    const failingBatchDb = {
      prepare: db.prepare,
      async batch() {
        return [
          { success: true, results: [] },
          { success: false, results: [] },
        ]
      },
    }
    await expect(queryBatch(failingBatchDb, [
      { query: 'SELECT 1' },
      { query: 'SELECT 2' },
    ])).rejects.toThrow('D1 read operation failed.')
  })

  it('matches runtime source_images DDL to migrations and preserves 0005 public_id/group SQLite triggers', async () => {
    const migrated = createSQLiteD1()
    const { database, db } = createSQLiteD1()
    database.exec('DROP TABLE source_images')
    database.exec('INSERT INTO characters (id, name, status, sort_order) VALUES (1, \'Fixture\', \'active\', 1)')

    await createCommission(db, commissionInput({ fileName: 'runtime-ddl' }), imageMeta('runtime-ddl', 'source-images/runtime-ddl-a.jpg'))
    await saveSourceImageMetadata(db, imageMeta('runtime-ddl', 'source-images/runtime-ddl-b.png', { mimeType: 'image/png', byteSize: 34 }))
    expect({
      columns: database.prepare('PRAGMA table_info(source_images)').all(),
      foreignKeys: database.prepare('PRAGMA foreign_key_list(source_images)').all(),
    }).toEqual({
      columns: migrated.database.prepare('PRAGMA table_info(source_images)').all(),
      foreignKeys: migrated.database.prepare('PRAGMA foreign_key_list(source_images)').all(),
    })

    // Runtime DDL also creates migration 0004's partial unique index on non-null commission_id.
    const runtimeCommissionId = (database.prepare('SELECT id FROM commissions WHERE file_name = ?').get('runtime-ddl') as { id: number }).id
    expect(() => database.prepare(`
      INSERT INTO source_images (commission_file_name, commission_id, object_key, mime_type, byte_size, sha256)
      VALUES ('duplicate-owner', ?, 'source-images/dup.png', 'image/png', 10, 'dup-hash')
    `).run(runtimeCommissionId)).toThrow(/UNIQUE constraint failed/)

    // 0005 triggers & ON DELETE RESTRICT
    const groupId = 'a1b2c3d4-e5f6-4789-a012-3456789abcde'
    database.prepare('INSERT INTO commission_groups (id) VALUES (?)').run(groupId)
    database.exec(`INSERT INTO commissions(character_id, file_name, links, work_group_id, part_number) VALUES (1, 'grouped', '[]', '${groupId}', 1)`)
    database.exec('INSERT INTO commissions(character_id, file_name, links) VALUES (1, \'legacy-writer\', \'[]\')')
    const legacy = database.prepare('SELECT public_id FROM commissions WHERE file_name = \'legacy-writer\'').get() as { public_id: string }
    expect(legacy.public_id).toMatch(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/)

    expect(() => database.exec(`INSERT INTO commissions(character_id, public_id, file_name, links, work_group_id) VALUES (1, 'invalid', 'bad-id', '[]', '${groupId}')`)).toThrow()
    expect(() => database.exec('UPDATE commissions SET public_id = \'b1d30840-d212-4f3b-a814-7cab2f443ac1\' WHERE file_name = \'legacy-writer\'')).toThrow()
    expect(() => database.exec(`UPDATE commissions SET work_group_id = '${groupId}' WHERE file_name = 'legacy-writer'`)).toThrow()
    expect(() => database.exec(`DELETE FROM commission_groups WHERE id = '${groupId}'`)).toThrow()

    // Populated database upgrade across migration 0005: conserves rows, backfills distinct UUIDs, and groups part pairs.
    const upgradeDb = new DatabaseSync(':memory:')
    onTestFinished(() => upgradeDb.close())
    upgradeDb.exec('PRAGMA foreign_keys = ON')
    const migrationsDir = path.resolve(import.meta.dirname, '../migrations')
    const migrationFiles = readdirSync(migrationsDir).filter(name => name.endsWith('.sql')).sort()
    for (const name of migrationFiles.filter(file => file < '0005')) {
      upgradeDb.exec(readFileSync(path.join(migrationsDir, name), 'utf8'))
    }
    upgradeDb.exec('INSERT INTO characters (id, name, status, sort_order) VALUES (1, \'Fixture\', \'active\', 1)')
    const seedCommission = upgradeDb.prepare('INSERT INTO commissions (character_id, file_name, links, commission_date, creator_name) VALUES (1, ?, \'[]\', ?, ?)')
    const seedImage = upgradeDb.prepare('INSERT INTO source_images (commission_file_name, object_key, mime_type, byte_size, sha256, commission_id) VALUES (?, ?, \'image/jpeg\', 12, \'hash\', ?)')
    const insertCommission = (fileName: string, date: string, creator: string, key: string) => {
      const result = seedCommission.run(fileName, date, creator)
      seedImage.run(fileName, key, Number(result.lastInsertRowid))
    }
    insertCommission('20250101_Alpha', '2025-01-01', 'Alpha', 'source-images/alpha.jpg')
    const partPairs: Array<[string, string]> = [
      ['20250930', 'Q'],
      ['20241230', 'Q'],
      ['20241027', 'Q'],
      ['20240819', 'Q'],
      ['20250302', 'Q'],
      ['20240421', 'Gisyu'],
    ]
    for (const [date, creator] of partPairs) {
      for (const part of [1, 2]) {
        insertCommission(`${date}_${creator} (part ${part})`, `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}`, `${creator} (part ${part})`, `source-images/${date}-${part}.jpg`)
      }
    }

    upgradeDb.exec(readFileSync(path.join(migrationsDir, '0005_public_commission_identity_and_parts.sql'), 'utf8'))

    expect(upgradeDb.prepare('PRAGMA foreign_key_check').all()).toEqual([])
    const upgradedRows = upgradeDb.prepare('SELECT file_name, public_id, creator_name, work_group_id, part_number FROM commissions').all() as Array<{
      file_name: string
      public_id: string
      creator_name: string
      work_group_id: string | null
      part_number: number | null
    }>
    expect(upgradedRows).toHaveLength(13)
    expect(upgradeDb.prepare('SELECT COUNT(*) AS count FROM source_images').get()).toEqual({ count: 13 })
    expect(new Set(upgradedRows.map(r => r.public_id)).size).toBe(13)
    for (const row of upgradedRows) {
      expect(row.public_id).toMatch(/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/)
    }
    expect(upgradedRows.find(r => r.file_name === '20250101_Alpha')).toMatchObject({
      work_group_id: null,
      part_number: null,
    })
    expect(upgradeDb.prepare('SELECT COUNT(*) AS count FROM commission_groups').get()).toEqual({ count: 6 })
    expect(upgradedRows.filter(r => r.work_group_id !== null && ['Q', 'Gisyu'].includes(r.creator_name))).toHaveLength(12)

    // Migrations 0006 + 0007 are additive on top of a populated database, and 0007 seeds slot 0 from 0006.
    upgradeDb.exec(readFileSync(path.join(migrationsDir, '0006_home_opening_plate.sql'), 'utf8'))
    const firstUpgradedCommission = upgradeDb.prepare('SELECT id FROM commissions ORDER BY id ASC LIMIT 1').get() as { id: number }
    upgradeDb.prepare('INSERT INTO home_opening_plate (singleton_id, commission_id, updated_at) VALUES (1, ?, ?)').run(
      firstUpgradedCommission.id,
      '2026-08-01T00:00:00.000Z',
    )
    upgradeDb.exec(readFileSync(path.join(migrationsDir, '0007_home_opening_plate_pool.sql'), 'utf8'))
    expect(upgradeDb.prepare('PRAGMA foreign_key_check').all()).toEqual([])
    expect(upgradeDb.prepare('SELECT sort_order, commission_id, updated_at FROM home_opening_plate_pool').all()).toEqual([
      { sort_order: 0, commission_id: firstUpgradedCommission.id, updated_at: '2026-08-01T00:00:00.000Z' },
    ])

    // Migration 0008 adds localized columns without rebuilding characters, preserves commissions/FKs,
    // losslessly merges ALL matching character_aliases rows under JS-equivalent normalization (trim,
    // collapsed ECMAScript whitespace incl. NBSP/Unicode spaces, ASCII + Latin-1 case folding)
    // preferring exact character_name spelling priority while preserving unique aliases from non-exact
    // rows & non-array JSON / legacy separated text, strips duplicates of characters.name, leaves
    // name_ja/name_zh_tw NULL, and retains character_aliases table.
    upgradeDb.exec(`
      INSERT INTO characters (id, name, status, sort_order) VALUES
        (2, 'Beta  Two', 'archived', 2),
        (3, 'Gamma', 'active', 3),
        (4, 'Delta', 'active', 4),
        (5, 'Éclair' || char(160) || 'Noir', 'active', 5),
        (6, 'NullJson', 'active', 6);
      INSERT INTO character_aliases (character_name, aliases) VALUES
        ('Fixture', '["Exact Fixture", "Shared", "fixture"]'),
        (' fixture ', '["shared", "Case Fixture"]'),
        ('  BETA\tTWO ', '["Beta Alias"]'),
        ('beta two', 'RawOne；rawone、RawTwo\nBeta  Two, RawThree'),
        ('Gamma', '{"not":"array"}'),
        ('Delta', 'DeltaRaw1, DeltaRaw2; DeltaRaw3'),
        ('éclair  noir', '["ÉCLAIR NOIR", "Éclair' || char(160) || 'Alias", "éclair alias", "Choco"]'),
        ('NullJson', 'null');
    `)
    const preUpgradeCharacters = upgradeDb.prepare('SELECT id, name FROM characters ORDER BY id').all() as Array<{ id: number, name: string }>
    const preUpgradeLegacyAliases = upgradeDb.prepare('SELECT character_name, aliases FROM character_aliases ORDER BY character_name').all() as Array<{
      character_name: string
      aliases: string
    }>
    const preUpgradeAliasMap = mergeCharacterAliasRows(
      preUpgradeLegacyAliases.map(row => ({ characterName: row.character_name, aliases: row.aliases })),
    )
    const preUpgradeTermKeysById = new Map(
      preUpgradeCharacters.map((character) => {
        const key = character.name.trim().replace(/\s+/g, ' ').toLowerCase()
        const legacyAliases = preUpgradeAliasMap.get(key)?.aliases ?? []
        const terms = collectCharacterSearchTerms({
          name: character.name,
          searchAliases: legacyAliases,
        })
        return [
          character.id,
          new Set(terms.map(term => term.toLowerCase())),
        ]
      }),
    )

    upgradeDb.exec(readFileSync(path.join(migrationsDir, '0008_character_localized_names.sql'), 'utf8'))
    expect(upgradeDb.prepare('PRAGMA foreign_key_check').all()).toEqual([])
    expect(upgradeDb.prepare('SELECT COUNT(*) AS count FROM commissions').get()).toEqual({ count: 13 })
    const postUpgradeRows = upgradeDb.prepare('SELECT id, name, name_ja, name_zh_tw, search_aliases, status FROM characters ORDER BY id').all() as Array<{
      id: number
      name: string
      name_ja: string | null
      name_zh_tw: string | null
      search_aliases: string
      status: string
    }>
    expect(postUpgradeRows).toEqual([
      {
        id: 1,
        name: 'Fixture',
        name_ja: null,
        name_zh_tw: null,
        search_aliases: '["Exact Fixture","Shared","Case Fixture"]',
        status: 'active',
      },
      {
        id: 2,
        name: 'Beta  Two',
        name_ja: null,
        name_zh_tw: null,
        search_aliases: '["Beta Alias","RawOne","RawTwo","RawThree"]',
        status: 'archived',
      },
      {
        id: 3,
        name: 'Gamma',
        name_ja: null,
        name_zh_tw: null,
        search_aliases: '["{\\"not\\":\\"array\\"}"]',
        status: 'active',
      },
      {
        id: 4,
        name: 'Delta',
        name_ja: null,
        name_zh_tw: null,
        search_aliases: '["DeltaRaw1","DeltaRaw2","DeltaRaw3"]',
        status: 'active',
      },
      {
        id: 5,
        name: 'Éclair\u00A0Noir',
        name_ja: null,
        name_zh_tw: null,
        search_aliases: '["Éclair Alias","Choco"]',
        status: 'active',
      },
      {
        id: 6,
        name: 'NullJson',
        name_ja: null,
        name_zh_tw: null,
        search_aliases: '["null"]',
        status: 'active',
      },
    ])
    for (const row of postUpgradeRows) {
      const postTerms = collectCharacterSearchTerms({
        name: row.name,
        nameJa: row.name_ja,
        nameZhTw: row.name_zh_tw,
        searchAliases: parseCharacterAliasesJson(row.search_aliases),
      })
      expect(new Set(postTerms.map(term => term.toLowerCase()))).toEqual(preUpgradeTermKeysById.get(row.id))
    }
    expect(upgradeDb.prepare('SELECT COUNT(*) AS count FROM character_aliases').get()).toEqual({ count: 8 })
  })

  it('persists home_opening_plate_pool (0-5) with legacy mirror, enforces visibility/image/hidden/delete/cascade invariants, and matches 0007 DDL', async () => {
    const migrated = createSQLiteD1()
    const { database, db } = createSQLiteD1()
    database.exec(`
      INSERT INTO characters (id, name, status, sort_order) VALUES
        (1, 'Alice', 'active', 1),
        (2, 'Beta', 'archived', 2);
      INSERT INTO commissions (id, character_id, file_name, commission_date, creator_name, links, hidden) VALUES
        (10, 1, 'visible-with-img', '2025-03-01', 'A', '[]', 0),
        (11, 2, 'archived-with-legacy-img', '2024-02-01', 'B', '[]', 0),
        (12, 1, 'hidden-with-img', '2025-01-01', 'C', '[]', 1),
        (13, 1, 'visible-no-img', '2025-01-02', 'D', '[]', 0),
        (14, 1, 'visible-third', '2025-01-03', 'E', '[]', 0);
      INSERT INTO source_images (commission_file_name, commission_id, object_key, mime_type, byte_size, sha256) VALUES
        ('visible-with-img', 10, 'source-images/10.jpg', 'image/jpeg', 10, 'h10'),
        ('archived-with-legacy-img', NULL, 'source-images/11.jpg', 'image/jpeg', 10, 'h11'),
        ('hidden-with-img', 12, 'source-images/12.jpg', 'image/jpeg', 10, 'h12'),
        ('visible-third', 14, 'source-images/14.jpg', 'image/jpeg', 10, 'h14');
    `)

    // Set single curated commission (legacy signature), then ordered multi-item pool (incl. archived legacy-image commission).
    const first = await saveHomeOpeningPlate(db, 10)
    expect(first).toEqual({
      commissionId: 10,
      commissionIds: [10],
      updatedAt: expect.any(String),
    })
    expect(database.prepare('SELECT sort_order, commission_id FROM home_opening_plate_pool ORDER BY sort_order').all()).toEqual([
      { sort_order: 0, commission_id: 10 },
    ])
    expect(database.prepare('SELECT singleton_id, commission_id FROM home_opening_plate').all()).toEqual([
      { singleton_id: 1, commission_id: 10 },
    ])

    const pool = await saveHomeOpeningPlate(db, [11, 10, 14])
    expect(pool).toEqual({
      commissionId: 11,
      commissionIds: [11, 10, 14],
      updatedAt: expect.any(String),
    })
    expect(database.prepare('SELECT sort_order, commission_id FROM home_opening_plate_pool ORDER BY sort_order').all()).toEqual([
      { sort_order: 0, commission_id: 11 },
      { sort_order: 1, commission_id: 10 },
      { sort_order: 2, commission_id: 14 },
    ])
    expect(database.prepare('SELECT singleton_id, commission_id FROM home_opening_plate').all()).toEqual([
      { singleton_id: 1, commission_id: 11 },
    ])

    // Reject missing, hidden, image-less, duplicate, and >5 pools atomically without modifying the stored pool.
    await expect(saveHomeOpeningPlate(db, [10, 999])).rejects.toThrow('Commission not found.')
    await expect(saveHomeOpeningPlate(db, [10, 12])).rejects.toThrow('Hidden commissions cannot be set as the opening plate.')
    await expect(saveHomeOpeningPlate(db, [10, 13])).rejects.toThrow('Opening plate commission must have a source image.')
    await expect(saveHomeOpeningPlate(db, [10, 10])).rejects.toThrow('Opening plate commissionIds must not contain duplicates.')
    await expect(saveHomeOpeningPlate(db, [1, 2, 3, 4, 5, 6])).rejects.toThrow('At most 5 commissions can be set in the opening plate pool.')
    expect(database.prepare('SELECT commission_id FROM home_opening_plate_pool ORDER BY sort_order').all()).toEqual([
      { commission_id: 11 },
      { commission_id: 10 },
      { commission_id: 14 },
    ])
    expect(database.prepare('SELECT commission_id FROM home_opening_plate').all()).toEqual([
      { commission_id: 11 },
    ])

    // Reset to Auto clears both pool and legacy singleton row.
    expect(await saveHomeOpeningPlate(db, [])).toEqual({
      commissionId: null,
      commissionIds: [],
      updatedAt: null,
    })
    expect(database.prepare('SELECT * FROM home_opening_plate_pool').all()).toEqual([])
    expect(database.prepare('SELECT * FROM home_opening_plate').all()).toEqual([])

    // Atomic Hidden invariant: hiding slot 0 removes it from the pool and mirrors the next slot into legacy home_opening_plate;
    // un-hiding afterwards does not resurrect it.
    await saveHomeOpeningPlate(db, [10, 14])
    await updateCommission(db, {
      id: 10,
      characterId: 1,
      commissionDate: '2025-03-01',
      creatorName: 'A',
      workGroupId: null,
      partNumber: null,
      links: [],
      hidden: true,
    })
    expect(database.prepare('SELECT hidden FROM commissions WHERE id = 10').get()).toEqual({ hidden: 1 })
    expect(database.prepare('SELECT commission_id FROM home_opening_plate_pool ORDER BY sort_order').all()).toEqual([
      { commission_id: 14 },
    ])
    expect(database.prepare('SELECT commission_id FROM home_opening_plate').all()).toEqual([
      { commission_id: 14 },
    ])

    await updateCommission(db, {
      id: 10,
      characterId: 1,
      commissionDate: '2025-03-01',
      creatorName: 'A',
      workGroupId: null,
      partNumber: null,
      links: [],
      hidden: false,
    })
    expect(database.prepare('SELECT hidden FROM commissions WHERE id = 10').get()).toEqual({ hidden: 0 })
    expect(database.prepare('SELECT commission_id FROM home_opening_plate_pool ORDER BY sort_order').all()).toEqual([
      { commission_id: 14 },
    ])

    // Rollback atomicity: fail on the WRITE batch (batch 2, after read batch 1, since tables already exist)
    // so statement 1 (UPDATE commissions SET hidden = 1) actually executes and rolls back with statement 2.
    const rollbackCase = createSQLiteD1({ failAtBatchCall: 2, failAtBatchStatement: 2 })
    rollbackCase.database.exec(`
      INSERT INTO characters (id, name, status, sort_order) VALUES (1, 'Alice', 'active', 1);
      INSERT INTO commissions (id, character_id, file_name, commission_date, creator_name, links, hidden)
        VALUES (10, 1, 'visible', '2025-03-01', 'A', '[]', 0);
      INSERT INTO source_images (commission_file_name, commission_id, object_key, mime_type, byte_size, sha256)
        VALUES ('visible', 10, 'source-images/10.jpg', 'image/jpeg', 10, 'h10');
      INSERT INTO home_opening_plate_pool (sort_order, commission_id, updated_at)
        VALUES (0, 10, '2026-08-01T00:00:00.000Z');
      INSERT INTO home_opening_plate (singleton_id, commission_id, updated_at)
        VALUES (1, 10, '2026-08-01T00:00:00.000Z');
    `)
    await expect(updateCommission(rollbackCase.db, {
      id: 10,
      characterId: 1,
      commissionDate: '2025-03-01',
      creatorName: 'A',
      workGroupId: null,
      partNumber: null,
      links: [],
      hidden: true,
    })).rejects.toThrow('Injected batch')
    expect(rollbackCase.batchCallCount()).toBe(2)
    expect(rollbackCase.database.prepare('SELECT hidden FROM commissions WHERE id = 10').get()).toEqual({ hidden: 0 })
    expect(rollbackCase.database.prepare('SELECT commission_id FROM home_opening_plate_pool').all()).toEqual([
      { commission_id: 10 },
    ])
    expect(rollbackCase.database.prepare('SELECT commission_id FROM home_opening_plate').all()).toEqual([
      { commission_id: 10 },
    ])

    // Atomic lazy ensure: if the seed statement fails, CREATE TABLE home_opening_plate_pool rolls back too.
    const atomicEnsureCase = createSQLiteD1({ failAtBatchCall: 1, failAtBatchStatement: 3 })
    atomicEnsureCase.database.exec(`
      DROP TABLE home_opening_plate_pool;
      INSERT INTO characters (id, name, status, sort_order) VALUES (1, 'Alice', 'active', 1);
      INSERT INTO commissions (id, character_id, file_name, commission_date, creator_name, links, hidden)
        VALUES (10, 1, 'visible', '2025-03-01', 'A', '[]', 0);
      INSERT INTO home_opening_plate (singleton_id, commission_id, updated_at)
        VALUES (1, 10, '2026-08-01T00:00:00.000Z');
    `)
    await expect(ensureHomeOpeningPlateTable(atomicEnsureCase.db)).rejects.toThrow('Injected batch')
    expect(atomicEnsureCase.batchCallCount()).toBe(1)
    expect(atomicEnsureCase.database.prepare(
      'SELECT name FROM sqlite_master WHERE type = \'table\' AND name = \'home_opening_plate_pool\'',
    ).get()).toBeUndefined()

    // Optimistic concurrency guard: matching expectedCommissionIds commits, stale expectedCommissionIds aborts without writes.
    await saveHomeOpeningPlate(db, [10, 14])
    const matchedUpdate = await saveHomeOpeningPlate(db, [14, 10], {
      expectedCommissionIds: [10, 14],
    })
    expect(matchedUpdate.commissionIds).toEqual([14, 10])

    let conflictError: unknown = null
    try {
      await saveHomeOpeningPlate(db, [10], {
        expectedCommissionIds: [10, 14],
      })
    }
    catch (error) {
      conflictError = error
    }
    expect(conflictError).toBeInstanceOf(HomeOpeningPlateConflictError)
    expect((conflictError as HomeOpeningPlateConflictError).homeOpeningPlate).toEqual({
      commissionId: 14,
      commissionIds: [14, 10],
      updatedAt: matchedUpdate.updatedAt,
    })
    expect(database.prepare('SELECT commission_id FROM home_opening_plate_pool ORDER BY sort_order').all()).toEqual([
      { commission_id: 14 },
      { commission_id: 10 },
    ])

    // Deleting slot 0 commission or character promotes the remaining slot in legacy home_opening_plate.
    await saveHomeOpeningPlate(db, [10, 11])
    await deleteCommission(db, 10)
    expect(database.prepare('SELECT commission_id FROM home_opening_plate_pool ORDER BY sort_order').all()).toEqual([
      { commission_id: 11 },
    ])
    expect(database.prepare('SELECT commission_id FROM home_opening_plate').all()).toEqual([
      { commission_id: 11 },
    ])

    await saveHomeOpeningPlate(db, [11, 14])
    await deleteCharacter(db, 2)
    expect(database.prepare('SELECT commission_id FROM home_opening_plate_pool ORDER BY sort_order').all()).toEqual([
      { commission_id: 14 },
    ])
    expect(database.prepare('SELECT commission_id FROM home_opening_plate').all()).toEqual([
      { commission_id: 14 },
    ])

    // Runtime ensureHomeOpeningPlateTable DDL matches migrations 0006 & 0007 and enforces constraints.
    database.exec('DROP TABLE home_opening_plate_pool; DROP TABLE home_opening_plate;')
    await saveHomeOpeningPlate(db, [])
    expect({
      legacyColumns: database.prepare('PRAGMA table_info(home_opening_plate)').all(),
      legacyForeignKeys: database.prepare('PRAGMA foreign_key_list(home_opening_plate)').all(),
      poolColumns: database.prepare('PRAGMA table_info(home_opening_plate_pool)').all(),
      poolForeignKeys: database.prepare('PRAGMA foreign_key_list(home_opening_plate_pool)').all(),
    }).toEqual({
      legacyColumns: migrated.database.prepare('PRAGMA table_info(home_opening_plate)').all(),
      legacyForeignKeys: migrated.database.prepare('PRAGMA foreign_key_list(home_opening_plate)').all(),
      poolColumns: migrated.database.prepare('PRAGMA table_info(home_opening_plate_pool)').all(),
      poolForeignKeys: migrated.database.prepare('PRAGMA foreign_key_list(home_opening_plate_pool)').all(),
    })
    expect(() => database.prepare(
      'INSERT INTO home_opening_plate (singleton_id, commission_id, updated_at) VALUES (2, 13, \'2025-03-01T00:00:00.000Z\')',
    ).run()).toThrow(/CHECK constraint failed/)
    expect(() => database.prepare(
      'INSERT INTO home_opening_plate_pool (sort_order, commission_id, updated_at) VALUES (5, 13, \'2025-03-01T00:00:00.000Z\')',
    ).run()).toThrow(/CHECK constraint failed/)
    expect(() => database.prepare(
      'INSERT INTO home_opening_plate_pool (sort_order, commission_id, updated_at) VALUES (-1, 13, \'2025-03-01T00:00:00.000Z\')',
    ).run()).toThrow(/CHECK constraint failed/)

    // Unrelated missing table errors must NOT trigger DDL/seed/retry in withEnsuredTables.
    let batchInvocations = 0
    const throwMissing = async (): Promise<never> => {
      throw new Error('no such table: unrelated_table')
    }
    const stmt: {
      bind: () => typeof stmt
      all: typeof throwMissing
      run: typeof throwMissing
    } = {
      bind: () => stmt,
      all: throwMissing,
      run: throwMissing,
    }
    const unrelatedMissingDb = {
      prepare: () => stmt,
      batch: async () => {
        batchInvocations += 1
        throw new Error('no such table: unrelated_table')
      },
    }
    await expect(saveHomeOpeningPlate(unrelatedMissingDb, [])).rejects.toThrow('no such table: unrelated_table')
    expect(batchInvocations).toBe(1)

    // Deleting a non-existent commission is a zero-side-effect no-op and preserves legacy-only home_opening_plate rows.
    const legacyCase = createSQLiteD1()
    legacyCase.database.exec(`
      INSERT INTO characters (id, name, status, sort_order) VALUES
        (1, 'Alice', 'active', 1),
        (2, 'Beta', 'active', 2);
      INSERT INTO commissions (id, character_id, file_name, commission_date, creator_name, links, hidden)
        VALUES
          (10, 1, 'shared-fn', '2025-03-01', 'A', '[]', 0),
          (11, 1, 'other-fn', '2025-03-02', 'B', '[]', 0),
          (12, 1, 'hide-me', '2025-03-03', 'C', '[]', 0),
          (13, 2, 'beta-work', '2025-03-04', 'D', '[]', 0);
      INSERT INTO source_images (commission_file_name, commission_id, object_key, mime_type, byte_size, sha256)
        VALUES
          ('shared-fn', 11, 'source-images/11.jpg', 'image/jpeg', 10, 'h11'),
          ('hide-me', 12, 'source-images/12.jpg', 'image/jpeg', 10, 'h12'),
          ('beta-work', 13, 'source-images/13.jpg', 'image/jpeg', 10, 'h13');
      INSERT INTO home_opening_plate (singleton_id, commission_id, updated_at)
        VALUES (1, 11, '2026-08-01T00:00:00.000Z');
    `)
    await deleteCommission(legacyCase.db, 9999)
    expect(legacyCase.batchCallCount()).toBe(0)
    expect(legacyCase.database.prepare('SELECT commission_id FROM home_opening_plate').all()).toEqual([
      { commission_id: 11 },
    ])

    // Deleting unrelated commission 10 seeds and preserves legacy-only opening plate 11, and
    // must NOT remove a source_images row whose filename matches 10 but is owned by commission 11.
    await deleteCommission(legacyCase.db, 10)
    expect(legacyCase.database.prepare('SELECT commission_file_name, commission_id FROM source_images WHERE commission_id = 11').all()).toEqual([
      { commission_file_name: 'shared-fn', commission_id: 11 },
    ])
    expect(legacyCase.database.prepare('SELECT commission_id FROM home_opening_plate').all()).toEqual([
      { commission_id: 11 },
    ])
    expect(legacyCase.database.prepare('SELECT commission_id FROM home_opening_plate_pool').all()).toEqual([
      { commission_id: 11 },
    ])

    // Hiding unrelated commission 12 with an empty pool table still preserves legacy opening plate 11.
    legacyCase.database.exec('DELETE FROM home_opening_plate_pool')
    await updateCommission(legacyCase.db, {
      id: 12,
      characterId: 1,
      commissionDate: '2025-03-03',
      creatorName: 'C',
      workGroupId: null,
      partNumber: null,
      links: [],
      hidden: true,
    })
    expect(legacyCase.database.prepare('SELECT commission_id FROM home_opening_plate').all()).toEqual([
      { commission_id: 11 },
    ])
    expect(legacyCase.database.prepare('SELECT commission_id FROM home_opening_plate_pool').all()).toEqual([
      { commission_id: 11 },
    ])

    // Deleting unrelated character 2 with an empty pool table still preserves legacy opening plate 11.
    legacyCase.database.exec('DELETE FROM home_opening_plate_pool')
    await deleteCharacter(legacyCase.db, 2)
    expect(legacyCase.database.prepare('SELECT commission_id FROM home_opening_plate').all()).toEqual([
      { commission_id: 11 },
    ])
    expect(legacyCase.database.prepare('SELECT commission_id FROM home_opening_plate_pool').all()).toEqual([
      { commission_id: 11 },
    ])

    // saveHomeOpeningPlate with an empty pool table and legacy opening plate 11:
    // expectedCommissionIds: [] throws 409 carrying [11], while expectedCommissionIds: [11] succeeds.
    legacyCase.database.exec(`
      DELETE FROM home_opening_plate_pool;
      INSERT INTO commissions (id, character_id, file_name, commission_date, creator_name, links, hidden)
        VALUES (14, 1, 'next-plate', '2025-03-05', 'E', '[]', 0);
      INSERT INTO source_images (commission_file_name, commission_id, object_key, mime_type, byte_size, sha256)
        VALUES ('next-plate', 14, 'source-images/14.jpg', 'image/jpeg', 10, 'h14');
    `)
    let legacyConflict: unknown = null
    try {
      await saveHomeOpeningPlate(legacyCase.db, [14], { expectedCommissionIds: [] })
    }
    catch (error) {
      legacyConflict = error
    }
    expect(legacyConflict).toBeInstanceOf(HomeOpeningPlateConflictError)
    expect((legacyConflict as HomeOpeningPlateConflictError).homeOpeningPlate.commissionIds).toEqual([11])

    legacyCase.database.exec('DELETE FROM home_opening_plate_pool')
    const savedFromLegacy = await saveHomeOpeningPlate(legacyCase.db, [14], {
      expectedCommissionIds: [11],
    })
    expect(savedFromLegacy.commissionIds).toEqual([14])
    expect(legacyCase.database.prepare('SELECT commission_id FROM home_opening_plate').all()).toEqual([
      { commission_id: 14 },
    ])
  })
})
