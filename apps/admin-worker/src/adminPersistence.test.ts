import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it, onTestFinished } from 'vitest'
import { createSQLiteD1 } from '../test/sqliteD1'
import {
  createCharacter,
  createCommission,
  deleteCharacter,
  saveCharacterAliasesBatch,
  saveCreatorAliasesBatch,
  saveHomeFeaturedSearchKeywords,
  saveKeywordAliasesBatch,
  saveSourceImageMetadata,
  updateCharacter,
  updateCharacterOrder,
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

  it('returns deleted ID-linked and legacy name-linked R2 object keys on character delete', async () => {
    const { database, db } = createSQLiteD1()
    database.exec(`
      INSERT INTO characters (id, name, status, sort_order) VALUES (1, 'Doomed', 'active', 1), (2, 'Kept', 'active', 2);
      INSERT INTO commissions (id, character_id, file_name, commission_date, creator_name, links) VALUES
        (10, 1, 'linked-by-id', '2025-01-01', 'A', '[]'),
        (11, 1, 'linked-by-name', '2025-01-02', 'B', '[]'),
        (20, 2, 'kept', '2025-01-03', 'C', '[]');
      INSERT INTO source_images (commission_file_name, commission_id, object_key, mime_type, byte_size, sha256) VALUES
        ('renamed-away', 10, 'source-images/by-id.jpg', 'image/jpeg', 1, 'a'),
        ('linked-by-name', NULL, 'source-images/by-name.jpg', 'image/jpeg', 1, 'b'),
        ('kept', 20, 'source-images/kept.jpg', 'image/jpeg', 1, 'c');
    `)

    expect((await deleteCharacter(db, 1)).toSorted()).toEqual(['source-images/by-id.jpg', 'source-images/by-name.jpg'])
    expect(database.prepare('SELECT object_key FROM source_images').all()).toEqual([
      { object_key: 'source-images/kept.jpg' },
    ])
  })

  it('re-homes, case-merges, and rolls back character_aliases on character rename', async () => {
    const aliasRows = (database: ReturnType<typeof createSQLiteD1>['database']) =>
      database.prepare('SELECT character_name, aliases FROM character_aliases ORDER BY character_name').all() as Array<{ character_name: string, aliases: string }>

    // Move + merge orphan row case-insensitively + case/spacing match
    const s1 = createSQLiteD1()
    s1.database.exec(`
      INSERT INTO characters (id, name, status, sort_order) VALUES (1, 'Old Name', 'active', 1), (2, 'Other', 'active', 2);
      INSERT INTO character_aliases VALUES ('old  NAME', '["Alpha","Beta"]'), ('new name', '["beta","Gamma"]');
    `)
    await updateCharacter(s1.db, { id: 1, name: 'New Name', status: 'active' })
    expect(aliasRows(s1.database)).toHaveLength(1)
    expect(aliasRows(s1.database)[0]?.character_name).toBe('New Name')
    expect(JSON.parse(aliasRows(s1.database)[0]!.aliases)).toEqual(['beta', 'Gamma', 'Alpha'])

    // Rename without aliases
    await updateCharacter(s1.db, { id: 2, name: 'Other 2', status: 'archived' })
    expect(s1.database.prepare('SELECT name, status FROM characters WHERE id = 2').get()).toEqual({ name: 'Other 2', status: 'archived' })

    // Collision leaves both tables unchanged
    await expect(updateCharacter(s1.db, { id: 1, name: 'Other 2', status: 'active' })).rejects.toThrow()
    expect(s1.database.prepare('SELECT name FROM characters WHERE id = 1').get()).toEqual({ name: 'New Name' })
    expect(aliasRows(s1.database)[0]?.character_name).toBe('New Name')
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

  it('normalizes keyword/character keys on batch save/delete and keeps creator keys case-sensitive with (part N) folding', async () => {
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

    await saveCharacterAliasesBatch(db, [
      {
        characterName: 'Aria Rose',
        aliases: ['ar'],
      },
    ])
    await saveCharacterAliasesBatch(db, [
      {
        characterName: 'aria rose',
        aliases: ['rose'],
      },
    ])
    expect(rows('character_aliases', 'character_name')).toEqual([
      { name: 'aria rose', aliases: '["rose"]' },
    ])
    await saveCharacterAliasesBatch(db, [
      { characterName: 'ARIA  ROSE', aliases: '' },
    ])
    expect(rows('character_aliases', 'character_name')).toEqual([])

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

  it('rejects invalid dates, future dates, and broken work-group pairs in persistence without writing', async () => {
    const { database, db } = createSQLiteD1()
    database.exec('INSERT INTO characters (id, name, status, sort_order) VALUES (1, \'Fixture\', \'active\', 1)')
    const meta = imageMeta('invalid', 'source-images/invalid.jpg')

    await expect(createCommission(db, commissionInput({ commissionDate: '2025-3-2' }), meta)).rejects.toThrow('Commission date must use YYYY-MM-DD format.')
    await expect(createCommission(db, commissionInput({ commissionDate: '2025-02-30' }), meta)).rejects.toThrow('Commission date must be a real calendar date.')
    await expect(createCommission(db, commissionInput({ commissionDate: '2999-12-31' }), meta)).rejects.toThrow('Commission date cannot be in the future.')
    await expect(createCommission(db, commissionInput({ workGroupId: 'new' }), meta)).rejects.toThrow('Work group and part number must be set together.')
    await expect(createCommission(db, commissionInput({ workGroupId: 'not-a-uuid', partNumber: 1 }), meta)).rejects.toThrow('Work group must be a lowercase UUID v4.')
    await expect(createCommission(db, commissionInput({ workGroupId: 'new', partNumber: 0 }), meta)).rejects.toThrow('Part number must be a positive integer.')
    expect(database.prepare('SELECT COUNT(*) AS count FROM commissions').get()).toEqual({ count: 0 })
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

    // Populated database upgrade across migration 0005: conserves rows, backfills distinct UUIDs, and groups 6 known part pairs.
    const upgradeDb = new DatabaseSync(':memory:')
    onTestFinished(() => upgradeDb.close())
    upgradeDb.exec('PRAGMA foreign_keys = ON')
    const migrationsDir = path.resolve(import.meta.dirname, '../migrations')
    const migrationFiles = readdirSync(migrationsDir).filter(name => name.endsWith('.sql')).sort()
    for (const name of migrationFiles.filter(file => !file.startsWith('0005'))) {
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
  })
})
