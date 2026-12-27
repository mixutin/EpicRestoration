import { savedBytes } from './lzma.ts'
import { decode } from './proto.ts'

export interface ProfileCheck { ok: boolean; name: string | null }
const NOT_OK: ProfileCheck = { ok: false, name: null }

/** Real ones have a few KB. */
const MAX_PROFILE = 100_000
const MAX_LEVEL = 99, MAX_MASTERY = 100, MAX_LEAGUE = 6
/** The game calls an opponent a cheater if weapons are more than this above the level of the bird. */
const GEAR_MARGIN = 2

// PublicPlayerData, from tools/abe_schema.json. s: text, i: int, u: uint, f: float, or another message.
type Shape = { [tag: number]: 's' | 'i' | 'u' | 'f' | Shape }
type Message = { [tag: number]: any[] }
const ITEM: Shape = { 1: 's', 2: 'i', 3: 'i', 4: 'i', 5: 'i' }
const BASIC: Shape = { ...ITEM, 6: 'i' }
const EQUIPMENT: Shape = { ...ITEM, 5: { 1: 's', 2: 'i' }, 6: 'i', 7: 'i', 8: 'i', 9: 'f', 10: 'i' }
const INVENTORY: Shape = {
  1: 's', 2: BASIC, 3: BASIC, 4: { ...ITEM, 6: 'f' }, 5: EQUIPMENT, 6: EQUIPMENT, 7: ITEM, 8: ITEM, 9: ITEM, 10: BASIC, 11: { 1: 's', 2: 'i' },
  12: { ...ITEM, 6: 's' }, 13: ITEM, 14: { ...ITEM, 6: 'i', 7: 'i', 8: 'f', 9: 'i', 10: 'i' }, 15: BASIC, 16: BASIC, 17: ITEM,
}
const HOTSPOT: Shape = { 1: 's', 2: 'i', 3: 'i', 4: { 1: 'i', 2: 'i', 3: 'i' }, 5: 'i', 6: 'i', 7: 'i', 8: 'i', 9: 'i' }
const BOSS_TEAM: Shape = { 1: 's', 2: 'i', 3: 'f', 4: 'f', 5: 's', 6: 'u' }
const PROFILE: Shape = {
  1: 's', 2: INVENTORY, 3: { 1: 's', 2: 'i', 3: INVENTORY, 4: 'i' },
  4: { 1: 's', 2: { 1: 's', 2: 'i', 3: HOTSPOT, 4: 'i' }, 3: 'i', 4: HOTSPOT, 5: 'i', 6: 'u' },
  5: { 1: 'i', 2: 'i' }, 6: 'u', 7: 'i', 8: 's', 9: 's', 10: 's', 11: { 1: 's', 2: 'i', 3: INVENTORY }, 12: 'i', 13: 'i', 14: 'i',
  15: { 1: 's', 2: 'i', 3: 'i' },
  16: { 1: 's', 2: 'u', 3: BOSS_TEAM, 4: BOSS_TEAM, 5: 'i', 6: 'i', 7: 'i', 8: 'i', 9: 'i', 10: 'f', 11: { 1: 's', 2: 'u' } }, 17: 'f',
}

/** Reads every nested message, so that nothing the game would fail on is left. Skips unknown fields, as the game does. */
function read(bytes: Uint8Array, shape: Shape): Message {
  const message: Message = {}
  for (const { tag, wire, value } of decode(bytes)) {
    const kind = shape[tag]
    if (!kind) continue
    let result: unknown
    if (kind === 'i' || kind === 'u') {
      if (typeof value !== 'bigint') throw new Error('expected a number')
      const n = Number(BigInt.asIntN(64, value))
      if (kind === 'i' ? n !== (n | 0) : n !== n >>> 0) throw new Error('number out of range')
      result = n
    } else if (kind === 'f') {
      if (wire !== 5) throw new Error('expected a float')
      result = value
    } else {
      if (wire !== 2) throw new Error('expected bytes')
      result = kind === 's' ? new TextDecoder('utf-8', { fatal: true }).decode(value as Uint8Array) : read(value as Uint8Array, kind)
    }
    (message[tag] ??= []).push(result)
  }
  return message
}

/** The game would merge a repeated single field, so a second one could hide something from these checks. */
function one(message: Message, tag: number, missing: any = 0): any {
  if ((message[tag]?.length ?? 0) > 1) throw new Error('repeated field')
  return message[tag]?.[0] ?? missing
}
const between = (n: number, low: number, high: number) => n >= low && n <= high

/**
 * Can this public profile be served as an arena opponent? The game accepts a profile without
 * PvPIndices and then probably crashes, so anything that cannot be read counts as not usable.
 * `names` are the birds and items in the game data, or null if that is not known.
 */
export function checkProfile(value: string, encoding: string, names: Set<string> | null = null): ProfileCheck {
  if (encoding !== 'SDKv1' && encoding !== 'SDKv2') return NOT_OK
  try {
    const profile = read(savedBytes(value, encoding, MAX_PROFILE), PROFILE)
    const name = (one(profile, 8, '') || one(profile, 10, '')).replace(/\p{C}/gu, '').trim().slice(0, 60) || null
    const known = (thing: Message) => /^[\w.-]{1,100}$/.test(one(thing, 1, '')) && (!names || names.has(one(thing, 1)))
    const items = (owner: Message, tag: number, maxLevel: number) => {
      const list: Message[] = one(owner, 3, {})[tag] ?? []
      return list.length > 0 && list.every(item => known(item) && between(one(item, 2), 0, maxLevel))
    }
    const fighter = (owner: Message | undefined): owner is Message => !!owner && known(owner) && between(one(owner, 2), 1, MAX_LEVEL)
    const usable = (index: number) => {
      const bird: Message | undefined = profile[3]?.[index], gear = GEAR_MARGIN + (bird ? one(bird, 2) : 0)
      return fighter(bird) && items(bird, 4, MAX_MASTERY) && items(bird, 5, gear) && items(bird, 6, gear)
    }
    const picks: number[] = profile[12] ?? [], banner: Message | undefined = one(profile, 11, undefined)
    const ok = Object.keys(one(profile, 2, {})).length > 0 && !!profile[5] && fighter(banner) && items(banner, 14, MAX_LEVEL + GEAR_MARGIN)
      && picks.length >= 1 && picks.length <= 3 && picks.every(usable) && new Set(picks).size === picks.length
      && between(one(profile, 7), 1, MAX_LEVEL) && between(one(profile, 13), 0, 1000) && between(one(profile, 14), 0, MAX_LEAGUE)
    return { ok, name }
  } catch { return NOT_OK }
}
