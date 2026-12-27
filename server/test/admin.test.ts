import assert from 'node:assert/strict'
import { execFile, spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { request as httpRequest } from 'node:http'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, before, describe, test } from 'node:test'
import { promisify } from 'node:util'
import { gzipSync } from 'node:zlib'
import { adminPage } from '../src/admin-page.ts'
import { hashAdminPassword, stretchPassword } from '../src/admin.ts'
import { claimedGifts, GIFT_FILE, giftMessage, MAIN_FILE } from '../src/gifts.ts'
import { unpackLzma } from '../src/lzma.ts'
import { md5 } from '../src/md5.ts'
import { openDatabase } from '../src/node-db.ts'
import { bytes, concat, int, msg, str } from '../src/proto.ts'
import { EVENT_FILE } from '../src/season.ts'
import { eventFile, NAMES, profile, sdk1, SEASON, seedSql } from './fixtures.ts'
import { findWrangler, freePort, root } from './harness.ts'

// An invented save in the game's SDKv1 packing, LZMA over Base64 text, made with the lzma module of Python: gift-other and gift-invented are claimed, both for gift_gold_100.
const CLAIMED_SAVE = 'XQAAAQBIBAAAAAAAAAAhmcMnA0us2lzkS8HfyFj25TceYqkuEUXTPs/xpg6rkkEK7oCjx4hDQk3GVSQ9IR2Cr8nMiUnndkdKgwkrLoOFUZkRA8V/ccrynjBK5wcUIS5LWcZzp1xyJIZHOBTTE4yHkAopjau1n6SHP3uVVYKPNb+xGW3nH0KtR7iavRhlobNhdNCmYBZrfIiLEbDE1D9XR3xGpXgPMF7KpLcZvdE4rkY5SOM6LBdM+Dh9KdO0yZxoPt7+RpkytCmqAsbHKtOYu5Ew8tg5GSU7r1iTEcc0ehtPLAHsTfa+MS/FUcHnXr3bho+Abz6/aaH/7X7SIA=='
const PASSWORD = 'an invented password', PRIVATE = '[my]/[client]/privateprofile'
const EVIL = `<img src=x onerror="alert(1)"><script>alert('x')</script>`
const JSON_TYPE = { 'Content-Type': 'application/json' }
const run = promisify(execFile)
const wrangler = findWrangler()

/** Invented game data with four gift rows, one of them without items, and the lucky coin limit. */
function mainFile(): Buffer {
  const table = (name: string, ...rows: Uint8Array[]) => msg(1, str(1, `Invented.${name}`), bytes(2, concat(rows.map(r => bytes(1, r)))))
  const gift = (name: string, items: Record<string, number>, ...more: Uint8Array[]) =>
    concat([str(1, name), ...Object.entries(items).map(([item, n]) => msg(4, str(1, item), int(2, n))), ...more])
  const limit = new Uint8Array(4)
  new DataView(limit.buffer).setFloat32(0, 500, true)
  return gzipSync(concat([
    table('CustomMessageBalancingData', gift('gift_gold_100', { gold: 100 }), gift('gift_coins', { lucky_coin: 60, shard: 5 }, msg(8, int(1, 15), str(2, 'hotspot_029_x'))), gift('news', {}), gift('bad;row', { gold: 1 })),
    table('BirdBalancingData', ...NAMES.map(name => str(1, name))),
    table('GameConstantsBalancingData', concat([str(1, 'LimeGreenValue'), Uint8Array.of(3 << 3 | 5), limit])),
  ]))
}

interface Host { origin: string; sql(text: string): any[]; logs(): string; stop(): Promise<void> }

