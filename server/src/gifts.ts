import { randomToken, requirePlayer, sha256 } from './auth.ts'
import { HttpError, json, reply } from './http.ts'
import { savedBytes } from './lzma.ts'
import { md5 } from './md5.ts'
import type { Env, Statement } from './platform.ts'
import { concat, decode, getInt, getString, int, msg, scan, str, type Field } from './proto.ts'

/**
 * Two ways to bring a gift into the unmodified game, from docs/research/gifts.md. Neither can carry
 * an amount: both name a row of the game data, and that row holds the items.
 *   start  a file per player that the game reads when it starts. The game remembers claimed keys.
 *   now    a mailbox message. The game remembers nothing, so it must never be sent twice.
 */
export type GiftRoute = 'start' | 'now'
export const GIFT_FILE = 'live_CustomMessages.txt'
export const MAIN_FILE = 'live_SerializedBalancingDataContainer_3.0.1.bytes'
const LINK_SECONDS = 86400
/** Saves of players at level 80 have about 50 KB. More would let a crafted save block the server. */
const MAX_SAVE = 700_000, MAX_CLAIMED = 5000, MAX_CLAIMED_SIZE = 300

// ---- Game data

/** Rows of some tables of a balancing file, or null if the file is missing. */
export async function readTables(env: Env, file: string, names: string[]): Promise<Record<string, Field[][]> | null> {
  const body = await env.files.get(file)
  if (!body) return null
  const plain = body.pipeThrough(new DecompressionStream('gzip') as ReadableWritablePair<Uint8Array, Uint8Array>)
  const container = decode(new Uint8Array(await new Response(plain as BodyInit).arrayBuffer()))
  const found: Record<string, Field[][]> = Object.fromEntries(names.map(name => [name, []]))
  for (const field of container) {
    if (field.tag !== 1) continue
    const entry = decode(field.value as Uint8Array)
    const name = names.find(n => getString(entry, 1).endsWith('.' + n))
    const data = entry.find(f => f.tag === 2)
    if (name && data) found[name] = decode(data.value as Uint8Array).map(row => decode(row.value as Uint8Array))
  }
  return found
}

export interface GiftRow { name: string; items: Record<string, number>; needs: { type: number; name: string }[] }
interface Catalog { rows: GiftRow[]; luckyCoinLimit: number | null }
/** `names` are the birds, banners and equipment that the game knows. */
interface GameData { catalog: Catalog; names: string[] }
/** Change this when GameData changes, so that a stored older version is not used. */
const CACHE_FORMAT = '2:'
let cached: { md5: string; data: GameData; names: Set<string> } | null = null

const NAMED = ['BirdBalancingData', 'BannerBalancingData', 'ClassItemBalancingData', 'EquipmentBalancingData', 'BannerItemBalancingData']

function remember(md5: string, data: GameData) {
  cached = { md5, data, names: new Set(data.names) }
  return cached
}

/** The gifts that the game data of this server really holds. */
export async function giftCatalog(env: Env): Promise<Catalog> {
  return (await gameData(env))?.data.catalog ?? { rows: [], luckyCoinLimit: null }
}

/**
 * Null until the admin page has opened the gifts of this game file. A game that saves must not
 * wait for the unpacking, which the free Cloudflare plan could stop each time.
 */
export async function knownNames(env: Env): Promise<Set<string> | null> {
  const names = (await gameData(env, false))?.names
  return names?.size ? names : null
}

