import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { get as httpGet, request as httpRequest, type IncomingMessage } from 'node:http'
import { connect } from 'node:net'
import { after, before, describe, test } from 'node:test'
import { encodeResponse, member } from '../src/epic.ts'
import { concat, decode, getBytes, getInt, getString, int, msg, str } from '../src/proto.ts'
import { EVENT_FILE } from '../src/season.ts'
import { profile, sdk1, SEASON } from './fixtures.ts'
import { findWrangler, startCloudflare, startNode, type Server } from './harness.ts'

const wrangler = findWrangler()
const PUBLIC = '[my]/[client]/publicprofile', PRIVATE = '[my]/[client]/privateprofile'
const JSON_TYPE = { 'Content-Type': 'application/json' }

interface Player { id: string; access: string; refresh: string }

function suite(launch: () => Promise<Server>, isNode: boolean) {
  let server: Server, alice: Player, bob: Player
  const issued: string[] = []
  const call = (path: string, init?: RequestInit) => fetch(server.origin + path, init)
  const as = (player: Player, path: string, init: RequestInit = {}) => call(path, { ...init, headers: { ...init.headers as object, 'X-Access-Token': player.access } })
  const post = (player: Player, path: string, body: unknown) => as(player, path, { method: 'POST', headers: JSON_TYPE, body: JSON.stringify(body) })
  const signIn = (body: unknown, prefix = '') => call(`${prefix}/session/1/apps/test-app/sessions`, { method: 'POST', headers: JSON_TYPE, body: JSON.stringify(body) })
  const setting = (key: string, value: unknown) => server.sql(`INSERT OR REPLACE INTO settings VALUES ('${key}', '${JSON.stringify(value)}', 0)`)
  const resetSettings = () => server.sql('DELETE FROM settings')

  async function player(guid: string, prefix = ''): Promise<Player> {
    server.sql('DELETE FROM rate_limits') // all test players come from one address
    const response = await signIn({ access: { persistentGuid: guid } }, prefix)
    assert.equal(response.status, 200)
    const body = await response.json()
    const result = { id: body.profile.accountId, access: body.userAuth.accessToken, refresh: body.userAuth.refreshToken }
    issued.push(result.id, result.access, result.refresh)
    return result
  }
  const save = (p: Player, key: string, value: string, encoding: string) =>
    as(p, '/storage/1.0/state', { method: 'POST', body: new URLSearchParams({ key, value, encoding, hash: '', force: 'false' }) })
  const load = (p: Player, key: string) => as(p, '/storage/1.0/state?key=' + encodeURIComponent(key))

  async function epic(p: Player | null, token: string, method: string, path: string, body?: Uint8Array) {
    const response = await call('/api/1.3.5/' + path, {
      method, body: body as BodyInit, headers: { 'Content-Type': 'application/x-protobuf', PlayerId: p?.id ?? '', RovioAccessToken: p?.access ?? '', AuthToken: token },
    })
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('content-type'), 'application/x-protobuf')
    const bytes = new Uint8Array(await response.arrayBuffer())
    const fields = decode(bytes)
    assert.deepEqual(fields.map(f => f.tag).slice(1), [93, 200])
    return { bytes, wrapper: fields[0].tag, inner: decode(fields[0].value as Uint8Array), time: getInt(fields, 93), result: getInt(fields, 200) }
  }
  async function epicToken(p: Player): Promise<string> {
    const token = getString((await epic(p, '', 'GET', 'auth')).inner, 90)
    issued.push(token)
    return token
  }
  const scoreBody = (turn: string, score: number, league = 1) =>
    concat([msg(103, str(1, turn), int(2, score), int(3, 5), int(4, league), int(5, 7)), str(90, '1.3.5'), str(93, '3.0.1')])
  const members = (inner: ReturnType<typeof decode>) => inner.filter(f => f.tag === 1).map(f => getString(decode(f.value as Uint8Array), 1))
  const listFiles = async (names: string[]) => (await post(alice, '/apdrive/2/apps/test-app/assets', { request: { names } })).json()

  before(async () => {
    server = await launch()
    alice = await player('invented-guid-alice')
    bob = await player('invented-guid-bob')
  }, { timeout: 90_000 })
  after(async () => { await server?.stop() })

  test('time', async () => {
    for (const path of ['/t', '/identity/2.0/time']) {
      const { time } = await (await call(path)).json()
      assert.ok(Number.isInteger(time) && Math.abs(time - Date.now() / 1000) < 5)
    }
  })

  test('login', async () => {
    const again = await player('invented-guid-alice')
    assert.equal(again.id, alice.id)
    assert.notEqual(alice.id, bob.id)
    assert.match(alice.access, /^[0-9a-f]{64}$/)
    const resumed = await signIn({ access: { persistentGuid: 'another-guid' }, refresh: { token: alice.refresh } })
    assert.equal(resumed.status, 200)
    const body = await resumed.json()
    assert.equal(body.profile.publicAccountId, alice.id)
    assert.deepEqual([body.segments, body.config, body.userAuth.expiresIn], [[], {}, 604800])
    assert.equal((await signIn({ access: { persistentGuid: 'invented-guid-alice' }, refresh: { token: 'nope' } })).status, 401)
    assert.equal((await signIn({ access: {} })).status, 400)
    assert.equal((await call('/session/1/apps/x/sessions', { method: 'POST', body: '{' })).status, 400)
    const stored = JSON.stringify(server.sql('SELECT * FROM sessions') ) + JSON.stringify(server.sql('SELECT * FROM accounts'))
    for (const text of [alice.access, alice.refresh, 'invented-guid']) assert.ok(!stored.includes(text), 'tokens and device IDs are stored hashed')
  })

  test('saves keep every character', async () => {
    const value = 'ab+/cd++//ef+g=='
    assert.equal((await load(alice, 'missing')).status, 404)
    const first = await (await save(alice, PRIVATE, value, 'SDKv1')).json()
    assert.equal(first.length, 1)
    assert.deepEqual(await (await load(alice, PRIVATE)).json(), [{ hash: first[0].hash, value, encoding: 'SDKv1' }])

    const raw = await as(alice, '/storage/1.0/state', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `key=raw&value=${value}&encoding=SDKv1&hash=&force=false` })
    assert.equal(raw.status, 200)
    assert.equal((await (await load(alice, 'raw')).json())[0].value, value)

    const form = new FormData()
    for (const [k, v] of Object.entries({ key: 'multi', value: value + ' x', encoding: 'SDKv2', hash: '', force: 'true' })) form.set(k, v)
    assert.equal((await as(alice, '/storage/1.0/state', { method: 'POST', body: form })).status, 200)
    assert.equal((await (await load(alice, 'multi')).json())[0].value, value + ' x')

    const second = await (await save(alice, PRIVATE, 'bmV3', 'SDKv1')).json()
    assert.notEqual(second[0].hash, first[0].hash)
    assert.equal((await (await load(alice, PRIVATE)).json())[0].value, 'bmV3')
    assert.equal((await save(alice, PRIVATE, 'A'.repeat(900_000), 'SDKv1')).status, 200)
    assert.equal((await save(alice, PRIVATE, 'A'.repeat(900_001), 'SDKv1')).status, 413)
    assert.equal((await as(alice, '/storage/1.0/state', { method: 'POST', body: 'x'.repeat(3_000_000) })).status, 413)
  })

  test('one player cannot fill the database', async () => {
    const heidi = await player('invented-guid-heidi')
    const stored = () => server.sql(`SELECT COUNT(*) AS n, SUM(LENGTH(value) + LENGTH(COALESCE(previous_value, ''))) AS size FROM storage WHERE account_id = '${heidi.id}'`)[0]
    const many = Array.from({ length: 100_000 }, (_, i) => i.toString(36)).join('&'), start = Date.now()
    assert.equal((await as(heidi, '/storage/1.0/state', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: many })).status, 400)
    assert.ok(Date.now() - start < 1500)
    assert.equal((await save(heidi, 'other', 'A'.repeat(10_001), 'SDKv1')).status, 413)
    assert.equal((await save(heidi, PUBLIC, 'A'.repeat(100_001), 'SDKv1')).status, 413)
    for (const value of ['b25l', 'dHdv']) await save(heidi, 'other', value, 'SDKv1')
    for (const value of ['b25l', 'dHdv']) await save(heidi, PRIVATE, value, 'SDKv1')
    assert.deepEqual(server.sql(`SELECT previous_value FROM storage WHERE account_id = '${heidi.id}' ORDER BY name`).map(r => r.previous_value), [null, 'b25l'])
    const big = 'A'.repeat(900_000), statuses = []
    for (const key of ['x/privateprofile', 'y/privateprofile', 'z/privateprofile']) for (let i = 0; i < 2; i++) statuses.push((await save(heidi, key, big, 'SDKv1')).status)
    assert.deepEqual(statuses, [200, 200, 200, 403, 403, 403])
    assert.ok(stored().size <= 3_000_000)
    assert.equal((await save(heidi, PRIVATE, 'dGhyZWU=', 'SDKv1')).status, 200, 'small saves still work')
    server.sql(`DELETE FROM storage WHERE account_id = '${heidi.id}'`)
    server.sql('DELETE FROM rate_limits')
    const small = await Promise.all(Array.from({ length: 25 }, (_, i) => save(heidi, 'k' + i, 'eA==', 'SDKv1').then(r => r.status)))
    assert.deepEqual([small.filter(s => s === 200).length, stored().n], [20, 20])
    for (let i = 0; i < 6; i++) statuses.push((await save(heidi, 'k0', 'eA==', 'SDKv1')).status)
    assert.equal(statuses.at(-1), 429)
  })

  test('private saves are only for their owner', async () => {
    await save(alice, 'secret-note', 'c2VjcmV0', 'SDKv1')
    assert.equal((await load(bob, 'secret-note')).status, 404)
    for (const key of [PRIVATE, 'secret-note', 'publicprofile/privateprofile', 'publicprofile%2Fprivateprofile']) {
      const response = await post(bob, '/storage/1.0/states/query', { keys: [key], accountIds: [alice.id] })
      assert.equal(response.status, 403)
      assert.deepEqual(Object.keys(await response.json()), ['message'])
    }
    assert.equal((await post(bob, '/storage/1.0/states/query', { keys: [PUBLIC, PRIVATE], accountIds: [alice.id] })).status, 403)
    for (const token of ['', 'wrong', alice.refresh]) assert.equal((await call('/storage/1.0/state?key=x', { headers: { 'X-Access-Token': token } })).status, 401)
  })

  test('public profiles leave out accounts without data', async () => {
    await save(alice, PUBLIC, 'cHVibGlj', 'SDKv1')
    const bot = server.sql(`SELECT id FROM accounts WHERE kind = 'bot' LIMIT 1`)[0].id
    const body = await (await post(bob, '/storage/1.0/states/query', { keys: [encodeURIComponent(PUBLIC)], accountIds: [bob.id, alice.id, 'nobody', bot] })).json()
    assert.deepEqual(body.result.map((r: any) => r.accountId), [alice.id, bot])
    assert.deepEqual(body.result[0].states, [{ encoding: 'SDKv1', value: 'cHVibGlj' }])
    assert.ok(body.result.every((r: any) => r.states.length === 1))
  })

  test('the default save is used until the player has one', async () => {
    const carol = await player('invented-guid-carol')
    const [state] = await (await load(carol, PRIVATE)).json()
    assert.equal(Buffer.from(state.value, 'base64').toString(), 'invented default save')
    await save(carol, PRIVATE, 'b3du', 'SDKv1')
    assert.equal((await (await load(carol, PRIVATE)).json())[0].value, 'b3du')
  })

  test('files: list, download, resume', async () => {
    const names = Object.keys(server.files)
    const list = await listFiles([...names, 'live_unknown.bytes', 'private.sql', '../outside.txt'])
    assert.deepEqual(list.failedAssets, ['live_unknown.bytes', 'private.sql', '../outside.txt'])
    assert.deepEqual(list.assets.map((a: any) => a.name), names)
    for (const asset of list.assets) {
      const response = await call(asset.url.slice(server.origin.length))
      const bytes = Buffer.from(await response.arrayBuffer())
      assert.equal(response.status, 200)
      assert.equal(response.headers.get('content-encoding'), null)
      assert.equal(bytes.length, asset.size)
      assert.equal(createHash('md5').update(bytes).digest('hex'), asset.hash)
      assert.ok(bytes.equals(server.files[asset.name]))
    }
    const { url } = list.assets.find((a: any) => a.name === 'live_English.bytes'), data = server.files['live_English.bytes']
    for (const [range, from, to] of [['bytes=4000-', 4000, 5000], ['bytes=10-19', 10, 20], ['bytes=-5', 4995, 5000], ['bytes=4990-9999', 4990, 5000]] as const) {
      const part = await fetch(url, { headers: { Range: range } })
      assert.equal(part.status, 206)
      assert.equal(part.headers.get('content-range'), `bytes ${from}-${to - 1}/5000`)
      assert.equal(part.headers.get('content-length'), String(to - from))
      assert.ok(Buffer.from(await part.arrayBuffer()).equals(data.subarray(from, to)))
    }
    const beyond = await fetch(url, { headers: { Range: 'bytes=5000-' } })
    assert.deepEqual([beyond.status, beyond.headers.get('content-range')], [416, 'bytes */5000'])
    const head = await fetch(url, { method: 'HEAD' })
    assert.deepEqual([head.status, head.headers.get('accept-ranges'), head.headers.get('content-length'), (await head.arrayBuffer()).byteLength], [200, 'bytes', '5000', 0])
    // The game's HTTP library announces compression. The bytes must stay as they are.
    const plain = await new Promise<IncomingMessage>((done, fail) => httpGet(url, { headers: { 'Accept-Encoding': 'gzip, deflate' } }, done).on('error', fail))
    plain.resume()
    assert.deepEqual([plain.headers['content-encoding'], plain.headers['content-length']], [undefined, '5000'])

    const query = await as(alice, '/apdrive/1/apps/x/assets?name=live_English.bytes&name=nope')
    assert.deepEqual((await query.json()).failedAssets, ['nope'])
    assert.equal((await call('/apdrive/2/apps/x/assets?name=live_English.bytes')).status, 401)
  })

  test('files: bad links and paths', async () => {
    const link = new URL((await listFiles([EVENT_FILE])).assets[0].url).pathname.split('/')
    assert.equal((await call(`/files/${link[2]}/live_English.bytes`)).status, 403, 'a link works for one file')
    assert.equal((await call(`/files/1-${link[2].split('-')[1]}/${EVENT_FILE}`)).status, 403)
    for (const path of ['private.sql', '..%2Foutside.txt', '..%5Coutside.txt', '%2e%2e%2foutside.txt', 'C:%5Coutside.txt', 'NUL.txt', 'live_English.bytes::$DATA', 'x/y/z.bytes', '']) {
      assert.equal((await call('/files/' + path)).status, 404, path)
    }
  })

  test('epic: auth', async () => {
    const answer = await epic(alice, '', 'GET', 'auth?v=1.3.5&Signature=&')
    const token = getString(answer.inner, 90), support = getString(answer.inner, 91)
    issued.push(token)
    assert.deepEqual([answer.wrapper, answer.result], [108, 7])
    assert.ok(token && support)
    assert.deepEqual(answer.bytes, new Uint8Array(encodeResponse(108, { result: 7, fields: [str(90, token), str(91, support)] }, answer.time)))
    assert.equal(getString((await epic(alice, '', 'GET', 'auth')).inner, 91), support, 'the support ID never changes')
    for (const p of [null, { ...alice, id: bob.id }, { ...alice, access: 'x' }]) {
      const refused = await epic(p, '', 'GET', 'auth')
      assert.deepEqual([refused.wrapper, refused.result, refused.inner.length], [108, 9, 0])
    }
  })

  test('epic: few sessions for each player', async () => {
    const ivan = await player('invented-guid-ivan')
    const results = []
    for (let i = 0; i < 22; i++) results.push((await epic(ivan, '', 'GET', 'auth')).result)
    assert.deepEqual([results[19], results[21]], [7, 5])
    assert.equal(server.sql(`SELECT COUNT(*) AS n FROM sessions WHERE kind = 'epic' AND account_id = '${ivan.id}'`)[0].n, 10)
  })

  test('epic: a repeated result has limits', async () => {
    const judy = await player('invented-guid-judy'), token = await epicToken(judy), turn = `${SEASON}_turn_02`
    const send = async (points: number) => (await epic(judy, token, 'POST', 'pvp/score', scoreBody(turn, points))).result
    const points = () => server.sql(`SELECT points FROM scores WHERE account_id = '${judy.id}'`)[0].points
    setting('max_round_score', 250)
    assert.deepEqual([await send(100), await send(100), await send(100), points()], [7, 7, 7, 250])
    setting('max_round_score', 50)
    assert.deepEqual([await send(100), points()], [7, 250], 'a lower limit takes nothing away')
    resetSettings()
    setting('results_per_hour', 5)
    assert.deepEqual([await send(1), await send(1), points()], [7, 4, 251])
    resetSettings()
  })

  test('epic: two scores at the same time add up', async () => {
    const token = await epicToken(alice), turn = `${SEASON}_turn_02`
    const answers = await Promise.all([1, 2].map(() => epic(alice, token, 'POST', 'pvp/score', scoreBody(turn, 100))))
    const boards = answers.map(a => getString(a.inner, 2))
    for (const answer of answers) {
      assert.deepEqual([answer.wrapper, answer.result], [103, 7])
      const ids = members(answer.inner)
      assert.equal(ids.length, 10)
      assert.equal(new Set(ids).size, 10)
      assert.equal(ids[0], alice.id)
      assert.deepEqual(answer.bytes, new Uint8Array(encodeResponse(103, { result: 7, fields: [...ids.map(id => member(id, 0)), str(2, boards[0])] }, answer.time)))
    }
    assert.ok(boards[0] && boards[0] === boards[1])
    const ids = members(answers[0].inner)

    const { scores } = await (await post(alice, `/leaderboard/1.0/level-${turn}/query`, { ids })).json()
    assert.equal(scores.length, 10)
    assert.equal(scores.find((s: any) => s.accountId === alice.id).score.points, 200)
    assert.deepEqual(scores.map((s: any) => s.ranking.rank), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    assert.ok(scores.every((s: any, i: number) => !i || scores[i - 1].score.points >= s.score.points))
    const own = await (await as(alice, `/leaderboard/1.0/level-${turn}`)).json()
    assert.deepEqual([own.scores.length, own.scores[0].score.points], [1, 200])
    assert.equal((await as(bob, `/leaderboard/1.0/level-${turn}`)).status, 404)
    assert.deepEqual(await (await as(bob, `/leaderboard/1.0/level-${SEASON}_turn_09/query/top?amount=5`)).json(), { scores: [] })
    assert.equal((await (await as(bob, `/leaderboard/1.0/level-${turn}/query/top?amount=3`)).json()).scores.length, 3)
    assert.equal((await (await as(bob, `/leaderboard/1.0/level-${turn}/match?amount=3&offset=2`)).json()).scores[0].ranking.rank, 3)

    const board = await epic(alice, token, 'GET', `pvp/leaderboard?LeaderboardId=${boards[0]}&v=1.3.5&`)
    assert.deepEqual([board.wrapper, board.result, members(board.inner)], [106, 7, ids])
    const foreign = await epic(bob, await epicToken(bob), 'GET', `pvp/leaderboard?LeaderboardId=${boards[0]}`)
    assert.deepEqual([foreign.wrapper, foreign.result, foreign.inner.length], [106, 4, 0])
  })

  test('epic: refused scores and event calls', async () => {
    const token = await epicToken(bob)
    const result = async (body: Uint8Array, t = token) => {
      const answer = await epic(bob, t, 'POST', 'pvp/score', body)
      assert.equal(answer.wrapper, 103)
      return answer.result
    }
    assert.equal(await result(scoreBody(`${SEASON}_turn_01`, 5)), 7, 'the last turn still counts for an hour')
    setting('late_score_minutes', 10)
    assert.equal(await result(scoreBody(`${SEASON}_turn_01`, 5)), 4)
    resetSettings()
    const now = `${SEASON}_turn_02`
    for (const body of [scoreBody(`${SEASON}_turn_03`, 5), scoreBody('other_turn_02', 5), scoreBody(now, 0), scoreBody(now, -5), scoreBody(now, 100001),
      scoreBody(now, 5, 0), scoreBody(now, 5, 7), str(90, '1.3.5'), Uint8Array.from([255, 255]), new Uint8Array(20000)]) assert.equal(await result(body), 4)
    for (const t of ['', 'x', bob.access]) assert.equal(await result(scoreBody(now, 5), t), 9)
    assert.equal((await as(bob, `/leaderboard/1.0/level-${now}`)).status, 404, 'refused scores leave nothing behind')

    setting('score_multiplier', 2.5)
    setting('bots_enabled', false)
    const lonely = await epic(bob, token, 'POST', 'pvp/score', scoreBody(now, 10))
    assert.deepEqual(members(lonely.inner), [bob.id])
    assert.equal((await (await as(bob, `/leaderboard/1.0/level-${now}`)).json()).scores[0].score.points, 25)
    resetSettings()

    for (const [method, path, wrapper, code] of [['POST', 'event/score', 101, 4], ['GET', 'event/leaderboard', 106, 4], ['GET', 'event/boss', 100, 4], ['POST', 'event/boss', 102, 7]] as const) {
      const answer = await epic(bob, token, method, path, method === 'POST' ? new Uint8Array(1) : undefined)
      assert.deepEqual([answer.wrapper, answer.result], [wrapper, code])
    }
  })

  test('matchmaking', async () => {
    const dave = await player('invented-guid-dave')
    const match = async (p = dave) => {
      const response = await post(p, '/matchmaking/1.0/match/any_function', { arguments: {}, amount: 1 })
      return response.status === 200 ? (await response.json()).accounts.map((a: any) => a.id) : response.status
    }
    const level = (id: string) => server.sql(`SELECT level FROM accounts WHERE id = '${id}'`)[0].level
    assert.equal((await post(dave, '/matchmaking/1.0/attributes', { attributes: { level: 8, powerlevel: 100, league: 1 } })).status, 200)
    assert.deepEqual(await (await as(dave, '/matchmaking/1.0/attributes')).json(), { attributes: {} })
    const [bot] = await match()
    assert.ok([6, 7, 8].includes(level(bot)))
    setting('bots_enabled', false)
    assert.equal(await match(), 500)
    resetSettings()
    setting('matchmaking', 'local')
    assert.equal(await match(), 500)

    setting('matchmaking', 'players')
    const erin = await player('invented-guid-erin')
    await post(erin, '/matchmaking/1.0/attributes', { attributes: { level: 4, powerlevel: 90 } })
    const isErin = async () => (await match())[0] === erin.id
    assert.equal(await isErin(), false, 'no profile yet')
    await save(erin, PUBLIC, sdk1(profile('Erin', 4)), 'SDKv1')
    assert.equal(await isErin(), true, 'compressed, as the game sends it')
    await save(erin, PUBLIC, profile('Erin', 4, { indices: [] }), 'SDKv2')
    assert.equal(await isErin(), false, 'no PvPIndices')
    await save(erin, PUBLIC, profile('Erin', 4), 'SDKv2')
    assert.equal(await isErin(), true)
    await post(erin, '/matchmaking/1.0/attributes', { attributes: { powerlevel: 126 } })
    assert.equal(await isErin(), false, 'too strong')
    await post(erin, '/matchmaking/1.0/attributes', { attributes: { powerlevel: 90 } })
    server.sql(`UPDATE accounts SET banned = 1 WHERE id = '${erin.id}'`)
    assert.equal(await isErin(), false, 'banned')
    resetSettings()
  })

  test('registration rules', async () => {
    const status = async (guid: string, prefix = '') => (await signIn({ access: { persistentGuid: guid } }, prefix)).status
    server.sql('DELETE FROM rate_limits')
    setting('registration', 'closed')
    assert.equal(await status('new-guid-1'), 403)
    assert.equal(await status('invented-guid-bob'), 200)
    setting('registration', 'invite')
    assert.equal(await status('new-guid-1'), 403, 'an empty code lets nobody in')
    setting('invite_code', 'Invented-Code')
    assert.equal(await status('new-guid-1', '/i/wrong-code'), 403)
    const invited = await player('new-guid-1', '/i/Invented-Code')
    assert.equal((await as(invited, '/i/Invented-Code/messaging/1.0/actor/u-1/message')).status, 200, 'every service works below the invite address')
    setting('registration', 'approval')
    assert.equal(await status('new-guid-2'), 403)
    server.sql('UPDATE accounts SET approved = 1')
    assert.equal(await status('new-guid-2'), 200)
    setting('registration', 'open')
    server.sql('DELETE FROM rate_limits')
    const count = (where: string) => server.sql(`SELECT COUNT(*) AS n FROM accounts WHERE kind = 'player' AND ${where}`)[0].n
    setting('max_players', count('approved = 1') + 1)
    assert.deepEqual((await Promise.all(['new-guid-3', 'new-guid-4', 'new-guid-5'].map(g => status(g)))).sort(), [200, 403, 403])
    resetSettings()

    // A stranger with many invented devices: a few per hour, and nobody who waits takes the place of a player.
    server.sql('DELETE FROM rate_limits')
    setting('registration', 'approval')
    const flood = []
    for (let i = 0; i < 7; i++) flood.push(await status('flood-guid-' + i))
    assert.deepEqual([flood, count('approved = 0')], [[403, 403, 403, 403, 403, 429, 429], 5])
    assert.equal(await status('invented-guid-bob'), 200, 'known players are not affected')
    const now = Math.floor(Date.now() / 1000)
    server.sql(`INSERT INTO accounts (id, support_id, approved, created) VALUES ${Array.from({ length: 45 }, (_, i) => `('wait-${i}', 'WAIT-${i}', 0, ${now})`)}`)
    server.sql('DELETE FROM rate_limits')
    await status('flood-guid-8')
    assert.equal(count('approved = 0'), 50, 'the waiting list is full')
    setting('registration', 'open')
    setting('max_players', count('approved = 1') + 1)
    assert.equal(await status('new-guid-6'), 200, 'waiting players take no places')
    server.sql(`UPDATE accounts SET created = 1 WHERE approved = 0`)
    setting('max_players', 100)
    assert.equal(await status('new-guid-7'), 200)
    assert.equal(count('approved = 0'), 0, 'old requests are removed')
    resetSettings()
  })

  test('banned players', async () => {
    const frank = await player('invented-guid-frank')
    const token = await epicToken(frank)
    await save(frank, PRIVATE, 'c2F2ZQ==', 'SDKv1')
    await save(frank, PUBLIC, 'c2F2ZQ==', 'SDKv1')
    server.sql(`UPDATE accounts SET banned = 1 WHERE id = '${frank.id}'`)
    // Neither 401 (endless logins) nor 404 (the game would start a new save).
    assert.equal((await load(frank, PRIVATE)).status, 403)
    assert.equal((await save(frank, PRIVATE, 'eA==', 'SDKv1')).status, 403)
    assert.equal((await signIn({ access: { persistentGuid: 'invented-guid-frank' } })).status, 403)
    assert.equal((await signIn({ refresh: { token: frank.refresh } })).status, 403)
    assert.equal((await epic(frank, token, 'POST', 'pvp/score', scoreBody(`${SEASON}_turn_02`, 5))).result, 9)
    assert.equal((await epic(frank, '', 'GET', 'auth')).result, 9)
    assert.deepEqual(await (await post(bob, '/storage/1.0/states/query', { keys: [PUBLIC], accountIds: [frank.id] })).json(), { result: [] })
    server.sql(`UPDATE accounts SET banned = 0 WHERE id = '${frank.id}'`)
    assert.equal((await (await load(frank, PRIVATE)).json())[0].value, 'c2F2ZQ==', 'the save survives a ban')
  })

  test('small services', async () => {
    assert.deepEqual(await (await as(alice, `/messaging/1.0/actor/u-${alice.id}/message?amount=10`)).json(), { messages: [] })
    assert.equal((await as(alice, '/messaging/1.0/actor/u-1/message?id=1', { method: 'DELETE' })).status, 200)
    assert.deepEqual(await (await call('/hoarder/1/events/apps/x', { method: 'POST', body: 'anything' })).json(), {})
    assert.equal((await as(alice, '/leaderboard/1.0/score', { method: 'POST', headers: { EM: '1' }, body: 'not json' })).status, 200)
    assert.equal((await call('/configmaster/1/apps/x/config', { method: 'POST', body: '{}' })).status, 404)
    assert.equal((await call('/nothing/here')).status, 404)
    setting('server_message', 'Hello <b>')
    const page = await call('/')
    assert.match(page.headers.get('content-type')!, /^text\/plain/)
    assert.match(await page.text(), /Hello <b>/)
    resetSettings()
  })

  test('a server without a public address refuses other addresses', async () => {
    const status = (path: string, host: string) => new Promise(done => httpGet(server.origin + path, { headers: { Host: host } }, response => { response.resume(); done(response.statusCode) }))
    for (const path of ['/files/live_English.bytes', '/t', '/admin']) assert.equal(await status(path, 'epic.example'), 503, path)
    assert.equal(await status('/files/live_English.bytes', '10.0.2.2:8787'), 200, 'the address of this computer inside an emulator')
  })

  test('uploads are read only after the login', { skip: !isNode && 'the Workers runtime does this itself' }, async () => {
    const upload = (path: string, headers: object) => new Promise<{ status?: number; sent: number }>((done, fail) => {
      let sent = 0
      const request = httpRequest(server.origin + path, { method: 'POST', headers: { 'Content-Length': 50_000_000, ...headers } }, response => {
        response.resume()
        clearInterval(timer)
        request.destroy()
        done({ status: response.statusCode, sent })
      })
      request.on('error', fail)
      request.write('key=x&value=')
      const timer = setInterval(() => { sent++; request.write('x'.repeat(1000)) }, 20)
    })
    for (const [path, headers, status] of [['/storage/1.0/state', {}, 401], ['/nothing', {}, 404], ['/storage/1.0/state', { 'X-Access-Token': alice.access }, 413]] as const) {
      const answer = await upload(path, headers)
      assert.equal(answer.status, status)
      assert.ok(answer.sent < 100, 'answered before the upload was complete')
    }
    // A body that nobody read must not break the next request on the same connection.
    const { port } = new URL(server.origin), body = 'x'.repeat(200_000)
    const text = await new Promise<string>((done, fail) => {
      let received = ''
      const socket = connect(Number(port), '127.0.0.1', () => {
        socket.write(`POST /nothing HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: ${body.length}\r\n\r\n${body}GET /t HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n`)
      })
      socket.on('data', data => received += data).on('end', () => done(received)).on('error', fail)
    })
    assert.match(text, /^HTTP\/1\.1 404[^]*HTTP\/1\.1 200[^]*"time":/)
  })

  test('login rate limit', async () => {
    const attempts = []
    for (let i = 0; i < 35; i++) attempts.push((await signIn({ refresh: { token: 'guess' } })).status)
    assert.equal(attempts.at(-1), 429)
    assert.equal((await as(alice, '/matchmaking/1.0/attributes')).status, 200, 'players who are logged in are not affected')
  })

  test('the log holds no secrets', async () => {
    for (const path of ['/i/Invented-Code', '/i/Invented-Code-that-is-longer-than-allowed/t']) await call(path)
    const log = server.logs()
    assert.match(log, /POST \/session\/1\/apps\/:id\/sessions 200/)
    assert.match(log, /shape \{"access":\{"persistentGuid":"string"\}\}/)
    for (const text of [...issued, 'invented-guid', 'Invented-Code', 'key=', 'secret-note', 'test-app']) {
      const at = log.indexOf(text)
      assert.ok(at < 0, 'found a private value in the log: ' + log.slice(Math.max(0, at - 80), at + 20))
    }
  })
}

describe('node', () => suite(startNode, true))
describe('cloudflare', { skip: wrangler ? false : 'wrangler is not installed' }, () => suite(() => startCloudflare(wrangler!), false))
