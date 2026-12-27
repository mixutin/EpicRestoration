import { adminPage } from './admin-page.ts'
import { allowAttempt, hmac, randomToken, sameText, secret, sha256, toHex } from './auth.ts'
import { findCollected, giftCatalog, giftStatement, MAIN_FILE, readTables, type GiftRoute } from './gifts.ts'
import { HttpError, json, readJson } from './http.ts'
import { hasLocalHost, isLocal, type Env, type SqlValue, type Statement } from './platform.ts'
import { getInt, getString } from './proto.ts'
import { EVENT_FILE } from './season.ts'
import { dataSettings, loadSettings, parseSetting, presetValues, PRESETS, saveSettings, SETTINGS, type SettingKey, type SettingValue } from './settings.ts'

// ---- Password
//
// The slow part (PBKDF2, 600,000 rounds) runs in the browser of the host. The server stores and
// compares only the SHA-256 of its result. Someone who steals the stored hash still needs all
// rounds for each guess, and cannot log in with the hash itself. On the server it would take far
// more than the 10 ms of CPU time of the free Cloudflare plan, and Workers stops at 100,000 rounds.

const ROUNDS = 600_000
const SCHEME = 'epic-admin-1'
const SESSION_SECONDS = 12 * 3600
const LOGIN_TRIES = 10, LOGIN_WINDOW = 600

export async function stretchPassword(password: string, salt: string): Promise<string> {
  const encoder = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveBits'])
  return toHex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: encoder.encode(salt), iterations: ROUNDS }, key, 256))
}

/** The value for ADMIN_PASSWORD_HASH. No "$" in it, because Docker Compose and shells would replace that. */
export async function hashAdminPassword(password: string): Promise<string> {
  const salt = randomToken(16)
  return `${SCHEME}:${salt}:${await sha256(await stretchPassword(password, salt))}`
}

function storedPassword(env: Env): { salt: string; hash: string } | null {
  const match = /^epic-admin-1:([0-9a-f]{32}):([0-9a-f]{64})$/.exec(env.adminPasswordHash?.trim() ?? '')
  return match && { salt: match[1], hash: match[2] }
}

// ---- Sessions

function cookie(request: Request, name: string): string {
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const at = part.indexOf('=')
    if (part.slice(0, at).trim() === name) return part.slice(at + 1).trim().slice(0, 300)
  }
  return ''
}

function setCookie(env: Env, name: string, value: string, seconds: number): string {
  return `${name}=${value}; Path=/admin; Max-Age=${seconds}; HttpOnly; SameSite=Strict${env.publicOrigin.startsWith('https:') ? '; Secure' : ''}`
}

/** Includes the password hash, so a new password ends all sessions. */
const sessionHash = (env: Env, token: string) => sha256(`${token}.${env.adminPasswordHash}`)
const csrfToken = (token: string) => hmac(token, 'csrf')

async function findAdmin(request: Request, env: Env): Promise<string | null> {
  const token = cookie(request, 'epic_admin')
  if (!token || !storedPassword(env)) return null
  return await env.db.get('SELECT 1 AS ok FROM admin_sessions WHERE token_hash = ? AND expires > ?', [await sessionHash(env, token), env.now()]) ? token : null
}

/**
 * Browsers always send Origin with a POST. Host covers a second address, 127.0.0.1 on the server itself. Only
 * local ones, because any website can point its own name at this server and then send a matching Host.
 */
function checkOrigin(request: Request, env: Env): void {
  const origin = request.headers.get('origin') ?? ''
  let host = ''
  try { host = new URL(origin).host } catch { /* missing or "null" */ }
  if (origin !== env.publicOrigin && !(hasLocalHost(request) && host === request.headers.get('host'))) throw new HttpError(403, 'This request came from another website')
  if (!/^application\/json\b/.test(request.headers.get('content-type') ?? '')) throw new HttpError(415, 'JSON expected')
}