async function gameData(env: Env, unpack = true): Promise<typeof cached> {
  const info = await env.files.head(MAIN_FILE)
  if (!info) return null
  if (cached?.md5 === info.md5) return cached
  // Unpacking the file takes more than the 10 ms of CPU time of the free Cloudflare plan, so do it once per file.
  const stored = await env.db.get<{ value: string }>('SELECT value FROM gift_catalog WHERE md5 = ?', [CACHE_FORMAT + info.md5])
  if (stored) return remember(info.md5, JSON.parse(stored.value))
  if (!unpack) return null
  const tables = await readTables(env, MAIN_FILE, ['CustomMessageBalancingData', 'GameConstantsBalancingData', ...NAMED])
  const rows: GiftRow[] = []
  for (const row of tables?.CustomMessageBalancingData ?? []) {
    const parts = (tag: number) => row.filter(f => f.tag === tag).map(f => decode(f.value as Uint8Array))
    const name = getString(row, 1)
    const items = parts(4).map(e => [getString(e, 1), getInt(e, 2)] as const)
    if (!/^[\w-]{1,100}$/.test(name) || !items.length || !items.every(([, amount]) => amount > 0)) continue
    rows.push({ name, items: Object.fromEntries(items), needs: parts(8).map(r => ({ type: getInt(r, 1), name: getString(r, 2) })) })
  }
  const limit = tables?.GameConstantsBalancingData.find(row => getString(row, 1) === 'LimeGreenValue')?.find(f => f.tag === 3 && f.wire === 5)
  const raw = limit?.value as Uint8Array | undefined
  const data: GameData = {
    catalog: { rows, luckyCoinLimit: raw ? new DataView(raw.buffer, raw.byteOffset, 4).getFloat32(0, true) : null },
    names: NAMED.flatMap(table => (tables?.[table] ?? []).map(row => getString(row, 1))),
  }
  await env.db.batch([
    { sql: 'DELETE FROM gift_catalog' },
    { sql: 'INSERT INTO gift_catalog (md5, value) VALUES (?, ?)', params: [CACHE_FORMAT + info.md5, JSON.stringify(data)] },
  ])
  return remember(info.md5, data)
}

/** Queues `count` gifts for one player, or for every player with the account "all". */
export function giftStatement(env: Env, account: string, row: GiftRow, count: number, route: GiftRoute, note: string): Statement {
  return {
    sql: `INSERT INTO gifts (key, account_id, row_name, items, route, note, created)
          SELECT 'gift-' || lower(hex(randomblob(10))), a.id, ?, ?, ?, ?, ? FROM accounts a, json_each(?)
          WHERE a.kind = 'player' AND a.approved = 1 AND a.banned = 0 AND (? = 'all' OR a.id = ?) RETURNING id`,
    params: [row.name, JSON.stringify(row.items), route, note || null, env.now(), JSON.stringify(Array(count).fill(0)), account, account],
  }
}

// ---- Route "start": one text file per player

/** Replaces the entry of the gift file in an asset list with the player's own file. */
export async function addGiftFile(request: Request, env: Env, response: Response): Promise<Response> {
  if (!response.ok) return response
  const list = await response.clone().json() as { assets: { name: string }[]; failedAssets: string[] }
  if (!list.failedAssets.includes(GIFT_FILE) && !list.assets.some(a => a.name === GIFT_FILE)) return response
  const account = await requirePlayer(request, env)
  const now = env.now()
  // From here on the lines never change or disappear: listing a gift again after removing it could pay twice.
  const [, rows] = await env.db.batch([
    { sql: `UPDATE gifts SET listed = ? WHERE account_id = ? AND route = 'start' AND listed IS NULL`, params: [now, account.id] },
    { sql: `SELECT id, key, row_name FROM gifts WHERE account_id = ? AND route = 'start' ORDER BY id`, params: [account.id] },
  ])
  if (!rows.length) return response
  const data = giftFile(rows), link = randomToken()
  await env.db.batch([
    { sql: 'DELETE FROM gift_files WHERE expires <= ?', params: [now] },
    { sql: 'INSERT INTO gift_files (link_hash, account_id, last_gift, expires) VALUES (?, ?, ?, ?)',
      params: [await sha256(link), account.id, rows.at(-1)!.id, now + LINK_SECONDS] },
  ])
  return json({
    assets: [...list.assets.filter(a => a.name !== GIFT_FILE),
      { name: GIFT_FILE, url: `${env.publicOrigin}/files/gifts/${link}/${GIFT_FILE}`, hash: md5(data), size: data.length }],
    failedAssets: list.failedAssets.filter(name => name !== GIFT_FILE),
  })
}

function giftFile(rows: { key?: string; row_name?: string }[]): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(rows.map(r => `${r.key};${r.row_name}\n`).join(''))
}