/** Like test/harness.ts, but with an admin password and the main game file. */
async function launch(kind: 'node' | 'cloudflare', passwordHash: string): Promise<Host> {
  const folder = mkdtempSync(join(tmpdir(), 'epic-admin-')), port = await freePort(), origin = `http://127.0.0.1:${port}`
  const files = { [EVENT_FILE]: eventFile(Math.floor(Date.now() / 1000)), [MAIN_FILE]: mainFile() }
  mkdirSync(join(folder, 'files'))
  for (const [name, data] of Object.entries(files)) writeFileSync(join(folder, 'files', name), data)
  writeFileSync(join(folder, 'seed.sql'), seedSql())
  let env: Record<string, string>, args: string[], database = join(folder, 'epic.db')
  if (kind === 'node') {
    env = { DB_PATH: database, FILES_DIR: join(folder, 'files'), PORT: String(port), HOST: '127.0.0.1', PUBLIC_ORIGIN: origin, ADMIN_PASSWORD_HASH: passwordHash }
    args = ['src/node.ts']
    await run(process.execPath, ['src/load-data.ts', folder], { cwd: root, env: { ...process.env, ...env } })
  } else {
    env = { CI: '1', WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true', WRANGLER_LOG_PATH: join(folder, 'logs'), NO_COLOR: '1' }
    const local = ['--local', '--persist-to', join(folder, 'state')]
    const cli = (...command: string[]) => run(process.execPath, [wrangler!, ...command, ...local], { cwd: root, env: { ...process.env, ...env } })
    await cli('d1', 'migrations', 'apply', 'epic')
    await cli('d1', 'execute', 'epic', '--file', join(folder, 'seed.sql'), '--yes')
    for (const name of Object.keys(files)) await cli('r2', 'object', 'put', `epic-files/${name}`, '--file', join(folder, 'files', name))
    args = [wrangler!, 'dev', ...local, '--ip', '127.0.0.1', '--port', String(port), '--inspector-port', String(await freePort()),
      '--show-interactive-dev-session=false', '--var', `PUBLIC_ORIGIN:${origin}`, `ADMIN_PASSWORD_HASH:${passwordHash}`]
  }
  let output = ''
  const windows = process.platform === 'win32'
  const child: ChildProcess = spawn(process.execPath, args, { cwd: root, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], detached: !windows })
  child.stdout!.on('data', data => output += data)
  child.stderr!.on('data', data => output += data)
  const ended = new Promise(done => child.once('exit', done))
  const kill = async () => {
    if (child.exitCode === null) {
      if (windows) await run('taskkill', ['/PID', String(child.pid), '/T', '/F']).catch(() => {})
      else process.kill(-child.pid!, 'SIGKILL')
      await ended
    }
    rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  }
  const deadline = Date.now() + 60_000
  while (!await fetch(origin + '/t').then(r => r.ok, () => false)) {
    if (child.exitCode !== null || Date.now() > deadline) { await kill(); throw new Error('the server did not start:\n' + output) }
    await new Promise(done => setTimeout(done, 150))
  }
  if (kind === 'cloudflare') {
    const databases = join(folder, 'state/v3/d1/miniflare-D1DatabaseObject')
    database = join(databases, readdirSync(databases).find(name => name.endsWith('.sqlite') && name !== 'metadata.sqlite')!)
  }
  const db = new DatabaseSync(database)
  db.exec('PRAGMA busy_timeout = 5000')
  return { origin, sql: text => db.prepare(text).all(), logs: () => output, stop: async () => { db.close(); await kill() } }
}