async function login(request: Request, env: Env): Promise<Response> {
  const stored = storedPassword(env)
  if (!stored) throw new HttpError(403, 'Admin is switched off')
  // A browser that logged in before has its own counter, so nobody who shares or fakes an address can lock the host out.
  const [id, proof] = cookie(request, 'epic_known').split('.')
  const known = async (name: string) => hmac(await secret(env, 'admin-browser'), name)
  const isKnown = !!proof && sameText(proof, await known(id))
  const allowed = await allowAttempt(isKnown ? { ...env, clientIp: 'known ' + id } : env, 'admin-login', LOGIN_TRIES, LOGIN_WINDOW)
  if (!allowed) throw new HttpError(429, 'Too many tries. Wait ten minutes, then try again')

  const body = await readJson(request)
  let key = typeof body?.key === 'string' ? body.key : ''
  // Browsers offer no cryptography on plain HTTP, except for localhost. A server without HTTPS does the work itself.
  if (typeof body?.password === 'string' && body.password.length <= 1000) {
    if (env.publicOrigin.startsWith('https:')) throw new HttpError(400, 'Open this page with https')
    key = await stretchPassword(body.password, stored.salt)
  }
  if (!sameText(await sha256(key), stored.hash)) throw new HttpError(403, 'Wrong password')

  const token = randomToken(), browser = isKnown ? id : randomToken(16), now = env.now()
  await env.db.batch([
    { sql: 'DELETE FROM admin_sessions WHERE expires <= ?', params: [now] },
    { sql: 'DELETE FROM rate_limits WHERE window <= ?', params: [now] },
    { sql: 'INSERT INTO admin_sessions (token_hash, created, expires) VALUES (?, ?, ?)', params: [await sessionHash(env, token), now, now + SESSION_SECONDS] },
    logEntry(env, 'Signed in'),
  ])
  const response = json({ csrf: await csrfToken(token) })
  response.headers.append('Set-Cookie', setCookie(env, 'epic_admin', token, SESSION_SECONDS))
  response.headers.append('Set-Cookie', setCookie(env, 'epic_known', `${browser}.${await known(browser)}`, 365 * 86400))
  return response
}

// ---- Helpers

function logEntry(env: Env, action: string, account: string | null = null, detail: string | null = null): Statement {
  return { sql: 'INSERT INTO admin_log (at, action, account_id, detail) VALUES (?, ?, ?, ?)', params: [env.now(), action, account, detail] }
}

function text(value: unknown, max: number, what: string): string {
  if (typeof value !== 'string') throw new HttpError(400, `${what} is missing`)
  const clean = value.replace(/\p{C}/gu, ' ').trim()
  if (clean.length > max) throw new HttpError(400, `${what}: at most ${max} characters`)
  return clean
}

