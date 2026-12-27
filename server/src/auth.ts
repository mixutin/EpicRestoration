import { HttpError } from './http.ts'
import type { Env } from './platform.ts'

export type SessionKind = 'access' | 'refresh' | 'epic'
export const LIFETIME: Record<SessionKind, number> = { access: 7 * 86400, refresh: 180 * 86400, epic: 30 * 86400 }

export interface Account { id: string; level: number; power: number | null; support_id: string }

export function toHex(bytes: ArrayBuffer | Uint8Array): string {
  return Array.from(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('')
}

export function randomToken(bytes = 32): string {
  return toHex(crypto.getRandomValues(new Uint8Array(bytes)))
}

export async function sha256(text: string): Promise<string> {
  return toHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
}

/** Compares without revealing where two strings differ. */
export function sameText(a: string, b: string): boolean {
  let diff = a.length ^ b.length
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i % (b.length || 1))
  return diff === 0
}

/** Sessions of one kind that a player can have. Older ones end, so nobody can fill the database. */
const MAX_SESSIONS = 10

export async function createSession(env: Env, accountId: string, kind: SessionKind): Promise<string> {
  const token = randomToken()
  await env.db.batch([
    { sql: 'INSERT INTO sessions (token_hash, account_id, kind, expires) VALUES (?, ?, ?, ?)', params: [await sha256(token), accountId, kind, env.now() + LIFETIME[kind]] },
    { sql: `DELETE FROM sessions WHERE rowid IN
              (SELECT rowid FROM sessions WHERE account_id = ? AND kind = ? ORDER BY expires DESC, rowid DESC LIMIT -1 OFFSET ?)`, params: [accountId, kind, MAX_SESSIONS] },
  ])
  return token
}

/** The account behind a token. `allowed` is false when it is banned or not approved yet. */
export async function findSession(env: Env, token: string | null, kind: SessionKind): Promise<(Account & { allowed: boolean }) | null> {
  if (!token || token.length > 200) return null
  const row = await env.db.get<Account & { banned: number; approved: number }>(
    `SELECT a.id, a.level, a.power, a.support_id, a.banned, a.approved FROM sessions s JOIN accounts a ON a.id = s.account_id
     WHERE s.token_hash = ? AND s.kind = ? AND s.expires > ?`, [await sha256(token), kind, env.now()])
  return row && { id: row.id, level: row.level, power: row.power, support_id: row.support_id, allowed: !row.banned && !!row.approved }
}

export async function requirePlayer(request: Request, env: Env): Promise<Account> {
  const session = await findSession(env, request.headers.get('x-access-token'), 'access')
  if (!session) throw new HttpError(401, 'log in again')
  // Not 401, which makes the game log in again and again. Not 404 either, which would look like an empty save.
  if (!session.allowed) throw new HttpError(403, 'this account cannot use this server')
  return session
}

/** Counts one attempt. False when this client, or the given account, has made too many in the current window. */
export async function allowAttempt(env: Env, action: string, max: number, seconds: number, who = clientGroup(env.clientIp)): Promise<boolean> {
  // Named by its end, so that login() can delete every old window without knowing its length.
  const window = (Math.floor(env.now() / seconds) + 1) * seconds
  const [rows] = await env.db.batch([{
    sql: `INSERT INTO rate_limits (key, window, count) VALUES (?, ?, 1) ON CONFLICT (key) DO UPDATE SET
          count = CASE WHEN rate_limits.window = excluded.window THEN rate_limits.count + 1 ELSE 1 END,
          window = excluded.window RETURNING count`,
    params: [action + ':' + await sha256(who), window],
  }])
  return rows[0].count <= max
}

/** One home usually owns a whole IPv6 /64, so count that as one client. */
function clientGroup(ip: string): string {
  if (!ip.includes(':') || ip.includes('.')) return ip
  const [head, tail] = ip.split('::')
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const full = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right]
  return full.slice(0, 4).map(part => part.replace(/^0+(?=.)/, '').toLowerCase()).join(':')
}

export async function secret(env: Env, name: string): Promise<string> {
  const find = () => env.db.get<{ value: string }>('SELECT value FROM server_secrets WHERE name = ?', [name])
  const found = await find()
  if (found) return found.value
  await env.db.run('INSERT INTO server_secrets (name, value) VALUES (?, ?) ON CONFLICT (name) DO NOTHING', [name, randomToken()])
  return (await find())!.value
}

export async function hmac(key: string, text: string): Promise<string> {
  const encoder = new TextEncoder()
  const imported = await crypto.subtle.importKey('raw', encoder.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return toHex(await crypto.subtle.sign('HMAC', imported, encoder.encode(text)))
}
