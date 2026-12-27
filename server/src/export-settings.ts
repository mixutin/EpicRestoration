/**
 * Writes the game rules of the Node server's database as a file for "make_data.py --settings".
 *   node src/export-settings.ts OUT.json
 */
import { writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { openDatabase } from './node-db.ts'
import { dataSettings, loadSettings } from './settings.ts'

if (!process.argv[2]) throw new Error('usage: node src/export-settings.ts OUT.json')
const root = resolve(import.meta.dirname, '..')
const { db, raw } = openDatabase(resolve(process.env.DB_PATH || join(root, 'data/epic.db')), join(root, 'migrations'))
writeFileSync(process.argv[2], JSON.stringify(dataSettings(await loadSettings(db)), null, 1) + '\n')
raw.close()
