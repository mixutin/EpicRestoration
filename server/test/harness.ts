import { spawn, execFile, execFileSync, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { promisify } from 'node:util'
import { eventFile, seedSql, TEST_SAVE } from './fixtures.ts'
import { EVENT_FILE } from '../src/season.ts'

const run = promisify(execFile)
export const root = resolve(import.meta.dirname, '..')
const windows = process.platform === 'win32'

export interface Server {
  origin: string
  files: Record<string, Buffer>
  /** Changes the database of the running server, as an admin would. */
  sql(text: string): any[]
  logs(): string
  stop(): Promise<void>
}

export function findWrangler(): string | null {
  try {
    const folder = process.env.WRANGLER_DIR ?? execFileSync(windows ? 'npm.cmd root -g' : 'npm root -g', { shell: true, encoding: 'utf8' }).trim() + '/wrangler'
    const script = join(folder, 'bin/wrangler.js')
    return existsSync(script) ? script : null
  } catch { return null }
}

export async function freePort(): Promise<number> {
  const probe = createServer()
  await new Promise<void>(done => probe.listen(0, '127.0.0.1', done))
  const { port } = probe.address() as AddressInfo
  await new Promise(done => probe.close(done))
  return port
}

function prepare() {
  const folder = mkdtempSync(join(tmpdir(), 'epic-test-'))
  const files = { [EVENT_FILE]: eventFile(Math.floor(Date.now() / 1000)), 'live_English.bytes': Buffer.from(Array.from({ length: 5000 }, (_, i) => i * 7 % 256)) }
  mkdirSync(join(folder, 'files'))
  for (const [name, data] of Object.entries(files)) writeFileSync(join(folder, 'files', name), data)
  writeFileSync(join(folder, 'files', 'private.sql'), 'must never be served')
  writeFileSync(join(folder, 'outside.txt'), 'must never be served')
  writeFileSync(join(folder, 'seed.sql'), seedSql())
  writeFileSync(join(folder, 'testsave.json'), JSON.stringify(TEST_SAVE))
  return { folder, files }
}

async function waitFor(child: ChildProcess, output: () => string, ready: () => Promise<boolean> | boolean): Promise<void> {
  const deadline = Date.now() + 60_000
  while (!await ready()) {
    if (child.exitCode !== null || Date.now() > deadline) throw new Error('the server did not start:\n' + output())
    await new Promise(done => setTimeout(done, 150))
  }
}

/** Ends only the process started here, with its children. */
async function kill(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null) return
  const ended = new Promise(done => child.once('exit', done))
  if (windows) await run('taskkill', ['/PID', String(child.pid), '/T', '/F']).catch(() => {})
  else process.kill(-child.pid!, 'SIGKILL')
  await ended
}

function start(args: string[], env: Record<string, string>) {
  let output = ''
  const child = spawn(process.execPath, args, { cwd: root, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], detached: !windows })
  child.stdout.on('data', data => output += data)
  child.stderr.on('data', data => output += data)
  return { child, output: () => output }
}

function finish(child: ChildProcess, output: () => string, folder: string, origin: string, files: Record<string, Buffer>, databasePath: string): Server {
  const database = new DatabaseSync(databasePath)
  database.exec('PRAGMA busy_timeout = 5000')
  return {
    origin, files, // Without the request lines that "wrangler dev" itself prints. They hold full paths, and exist only during development.
    logs: () => output().split('\n').filter(line => !line.includes('[wrangler:info]')).join('\n'),
    sql: text => database.prepare(text).all(),
    async stop() {
      database.close()
      await kill(child)
      rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    },
  }
}

export async function startNode(): Promise<Server> {
  const { folder, files } = prepare()
  const env = { DB_PATH: join(folder, 'epic.db'), FILES_DIR: join(folder, 'files'), PORT: '0', HOST: '', PUBLIC_ORIGIN: '', DEV_SEED: '1', LOG_SHAPES: '1' }
  await run(process.execPath, ['src/load-data.ts', folder, '--test-save'], { cwd: root, env: { ...process.env, ...env } })
  const { child, output } = start(['src/node.ts'], env)
  let origin = ''
  try {
    await waitFor(child, output, () => !!(origin = /public address (\S+)/.exec(output())?.[1] ?? ''))
  } catch (error) { await kill(child); throw error }
  return finish(child, output, folder, origin, files, env.DB_PATH)
}

export async function startCloudflare(wrangler: string): Promise<Server> {
  const { folder, files } = prepare()
  const state = join(folder, 'state'), seed = join(folder, 'all.sql')
  const env = { CI: '1', WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true', WRANGLER_LOG_PATH: join(folder, 'logs'), NO_COLOR: '1' }
  const local = ['--local', '--persist-to', state]
  const cli = (...args: string[]) => run(process.execPath, [wrangler, ...args, ...local], { cwd: root, env: { ...process.env, ...env } })
  await run(process.execPath, ['src/load-data.ts', folder, '--test-save', '--sql', seed], { cwd: root })
  // One after the other: parallel runs lock each other's state.
  await cli('d1', 'migrations', 'apply', 'epic')
  await cli('d1', 'execute', 'epic', '--file', seed, '--yes')
  for (const name of Object.keys(files)) await cli('r2', 'object', 'put', `epic-files/${name}`, '--file', join(folder, 'files', name))

  const port = await freePort(), origin = `http://127.0.0.1:${port}`
  const { child, output } = start([wrangler, 'dev', ...local, '--ip', '127.0.0.1', '--port', String(port), '--inspector-port', String(await freePort()),
    '--show-interactive-dev-session=false', '--var', `PUBLIC_ORIGIN:${origin}`, 'DEV_SEED:1', 'LOG_SHAPES:1'], env)
  try {
    await waitFor(child, output, () => fetch(origin + '/t').then(r => r.ok, () => false))
  } catch (error) { await kill(child); throw error }
  const databases = join(state, 'v3/d1/miniflare-D1DatabaseObject')
  const file = readdirSync(databases).find(name => name.endsWith('.sqlite') && name !== 'metadata.sqlite')!
  return finish(child, output, folder, origin, files, join(databases, file))
}
