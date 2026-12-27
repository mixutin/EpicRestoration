import type { Db, Statement } from './platform.ts'

interface Base { key: string; group: string; label: string; help: string; appliesTo: 'server' | 'data' }
export type SettingDef = Base & (
  | { type: 'bool'; default: boolean }
  | { type: 'int' | 'number'; default: number; min: number; max: number }
  | { type: 'string'; default: string; maxLength: number }
  | { type: 'choice'; default: string; choices: readonly string[] }
)

/** Defaults are the "classic" preset. "data" settings only change after make_data.py rebuilds the game files. */
export const SETTINGS = [
  { key: 'server_name', type: 'string', default: 'Epic server', maxLength: 60, group: 'Server', appliesTo: 'server',
    label: 'Server name', help: 'Shown on the start page of this server.' },
  { key: 'server_message', type: 'string', default: '', maxLength: 500, group: 'Server', appliesTo: 'server',
    label: 'Message', help: 'A short text for visitors of the start page, for example news or contact details.' },

  { key: 'registration', type: 'choice', default: 'open', choices: ['open', 'invite', 'approval', 'closed'], group: 'Access', appliesTo: 'server',
    label: 'New players', help: 'open: anyone can join. invite: only game copies patched with your invite code. approval: you accept each new player. closed: nobody new. Existing players can always return.' },
  { key: 'invite_code', type: 'string', default: '', maxLength: 32, group: 'Access', appliesTo: 'server',
    label: 'Invite code', help: 'Letters, digits, - and _, at least 8. Friends patch their game with the address https://your-server/i/CODE. The whole address can have at most 39 characters, so keep the code short. An empty code lets nobody in.' },
  { key: 'max_players', type: 'int', default: 50, min: 1, max: 100000, group: 'Access', appliesTo: 'server',
    label: 'Maximum players', help: 'New players are refused when this many exist. Players who wait for approval do not count.' },
  { key: 'new_players_per_hour', type: 'int', default: 5, min: 1, max: 1000, group: 'Access', appliesTo: 'server',
    label: 'New players per hour and address', help: 'Keeps one person from filling the server with invented players. Raise it for a short time if many friends join from the same home.' },

  { key: 'matchmaking', type: 'choice', default: 'bots', choices: ['local', 'bots', 'players'], group: 'Arena', appliesTo: 'server',
    label: 'Arena opponents', help: 'local: the game invents its own opponent. bots: opponents from your bot list. players: saved teams of other players, then bots. If nobody fits, the game invents one.' },
  { key: 'bots_enabled', type: 'bool', default: true, group: 'Arena', appliesTo: 'server',
    label: 'Bots', help: 'Use bots as opponents and on leaderboards. Without bots the game shows an empty leaderboard, because it needs at least two entries.' },
  { key: 'bots_per_board', type: 'int', default: 9, min: 1, max: 24, group: 'Arena', appliesTo: 'server',
    label: 'Bots per leaderboard', help: 'How many bots join each new leaderboard. Boards that exist already do not change.' },
  { key: 'bot_score_min', type: 'int', default: 500, min: 0, max: 1000000, group: 'Arena', appliesTo: 'server',
    label: 'Lowest bot score', help: 'Bots get a random score between the lowest and highest value when they first appear in a week.' },
  { key: 'bot_score_max', type: 'int', default: 20000, min: 0, max: 1000000, group: 'Arena', appliesTo: 'server',
    label: 'Highest bot score', help: 'See lowest bot score. The original values are not known.' },
  { key: 'score_multiplier', type: 'number', default: 1, min: 0.1, max: 10, group: 'Arena', appliesTo: 'server',
    label: 'Score multiplier', help: 'Arena points are multiplied by this on the leaderboard. The game itself still counts the normal points.' },

  { key: 'max_score', type: 'int', default: 100000, min: 1, max: 10000000, group: 'Limits', appliesTo: 'server',
    label: 'Highest score per battle', help: 'A larger result is refused as impossible. The check happens before the multiplier.' },
  { key: 'max_round_score', type: 'int', default: 1000000, min: 1, max: 2000000000, group: 'Limits', appliesTo: 'server',
    label: 'Highest score per round', help: 'A leaderboard total stops growing here. The arena page marks players who reached it.' },
  { key: 'results_per_hour', type: 'int', default: 60, min: 1, max: 1000, group: 'Limits', appliesTo: 'server',
    label: 'Results per hour', help: 'How many results count for one player in an hour. Battles and daily objectives each send their own, sometimes at the same moment.' },
  { key: 'late_score_minutes', type: 'int', default: 60, min: 0, max: 1440, group: 'Limits', appliesTo: 'server',
    label: 'Late results (minutes)', help: 'How long a result still counts after its arena week has ended, for battles that cross the change.' },

  // Below: the same keys as SETTINGS in tools/make_data.py, which builds the game files from them.
  { key: 'arena_season_start', type: 'string', default: '2026-12-20', maxLength: 10, group: 'Arena season', appliesTo: 'data',
    label: 'First season starts', help: 'Date as YYYY-MM-DD. The season starts at 20:00 UTC. It must be in the past, or the arena stays closed until then.' },
  { key: 'arena_season_count', type: 'int', default: 1, min: 1, max: 40, group: 'Arena season', appliesTo: 'data',
    label: 'Number of seasons', help: 'Seasons that follow each other. The arena closes after the last one, until you build new data.' },
  { key: 'arena_turns', type: 'int', default: 10, min: 1, max: 52, group: 'Arena season', appliesTo: 'data',
    label: 'Rounds per season', help: 'Each round has its own leaderboard and reward. The original seasons had 10 to 14.' },
  { key: 'arena_turn_hours', type: 'int', default: 168, min: 1, max: 336, group: 'Arena season', appliesTo: 'data',
    label: 'Length of a round (hours)', help: '168 hours is one week, as in the original.' },
  { key: 'arena_refresh_hour', type: 'int', default: 20, min: 0, max: 23, group: 'Arena season', appliesTo: 'data',
    label: 'Daily refresh hour', help: 'Hour of the day when arena energy and objectives are renewed.' },
  { key: 'arena_new_opponent_minutes', type: 'int', default: 20, min: 1, max: 1440, group: 'Arena rules', appliesTo: 'data',
    label: 'New opponent after (minutes)', help: 'The game looks for another opponent after this time.' },
  { key: 'arena_power_limit', type: 'int', default: 150, min: 100, max: 1000, group: 'Arena rules', appliesTo: 'data',
    label: 'Opponent power limit', help: 'Allows opponents up to (100 + this) / 200 times your own team power: 150 is 1.25 times, 300 is 2 times. Raise it so that friends of different levels can meet.' },
  { key: 'arena_promoted_players', type: 'int', default: 5, min: 1, max: 24, group: 'Arena rules', appliesTo: 'data',
    label: 'Promoted players', help: 'Everyone up to this rank moves up one league after a round.' },
  { key: 'arena_unlock', type: 'choice', default: 'original', choices: ['original', 'desert_island', 'cobalt_plateaus', 'pig_castle'], group: 'Arena rules', appliesTo: 'data',
    label: 'Arena opens at', help: 'Story place a player must reach. From latest to earliest: original, desert_island, cobalt_plateaus, pig_castle. An earlier place takes effect the next time the game starts.' },
  { key: 'arena_points_multiplier', type: 'number', default: 1, min: 0.5, max: 10, group: 'Arena rules', appliesTo: 'data',
    label: 'Points per victory', help: 'Multiplies the arena points on the reward wheel after a win.' },
  { key: 'arena_objective_multiplier', type: 'number', default: 1, min: 0.5, max: 10, group: 'Arena rules', appliesTo: 'data',
    label: 'Points per daily objective', help: 'Multiplies the arena points for daily objectives.' },
  { key: 'arena_revive_cost', type: 'int', default: 15, min: 1, max: 1000, group: 'Prices', appliesTo: 'data',
    label: 'Revive in the arena (lucky coins)', help: 'Price to bring your birds back during an arena battle.' },
  { key: 'battle_revive_cost', type: 'int', default: 10, min: 1, max: 1000, group: 'Prices', appliesTo: 'data',
    label: 'Revive in other battles (lucky coins)', help: 'Price to bring all birds back.' },
  { key: 'xp_multiplier', type: 'number', default: 1, min: 0.5, max: 10, group: 'Rewards', appliesTo: 'data',
    label: 'Experience', help: 'Multiplies experience from defeated pigs and the fixed bonus of story battles.' },
  { key: 'coin_multiplier', type: 'number', default: 1, min: 0.5, max: 10, group: 'Rewards', appliesTo: 'data',
    label: 'Coins from pigs', help: 'Multiplies the coins that defeated pigs drop. Other coin rewards do not change.' },
  { key: 'resource_respawn_hours', type: 'int', default: 20, min: 1, max: 168, group: 'Rewards', appliesTo: 'data',
    label: 'Resources return after (hours)', help: 'Waiting time before resource places on the map can be collected again.' },
  { key: 'resource_amount', type: 'int', default: 10, min: 1, max: 100, group: 'Rewards', appliesTo: 'data',
    label: 'Resources per place', help: 'How much one resource place gives.' },
  { key: 'free_gacha_hours', type: 'int', default: 24, min: 1, max: 168, group: 'Rewards', appliesTo: 'data',
    label: 'Free pig machine use every (hours)', help: 'Waiting time between free uses of the golden pig machine.' },
  { key: 'daily_login_calendar', type: 'choice', default: 'standard', choices: ['standard', 'monthly'], group: 'Rewards', appliesTo: 'data',
    label: 'Daily gifts', help: 'standard: only coins, as the game does for months without a calendar. monthly: repeats the varied 2020 calendars for two years from the season start.' },
  { key: 'daily_login_multiplier', type: 'int', default: 1, min: 1, max: 10, group: 'Rewards', appliesTo: 'data',
    label: 'Daily gift amount', help: 'Multiplies coins, lucky coins and friendship essence in the daily gifts.' },
  { key: 'bonus_event', type: 'choice', default: 'none', choices: ['none', 'arena_points', 'arena_shards', 'dungeon', 'golden_pig_machine', 'weekly_rotation'], group: 'Events', appliesTo: 'data',
    label: 'Bonus event', help: 'A bonus that runs during all arena seasons. arena_points: double arena points from battles. arena_shards: 5 shards for completing all arena objectives. dungeon: double coins from dungeon reward wheels. golden_pig_machine: the rainbow bar fills twice as fast. weekly_rotation: one after the other.' },
  { key: 'lucky_coin_limit', type: 'int', default: 50000, min: 50000, max: 10000000, group: 'Limits', appliesTo: 'data',
    label: 'Lucky coin safety limit', help: 'When the game starts with this many lucky coins, it can treat the player as a cheater and take away currencies. Raise it before you give out large amounts.' },
] as const satisfies readonly SettingDef[]

