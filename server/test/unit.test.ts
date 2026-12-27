import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { safePath } from '../src/app.ts'
import { allowAttempt, createSession } from '../src/auth.ts'
import { encodeResponse, member } from '../src/epic.ts'
import { claimedGifts } from '../src/gifts.ts'
import { readForm } from '../src/http.ts'
import { openDatabase } from '../src/node-db.ts'
import { openFolder } from '../src/node-files.ts'
import { buildEnv, cleanOrigin } from '../src/platform.ts'
import { checkProfile } from '../src/profile.ts'
import { bytes, concat, decode, getInt, getString, int, msg, str } from '../src/proto.ts'
import { parseRange } from '../src/rovio.ts'
import { applyPreset, defaultSettings, loadSettings, parseSetting, PRESETS, saveSettings, SETTINGS } from '../src/settings.ts'
import { NAMES, packLzma, profile, sdk1 } from './fixtures.ts'
import { root } from './harness.ts'

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex')

test('exact answers from design section 5.9', () => {
  assert.equal(hex(encodeResponse(108, { result: 7, fields: [str(90, 'dev-player-token'), str(91, 'EPIC-0001')] }, 1798401600)),
    'e2061fd205106465762d706c617965722d746f6b656eda0509455049432d30303031e805c0dcc5d906c00c07')
  assert.equal(hex(encodeResponse(103, { result: 7, fields: [member('player-0001', 0), member('bot-0001', 0), str(2, 'lb1')] }, 1798401600)),
    'ba06240a0f0a0b706c617965722d3030303110000a0c0a08626f742d30303031100012036c6231e805c0dcc5d906c00c07')
})

test('protobuf numbers', () => {
  assert.equal(getInt(decode(int(1, -5)), 1), -5)
  assert.equal(getInt([], 1), 0)
  assert.equal(getString(decode(str(300, 'ä')), 300), 'ä')
  for (const bad of ['08', '0a05aa', '00', 'ffffffffffffffffffffff01', '0b']) assert.throws(() => decode(Buffer.from(bad, 'hex')))
})

test('ranges', () => {
  assert.deepEqual(parseRange('bytes=0-0', 10), { offset: 0, length: 1 })
  assert.deepEqual(parseRange('bytes=-20', 10), { offset: 0, length: 10 })
  for (const ignored of [null, 'bytes=', 'bytes=-', 'bytes=5-2', 'bytes=0-1,3-4', 'items=1-2']) assert.equal(parseRange(ignored, 10), null)
  for (const bad of ['bytes=10-', 'bytes=-0']) assert.equal(parseRange(bad, 10), 'bad')
})

test('profiles that could crash a match are refused', () => {
  assert.deepEqual(checkProfile(profile('Ann', 5), 'SDKv2'), { ok: true, name: 'Ann' })
  assert.deepEqual(checkProfile(sdk1(profile('Ann', 5)), 'SDKv1'), { ok: true, name: 'Ann' })
  for (const [value, encoding] of [[profile('Ann', 5), 'SDKv1'], [sdk1(profile('Ann', 5)), 'SDKv2'], [profile('Ann', 5), ''], [sdk1('A'.repeat(200_000)), 'SDKv1']]) {
    assert.equal(checkProfile(value, encoding).ok, false)
  }
  for (const indices of [[], [3], [-1], [0, 0], [0, 1, 2, 0]]) assert.equal(checkProfile(profile('Ann', 5, { indices }), 'SDKv2').ok, false)
  for (const value of ['', '***', 'AAAA']) assert.equal(checkProfile(value, 'SDKv2').ok, false)

  const broken = Uint8Array.of(255), ok = (options: Parameters<typeof profile>[2], level = 5) => checkProfile(profile('Ann', level, options), 'SDKv2').ok
  assert.equal(ok({ gear: 7 }), true)
  assert.equal(ok({ more: [bytes(300, broken), msg(15, str(1, 'trophy'))] }), true, 'unknown fields are skipped, as in the game')
  assert.deepEqual([ok({ gear: 8 }), ok({ gear: -1 }), ok({}, 0), ok({}, 100)], [false, false, false, false])
  for (const tag of [2, 3, 5, 11, 15]) assert.equal(ok({ more: [bytes(tag, broken)] }), false, `invalid message in field ${tag}`)
  const bad = [bytes(8, broken), str(7, 'x'), int(13, -1), int(13, 2_000_000_000), int(7, 2 ** 40), int(2, 1),
    msg(3, str(1, 'x'), msg(3, bytes(5, broken))), msg(2, msg(2, bytes(1, broken))), msg(11, str(1, 'banner_a'))]
  for (const [i, field] of bad.entries()) assert.equal(ok({ more: [field] }), false, `bad field ${i}`)
  const reported = concat([bytes(2, broken), msg(3, str(1, 'made_up'), bytes(3, broken)), bytes(5, new Uint8Array()), bytes(11, broken), int(12, 0)])
  assert.equal(checkProfile(Buffer.from(reported).toString('base64'), 'SDKv2').ok, false)

  assert.equal(checkProfile(profile('Ann', 5), 'SDKv2', new Set(NAMES)).ok, true)
  for (const name of NAMES) assert.equal(checkProfile(profile('Ann', 5), 'SDKv2', new Set(NAMES.filter(n => n !== name))).ok, false, name)
})

