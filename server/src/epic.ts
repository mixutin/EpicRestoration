import { allowAttempt, createSession, findSession } from './auth.ts'
import { readBytes, reply } from './http.ts'
import type { Env } from './platform.ts'
import { concat, decode, getBytes, getInt, getString, int, msg, str } from './proto.ts'
import { turnAccepts } from './season.ts'

const NOT_FOUND = 4, DATABASE_ERROR = 5, SUCCESS = 7, INVALID_TOKEN = 9
const LOGINS_PER_MINUTE = 20

/** The number of the response message inside BaseResponseDto. The game ignores answers with a wrong one. */
const WRAPPERS: Record<string, number> = {
  'GET auth': 108, 'POST pvp/score': 103, 'GET pvp/leaderboard': 106,
  'POST event/score': 101, 'GET event/leaderboard': 106, 'GET event/boss': 100, 'POST event/boss': 102,
}

interface Answer { result: number; fields?: Uint8Array[] }

/** Field order as in the game's own writer: message, server time, result. */
export function encodeResponse(wrapper: number, answer: Answer, now: number): Uint8Array<ArrayBuffer> {
  return concat([msg(wrapper, ...answer.fields ?? []), int(93, now), int(200, answer.result)])
}

export function member(id: string, cheater: number): Uint8Array {
  return msg(1, str(1, id), int(2, cheater))
}

/** Always status 200: the game cannot read the result code of an HTTP error. */
export async function handleEpic(request: Request, env: Env, url: URL, call: string): Promise<Response | null> {
  const route = `${request.method} ${call}`
  const wrapper = Object.hasOwn(WRAPPERS, route) ? WRAPPERS[route] : null
  if (wrapper === null) return null
  let answer: Answer
  try {
    if (route === 'GET auth') answer = await authenticate(request, env)
    else if (route === 'POST pvp/score') answer = await addScore(request, env)
    else if (route === 'GET pvp/leaderboard') answer = await readBoard(request, env, url)
    else answer = { result: route === 'POST event/boss' ? SUCCESS : NOT_FOUND } // events are not built yet
  } catch (error) {
    console.error(`epic ${route} failed: ${(error as Error).name}`)
    answer = { result: DATABASE_ERROR }
  }
  return reply(encodeResponse(wrapper, answer, env.now()), 'application/x-protobuf')
}

async function authenticate(request: Request, env: Env): Promise<Answer> {
  const session = await findSession(env, request.headers.get('rovioaccesstoken'), 'access')
  if (!session?.allowed || session.id !== request.headers.get('playerid')) return { result: INVALID_TOKEN }
  if (!await allowAttempt(env, 'epic-auth', LOGINS_PER_MINUTE, 60, session.id)) return { result: DATABASE_ERROR }
  return { result: SUCCESS, fields: [str(90, await createSession(env, session.id, 'epic')), str(91, session.support_id)] }
}

async function findPlayer(request: Request, env: Env) {
  const session = await findSession(env, request.headers.get('authtoken'), 'epic')
  return session?.allowed && session.id === request.headers.get('playerid') ? session : null
}

