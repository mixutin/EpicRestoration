import { allowAttempt, createSession, hmac, LIFETIME, randomToken, requirePlayer, sameText, secret, sha256, type Account } from './auth.ts'
import { knownNames, pendingMessages } from './gifts.ts'
import { findArray, HttpError, json, readForm, readJson, strings } from './http.ts'
import { isFileName, type Env, type Range } from './platform.ts'
import { checkProfile } from './profile.ts'

const MAX_IDS = 50
// D1 allows 2 MB per row, and a private profile also keeps its previous value.
const MAX_PRIVATE_VALUE = 900_000
const MAX_PUBLIC_VALUE = 100_000
/** The game is only known to use the two profiles. Anything else is small. */
const MAX_OTHER_VALUE = 10_000
const MAX_KEYS = 20
/** For all values of a player together. */
const MAX_STORED = 3_000_000
const SAVES_PER_MINUTE = 30
/** Players who wait for approval have places of their own, so strangers cannot fill the server. */
const MAX_WAITING = 50, WAITING_SECONDS = 14 * 86400
const LINK_SECONDS = 86400

// ---- Login

/** Letters and digits that are not easily confused. */
function supportId(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  return 'EPIC-' + Array.from(crypto.getRandomValues(new Uint8Array(10)), b => alphabet[b % 32]).join('')
}

interface LoginRow { id: string; banned: number; approved: number }

async function register(env: Env, device: string, invite: string): Promise<LoginRow> {
  const { registration, invite_code, max_players } = env.settings
  if (registration === 'closed') throw new HttpError(403, 'this server does not accept new players')
  if (registration === 'invite' && !(invite_code && sameText(invite, invite_code))) throw new HttpError(403, 'this server needs an invite')
  if (!await allowAttempt(env, 'register', env.settings.new_players_per_hour, 3600)) throw new HttpError(429, 'too many new players from this address, try again in an hour')
  const approved = registration === 'approval' ? 0 : 1, now = env.now()
  // The limits are checked inside the insert, so simultaneous logins cannot exceed them.
  await env.db.batch([
    { sql: `DELETE FROM accounts WHERE kind = 'player' AND approved = 0 AND created < ?`, params: [now - WAITING_SECONDS] },
    { sql: `INSERT INTO accounts (id, device_hash, support_id, approved, created)
            SELECT ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM accounts WHERE kind = 'player' AND approved = 1) < ?
              AND (? = 1 OR (SELECT COUNT(*) FROM accounts WHERE kind = 'player' AND approved = 0) < ?) ON CONFLICT DO NOTHING`,
      params: [crypto.randomUUID(), device, supportId(), approved, now, max_players, approved, MAX_WAITING] },
  ])
  const row = await findDevice(env, device)
  if (!row) throw new HttpError(403, 'this server is full')
  return row
}

function findDevice(env: Env, device: string): Promise<LoginRow | null> {
  return env.db.get<LoginRow>(`SELECT id, banned, approved FROM accounts WHERE device_hash = ? AND kind = 'player'`, [device])
}

export async function login(request: Request, env: Env, invite: string): Promise<Response> {
  if (!await allowAttempt(env, 'login', 30, 60)) throw new HttpError(429, 'too many logins, wait a minute')
  const body = await readJson(request)
  const now = env.now()

  let account: LoginRow | null
  let refresh: string | null = typeof body?.refresh?.token === 'string' && body.refresh.token ? body.refresh.token : null
  if (refresh) {
    account = await env.db.get<LoginRow>(
      `SELECT a.id, a.banned, a.approved FROM sessions s JOIN accounts a ON a.id = s.account_id
       WHERE s.token_hash = ? AND s.kind = 'refresh' AND s.expires > ?`, [await sha256(refresh), now])
    // The game drops the token after a 401 and logs in again without it.
    if (!account) throw new HttpError(401, 'unknown refresh token')
  } else {
    const guid = body?.access?.persistentGuid
    if (typeof guid !== 'string' || guid.length < 8 || guid.length > 200) throw new HttpError(400, 'persistentGuid is missing')
    const device = await sha256(guid)
    account = await findDevice(env, device) ?? await register(env, device, invite)
  }
  if (account.banned) throw new HttpError(403, 'this account is blocked on this server')
  if (!account.approved) throw new HttpError(403, 'waiting for the host to approve this account')

  await env.db.batch([
    { sql: 'DELETE FROM sessions WHERE expires <= ?', params: [now] },
    { sql: 'DELETE FROM rate_limits WHERE window <= ?', params: [now] },
    { sql: 'UPDATE accounts SET last_login = ? WHERE id = ?', params: [now, account.id] },
  ])
  if (refresh) await env.db.run('UPDATE sessions SET expires = ? WHERE token_hash = ?', [now + LIFETIME.refresh, await sha256(refresh)])
  else refresh = await createSession(env, account.id, 'refresh')
  return json({
    userAuth: { accessToken: await createSession(env, account.id, 'access'), refreshToken: refresh, expiresIn: LIFETIME.access },
    segments: [],
    config: {},
    profile: { accountId: account.id, publicAccountId: account.id, personal: {} },
  })
}