/** The game sends no login with a download, so the random link carries the permission. */
export async function serveGiftFile(request: Request, env: Env, link: string): Promise<Response> {
  const file = await env.db.get<{ account_id: string; last_gift: number }>(
    `SELECT f.account_id, f.last_gift FROM gift_files f JOIN accounts a ON a.id = f.account_id
     WHERE f.link_hash = ? AND f.expires > ? AND a.banned = 0 AND a.approved = 1`, [await sha256(link), env.now()])
  if (!file) throw new HttpError(403, 'this link has expired')
  const mine = `account_id = ? AND route = 'start' AND listed IS NOT NULL AND id <= ?`
  const data = giftFile(await env.db.all(`SELECT key, row_name FROM gifts WHERE ${mine} ORDER BY id`, [file.account_id, file.last_gift]))
  const response = reply(data, 'application/octet-stream')
  if (request.method === 'HEAD') return new Response(null, response)
  await env.db.run(`UPDATE gifts SET sent = ? WHERE ${mine} AND sent IS NULL`, [env.now(), file.account_id, file.last_gift])
  return response
}

// ---- Route "now": the mailbox

/** Hands out each waiting message once. A lost answer loses the gift, which is better than paying twice. */
export async function pendingMessages(env: Env, accountId: string): Promise<unknown[]> {
  const now = env.now()
  const [rows] = await env.db.batch([{
    sql: `UPDATE gifts SET listed = ?, sent = ? WHERE sent IS NULL AND id IN
            (SELECT id FROM gifts WHERE account_id = ? AND route = 'now' AND sent IS NULL ORDER BY id LIMIT 20)
          RETURNING id, key, row_name`,
    params: [now, now, accountId],
  }])
  return rows.sort((a, b) => a.id - b.id).map(gift => ({
    cursor: String(gift.id),
    message: { class: 'MessageDataIncoming', id: gift.key, from: 'gift', sender: 'gift', content: giftMessage(gift.key, gift.row_name, now), timestamp: now },
  }))
}

/** Base64 of the game's MessageDataIncoming. The game fails without a sender. */
export function giftMessage(key: string, row: string, now: number): string {
  const sender = msg(3, str(1, 'Mighty Eagle'), str(2, 'gift'), int(7, 1))
  return btoa(String.fromCharCode(...concat([str(1, key), int(2, 10), sender, int(7, now), str(8, row)])))
}

// ---- What the game did with them

/** Which of these gifts, given as "key;row", a save remembers as claimed. Reads nothing else: a save also holds login tokens. */
export function claimedGifts(value: string, encoding: string, gifts: string[]): string[] {
  const open = new Set(gifts), found: string[] = []
  let entries = 0
  for (const entry of scan(savedBytes(value, encoding, MAX_SAVE), 48)) {
    if (++entries > MAX_CLAIMED) throw new Error('too many claimed gifts')
    if (entry.length > MAX_CLAIMED_SIZE) continue
    const fields = decode(entry), gift = `${getString(fields, 1)};${getString(fields, 2)}`
    if (open.delete(gift)) found.push(gift)
  }
  return found
}

/** Looks for claimed gifts in new saves. A few per call, to stay inside the CPU limit of Workers. */
export async function findCollected(env: Env): Promise<void> {
  const open = `g.route = 'start' AND g.sent IS NOT NULL AND g.collected IS NULL`
  const saves = await env.db.all(
    `SELECT s.account_id, s.hash, s.updated FROM storage s WHERE s.name = 'privateprofile' AND EXISTS
       (SELECT 1 FROM gifts g WHERE g.account_id = s.account_id AND ${open} AND g.checked IS NOT s.hash) ORDER BY s.updated LIMIT 3`)
  for (const save of saves) {
    // Marked before the work: if a save makes the runtime stop this request, the next one does not try it again.
    const [[stored], gifts] = await env.db.batch([
      { sql: `SELECT value, encoding FROM storage WHERE account_id = ? AND name = 'privateprofile' AND hash = ?`, params: [save.account_id, save.hash] },
      { sql: `UPDATE gifts AS g SET checked = ?, readable = 0 WHERE account_id = ? AND ${open} RETURNING key || ';' || row_name AS gift`, params: [save.hash, save.account_id] },
    ])
    if (!stored) continue
    let claimed: string[]
    try { claimed = claimedGifts(stored.value, stored.encoding, gifts.map(g => g.gift)) } catch { continue } // shown as "cannot be read"
    await env.db.run(
      `UPDATE gifts AS g SET readable = 1, collected = CASE WHEN key || ';' || row_name IN (SELECT value FROM json_each(?)) THEN ? END
       WHERE account_id = ? AND ${open} AND checked = ?`,
      [JSON.stringify(claimed), save.updated, save.account_id, save.hash])
  }
}
