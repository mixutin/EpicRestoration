/**
 * Loads the bots that tools/make_data.py made, and for local tests its default save.
 *   node src/load-data.ts [FOLDER] [--test-save] [--sql OUT.sql]
 * FOLDER is ../game-files/server unless given. Without --sql it writes to the Node server's
 * database (DB_PATH). With --sql it writes one file for "wrangler d1 execute". Safe to run again.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { randomToken } from './auth.ts'
import { openDatabase, transaction } from './node-db.ts'

const root = resolve(import.meta.dirname, '..')
const { values: options, positionals } = parseArgs({ allowPositionals: true, options: { 'test-save': { type: 'boolean' }, sql: { type: 'string' } } })
const folder = resolve(positionals[0] ?? join(root, '../game-files/server'))
let sql = readFileSync(join(folder, 'seed.sql'), 'utf8')

if (options['test-save']) {
  const save = JSON.parse(readFileSync(join(folder, 'testsave.json'), 'utf8'))
  const text = (value: string) => `'${value.replaceAll("'", "''")}'`
  const now = Math.floor(Date.now() / 1000)
  sql += `
INSERT INTO accounts (id, kind, support_id, name, created) VALUES ('default-save', 'seed', 'SEED', 'Default save', ${now}) ON CONFLICT (id) DO NOTHING;
INSERT INTO storage (account_id, key, name, value, encoding, hash, updated) VALUES ('default-save', 'privateprofile', 'privateprofile', ${text(save.value)}, ${text(save.encoding)}, '${randomToken(16)}', ${now})
ON CONFLICT (account_id, key) DO UPDATE SET value = excluded.value, encoding = excluded.encoding, hash = excluded.hash, updated = excluded.updated;
`
}

if (options.sql) writeFileSync(options.sql, sql)
else {
  const { raw } = openDatabase(resolve(process.env.DB_PATH || join(root, 'data/epic.db')), join(root, 'migrations'))
  transaction(raw, () => raw.exec(sql))
  console.log(`${raw.prepare(`SELECT COUNT(*) AS n FROM accounts WHERE kind = 'bot'`).get()!.n} bots in the database`)
  raw.close()
}