// ---- Game files

export async function listAssets(request: Request, env: Env, url: URL): Promise<Response> {
  await requirePlayer(request, env)
  const names = request.method === 'GET' ? url.searchParams.getAll('name') : strings(findArray(await readJson(request), 'names'), 100)
  const wanted = [...new Set(names)].slice(0, 100)
  const key = await secret(env, 'file-links')
  const expires = env.now() + LINK_SECONDS
  const found = await Promise.all(wanted.map(async name => {
    const info = isFileName(name) ? await env.files.head(name) : null
    // The link is part of the path, not a query, so the last part stays the plain file name.
    return info && { name, url: `${env.publicOrigin}/files/${expires}-${await hmac(key, `${expires}/${name}`)}/${name}`, hash: info.md5, size: info.size }
  }))
  return json({ assets: found.filter(Boolean), failedAssets: wanted.filter((_, i) => !found[i]) })
}

/** null: serve everything. 'bad': the range lies outside the file. */
export function parseRange(header: string | null, size: number): Range | null | 'bad' {
  const match = /^bytes=(\d{0,15})-(\d{0,15})$/.exec(header?.trim() ?? '')
  if (!match || (!match[1] && !match[2])) return null
  if (!match[1]) {
    const length = Math.min(Number(match[2]), size)
    return length ? { offset: size - length, length } : 'bad'
  }
  const offset = Number(match[1])
  const end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
  if (match[2] && Number(match[2]) < offset) return null
  return offset < size ? { offset, length: end - offset + 1 } : 'bad'
}

async function linkIsValid(env: Env, link: string, name: string): Promise<boolean> {
  const [expires, signature] = link.split('-')
  return Number(expires) > env.now() && sameText(signature ?? '', await hmac(await secret(env, 'file-links'), `${expires}/${name}`))
}

export async function serveFile(request: Request, env: Env, parts: string[]): Promise<Response> {
  // The game sends no login with a download, so the link itself carries the permission.
  const [link, name] = parts.length === 2 ? parts : [null, parts[0]]
  if (parts.length > 2 || !isFileName(name)) throw new HttpError(404, 'not found')
  if (link === null ? !env.local : !await linkIsValid(env, link, name)) throw new HttpError(403, 'this link has expired')
  const info = await env.files.head(name)
  if (!info) throw new HttpError(404, 'not found')

  // No Content-Encoding: the files are gzip already, and the game checks the MD5 of exactly these bytes.
  const headers = new Headers({
    'Content-Type': 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-transform', ETag: `"${info.md5}"`,
  })
  const range = parseRange(request.headers.get('range'), info.size)
  if (range === 'bad') {
    headers.set('Content-Range', `bytes */${info.size}`)
    return new Response(null, { status: 416, headers })
  }
  headers.set('Content-Length', String(range ? range.length : info.size))
  if (range) headers.set('Content-Range', `bytes ${range.offset}-${range.offset + range.length - 1}/${info.size}`)
  const status = range ? 206 : 200
  if (request.method === 'HEAD') return new Response(null, { status, headers })
  const body = await env.files.get(name, range ?? undefined)
  if (!body) throw new HttpError(404, 'not found')
  return new Response(body as BodyInit, { status, headers })
}

// ---- Cloud saves

/** Keys arrive as "[my]/[client]/name" and may be escaped. */
export function keyName(key: string): string {
  try { key = decodeURIComponent(key) } catch { /* keep it as it is */ }
  return key.slice(key.lastIndexOf('/') + 1)
}

export async function getState(request: Request, env: Env, url: URL): Promise<Response> {
  const account = await requirePlayer(request, env)
  const key = url.searchParams.get('key') ?? ''
  const columns = 'SELECT s.hash, s.value, s.encoding FROM storage s'
  let row = await env.db.get(`${columns} WHERE s.account_id = ? AND s.key = ?`, [account.id, key])
  if (!row && env.devSeed && keyName(key) === 'privateprofile') {
    row = await env.db.get(`${columns} JOIN accounts a ON a.id = s.account_id WHERE a.kind = 'seed' AND s.name = 'privateprofile'`)
  }
  // The game treats 404 as "new account", so only a save that really does not exist may give it.
  return row ? json([{ hash: row.hash, value: row.value, encoding: row.encoding }]) : json({}, 404)
}

