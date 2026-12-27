import { mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { Db, Row } from './platform.ts'

export function openDatabase(path: string, migrations: string): { db: Db; raw: DatabaseSync } {
  mkdirSync(dirname(path), { recursive: true })
  const raw = new DatabaseSync(path)
  raw.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON')
  migrate(raw, migrations)
  const db: Db = {
    get: async (sql, params = []) => (raw.prepare(sql).get(...params) as any) ?? null,
    all: async (sql, params = []) => raw.prepare(sql).all(...params) as any[],
    run: async (sql, params = []) => ({ changes: Number(raw.prepare(sql).run(...params).changes) }),
    // No await between BEGIN and COMMIT, so no other request can run in between.
    batch: async statements => transaction(raw, () => statements.map(s => raw.prepare(s.sql).all(...s.params ?? []) as Row[])),
  }
  return { db, raw }
}

export function transaction<T>(raw: DatabaseSync, work: () => T): T {
  raw.exec('BEGIN IMMEDIATE')
  try {
    const result = work()
    raw.exec('COMMIT')
    return result
  } catch (error) {
    raw.exec('ROLLBACK')
    throw error
  }
}

/** Same bookkeeping table as Wrangler, so a database can move between the two. */
function migrate(raw: DatabaseSync, folder: string): void {
  raw.exec(`CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE,
            applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)`)
  for (const name of readdirSync(folder).filter(f => f.endsWith('.sql')).sort()) {
    if (raw.prepare('SELECT 1 FROM d1_migrations WHERE name = ?').get(name)) continue
    transaction(raw, () => {
      raw.exec(readFileSync(join(folder, name), 'utf8'))
      raw.prepare('INSERT INTO d1_migrations (name) VALUES (?)').run(name)
    })
  }
}