const PAGE = 25
const pageOf = (url: URL) => Math.min(Math.max(Number.parseInt(url.searchParams.get('page') ?? '0', 10) || 0, 0), 100000)
const count = async (env: Env, sql: string, params?: SqlValue[]) => (await env.db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${sql}`, params))!.n

// ---- Overview

interface Season { id: string; start: number; end: number; turns: number }

async function loadSeasons(env: Env): Promise<Season[]> {
  const table = (await readTables(env, EVENT_FILE, ['PvPSeasonManagerBalancingData']))?.PvPSeasonManagerBalancingData ?? []
  return table.map(row => ({ id: getString(row, 1), start: getInt(row, 2), end: getInt(row, 3), turns: getInt(row, 4) })).sort((a, b) => a.start - b.start)
}

function currentTurn(seasons: Season[], now: number) {
  const season = seasons.find(s => s.start <= now && now < s.end && s.turns > 0)
  if (!season) return null
  // Whole numbers, as in the game. The seconds left over at the end belong to no turn.
  const length = Math.floor((season.end - season.start) / season.turns)
  const number = Math.floor((now - season.start) / length) + 1
  if (number > season.turns) return null
  const start = season.start + (number - 1) * length
  return { id: `${season.id}_turn_${String(number).padStart(2, '0')}`, season: season.id, number, of: season.turns, start, end: start + length }
}

async function overview(env: Env) {
  const now = env.now()
  const names = [MAIN_FILE, EVENT_FILE, 'live_English.bytes', 'live_StoreVersionsFile.txt']
  const [files, seasons, players, waiting, banned, active, bots, gifts] = await Promise.all([
    Promise.all(names.map(async name => ({ name, size: (await env.files.head(name))?.size ?? null }))),
    loadSeasons(env).catch(() => null),
    count(env, `accounts WHERE kind = 'player' AND approved = 1`),
    count(env, `accounts WHERE kind = 'player' AND approved = 0`),
    count(env, `accounts WHERE kind = 'player' AND banned = 1`),
    count(env, `accounts WHERE kind = 'player' AND last_login > ?`, [now - 7 * 86400]),
    count(env, `accounts WHERE kind = 'bot'`),
    count(env, 'gifts WHERE sent IS NULL'),
  ])
  const s = env.settings, turn = seasons && currentTurn(seasons, now)
  const problems: { text: string; view: string }[] = []
  const missing = files.filter(f => f.size === null).map(f => f.name)
  if (missing.length) problems.push({ text: `Game files are missing: ${missing.join(', ')}. The game cannot start without them. See the README, part 1.`, view: '' })
  if (!seasons) problems.push({ text: 'The event file cannot be read, so the arena is closed. Build the game files again.', view: 'arena' })
  else if (!turn && !missing.includes(EVENT_FILE)) problems.push({ text: 'No arena season is running, so the arena is closed. Change the season in the settings and build new game files.', view: 'settings' })
  if (waiting) problems.push({ text: waiting === 1 ? 'One player waits for your approval.' : `${waiting} players wait for your approval.`, view: 'players' })
  if (s.registration === 'invite' && !s.invite_code) problems.push({ text: 'New players need an invite code, but none is set. Nobody new can join.', view: 'settings' })
  if (s.bots_enabled && !bots) problems.push({ text: 'Bots are on, but none are loaded. Run "npm run load-data".', view: 'arena' })
  if (players >= s.max_players) problems.push({ text: 'The server is full. New players are refused.', view: 'settings' })
  if (env.publicOrigin.startsWith('http:') && !isLocal(env.publicOrigin)) problems.push({ text: 'The public address has no HTTPS. Anyone on the way can read saves and logins.', view: '' })
  const agent = globalThis.navigator?.userAgent ?? ''
  return {
    name: s.server_name, address: env.publicOrigin, runtime: agent === 'Cloudflare-Workers' ? 'Cloudflare Workers' : agent || 'unknown',
    now, turn, problems, files, counts: { players, waiting, banned, active, bots, gifts }, registration: s.registration, matchmaking: s.matchmaking, bots_enabled: s.bots_enabled,
  }
}

// ---- Players

async function listPlayers(env: Env, url: URL) {
  const search = (url.searchParams.get('search') ?? '').trim().slice(0, 100), page = pageOf(url)
  const where = `a.kind = 'player' AND (? = '' OR instr(lower(COALESCE(a.name, '')), lower(?)) OR instr(a.support_id, upper(?)) OR a.id = ?)`
  const params = [search, search, search, search]
  const players = await env.db.all(
    `SELECT a.id, a.support_id, a.name, a.banned, a.approved, a.level, a.power, a.created, a.last_login,
       (SELECT MAX(s.updated) FROM storage s WHERE s.account_id = a.id AND s.name = 'privateprofile') AS saved,
       (SELECT COUNT(*) FROM gifts g WHERE g.account_id = a.id AND g.sent IS NULL) AS waiting_gifts
     FROM accounts a WHERE ${where} ORDER BY a.approved, a.last_login DESC, a.created DESC, a.id LIMIT ? OFFSET ?`, [...params, PAGE, page * PAGE])
  return { players, total: await count(env, `accounts a WHERE ${where}`, params), waiting: await count(env, `accounts WHERE kind = 'player' AND approved = 0`), page, size: PAGE }
}

async function findPlayer(env: Env, id: string) {
  const player = await env.db.get<{ id: string; support_id: string; name: string | null; banned: number; approved: number }>(
    `SELECT id, support_id, name, banned, approved FROM accounts WHERE id = ? AND kind = 'player'`, [id])
  if (!player) throw new HttpError(404, 'This player does not exist any more')
  return player
}

async function changePlayer(env: Env, id: string, body: any) {
  const player = await findPlayer(env, id)
  const set = async (sql: string, params: SqlValue[], action: string, detail: string | null = null) => {
    await env.db.batch([{ sql: `UPDATE accounts SET ${sql} WHERE id = ?`, params: [...params, id] }, logEntry(env, action, id, detail)])
    return {}
  }
  switch (body?.action) {
    case 'rename': {
      const name = text(body.name, 60, 'Name')
      return set('name = ?', [name || null], 'Renamed a player', `${player.name ?? 'no name'} to ${name || 'no name'}`)
    }
    case 'ban': return set('banned = 1', [], 'Banned a player', player.name)
    case 'unban': return set('banned = 0', [], 'Lifted a ban', player.name)
    case 'approve':
      if (await count(env, `accounts WHERE kind = 'player' AND approved = 1`) >= env.settings.max_players) throw new HttpError(409, 'The server is full. Raise "Maximum players" in the settings first')
      return set('approved = 1', [], 'Approved a player', player.name)
  }
  throw new HttpError(400, 'Unknown action')
}

async function deletePlayer(env: Env, id: string, body: any) {
  const player = await findPlayer(env, id)
  if (body?.confirm !== player.support_id) throw new HttpError(400, 'Type the support ID exactly as shown')
  await env.db.batch([{ sql: `DELETE FROM accounts WHERE id = ? AND kind = 'player'`, params: [id] },
    logEntry(env, 'Deleted a player', id, [player.name, player.support_id].filter(Boolean).join(', '))])
  return {}
}

async function deleteWaiting(env: Env) {
  const waiting = `accounts WHERE kind = 'player' AND approved = 0`
  const [, gone] = await env.db.batch([
    { sql: `INSERT INTO admin_log (at, action, detail) SELECT ?, 'Deleted all waiting players', COUNT(*) || ' accounts' FROM ${waiting} HAVING COUNT(*) > 0`, params: [env.now()] },
    { sql: `DELETE FROM ${waiting} RETURNING id` },
  ])
  return { deleted: gone.length }
}

// ---- Gifts

const describeItems = (items: Record<string, number>) => Object.entries(items).map(([name, amount]) => `${amount} ${name}`).join(', ')

async function listGifts(env: Env, url: URL) {
  await findCollected(env)
  const page = pageOf(url)
  const gifts = await env.db.all(
    `SELECT g.id, g.account_id, g.row_name, g.items, g.route, g.note, g.created, g.listed, g.sent, g.collected, g.readable, a.name, a.support_id
     FROM gifts g JOIN accounts a ON a.id = g.account_id ORDER BY g.id DESC LIMIT ? OFFSET ?`, [PAGE, page * PAGE])
  return { gifts: gifts.map(g => ({ ...g, items: JSON.parse(g.items) })), total: await count(env, 'gifts'), page, size: PAGE }
}

async function sendGift(env: Env, body: any) {
  const { rows, luckyCoinLimit } = await giftCatalog(env)
  const row = rows.find(r => r.name === body?.row)
  if (!row) throw new HttpError(400, 'Choose a gift that is in the game data')
  const copies = body.count ?? 1
  if (!Number.isInteger(copies) || copies < 1 || copies > 10) throw new HttpError(400, 'How many: from 1 to 10')
  if (body.route !== 'start' && body.route !== 'now') throw new HttpError(400, 'Choose how to send the gift')
  const coins = (row.items.lucky_coin ?? 0) * copies
  if (luckyCoinLimit !== null && coins >= luckyCoinLimit) {
    throw new HttpError(400, `The game takes currencies away from players with ${luckyCoinLimit} or more lucky coins. Send less, or raise the lucky coin safety limit first`)
  }
  const note = text(body.note ?? '', 200, 'Note')
  const everyone = body.account === 'all'
  if (!everyone) {
    const player = await findPlayer(env, String(body.account ?? ''))
    if (player.banned || !player.approved) throw new HttpError(400, 'This player cannot log in, so a gift would never arrive')
  }
  const detail = `${copies} x ${row.name} (${describeItems(row.items)}), ${body.route === 'start' ? 'next game start' : 'mailbox'}${everyone ? ', all players' : ''}`
  const [sent] = await env.db.batch([giftStatement(env, everyone ? 'all' : body.account, row, copies, body.route as GiftRoute, note),
    logEntry(env, 'Gave a gift', everyone ? null : body.account, detail)])
  return { queued: sent.length }
}

async function withdrawGift(env: Env, id: number) {
  // Once the game was offered a gift, it may hold it already.
  const open = 'FROM gifts WHERE id = ? AND listed IS NULL'
  const [, gone] = await env.db.batch([
    { sql: `INSERT INTO admin_log (at, action, account_id, detail) SELECT ?, 'Withdrew a gift', account_id, row_name ${open}`, params: [env.now(), id] },
    { sql: `DELETE ${open} RETURNING id`, params: [id] },
  ])
  if (!gone.length) throw new HttpError(409, 'The game has this gift already, so it cannot be withdrawn')
  return {}
}

// ---- Settings

async function showSettings(env: Env) {
  const settings = await loadSettings(env.db)
  const presets = Object.entries(PRESETS).map(([name, { label, help }]) => ({
    name, label, help, changes: Object.entries(presetValues(name)).filter(([key, value]) => settings[key as SettingKey] !== value),
  }))
  return { settings: SETTINGS.map(def => ({ ...def, value: settings[def.key] })), presets }
}

/** Checks all values first and names each field that is wrong, then saves and logs in one step. */
async function changeSettings(env: Env, changes: unknown, action: string): Promise<Response> {
  if (typeof changes !== 'object' || changes === null || Array.isArray(changes)) throw new HttpError(400, 'No settings were sent')
  const old = await loadSettings(env.db)
  const errors: Record<string, string> = {}, values: Record<string, SettingValue> = {}
  for (const [key, raw] of Object.entries(changes)) {
    try {
      const value = parseSetting(key, raw)
      if (value !== old[key as SettingKey]) values[key] = value
    } catch (error) { errors[key] = (error as Error).message }
  }
  const all = { ...old, ...values }
  const end = Date.parse(all.arena_season_start) / 1000 + 20 * 3600 + all.arena_season_count * all.arena_turns * all.arena_turn_hours * 3600
  if (end > 0x7fffffff) errors.arena_season_count = 'The last season must end before 2038. Use fewer or shorter seasons'
  if (Object.keys(errors).length) return json({ message: 'Nothing was saved. Correct the marked settings', errors }, 400)
  const label = (key: string) => SETTINGS.find(s => s.key === key)!.label
  const detail = Object.entries(values).map(([key, value]) =>
    key === 'invite_code' ? `${label(key)} changed` : `${label(key)}: ${old[key as SettingKey]} to ${value}`).join('; ')
  if (detail) await saveSettings(env.db, values, env.now(), [logEntry(env, action, null, detail)])
  return json({ changed: Object.keys(values) })
}

// ---- Arena

async function arena(env: Env, url: URL) {
  const seasons = await loadSeasons(env).catch(() => []), now = env.now(), current = currentTurn(seasons, now)
  const played = await env.db.all<{ level: string; players: number }>(
    `SELECT s.level, SUM(a.kind = 'player') AS players FROM scores s JOIN accounts a ON a.id = s.account_id GROUP BY s.level ORDER BY MAX(s.updated) DESC LIMIT 100`)
  const asked = url.searchParams.get('turn') ?? ''
  const turn = /^[\w-]{1,100}$/.test(asked) ? asked : current?.id ?? played[0]?.level ?? null
  const [scores, boards, bots] = await Promise.all([
    env.db.all(`SELECT s.points, s.updated, a.name, a.support_id, a.kind, a.banned FROM scores s JOIN accounts a ON a.id = s.account_id
                WHERE s.level = ? ORDER BY s.points DESC, a.id LIMIT 100`, [turn]),
    env.db.all(`SELECT b.id, b.league, b.created, a.name, a.support_id, (SELECT COUNT(*) FROM board_members m WHERE m.board_id = b.id) AS members,
                  (SELECT s.points FROM scores s WHERE s.level = b.event_id AND s.account_id = b.owner_id) AS points
                FROM boards b JOIN accounts a ON a.id = b.owner_id WHERE b.event_id = ? ORDER BY points DESC, b.id LIMIT 100`, [turn]),
    count(env, `accounts WHERE kind = 'bot'`),
  ])
  return { now, seasons, current, played, highest: env.settings.max_round_score, turn, scores, boards, bots, bots_enabled: env.settings.bots_enabled }
}

async function resetBoard(env: Env, id: string) {
  const board = await env.db.get(`SELECT b.event_id, b.owner_id, a.name FROM boards b JOIN accounts a ON a.id = b.owner_id WHERE b.id = ?`, [id])
  if (!board) throw new HttpError(404, 'This leaderboard does not exist any more')
  await env.db.batch([
    // Bots keep their score, because other boards of this round show the same bots.
    { sql: `DELETE FROM scores WHERE level = ? AND account_id IN
              (SELECT m.account_id FROM board_members m JOIN accounts a ON a.id = m.account_id WHERE m.board_id = ? AND a.kind = 'player')`, params: [board.event_id, id] },
    { sql: 'DELETE FROM boards WHERE id = ?', params: [id] },
    logEntry(env, 'Reset a leaderboard', board.owner_id, [board.name, board.event_id].filter(Boolean).join(', ')),
  ])
  return {}
}

async function readLog(env: Env, url: URL) {
  const page = pageOf(url)
  const entries = await env.db.all(
    `SELECT l.at, l.action, l.detail, a.name, a.support_id FROM admin_log l LEFT JOIN accounts a ON a.id = l.account_id ORDER BY l.id DESC LIMIT ? OFFSET ?`, [PAGE * 2, page * PAGE * 2])
  return { entries, total: await count(env, 'admin_log'), page, size: PAGE * 2 }
}

// ---- Routes

async function api(request: Request, env: Env, url: URL, path: string): Promise<Response> {
  const { method } = request
  const token = await findAdmin(request, env)
  if (method === 'GET' && path === 'session') {
    const stored = storedPassword(env)
    return json({ enabled: !!stored, badHash: !stored && !!env.adminPasswordHash, salt: stored?.salt, rounds: ROUNDS, csrf: token && await csrfToken(token) })
  }
  if (method !== 'GET') checkOrigin(request, env)
  if (method === 'POST' && path === 'login') return login(request, env)
  if (!token) throw new HttpError(401, 'Sign in again')
  if (method !== 'GET' && !sameText(request.headers.get('x-csrf-token') ?? '', await csrfToken(token))) throw new HttpError(403, 'This page is out of date. Load it again')

  const [area, id, action] = path.split('/')
  if (method === 'GET') switch (path) {
    case 'overview': return json(await overview(env))
    case 'players': return json(await listPlayers(env, url))
    case 'gifts': return json(await listGifts(env, url))
    case 'gift-rows': return json(await giftCatalog(env))
    case 'settings': return json(await showSettings(env))
    case 'arena': return json(await arena(env, url))
    case 'log': return json(await readLog(env, url))
    case 'rules.json': {
      const response = new Response(JSON.stringify(dataSettings(env.settings), null, 1) + '\n', { headers: { 'Content-Type': 'application/json' } })
      response.headers.set('Content-Disposition', 'attachment; filename="rules.json"')
      return response
    }
  }
  const body = method === 'GET' ? null : await readJson(request)
  if (method === 'POST') {
    if (path === 'logout') {
      await env.db.run('DELETE FROM admin_sessions WHERE token_hash = ?', [await sessionHash(env, token)])
      const response = json({})
      response.headers.append('Set-Cookie', setCookie(env, 'epic_admin', '', 0))
      return response
    }
    if (path === 'gifts') return json(await sendGift(env, body))
    if (path === 'settings') return changeSettings(env, body?.changes, 'Changed settings')
    if (path === 'preset') {
      if (typeof body?.name !== 'string' || !Object.hasOwn(PRESETS, body.name)) throw new HttpError(400, 'Unknown preset')
      return changeSettings(env, presetValues(body.name), `Applied the preset ${PRESETS[body.name as keyof typeof PRESETS].label}`)
    }
    if (path === 'players/waiting/delete') return json(await deleteWaiting(env))
    if (area === 'players' && id && !action) return json(await changePlayer(env, id, body))
    if (area === 'gifts' && /^\d{1,15}$/.test(id) && action === 'withdraw') return json(await withdrawGift(env, Number(id)))
    if (area === 'boards' && id && action === 'reset') return json(await resetBoard(env, id))
  }
  if (method === 'DELETE' && area === 'players' && id && !action) return json(await deletePlayer(env, id, body))
  throw new HttpError(404, 'Not found')
}

export async function handleAdmin(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url)
  const nonce = randomToken(16)
  let response: Response
  if (url.pathname.startsWith('/admin/api/')) {
    try { response = await api(request, env, url, url.pathname.slice('/admin/api/'.length)) } catch (error) {
      if (!(error instanceof HttpError)) throw error
      response = json({ message: error.message }, error.status)
    }
  } else if (url.pathname === '/admin' && (request.method === 'GET' || request.method === 'HEAD')) {
    response = new Response(request.method === 'HEAD' ? null : adminPage(nonce), { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
  } else response = json({ message: 'Not found' }, 404)
  for (const [name, value] of Object.entries({
    'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'`,
    'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Opener-Policy': 'same-origin', 'X-Frame-Options': 'DENY',
  })) response.headers.set(name, value)
  return response
}