function suite(kind: 'node' | 'cloudflare') {
  let host: Host, hash: string, key: string, csrf = '', cookies = ''
  let alice: { id: string; access: string }, bob: typeof alice

  const raw = (path: string, init: RequestInit = {}) => fetch(host.origin + path, init)
  const call = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => raw('/admin/api/' + path, {
    method, body: body === undefined ? undefined : JSON.stringify(body), headers: { ...JSON_TYPE, Origin: host.origin, Cookie: cookies, 'X-CSRF-Token': csrf, ...headers },
  })
  async function ok(method: string, path: string, body?: unknown) {
    const response = await call(method, path, body), data = await response.json()
    assert.equal(response.status, 200, `${method} ${path}: ${data.message}`)
    return data
  }
  async function refused(status: number, pattern: RegExp, method: string, path: string, body?: unknown) {
    const response = await call(method, path, body), data = await response.json()
    assert.equal(response.status, status)
    assert.match(data.message, pattern)
    return data
  }
  const signIn = (body: unknown, headers: Record<string, string> = {}) => raw('/admin/api/login', { method: 'POST', body: JSON.stringify(body), headers: { ...JSON_TYPE, Origin: host.origin, ...headers } })
  const jar = (response: Response) => response.headers.getSetCookie().map(c => c.split(';')[0]).join('; ')
  const lastLog = () => host.sql('SELECT action, account_id, detail FROM admin_log ORDER BY id DESC LIMIT 1')[0]

  async function player(guid: string) {
    const response = await raw('/session/1/apps/x/sessions', { method: 'POST', headers: JSON_TYPE, body: JSON.stringify({ access: { persistentGuid: guid } }) })
    assert.equal(response.status, 200)
    const body = await response.json()
    return { id: body.profile.accountId as string, access: body.userAuth.accessToken as string }
  }
  const as = (p: typeof alice, path: string, init: RequestInit = {}) => raw(path, { ...init, headers: { ...init.headers as object, 'X-Access-Token': p.access } })
  const mail = async (p: typeof alice, query = '?cursor=unread&amount=10') => (await (await as(p, `/messaging/1.0/actor/u-${p.id}/message${query}`)).json()).messages
  const assets = async (p: typeof alice, names = [GIFT_FILE]) => (await as(p, '/apdrive/2/apps/x/assets', { method: 'POST', headers: JSON_TYPE, body: JSON.stringify({ names }) })).json()
  const save = (p: typeof alice, value: string, encoding: string) => as(p, '/storage/1.0/state', { method: 'POST', body: new URLSearchParams({ key: PRIVATE, value, encoding, hash: '', force: 'false' }) })

  before(async () => {
    hash = await hashAdminPassword(PASSWORD)
    key = await stretchPassword(PASSWORD, hash.split(':')[1])
    host = await launch(kind, hash)
    alice = await player('invented-guid-alice')
    bob = await player('invented-guid-bob')
  }, { timeout: 90_000 })
  after(async () => { await host?.stop() })

  test('the page is complete and holds no data', async () => {
    const response = await raw('/admin'), html = await response.text(), policy = response.headers.get('content-security-policy')!
    const nonce = /script-src 'nonce-([0-9a-f]{32})'/.exec(policy)![1]
    assert.equal(html, adminPage(nonce))
    assert.match(policy, /default-src 'none'.*frame-ancestors 'none'.*require-trusted-types-for 'script'/)
    assert.ok(!policy.includes('unsafe'))
    assert.notEqual((await raw('/admin')).headers.get('content-security-policy'), policy, 'a new nonce each time')
    assert.equal((await raw('/admin', { method: 'HEAD' })).status, 200)
    assert.equal((await raw('/admin/other')).status, 404)
  })

  test('sign in', async () => {
    const session = await (await raw('/admin/api/session')).json()
    assert.deepEqual(session, { enabled: true, badHash: false, salt: hash.split(':')[1], rounds: 600000, csrf: null })
    for (const path of ['overview', 'players', 'gifts', 'gift-rows', 'settings', 'arena', 'log', 'rules.json']) assert.equal((await call('GET', path)).status, 401, path)
    for (const body of [{ key: 'wrong' }, { key: hash.split(':')[2] }, {}]) {
      const wrong = await signIn(body)
      assert.deepEqual([wrong.status, wrong.headers.getSetCookie()], [403, []])
    }
    assert.equal((await signIn({ key }, { Origin: 'https://evil.example' })).status, 403)
    assert.equal((await signIn({ key }, { 'Content-Type': 'text/plain' })).status, 415)
    const response = await signIn({ key })
    assert.equal(response.status, 200)
    for (const cookie of response.headers.getSetCookie()) assert.match(cookie, /; Path=\/admin; Max-Age=\d+; HttpOnly; SameSite=Strict$/)
    cookies = jar(response)
    csrf = (await response.json()).csrf
    assert.equal((await ok('GET', 'session')).csrf, csrf)
    const token = /epic_admin=(\w+)/.exec(cookies)![1]
    assert.ok(!JSON.stringify(host.sql('SELECT * FROM admin_sessions')).includes(token), 'stored hashed')
    assert.equal((await signIn({ password: PASSWORD })).status, 200, 'for browsers without cryptography on plain HTTP')
    // A website that points its own name at this server (DNS rebinding) has a matching Host and Origin.
    const from = (name: string) => new Promise<number>(done => {
      const request = httpRequest(host.origin + '/admin/api/login', { method: 'POST', headers: { ...JSON_TYPE, Host: name, Origin: 'http://' + name } }, r => { r.resume(); done(r.statusCode!) })
      request.end(JSON.stringify({ key }))
    })
    assert.notEqual(await from('evil.example:8787'), 200)
    assert.equal(await from(`localhost:${new URL(host.origin).port}`), 200)
    const player = await as(alice, '/admin/api/overview')
    assert.equal(player.status, 401, 'a player login gives no admin rights')
  })

  test('requests from other pages are refused', async () => {
    const body = { changes: { max_players: 7 } }
    for (const headers of [{ 'X-CSRF-Token': '' }, { 'X-CSRF-Token': csrf.replace(/^./, c => c === '0' ? '1' : '0') }, { Origin: 'https://evil.example' }, { Origin: 'null' }, { Origin: '' }]) {
      assert.equal((await call('POST', 'settings', body, headers)).status, 403, JSON.stringify(headers))
    }
    assert.equal((await call('POST', 'settings', body, { 'Content-Type': 'text/plain' })).status, 415)
    assert.equal((await call('POST', 'settings', body, { Cookie: '' })).status, 401)
    assert.equal((await call('GET', 'logout')).status, 404)
    assert.deepEqual(host.sql('SELECT * FROM settings'), [])
  })

  test('overview', async () => {
    const o = await ok('GET', 'overview')
    assert.deepEqual([o.counts.players, o.counts.bots, o.turn.id, o.turn.of], [2, 12, `${SEASON}_turn_02`, 10])
    assert.equal(o.runtime.startsWith(kind === 'node' ? 'Node' : 'Cloudflare'), true)
    assert.ok(o.problems.some((p: any) => p.text.includes('live_English.bytes')))
    assert.ok(o.files.find((f: any) => f.name === MAIN_FILE).size > 0)
  })

  test('players: search, rename, ban, approve, delete', async () => {
    assert.equal((await ok('GET', 'players')).total, 2)
    await ok('POST', `players/${alice.id}`, { action: 'rename', name: EVIL.slice(0, 60) })
    const response = await call('GET', 'players?search=ONERROR')
    assert.match(response.headers.get('content-type')!, /^application\/json/)
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
    const [found] = (await response.json()).players
    assert.deepEqual([found.id, found.name], [alice.id, EVIL.slice(0, 60)], 'kept as it is; the page shows it as text')
    assert.deepEqual([lastLog().action, lastLog().account_id], ['Renamed a player', alice.id])
    assert.equal((await ok('GET', 'players?search=' + found.support_id.toLowerCase())).total, 1)
    assert.equal((await ok('GET', 'players?search=%25')).total, 0)
    await refused(400, /60/, 'POST', `players/${alice.id}`, { action: 'rename', name: 'x'.repeat(61) })
    await refused(400, /Unknown/, 'POST', `players/${alice.id}`, { action: 'x' })
    await refused(404, /exist/, 'POST', 'players/bot-1', { action: 'ban' })

    await ok('POST', `players/${bob.id}`, { action: 'ban' })
    assert.equal((await as(bob, '/storage/1.0/state?key=x')).status, 403)
    await refused(400, /cannot log in/, 'POST', 'gifts', { account: bob.id, row: 'gift_gold_100', route: 'now' })
    await ok('POST', `players/${bob.id}`, { action: 'unban' })
    assert.equal((await as(bob, '/storage/1.0/state?key=x')).status, 404)

    await ok('POST', 'settings', { changes: { registration: 'approval' } })
    const join = () => raw('/session/1/apps/x/sessions', { method: 'POST', headers: JSON_TYPE, body: JSON.stringify({ access: { persistentGuid: 'invented-guid-carol' } }) })
    assert.equal((await join()).status, 403)
    const [carol] = (await ok('GET', 'players')).players
    assert.equal(carol.approved, 0, 'waiting players come first')
    assert.equal((await ok('GET', 'players')).waiting, 1)
    host.sql(`INSERT OR REPLACE INTO settings VALUES ('max_players', '2', 0)`)
    await refused(409, /full/, 'POST', `players/${carol.id}`, { action: 'approve' })
    host.sql(`DELETE FROM settings WHERE key = 'max_players'`)
    await ok('POST', `players/${carol.id}`, { action: 'approve' })
    assert.equal((await join()).status, 200)
    await ok('POST', 'settings', { changes: { registration: 'open' } })

    host.sql(`INSERT INTO accounts (id, support_id, approved, created) VALUES ('w1', 'W1', 0, 1), ('w2', 'W2', 0, 1)`)
    assert.deepEqual(await ok('POST', 'players/waiting/delete', {}), { deleted: 2 })
    assert.deepEqual([lastLog().action, lastLog().detail], ['Deleted all waiting players', '2 accounts'])
    assert.deepEqual(await ok('POST', 'players/waiting/delete', {}), { deleted: 0 })
    assert.equal((await ok('GET', 'players')).total, 3, 'players stay')

    await refused(400, /support ID/, 'DELETE', `players/${carol.id}`, { confirm: 'yes' })
    await refused(404, /exist/, 'DELETE', 'players/bot-1', { confirm: 'BOT-1' })
    await ok('DELETE', `players/${carol.id}`, { confirm: carol.support_id })
    assert.deepEqual(host.sql(`SELECT * FROM sessions WHERE account_id = '${carol.id}'`), [])
    assert.equal(lastLog().action, 'Deleted a player')
  })

  test('settings: checks, presets, export', async () => {
    const wrong = await refused(400, /Nothing was saved/, 'POST', 'settings', { changes: { max_players: 0, bots_per_board: 5, nonsense: 1, invite_code: 'short' } })
    assert.deepEqual(Object.keys(wrong.errors).sort(), ['invite_code', 'max_players', 'nonsense'])
    const before = host.sql('SELECT key FROM settings')
    await refused(400, /Nothing/, 'POST', 'settings', { changes: { arena_season_start: '2035-01-01', arena_season_count: 40 } })
    await refused(400, /No settings/, 'POST', 'settings', { changes: [1] })
    assert.deepEqual(host.sql('SELECT key FROM settings'), before, 'all or nothing')
    assert.deepEqual((await ok('POST', 'settings', { changes: { max_players: '60', xp_multiplier: 2.5, invite_code: 'Invented-Code', bots_enabled: true } })).changed.sort(), ['invite_code', 'max_players', 'xp_multiplier'])
    assert.match(lastLog().detail, /Maximum players: 50 to 60/)
    assert.ok(!lastLog().detail.includes('Invented-Code'))

    const { settings, presets } = await ok('GET', 'settings')
    assert.deepEqual([settings.find((s: any) => s.key === 'xp_multiplier').value, settings.find((s: any) => s.key === 'xp_multiplier').appliesTo], [2.5, 'data'])
    assert.deepEqual(presets.find((p: any) => p.name === 'classic').changes, [['xp_multiplier', 1]])
    const file = await call('GET', 'rules.json')
    assert.match(file.headers.get('content-disposition')!, /rules\.json/)
    const rules = await file.json()
    assert.deepEqual([rules.xp_multiplier, rules.max_players, Object.keys(rules).length], [2.5, undefined, 22])

    await ok('POST', 'preset', { name: 'solo' })
    assert.equal((await ok('GET', 'settings')).presets.find((p: any) => p.name === 'solo').changes.length, 0)
    await refused(400, /Unknown preset/, 'POST', 'preset', { name: 'constructor' })
    await ok('POST', 'preset', { name: 'classic' })
    assert.deepEqual(host.sql('SELECT key FROM settings ORDER BY key').map(r => r.key), ['invite_code', 'max_players'], 'access settings stay')
  })

  test('gifts: only what the game data holds', async () => {
    const catalog = await ok('GET', 'gift-rows')
    assert.deepEqual(catalog, { luckyCoinLimit: 500, rows: [
      { name: 'gift_gold_100', items: { gold: 100 }, needs: [] },
      { name: 'gift_coins', items: { lucky_coin: 60, shard: 5 }, needs: [{ type: 15, name: 'hotspot_029_x' }] }] })
    const gift = { account: alice.id, row: 'gift_gold_100', route: 'start' }
    for (const change of [{ row: 'news' }, { row: 'bad;row' }, { route: 'x' }, { count: 11 }, { count: 0 }, { count: 1.5 }, { note: 'x'.repeat(201) }]) {
      await refused(400, /./, 'POST', 'gifts', { ...gift, ...change })
    }
    await refused(400, /500 or more lucky coins/, 'POST', 'gifts', { ...gift, row: 'gift_coins', count: 9 })
    await refused(404, /exist/, 'POST', 'gifts', { ...gift, account: 'bot-1' })
    assert.deepEqual(host.sql('SELECT * FROM gifts'), [])
  })

  test('opponents need items that the game data holds', async () => {
    const usable = async (value: string, encoding: string) => {
      await as(bob, '/storage/1.0/state', { method: 'POST', body: new URLSearchParams({ key: 'publicprofile', value, encoding }) })
      return host.sql(`SELECT opponent_ok FROM storage WHERE account_id = '${bob.id}' AND name = 'publicprofile'`)[0].opponent_ok
    }
    const team = Buffer.from(profile('Bob', 5), 'base64')
    assert.equal(await usable(sdk1(team.toString('base64')), 'SDKv1'), 1)
    const invented = Buffer.from(team.toString('latin1').replaceAll('weapon_a', 'weapon_x'), 'latin1')
    assert.equal(await usable(invented.toString('base64'), 'SDKv2'), 0)
  })

  test('mailbox gifts are handed out once', async () => {
    await ok('POST', 'gifts', { account: alice.id, row: 'gift_gold_100', route: 'now', count: 2, note: 'thanks' })
    assert.equal(lastLog().action, 'Gave a gift')
    assert.deepEqual(await mail(bob), [])
    for (const query of ['', '?cursor=5', '?cursor=unread2', '?backwards=true']) assert.deepEqual(await mail(alice, query), [])
    assert.equal((await ok('GET', 'gifts')).gifts[0].sent, null)
    const messages = (await Promise.all([mail(alice), mail(alice), mail(alice)])).flat()
    assert.equal(messages.length, 2)
    const [stored] = host.sql('SELECT * FROM gifts ORDER BY id')
    assert.deepEqual(messages[0].message, { class: 'MessageDataIncoming', id: stored.key, from: 'gift', sender: 'gift', content: giftMessage(stored.key, 'gift_gold_100', stored.sent), timestamp: stored.sent })
    assert.deepEqual(await mail(alice), [])
    const [shown] = (await ok('GET', 'gifts')).gifts
    assert.ok(shown.sent)
    assert.equal(shown.collected, null, 'the server cannot know')
    await refused(409, /cannot be withdrawn/, 'POST', `gifts/${shown.id}/withdraw`, {})
  })

  test('gift file: own content, same lines for ever, collected only when a save says so', async () => {
    assert.deepEqual(await assets(alice), { assets: [], failedAssets: [GIFT_FILE] }, 'mailbox gifts are not in the file')
    const give = async (row: string) => {
      await ok('POST', 'gifts', { account: alice.id, row, route: 'start' })
      return host.sql('SELECT id, key FROM gifts ORDER BY id DESC LIMIT 1')[0]
    }
    const extra = await give('gift_gold_100')
    await ok('POST', `gifts/${extra.id}/withdraw`, {})
    assert.equal(lastLog().action, 'Withdrew a gift')
    const first = await give('gift_gold_100')
    host.sql(`UPDATE gifts SET key = 'gift-invented' WHERE id = ${first.id}`)

    const list = await assets(alice, [GIFT_FILE, EVENT_FILE, 'nope.bytes'])
    assert.deepEqual([list.assets.map((a: any) => a.name).sort(), list.failedAssets], [[GIFT_FILE, EVENT_FILE].sort(), ['nope.bytes']])
    const { url, hash: sum, size } = list.assets.find((a: any) => a.name === GIFT_FILE)
    assert.ok(!url.includes(alice.id))
    assert.deepEqual((await assets(bob)).failedAssets, [GIFT_FILE])
    await refused(409, /cannot be withdrawn/, 'POST', `gifts/${first.id}/withdraw`, {})
    const status = async () => (await ok('GET', 'gifts')).gifts.find((g: any) => g.id === first.id)
    assert.equal((await fetch(url, { method: 'HEAD' })).headers.get('content-length'), String(size))
    assert.deepEqual([!!(await status()).listed, (await status()).sent], [true, null], 'offered is not sent')

    const second = await give('gift_coins')
    const data = Buffer.from(await (await fetch(url)).arrayBuffer())
    assert.equal(data.toString(), 'gift-invented;gift_gold_100\n', 'a link keeps its content')
    assert.deepEqual([data.length, createHash('md5').update(data).digest('hex')], [size, sum])
    assert.ok((await status()).sent)
    assert.equal(host.sql(`SELECT sent FROM gifts WHERE id = ${second.id}`)[0].sent, null)
    assert.equal((await raw(`/files/gifts/${'0'.repeat(64)}/${GIFT_FILE}`)).status, 403)

    await save(alice, Buffer.from(concat([msg(48, str(1, 'gift-invented'), str(2, 'another_row'))])).toString('base64'), 'SDKv2')
    assert.deepEqual([(await status()).collected, (await status()).readable], [null, 1])
    await save(alice, 'AAAA', 'SDKv1')
    assert.deepEqual([(await status()).collected, (await status()).readable], [null, 0])
    // A save that stops the server while it is read is marked first, so the next call does not try again.
    await save(alice, Buffer.from(concat(Array.from({ length: 6000 }, () => bytes(48, new Uint8Array())))).toString('base64'), 'SDKv2')
    assert.deepEqual([(await status()).collected, (await status()).readable], [null, 0])
    await save(alice, CLAIMED_SAVE, 'SDKv1')
    assert.ok((await status()).collected)
    const again = await (await fetch((await assets(alice)).assets[0].url)).text()
    assert.equal(again, `gift-invented;gift_gold_100\n${second.key};gift_coins\n`, 'collected gifts stay listed')

    const [{ n }] = host.sql('SELECT COUNT(*) AS n FROM gifts')
    assert.equal((await ok('POST', 'gifts', { account: 'all', row: 'gift_gold_100', route: 'start' })).queued, 2)
    assert.equal((await ok('GET', 'gifts')).total, n + 2, 'players only, no bots')
    host.sql(`UPDATE accounts SET banned = 1 WHERE id = '${alice.id}'`)
    assert.equal((await fetch(url)).status, 403)
    host.sql(`UPDATE accounts SET banned = 0 WHERE id = '${alice.id}'`)
  })

  test('arena: scores, bots, reset', async () => {
    const turn = `${SEASON}_turn_02`
    const score = `INSERT INTO scores VALUES ('${turn}',`
    host.sql(`INSERT INTO boards VALUES ('board-1', '${turn}', '${alice.id}', 2, 1)`)
    host.sql(`INSERT INTO board_members (board_id, account_id) VALUES ('board-1', '${alice.id}'), ('board-1', 'bot-1')`)
    host.sql(`${score} '${alice.id}', 50, 1), ('${turn}', 'bot-1', 70, 1), ('${turn}', '${bob.id}', 5, 1)`)
    const a = await ok('GET', 'arena')
    assert.deepEqual([a.turn, a.scores.map((s: any) => s.points), a.boards.length, a.boards[0].members, a.boards[0].points], [turn, [70, 50, 5], 1, 2, 50])
    assert.equal(a.highest, 1_000_000)
    assert.deepEqual((await ok('GET', `arena?turn=${SEASON}_turn_01`)).scores, [])
    await ok('POST', 'boards/board-1/reset', {})
    assert.deepEqual((await ok('GET', 'arena')).scores.map((s: any) => s.points), [70, 5], 'only the owner loses points')
    assert.deepEqual(host.sql('SELECT * FROM board_members'), [])
    await refused(404, /exist/, 'POST', 'boards/board-1/reset', {})
    await ok('POST', 'settings', { changes: { bots_enabled: false } })
    assert.equal((await ok('GET', 'arena')).bots_enabled, false)
  })

  test('action log and sign out', async () => {
    const { entries, total } = await ok('GET', 'log')
    assert.ok(total >= 15)
    for (const action of ['Signed in', 'Banned a player', 'Applied the preset Solo', 'Reset a leaderboard', 'Withdrew a gift']) assert.ok(entries.some((e: any) => e.action === action), action)
    const old = cookies
    await ok('POST', 'logout', {})
    assert.equal((await call('GET', 'overview', undefined, { Cookie: old })).status, 401)
    for (const text of [csrf, key, PASSWORD, alice.id, 'Invented-Code']) assert.ok(!host.logs().split('\n').filter(l => !l.includes('[wrangler:info]')).join('\n').includes(text))
  })

  test('guessing is limited, but not for a browser that signed in before', async () => {
    let status = 0
    for (let i = 0; i < 12; i++) status = (await signIn({ key: 'guess' })).status
    assert.equal(status, 429)
    assert.equal((await signIn({ key })).status, 429)
    assert.equal((await signIn({ key }, { Cookie: cookies.replace(/(epic_known=)./, '$1x') })).status, 429, 'a changed cookie does not help')
    assert.equal((await signIn({ key }, { Cookie: cookies })).status, 200)
  })
}

