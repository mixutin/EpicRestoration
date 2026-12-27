import { handleAdmin } from './admin.ts'
import { requirePlayer } from './auth.ts'
import { handleEpic } from './epic.ts'
import { addGiftFile, GIFT_FILE, serveGiftFile } from './gifts.ts'
import { HttpError, json } from './http.ts'
import { hasLocalHost, isLocal, type Env } from './platform.ts'
import * as rovio from './rovio.ts'

export async function handle(request: Request, env: Env): Promise<Response> {
  const started = Date.now()
  const url = new URL(request.url)
  let path = url.pathname, invite = ''
  // An invited friend's game uses https://server/i/CODE as its server address.
  const invited = /^\/i\/([\w-]{1,32})(\/.*)$/.exec(path)
  if (invited) [, invite, path] = invited

  if (env.logShapes) await logShape(request)
  let response: Response
  try {
    response = await route(request, env, url, path, invite)
  } catch (error) {
    if (error instanceof HttpError) response = json({ message: error.message }, error.status)
    else {
      // Without the message, which could quote parts of a request.
      const frames = ((error as Error).stack ?? '').split('\n').filter(line => /^\s+at /.test(line)).slice(0, 4)
      console.error([`error: ${(error as Error).name}`, ...frames].join('\n'))
      response = json({ message: 'server error' }, 500)
    }
  }
  const size = (headers: Headers) => headers.get('content-length') ?? '-'
  console.log(`${new Date().toISOString()} ${request.method} ${invited ? '/i/*' : ''}${safePath(path)} ${response.status} ${Date.now() - started}ms in=${size(request.headers)} out=${size(response.headers)}`)
  return response
}

async function route(request: Request, env: Env, url: URL, path: string, invite: string): Promise<Response> {
  // Someone put this server on a public address without setting it up. The local address has no protection by links.
  if (isLocal(env.publicOrigin) && !hasLocalHost(request)) {
    return json({ message: 'This server is not set up yet. The host must set PUBLIC_ORIGIN to the address that players use.' }, 503)
  }
  const { method } = request
  const read = method === 'GET' || method === 'HEAD'
  if (path === '/admin' || path.startsWith('/admin/')) return handleAdmin(request, env)
  if (read && (path === '/t' || path === '/identity/2.0/time')) return json({ time: env.now() })
  if (read && path === '/') return startPage(env)

  const parts = path.split('/').slice(1)
  if (read && parts.length === 4 && path.startsWith('/files/gifts/') && parts[3] === GIFT_FILE) return serveGiftFile(request, env, parts[2])
  if (read && parts[0] === 'files') return rovio.serveFile(request, env, parts.slice(1))
  if (parts[0] === 'api' && parts.length > 2) return await handleEpic(request, env, url, parts.slice(2).join('/')) ?? json({}, 404)

  if (method === 'POST' && /^\/session\/1\/apps\/[^/]+\/sessions$/.test(path)) return rovio.login(request, env, invite)
  // The game goes on without this. A real answer would need the original signing key.
  if (/^\/configmaster\//.test(path)) return json({ message: 'not available' }, 404)
  if (/^\/apdrive\/[12]\/apps\/[^/]+\/assets$/.test(path) && (method === 'GET' || method === 'POST')) {
    return addGiftFile(request, env, await rovio.listAssets(request, env, url))
  }

  switch (`${method} ${path}`) {
    case 'GET /storage/1.0/state': return rovio.getState(request, env, url)
    case 'POST /storage/1.0/state': return rovio.setState(request, env)
    case 'POST /storage/1.0/states/query': return rovio.queryStates(request, env)
    case 'POST /matchmaking/1.0/attributes': return rovio.setAttributes(request, env)
    case 'GET /matchmaking/1.0/attributes':
      await requirePlayer(request, env)
      return json({ attributes: {} })
    // Event scores only, and encrypted. Arena scores arrive at pvp/score.
    case 'POST /leaderboard/1.0/score':
      await requirePlayer(request, env)
      return json({})
  }
  if (method === 'POST' && /^\/matchmaking\/1\.0\/match\/[^/]+$/.test(path)) return rovio.matchOpponent(request, env)
  const board = /^\/leaderboard\/1\.0\/level-([^/]+)(?:\/(.+))?$/.exec(path)
  if (board) return rovio.leaderboard(request, env, url, board[1], board[2] ?? '')
  // Only this fetch reaches the game, so only this one may use up a gift.
  if (method === 'GET' && path.startsWith('/messaging/1.0/') && url.searchParams.get('cursor') !== 'unread') {
    await requirePlayer(request, env)
    return json({ messages: [] })
  }
  if (path.startsWith('/messaging/1.0/')) return rovio.mailbox(request, env, parts.slice(2))
  // Analytics and push messages: accepted and thrown away.
  if (/^\/(hoarder|logs|push2|attribution)\//.test(path)) return json({})
  return json({}, 404)
}

function startPage(env: Env): Response {
  const { server_name, server_message } = env.settings
  return new Response([server_name, server_message, 'This is a private game server. It has no website.'].filter(Boolean).join('\n\n') + '\n',
    { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' } })
}

/** The path without anything that could be an ID, code or token. */
export function safePath(path: string): string {
  // An invite address that handle() did not recognize, for example without anything after the code.
  if (/^\/+i\//i.test(path)) return '/i/*'
  return path.split('/').map((part, i, all) => {
    if (['apps', 'actor', 'lobby'].includes(all[i - 1])) return ':id'
    if (/^level-[\w-]+_turn_\d+$/.test(part)) return part
    return /^[\w.-]{0,80}$/.test(part) && !/\d{5}|[0-9a-f]{8}/i.test(part) && !(part.length >= 16 && /\d/.test(part) && !/[_.]/.test(part)) ? part : ':id'
  }).join('/')
}

/** Local test aid: field names and types of JSON requests, never values. */
async function logShape(request: Request): Promise<void> {
  if (!request.body || !/json/i.test(request.headers.get('content-type') ?? '') || new URL(request.url).pathname.startsWith('/admin')) return
  try { console.log('shape ' + JSON.stringify(shape(await request.clone().json(), 0))) } catch { console.log('shape: not one JSON value') }
}

function shape(value: unknown, depth: number): unknown {
  if (Array.isArray(value)) return value.length ? [shape(value[0], depth + 1)] : []
  if (typeof value !== 'object' || value === null) return value === null ? 'null' : typeof value
  if (depth > 5) return 'object'
  return Object.fromEntries(Object.entries(value).slice(0, 50).map(([key, child]) => [safePath(key), shape(child, depth + 1)]))
}