export async function setState(request: Request, env: Env): Promise<Response> {
  const account = await requirePlayer(request, env)
  if (!await allowAttempt(env, 'save', SAVES_PER_MINUTE, 60, account.id)) throw new HttpError(429, 'too many saves, wait a minute')
  // Twice the size, because "+", "/" and "=" take three characters in a form.
  const form = await readForm(request, 2 * MAX_PRIVATE_VALUE)
  const key = form.get('key') ?? '', encoding = form.get('encoding') ?? ''
  let value = form.get('value')
  if (!key || key.length > 300 || value === null || encoding.length > 32) throw new HttpError(400, 'key or value is missing')
  // A "+" that was not escaped arrives as a space. SDKv1 is always Base64, where a space cannot occur.
  if (encoding === 'SDKv1') value = value.replaceAll(' ', '+')
  const name = keyName(key)
  const isPublic = name === 'publicprofile', isPrivate = name === 'privateprofile'
  const size = new TextEncoder().encode(value).length
  if (size > (isPrivate ? MAX_PRIVATE_VALUE : isPublic ? MAX_PUBLIC_VALUE : MAX_OTHER_VALUE)) throw new HttpError(413, 'too large')

  const profile = isPublic ? checkProfile(value, encoding, await knownNames(env)) : { ok: false, name: null }
  const old = await env.db.get('SELECT hash FROM storage WHERE account_id = ? AND key = ?', [account.id, key])
  const sent = form.get('hash') ?? ''
  if (old && sent && sent !== old.hash) console.log('storage: the client had an older version, last write wins')
  const hash = randomToken(16)
  const { changes } = await env.db.run(
    `INSERT INTO storage (account_id, key, name, value, encoding, hash, opponent_ok, updated)
     SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM storage WHERE account_id = ? AND key <> ?) < ?
       AND ? + (SELECT COALESCE(SUM(LENGTH(CAST(value AS BLOB)) + CASE WHEN key = ? OR previous_value IS NULL THEN 0 ELSE LENGTH(CAST(previous_value AS BLOB)) END), 0)
                FROM storage WHERE account_id = ?) <= ?
     ON CONFLICT (account_id, key) DO UPDATE SET previous_value = CASE WHEN storage.name = 'privateprofile' THEN storage.value END, value = excluded.value, encoding = excluded.encoding,
       hash = excluded.hash, opponent_ok = excluded.opponent_ok, updated = excluded.updated`,
    [account.id, key, name, value, encoding, hash, profile.ok ? 1 : 0, env.now(),
      account.id, key, MAX_KEYS, size, key, account.id, MAX_STORED])
  if (!changes) throw new HttpError(403, 'too many saved values')
  if (profile.name) await env.db.run('UPDATE accounts SET name = ? WHERE id = ? AND name IS NULL', [profile.name, account.id])
  return json([{ hash }])
}

export async function queryStates(request: Request, env: Env): Promise<Response> {
  const account = await requirePlayer(request, env)
  const body = await readJson(request)
  const keys = strings(findArray(body, 'keys'), 10)
  if (!keys.length || !keys.every(key => keyName(key) === 'publicprofile')) throw new HttpError(403, 'only public profiles can be read')
  const ids = strings(findArray(body, 'accountIds'), MAX_IDS)
  const rows = await env.db.all(
    `SELECT s.account_id, s.value, s.encoding FROM storage s JOIN accounts a ON a.id = s.account_id
     WHERE s.name = 'publicprofile' AND s.account_id IN (SELECT value FROM json_each(?)) AND ((a.banned = 0 AND a.approved = 1) OR a.id = ?)
     ORDER BY s.updated`, [JSON.stringify(ids), account.id])
  // One state per account, the newest. Accounts without data must be left out, or the game's parser fails.
  const states = new Map(rows.map(r => [r.account_id, { encoding: r.encoding, value: r.value }]))
  return json({ result: ids.filter(id => states.has(id)).map(id => ({ accountId: id, states: [states.get(id)] })) })
}

// ---- Matchmaking

function toInt(value: unknown, max: number): number | null {
  const n = Number(typeof value === 'object' ? NaN : value)
  return Number.isFinite(n) && n >= 1 && n <= max ? Math.floor(n) : null
}