type Def = (typeof SETTINGS)[number]
export type SettingKey = Def['key']
type ValueOf<D> = D extends { choices: readonly (infer C)[] } ? C
  : D extends { type: 'bool' } ? boolean : D extends { type: 'string' } ? string : number
export type Settings = { [D in Def as D['key']]: ValueOf<D> }
export type SettingValue = string | number | boolean

export const PRESETS: Record<'classic' | 'friends' | 'solo', { label: string; help: string; values: Partial<Settings> }> = {
  classic: { label: 'Classic', help: 'The original rules, as far as they are known.', values: {} },
  friends: { label: 'Friends', help: 'A private group: you approve new players and friends meet in the arena.',
    values: { registration: 'approval', matchmaking: 'players', bots_per_board: 5, late_score_minutes: 180,
      arena_season_count: 5, arena_power_limit: 300, daily_login_calendar: 'monthly', bonus_event: 'weekly_rotation', lucky_coin_limit: 1000000 } },
  solo: { label: 'Solo', help: 'One player against bots with modest scores, faster progress and an earlier arena.',
    values: { matchmaking: 'bots', bots_enabled: true, bots_per_board: 14, bot_score_min: 200, bot_score_max: 10000, late_score_minutes: 1440,
      arena_season_count: 5, arena_unlock: 'cobalt_plateaus', xp_multiplier: 2, coin_multiplier: 2, resource_respawn_hours: 10, daily_login_calendar: 'monthly', bonus_event: 'weekly_rotation', lucky_coin_limit: 1000000 } },
}
/** Presets change rules. They leave these groups alone unless a preset names a key itself. */
const KEPT_GROUPS = ['Server', 'Access']
/** A preset must not move a season that is running. */
const KEPT_KEYS = ['arena_season_start']