async function addScore(request: Request, env: Env): Promise<Answer> {
  const player = await findPlayer(request, env)
  if (!player) return { result: INVALID_TOKEN }
  let turn: string, score: number, league: number, level: number
  try {
    const body = getBytes(decode(await readBytes(request, 16384)), 103)
    if (!body) return { result: NOT_FOUND }
    const fields = decode(body)
    turn = getString(fields, 1)
    score = getInt(fields, 2)
    level = getInt(fields, 3) || player.level
    league = getInt(fields, 4)
  } catch { return { result: NOT_FOUND } }

  const s = env.settings
  if (score < 1 || score > s.max_score || league < 1 || league > 6) return { result: NOT_FOUND }
  if (!await turnAccepts(env, turn, s.late_score_minutes * 60)) return { result: NOT_FOUND }
  // The same points twice are not a mistake: the game never repeats a result, but two objectives can give the same.
  if (!await allowAttempt(env, 'score', s.results_per_hour, 3600, player.id)) return { result: NOT_FOUND }

  const now = env.now()
  const gained = Math.max(1, Math.round(score * s.score_multiplier))
  const lowest = Math.min(s.bot_score_min, s.bot_score_max), highest = Math.max(s.bot_score_min, s.bot_score_max)
  const mine = 'b.event_id = ? AND b.owner_id = ?'
  // One transaction. Every step may run again without harm, except adding the points.
  const results = await env.db.batch([
    { sql: 'INSERT INTO boards (id, event_id, owner_id, league, created) VALUES (?, ?, ?, ?, ?) ON CONFLICT (event_id, owner_id) DO NOTHING',
      params: [crypto.randomUUID(), turn, player.id, league, now] },
    { sql: `INSERT OR IGNORE INTO board_members (board_id, account_id) SELECT b.id, b.owner_id FROM boards b WHERE ${mine}`, params: [turn, player.id] },
    { sql: `INSERT OR IGNORE INTO board_members (board_id, account_id)
            SELECT b.id, a.id FROM boards b JOIN accounts a ON a.kind = 'bot' AND a.banned = 0
            WHERE ${mine} AND EXISTS (SELECT 1 FROM storage s WHERE s.account_id = a.id AND s.name = 'publicprofile' AND s.opponent_ok = 1)
              AND NOT EXISTS (SELECT 1 FROM board_members m WHERE m.board_id = b.id AND m.account_id <> b.owner_id)
            ORDER BY ABS(a.level - ?), a.id LIMIT ?`,
      params: [turn, player.id, level, s.bots_enabled ? s.bots_per_board : 0] },
    // A bot has one score per turn, so everyone sees the same number.
    { sql: `INSERT OR IGNORE INTO scores (level, account_id, points, updated)
            SELECT b.event_id, a.id, ? + ABS(RANDOM() % ?), ? FROM boards b JOIN board_members m ON m.board_id = b.id
            JOIN accounts a ON a.id = m.account_id AND a.kind = 'bot' WHERE ${mine}`,
      params: [lowest, highest - lowest + 1, now, turn, player.id] },
    // A total that is above the limit already, because the host lowered it, stays.
    { sql: `INSERT INTO scores (level, account_id, points, updated) VALUES (?, ?, ?, ?)
            ON CONFLICT (level, account_id) DO UPDATE SET points = MAX(scores.points, MIN(scores.points + excluded.points, ?)), updated = excluded.updated`,
      params: [turn, player.id, Math.min(gained, s.max_round_score), now, s.max_round_score] },
    { sql: `SELECT b.id AS board, m.account_id, m.cheater FROM boards b JOIN board_members m ON m.board_id = b.id
            JOIN accounts a ON a.id = m.account_id WHERE ${mine} AND a.banned = 0 ORDER BY m.account_id <> b.owner_id, m.account_id`,
      params: [turn, player.id] },
  ])
  const members = results.at(-1)!
  return { result: SUCCESS, fields: [...members.map(m => member(m.account_id, m.cheater)), str(2, members[0].board)] }
}

async function readBoard(request: Request, env: Env, url: URL): Promise<Answer> {
  const player = await findPlayer(request, env)
  if (!player) return { result: INVALID_TOKEN }
  const board = url.searchParams.get('LeaderboardId') ?? ''
  const members = await env.db.all(
    `SELECT m.account_id, m.cheater FROM board_members m JOIN accounts a ON a.id = m.account_id
     WHERE m.board_id = ? AND a.banned = 0 AND EXISTS (SELECT 1 FROM board_members me WHERE me.board_id = m.board_id AND me.account_id = ?)
     ORDER BY m.account_id <> ?, m.account_id`, [board, player.id, player.id])
  return members.length ? { result: SUCCESS, fields: members.map(m => member(m.account_id, m.cheater)) } : { result: NOT_FOUND }
}