export async function setAttributes(request: Request, env: Env): Promise<Response> {
  const account = await requirePlayer(request, env)
  const attributes = (await readJson(request))?.attributes
  const level = toInt(attributes?.level, 999), power = toInt(attributes?.powerlevel, 1e9)
  if (level || power) await env.db.run('UPDATE accounts SET level = COALESCE(?, level), power = COALESCE(?, power) WHERE id = ?', [level, power, account.id])
  return json({})
}

async function pickOpponent(env: Env, player: Account, kind: 'player' | 'bot'): Promise<string | null> {
  // The game refuses stronger opponents: above 1.25 times the player's power with the original limit of 150.
  // Stay a little below that, because we do not know that both sides measure power in the same way.
  const strongest = player.power === null ? null : player.power * (100 + env.settings.arena_power_limit) / 200 * 0.96
  const rows = await env.db.all<{ id: string }>(
    `SELECT a.id FROM accounts a WHERE a.kind = ? AND a.id <> ? AND a.banned = 0 AND a.approved = 1 AND a.level <= ?
       AND (a.power IS NULL OR ? IS NULL OR a.power <= ?)
       AND EXISTS (SELECT 1 FROM storage s WHERE s.account_id = a.id AND s.name = 'publicprofile')
       AND NOT EXISTS (SELECT 1 FROM storage s WHERE s.account_id = a.id AND s.name = 'publicprofile' AND s.opponent_ok = 0)
     ORDER BY a.level DESC, a.id LIMIT 3`, [kind, player.id, player.level, strongest, strongest])
  return rows.length ? rows[Math.floor(Math.random() * rows.length)].id : null
}

export async function matchOpponent(request: Request, env: Env): Promise<Response> {
  const player = await requirePlayer(request, env)
  const { matchmaking, bots_enabled } = env.settings
  let id: string | null = null
  if (matchmaking === 'players') id = await pickOpponent(env, player, 'player')
  if (!id && matchmaking !== 'local' && bots_enabled) id = await pickOpponent(env, player, 'bot')
  // After an error the game builds its own opponent.
  return id ? json({ accounts: [{ id }] }) : json({ message: 'no opponent' }, 500)
}

// ---- Scores

function scoreList(rows: { account_id: string; points: number }[], offset = 0): Response {
  return json({ scores: rows.map((r, i) => ({ accountId: r.account_id, score: { points: r.points }, ranking: { rank: offset + i + 1 } })) })
}

const SCORES = `SELECT s.account_id, s.points FROM scores s JOIN accounts a ON a.id = s.account_id WHERE s.level = ? AND (a.banned = 0 OR a.id = ?)`

export async function leaderboard(request: Request, env: Env, url: URL, level: string, action: string): Promise<Response> {
  const account = await requirePlayer(request, env)
  if (!/^[\w-]{1,100}$/.test(level)) throw new HttpError(404, 'not found')
  if (action === 'query' && request.method === 'POST') {
    const ids = strings(findArray(await readJson(request), 'ids'), MAX_IDS)
    return scoreList(await env.db.all(`${SCORES} AND s.account_id IN (SELECT value FROM json_each(?)) ORDER BY s.points DESC, s.account_id`,
      [level, account.id, JSON.stringify(ids)]))
  }
  if (request.method !== 'GET') throw new HttpError(404, 'not found')
  if (action === '') {
    const own = await env.db.get<{ points: number; rank: number }>(
      `SELECT s.points, 1 + (SELECT COUNT(*) FROM scores o JOIN accounts a ON a.id = o.account_id
         WHERE o.level = s.level AND o.points > s.points AND a.banned = 0) AS rank
       FROM scores s WHERE s.level = ? AND s.account_id = ?`, [level, account.id])
    if (!own) return json({}, 404)
    return scoreList([{ account_id: account.id, points: own.points }], own.rank - 1)
  }
  if (action === 'query/top' || action === 'match') {
    const amount = Math.min(toInt(url.searchParams.get('amount'), 1e6) ?? 25, 100)
    const offset = action === 'match' ? toInt(url.searchParams.get('offset'), 1e6) ?? 0 : 0
    return scoreList(await env.db.all(`${SCORES} ORDER BY s.points DESC, s.account_id LIMIT ? OFFSET ?`, [level, account.id, amount, offset]), offset)
  }
  throw new HttpError(404, 'not found')
}

// ---- Mailbox

export async function mailbox(request: Request, env: Env, path: string[]): Promise<Response> {
  const account = await requirePlayer(request, env)
  if (request.method !== 'GET') return json({})
  // Only a real fetch may hand out messages, because a gift can count as delivered after it.
  const isFetch = path[0] === 'actor' && path.at(-1) === 'message'
  return json({ messages: isFetch ? await pendingMessages(env, account.id) : [] })
}
