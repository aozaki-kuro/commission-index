import type { D1DatabaseLike, D1PreparedStatementLike } from '../src/adminPersistence'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { onTestFinished } from 'vitest'

const D1_MAX_BOUND_PARAMETERS = 100
const migrationsDirectory = path.resolve(import.meta.dirname, '../migrations')
const cachedMigrationsSql = readdirSync(migrationsDirectory)
  .filter(name => name.endsWith('.sql'))
  .sort()
  .map(name => readFileSync(path.join(migrationsDirectory, name), 'utf8'))
  .join('\n')

export function createSQLiteD1({
  failAtBatchCall,
  failAtBatchStatement,
}: {
  failAtBatchCall?: number
  failAtBatchStatement?: number
} = {}) {
  const database = new DatabaseSync(':memory:')
  database.exec('PRAGMA foreign_keys = ON')
  onTestFinished(() => database.close())
  database.exec(cachedMigrationsSql)

  let batchCalls = 0
  interface SqlitePreparedStatement extends D1PreparedStatementLike {
    _executeInBatch: () => { success: boolean, results?: Record<string, unknown>[] }
  }

  function prepare(query: string, values: unknown[] = []): SqlitePreparedStatement {
    return {
      // SQLite accepts far more variables, so enforce D1's per-statement limit here or tests cannot catch it.
      bind: (...nextValues) => {
        if (nextValues.length > D1_MAX_BOUND_PARAMETERS)
          throw new Error(`D1 allows at most ${D1_MAX_BOUND_PARAMETERS} bound parameters per statement.`)
        return prepare(query, nextValues)
      },
      async all<TRow>() {
        return {
          results: database.prepare(query).all(...values as never[]) as TRow[],
        }
      },
      async run() {
        database.prepare(query).run(...values as never[])
        return { success: true }
      },
      _executeInBatch() {
        const statement = database.prepare(query)
        if (statement.columns().length > 0) {
          return {
            success: true,
            results: statement.all(...values as never[]) as Record<string, unknown>[],
          }
        }
        statement.run(...values as never[])
        return { success: true }
      },
    }
  }

  const db: D1DatabaseLike = {
    prepare,
    async batch(statements) {
      batchCalls += 1
      database.exec('BEGIN')
      try {
        const results = []
        const shouldFailThisBatch = failAtBatchCall === undefined || batchCalls === failAtBatchCall
        for (const [index, statement] of statements.entries()) {
          if (shouldFailThisBatch && index + 1 === failAtBatchStatement)
            throw new Error('Injected batch statement failure.')
          const sqliteStatement = statement as Partial<SqlitePreparedStatement>
          results.push(sqliteStatement._executeInBatch
            ? sqliteStatement._executeInBatch()
            : await statement.run())
        }
        database.exec('COMMIT')
        return results
      }
      catch (error) {
        database.exec('ROLLBACK')
        throw error
      }
    },
  }

  return {
    database,
    db,
    batchCallCount: () => batchCalls,
  }
}