/** Runs in this process, so the limits are generous for a slow computer and still far below the old times. */
function within(ms: number, action: () => unknown) {
  const start = performance.now()
  action()
  const used = performance.now() - start
  assert.ok(used < ms, `took ${Math.round(used)} ms`)
}

test('crafted saves cannot block the server', () => {
  const claimed = (n: number) => Buffer.from(concat(Array.from({ length: n }, (_, i) => msg(48, str(1, 'g' + i), str(2, 'row'))))).toString('base64')
  assert.deepEqual(claimedGifts(claimed(5000), 'SDKv2', ['g4999;row', 'other;row']), ['g4999;row'])
  assert.throws(() => claimedGifts(claimed(5001), 'SDKv2', ['g1;row']), /too many/)
  const empty = Buffer.alloc(690_000, Uint8Array.of(8, 1)), entries = Buffer.alloc(690_000, bytes(48, new Uint8Array()))
  within(1000, () => assert.deepEqual(claimedGifts(empty.toString('base64'), 'SDKv2', ['g;row']), []))
  within(1000, () => assert.throws(() => claimedGifts(entries.toString('base64'), 'SDKv2', ['g;row']), /too many/))
  within(3000, () => assert.throws(() => claimedGifts(sdk1(entries.toString('base64')), 'SDKv1', ['g;row']), /too many/))
  // The size is checked before anything is unpacked.
  const large = packLzma(Buffer.from('AAAA'))
  large.writeUInt32LE(8_000_000, 5)
  within(100, () => assert.throws(() => claimedGifts(large.toString('base64'), 'SDKv1', ['g;row']), /too large/))
})

test('forms with many fields are refused quickly', async () => {
  const read = (body: BodyInit, type = 'application/x-www-form-urlencoded') => readForm(new Request('http://x', { method: 'POST', body, headers: { 'Content-Type': type } }), 5_000_000)
  assert.deepEqual([...await read('a=1&b=%2B+x&&c')], [['a', '1'], ['b', '+ x'], ['c', '']])
  const start = performance.now()
  await assert.rejects(read(Array.from({ length: 400_000 }, (_, i) => i.toString(36)).join('&')), /too many fields/)
  const part = (name: string) => `--b\r\nContent-Disposition: form-data; name="${name}"\r\n\r\nx\r\n`
  await assert.rejects(read(Array.from({ length: 50_000 }, (_, i) => part('f' + i)).join('') + '--b--\r\n', 'multipart/form-data; boundary=b'), /too many fields/)
  await assert.rejects(read(part('a') + '--b--\r\n', 'multipart/form-data; boundary=other'), /invalid form/)
  await assert.rejects(read('x', 'multipart/form-data; boundary=b'), /invalid form/)
  assert.ok(performance.now() - start < 2000)
  assert.equal((await read(part('a') + '--b--\r\n', 'multipart/form-data; boundary=b')).get('a'), 'x')
})

