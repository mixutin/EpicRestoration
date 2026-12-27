// Invented data only. Nothing here comes from the game.
import { gzipSync } from 'node:zlib'
import { bytes, concat, int, msg, str } from '../src/proto.ts'

export const SEASON = 'pvp_season_test'
const WEEK = 7 * 86400

/** An event file whose turn 1 ended half an hour ago, so turn 2 runs now. */
export function eventFile(now: number): Buffer {
  const start = now - WEEK - 1800
  const row = concat([str(1, SEASON), int(2, start), int(3, start + 10 * WEEK), int(4, 10)])
  const table = (name: string, data: Uint8Array) => msg(1, str(1, `Invented.${name}`), bytes(2, data))
  return gzipSync(concat([table('OtherBalancingData', bytes(1, str(1, 'x'))), table('PvPSeasonManagerBalancingData', bytes(1, row)), str(2, '0001')]))
}

/** Item names of profile(), as a table of game data would hold them. */
export const NAMES = ['bird_a', 'bird_b', 'bird_c', 'banner_a', 'class_a', 'weapon_a', 'shield_a', 'flag_a']

/** `more` goes in front of the rest, for broken variants. */
export function profile(name: string, level: number, options: { indices?: number[]; gear?: number; more?: Uint8Array[] } = {}): string {
  const item = (tag: number, id: string, n: number) => msg(tag, str(1, id), int(2, n), int(3, 1), int(4, 1))
  const bird = (id: string) => msg(3, str(1, id), int(2, level), msg(3, str(1, 'bird_inventory'),
    item(4, 'class_a', 3), item(5, 'weapon_a', options.gear ?? level), item(6, 'shield_a', level)))
  return Buffer.from(concat([
    ...(options.more ?? []),
    msg(2, str(1, 'player_inventory')), bird('bird_a'), bird('bird_b'), bird('bird_c'),
    msg(5, int(1, 0), int(2, 1)), int(7, level), str(8, name), msg(11, str(1, 'banner_a'), int(2, level), msg(3, str(1, 'banner_inventory'), item(14, 'flag_a', level))), int(14, 1),
    ...(options.indices ?? [0, 1, 2]).map(i => int(12, i)),
  ])).toString('base64')
}

/** The same statements as the seed.sql of tools/make_data.py, with invented bots of level 1 to 12. */
export function seedSql(): string {
  return Array.from({ length: 12 }, (_, i) => i + 1).map(n => `
INSERT INTO accounts (id, kind, support_id, name, level, created) VALUES ('bot-${n}', 'bot', 'BOT-${n}', 'Test Bot''s ${n}', ${n}, 1) ON CONFLICT (id) DO UPDATE SET name = excluded.name, level = excluded.level;
INSERT INTO storage (account_id, key, name, value, encoding, hash, opponent_ok, updated) VALUES ('bot-${n}', 'publicprofile', 'publicprofile', '${profile(`Test Bot's ${n}`, n)}', 'SDKv2', 'h${n}', 1, 1) ON CONFLICT (account_id, key) DO UPDATE SET value = excluded.value;`).join('') + '\n'
}

export const TEST_SAVE = { key: 'privateprofile', encoding: 'SDKv2', value: Buffer.from('invented default save').toString('base64') }

/** LZMA with literals only: large, but correct. Node has no LZMA of its own. */
export function packLzma(data: Uint8Array): Buffer {
  const out: number[] = [0x5d, 0, 0, 1, 0, ...new Uint8Array(new Uint32Array([data.length]).buffer), 0, 0, 0, 0]
  const isMatch = new Uint16Array(4).fill(1024), literals = new Uint16Array(8 * 0x300).fill(1024)
  let low = 0, range = 0xffffffff, cache = 0, pending = 1
  const shift = () => {
    if (low < 0xff000000 || low >= 2 ** 32) {
      const carry = low >= 2 ** 32 ? 1 : 0
      for (let next = cache; pending > 0; pending--, next = 0xff) out.push(next + carry & 255)
      cache = Math.floor(low / 2 ** 24) & 255
    }
    pending++
    low = low % 2 ** 24 * 256
  }
  const bit = (table: Uint16Array, index: number, value: number) => {
    const bound = (range >>> 11) * table[index]
    if (value) { low += bound; range -= bound; table[index] -= table[index] >> 5 }
    else { range = bound; table[index] += 2048 - table[index] >> 5 }
    while (range < 2 ** 24) { range = range * 256; shift() }
  }
  data.forEach((byte, at) => {
    bit(isMatch, at & 3, 0)
    const base = (at ? data[at - 1] >> 5 : 0) * 0x300
    for (let node = 1, i = 7; i >= 0; i--) {
      const value = byte >> i & 1
      bit(literals, base + node, value)
      node = node << 1 | value
    }
  })
  for (let i = 0; i < 5; i++) shift()
  return Buffer.from(out)
}

/** The way the game sends "SDKv1": LZMA and Base64 around the Base64 text of the data. */
export const sdk1 = (base64: string): string => packLzma(Buffer.from(base64)).toString('base64')
