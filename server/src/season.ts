import type { Env } from './platform.ts'
import { decode, getInt, getString } from './proto.ts'

export const EVENT_FILE = 'live_SerializedEventBalancingDataContainer.bytes'
const TABLE = 'PvPSeasonManagerBalancingData'
interface Season { id: string; start: number; end: number; turns: number }

let cached: { md5: string; seasons: Season[] } | null = null

/** Reads the seasons from the same file the game gets, so both always agree. */
async function loadSeasons(env: Env): Promise<Season[]> {
  const info = await env.files.head(EVENT_FILE)
  if (!info) return []
  if (cached?.md5 === info.md5) return cached.seasons
  const file = await env.files.get(EVENT_FILE)
  if (!file) return []
  const plain = file.pipeThrough(new DecompressionStream('gzip') as ReadableWritablePair<Uint8Array, Uint8Array>)
  const container = decode(new Uint8Array(await new Response(plain as BodyInit).arrayBuffer()))
  const seasons: Season[] = []
  for (const field of container.filter(f => f.tag === 1)) {
    const entry = decode(field.value as Uint8Array)
    if (!getString(entry, 1).endsWith('.' + TABLE)) continue
    for (const row of decode(entry.find(f => f.tag === 2)!.value as Uint8Array)) {
      const season = decode(row.value as Uint8Array)
      seasons.push({ id: getString(season, 1), start: getInt(season, 2), end: getInt(season, 3), turns: getInt(season, 4) })
    }
  }
  cached = { md5: info.md5, seasons }
  return seasons
}

/** True while this turn runs, or ended at most `grace` seconds ago. */
export async function turnAccepts(env: Env, turnId: string, grace: number): Promise<boolean> {
  const match = /^([\w-]{1,80})_turn_(\d{2,3})$/.exec(turnId)
  if (!match) return false
  const turn = Number(match[2])
  const season = (await loadSeasons(env)).find(s => s.id === match[1])
  if (!season || turn < 1 || turn > season.turns) return false
  // The game divides with whole numbers here.
  const length = Math.floor((season.end - season.start) / season.turns)
  const start = season.start + (turn - 1) * length
  return env.now() >= start && env.now() < start + length + grace
}