test('log paths', () => {
  assert.equal(safePath('/session/1/apps/abc/sessions'), '/session/1/apps/:id/sessions')
  assert.equal(safePath('/messaging/1.0/actor/u-3f0c8a52-6a1e-4d0b-9a57-0c5f6f1f2a10/message'), '/messaging/1.0/actor/:id/message')
  assert.equal(safePath('/leaderboard/1.0/level-pvp_season_30_turn_02/query'), '/leaderboard/1.0/level-pvp_season_30_turn_02/query')
  for (const path of ['/i/Invented-Code', '/i/' + 'x'.repeat(40) + '/t', '//i/Invented-Code', '/I/Invented-Code/t', '/i/a%20b/t']) assert.equal(safePath(path), '/i/*')
  assert.equal(safePath('/x/3f0c8a526a1e/me@example.com/123456'), '/x/:id/:id/:id')
  assert.equal(safePath('/files/1798401600-ab/live_English.bytes'), '/files/:id/live_English.bytes')
})

test('settings', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'epic-unit-'))
  const { db, raw } = openDatabase(join(folder, 'a.db'), join(root, 'migrations'))
  try {
    for (const def of SETTINGS) assert.equal(parseSetting(def.key, def.default), def.default, def.key)
    for (const { values } of Object.values(PRESETS)) for (const [key, value] of Object.entries(values)) assert.equal(parseSetting(key, value), value)
    assert.deepEqual(await loadSettings(db), defaultSettings())
    await assert.rejects(saveSettings(db, { max_players: 3, bots_per_board: 0 }, 1))
    assert.equal((await loadSettings(db)).max_players, 50, 'all or nothing')
    await saveSettings(db, { max_players: '3', bots_enabled: 'false', registration: 'closed' }, 1)
    await applyPreset(db, 'solo', 2)
    let settings = await loadSettings(db)
    assert.deepEqual([settings.max_players, settings.registration, settings.bots_enabled, settings.bots_per_board], [3, 'closed', true, 14])
    await applyPreset(db, 'classic', 3)
    settings = await loadSettings(db)
    assert.deepEqual([settings.registration, settings.bots_per_board], ['closed', 9], 'a preset never opens a closed server')
    await db.run(`INSERT INTO settings VALUES ('old_one', '1', 0), ('max_score', '"bad"', 0)`)
    assert.equal((await loadSettings(db)).max_score, 100000)
    for (const [key, value] of [['max_players', 1.5], ['max_players', ''], ['registration', 'x'], ['invite_code', 'short'], ['server_name', 'x'.repeat(61)], ['arena_season_start', '2026-02-30'], ['arena_season_start', '2040-01-01'], ['__proto__', 1]] as const) {
      assert.throws(() => parseSetting(key, value))
    }
    await assert.rejects(applyPreset(db, 'constructor', 1))
    await assert.rejects(db.batch([{ sql: `UPDATE settings SET value = '5'` }, { sql: 'nonsense' }]))
    assert.equal((await db.get(`SELECT value FROM settings WHERE key = 'old_one'`))!.value, '1', 'a failed batch changes nothing')

    const env = (clientIp: string, origin = 'https://epic.example', localClient = true) => buildEnv({ db, files: openFolder(folder), settings, origin, clientIp, localClient, devSeed: '1', logShapes: '1' })
    for (const e of [env('x'), env('x', 'http://127.0.0.1:1', false)]) assert.deepEqual([e.devSeed, e.logShapes, e.local], [false, false, false], 'test aids are off on a public server')
    assert.deepEqual([env('x', 'http://127.0.0.1:1').devSeed, env('x', 'http://127.0.0.1:1').local], [true, true])
    assert.equal(await allowAttempt(env('2001:db8::1'), 'x', 1, 3600), true)
    assert.equal(await allowAttempt(env('2001:db8:0:0:5::9'), 'x', 1, 3600), false, 'same IPv6 network')
    assert.equal(await allowAttempt(env('2001:db8:0:1::1'), 'x', 1, 3600), true)

    await db.run(`INSERT INTO accounts (id, support_id, created) VALUES ('a', 'A', 1), ('b', 'B', 1)`)
    await createSession(env('x'), 'b', 'access')
    const tokens = []
    for (let i = 0; i < 15; i++) tokens.push(await createSession(env('x'), 'a', 'access'))
    await createSession(env('x'), 'a', 'refresh')
    const kept = await db.all(`SELECT account_id, kind, COUNT(*) AS n FROM sessions GROUP BY account_id, kind ORDER BY account_id, kind`)
    assert.deepEqual(kept.map(r => [r.account_id, r.kind, r.n]), [['a', 'access', 10], ['a', 'refresh', 1], ['b', 'access', 1]])
    const newest = createHash('sha256').update(tokens.at(-1)!).digest('hex')
    assert.ok(await db.get('SELECT 1 AS x FROM sessions WHERE token_hash = ?', [newest]), 'the newest session stays')
  } finally {
    raw.close()
    rmSync(folder, { recursive: true, force: true })
  }
})