describe('admin on node', () => suite('node'))
describe('admin on cloudflare', { skip: wrangler ? false : 'wrangler is not installed' }, () => suite('cloudflare'))

test('admin is off without a valid password hash', async () => {
  const { handleAdmin } = await import('../src/admin.ts')
  for (const adminPasswordHash of [undefined, 'secret', 'pbkdf2-sha256:a:b']) {
    const env = { adminPasswordHash, publicOrigin: 'https://epic.example' } as any
    const session = await (await handleAdmin(new Request('https://epic.example/admin/api/session', { headers: { Cookie: 'epic_admin=x' } }), env)).json()
    assert.deepEqual([session.enabled, session.badHash, session.csrf], [false, !!adminPasswordHash, null])
    const login = await handleAdmin(new Request('https://epic.example/admin/api/login', { method: 'POST', body: '{"key":""}', headers: { ...JSON_TYPE, Origin: 'https://epic.example' } }), env)
    assert.equal(login.status, 403)
  }
})

test('with https: Secure cookies, and never the plain password', async () => {
  const { handleAdmin } = await import('../src/admin.ts')
  const folder = mkdtempSync(join(tmpdir(), 'epic-admin-'))
  const { db, raw } = openDatabase(join(folder, 'a.db'), join(root, 'migrations'))
  try {
    const adminPasswordHash = await hashAdminPassword(PASSWORD), origin = 'https://epic.example'
    const env = { db, adminPasswordHash, publicOrigin: origin, clientIp: 'x', now: () => 1_800_000_000 } as any
    const login = (body: unknown) => handleAdmin(new Request(origin + '/admin/api/login', { method: 'POST', body: JSON.stringify(body), headers: { ...JSON_TYPE, Origin: origin } }), env)
    assert.equal((await login({ password: PASSWORD })).status, 400)
    for (const [name, status] of [['evil.example', 403], ['127.0.0.1:8787', 400]] as const) {
      const request = new Request(origin + '/admin/api/login', { method: 'POST', body: '{"password":"x"}', headers: { ...JSON_TYPE, Host: name, Origin: 'http://' + name } })
      assert.equal((await handleAdmin(request, env)).status, status, name)
    }
    const response = await login({ key: await stretchPassword(PASSWORD, adminPasswordHash.split(':')[1]) })
    assert.equal(response.status, 200)
    const cookies = response.headers.getSetCookie()
    assert.equal(cookies.length, 2)
    for (const cookie of cookies) assert.match(cookie, /; HttpOnly; SameSite=Strict; Secure$/)
    const enter = (adminPasswordHash: string) => handleAdmin(new Request(origin + '/admin/api/log', { headers: { Cookie: cookies[0].split(';')[0] } }), { ...env, adminPasswordHash })
    assert.equal((await enter(adminPasswordHash)).status, 200)
    assert.equal((await enter(await hashAdminPassword(PASSWORD))).status, 401, 'a new password ends all sessions')
  } finally {
    raw.close()
    rmSync(folder, { recursive: true, force: true })
  }
})