export function defaultSettings(): Settings {
  return Object.fromEntries(SETTINGS.map(s => [s.key, s.default])) as Settings
}

function isDate(text: string): boolean {
  const time = /^20(2[1-9]|3[0-5])-\d\d-\d\d$/.test(text) ? Date.parse(text) : NaN
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(text)
}

/** Checks a value of the right JSON type, or form text. Throws an Error with a message for the host. */
export function parseSetting(key: string, raw: unknown): SettingValue {
  const def = (SETTINGS as readonly SettingDef[]).find(s => s.key === key)
  if (!def) throw new Error('Unknown setting')
  const bad = (what: string) => new Error(`${def.label}: ${what}`)
  switch (def.type) {
    case 'bool':
      if (raw === true || raw === 'true' || raw === '1' || raw === 'on') return true
      if (raw === false || raw === 'false' || raw === '0' || raw === '') return false
      throw bad('must be on or off')
    case 'choice':
      if (typeof raw === 'string' && def.choices.includes(raw)) return raw
      throw bad(`must be one of ${def.choices.join(', ')}`)
    case 'string': {
      if (typeof raw !== 'string') throw bad('must be text')
      const text = raw.trim()
      if (text.length > def.maxLength) throw bad(`at most ${def.maxLength} characters`)
      if (key === 'invite_code' && text && !/^[A-Za-z0-9_-]{8,}$/.test(text)) throw bad('use at least 8 letters, digits, - or _')
      if (key === 'arena_season_start' && !isDate(text)) throw bad('must be a date from 2021 to 2035, like 2026-12-20')
      return text
    }
    default: {
      const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() ? Number(raw) : NaN
      if (!Number.isFinite(n) || (def.type === 'int' && !Number.isInteger(n))) throw bad('must be a number')
      if (n < def.min || n > def.max) throw bad(`must be from ${def.min} to ${def.max}`)
      return n
    }
  }
}