test('data settings match tools/make_data.py', t => {
  let listed: { settings: Record<string, unknown>[]; presets: Record<string, Record<string, unknown>> }
  try {
    listed = JSON.parse(execFileSync(process.platform === 'win32' ? 'python' : 'python3', ['-I', join(root, '../tools/make_data.py'), '--list-settings'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))
  } catch { return t.skip('needs Python and the tools folder') }
  assert.deepEqual(SETTINGS.filter(s => s.appliesTo === 'data'), listed.settings.map(({ changes, ...rest }) => rest))
  const keys = SETTINGS.filter(s => s.appliesTo === 'data').map(s => s.key as string)
  for (const [name, preset] of Object.entries(PRESETS)) {
    assert.deepEqual(Object.fromEntries(Object.entries(preset.values).filter(([key]) => keys.includes(key))), listed.presets[name])
  }
})

test('origins', () => {
  assert.equal(cleanOrigin('https://epic.example/'), 'https://epic.example')
  for (const bad of ['epic.example', 'ftp://epic.example', 'https://epic.example/x', 'https://a:b@epic.example']) assert.throws(() => cleanOrigin(bad))
})

test('an open port needs a public address', () => {
  const database = join(tmpdir(), 'epic-must-not-exist', 'a.db')
  for (const HOST of ['0.0.0.0', '::', '192.0.2.1']) {
    const run = spawnSync(process.execPath, ['src/node.ts'], { cwd: root, encoding: 'utf8', timeout: 20_000, env: { ...process.env, HOST, PORT: '0', PUBLIC_ORIGIN: '', DB_PATH: database } })
    assert.equal(run.status, 1)
    assert.match(run.stderr, /Set PUBLIC_ORIGIN/)
  }
})

test('the file folder cannot be left', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'epic-files-'))
  try {
    mkdirSync(join(folder, 'in'))
    mkdirSync(join(folder, 'in', 'folder.bytes'))
    writeFileSync(join(folder, 'out.txt'), 'x')
    writeFileSync(join(folder, 'in', 'a.txt'), 'hello')
    let linked = true
    try { symlinkSync(join(folder, 'out.txt'), join(folder, 'in', 'link.txt')) } catch { linked = false } // Windows may forbid links
    const files = openFolder(join(folder, 'in'))
    assert.equal((await files.head('a.txt'))!.size, 5)
    for (const name of ['../out.txt', '..\\out.txt', join(folder, 'out.txt'), 'folder.bytes', 'missing.txt', 'NUL.txt', ...linked ? ['link.txt'] : []]) {
      assert.equal(await files.head(name), null, name)
      assert.equal(await files.get(name), null, name)
    }
    assert.equal(await openFolder(join(folder, 'none')).head('a.txt'), null)
  } finally { rmSync(folder, { recursive: true, force: true }) }
})