test('the page script can only add text', () => {
  const page = adminPage('n')
  for (const word of ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'createContextualFragment', 'eval(', ' style="', 'http://', 'https://', '@import', 'url(']) assert.ok(!page.includes(word), word)
  assert.equal(page.split('</script>').length, 2)
  assert.doesNotThrow(() => new Function(`return async () => {${/<script[^>]*>([^]*)<\/script>/.exec(page)![1]}\n}`), 'valid script')
})

test('password command', () => {
  const command = (input: string) => spawnSync(process.execPath, ['src/hash-password.ts'], { cwd: root, input, encoding: 'utf8' })
  const made = command(PASSWORD + '\n')
  assert.match(made.stdout, /^epic-admin-1:[0-9a-f]{32}:[0-9a-f]{64}\n$/)
  assert.ok(!(made.stdout + made.stderr).includes(PASSWORD))
  assert.deepEqual([command('short\n').status, command('').status], [1, 1])
})

test('gift formats', () => {
  // The example in docs/research/gifts.md, section 5.
  assert.equal(giftMessage('gift-0001', 'gift_gold_1000', 1798372800), 'CglnaWZ0LTAwMDEQChoWCgxNaWdodHkgRWFnbGUSBGdpZnQ4ATjA+8PZBkIOZ2lmdF9nb2xkXzEwMDA=')
  for (let n = 0; n < 200; n++) {
    const data = Buffer.from(Array.from({ length: n }, (_, i) => i * 31 % 256))
    assert.equal(md5(data), createHash('md5').update(data).digest('hex'))
  }
  assert.deepEqual(claimedGifts(CLAIMED_SAVE, 'SDKv1', ['gift-invented;gift_gold_100', 'gift-new;gift_gold_100', 'gift-invented;other']), ['gift-invented;gift_gold_100'])
  const packed = Buffer.from(CLAIMED_SAVE, 'base64')
  assert.throws(() => unpackLzma(packed, 100), /too large/)
  assert.throws(() => unpackLzma(packed.subarray(0, 100), 10_000))
  assert.throws(() => unpackLzma(new Uint8Array(5), 10_000))
})