export async function loadSettings(db: Db): Promise<Settings> {
  const settings: Record<string, SettingValue> = defaultSettings()
  for (const { key, value } of await db.all<{ key: string; value: string }>('SELECT key, value FROM settings')) {
    try { settings[key] = parseSetting(key, JSON.parse(value)) } catch { /* a removed setting or old value: keep the default */ }
  }
  return settings as Settings
}

function store(key: string, value: SettingValue, now: number): Statement {
  const def = SETTINGS.find(s => s.key === key)!
  return value === def.default
    ? { sql: 'DELETE FROM settings WHERE key = ?', params: [key] }
    : { sql: 'INSERT INTO settings (key, value, updated) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated = excluded.updated',
        params: [key, JSON.stringify(value), now] }
}

/** Checks everything first, then saves all or nothing, together with the `extra` statements. */
export async function saveSettings(db: Db, changes: Record<string, unknown>, now: number, extra: Statement[] = []): Promise<void> {
  const statements = Object.entries(changes).map(([key, raw]) => store(key, parseSetting(key, raw), now))
  if (statements.length) await db.batch([...statements, ...extra])
}

/** Every value that a preset sets, also those it only returns to the default. */
export function presetValues(name: string): Partial<Settings> {
  if (!Object.hasOwn(PRESETS, name)) throw new Error('Unknown preset')
  const rules = Object.fromEntries(SETTINGS.filter(s => !KEPT_GROUPS.includes(s.group) && !KEPT_KEYS.includes(s.key)).map(s => [s.key, s.default]))
  return { ...rules, ...PRESETS[name as keyof typeof PRESETS].values }
}

export async function applyPreset(db: Db, name: string, now: number): Promise<void> {
  await saveSettings(db, presetValues(name), now)
}

/** The content of a file for "make_data.py --settings". */
export function dataSettings(settings: Settings): Partial<Settings> {
  return Object.fromEntries(SETTINGS.filter(s => s.appliesTo === 'data').map(s => [s.key, settings[s.key]])) as Partial<Settings>
}
