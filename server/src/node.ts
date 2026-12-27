import { once } from 'node:events'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { BlockList, isIP, type AddressInfo } from 'node:net'
import { resolve } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { handle } from './app.ts'
import { openDatabase } from './node-db.ts'
import { openFolder } from './node-files.ts'
import { buildEnv, cleanOrigin, hasLocalHost, isLocal } from './platform.ts'
import { loadSettings } from './settings.ts'

// A game keeps few connections open, and a proxy shares its own between players.
const MAX_CONNECTIONS = 500
const root = resolve(import.meta.dirname, '..')
const { PORT = '8787', DB_PATH, FILES_DIR, PUBLIC_ORIGIN, TRUST_PROXY, ADMIN_PASSWORD_HASH, DEV_SEED, LOG_SHAPES } = process.env
const HOST = process.env.HOST || '127.0.0.1'
// On a local address, game files need no link.
if (!PUBLIC_ORIGIN && !isLocal(`http://${HOST.includes(':') ? `[${HOST}]` : HOST}`)) {
  console.error('HOST opens this server to other computers. Set PUBLIC_ORIGIN to the address that players use.')
  process.exit(1)
}

const { db, raw } = openDatabase(resolve(DB_PATH || resolve(root, 'data/epic.db')), resolve(root, 'migrations'))
const files = openFolder(resolve(FILES_DIR || resolve(root, '../game-files/server/files')))
let origin = ''

const nearby = new BlockList()
for (const [network, prefix] of [['127.0.0.0', 8], ['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16]] as const) nearby.addSubnet(network, prefix, 'ipv4')
nearby.addAddress('::1', 'ipv6')
nearby.addSubnet('fc00::', 7, 'ipv6')

function isNearby(address = ''): boolean {
  const plain = address.replace(/^::ffff:(?=\d+\.)/, ''), version = isIP(plain)
  return version > 0 && nearby.check(plain, version === 4 ? 'ipv4' : 'ipv6')
}

function clientIp(request: IncomingMessage): string {
  // The last entry is the one our own proxy added. A client can invent the others.
  const forwarded = TRUST_PROXY === '1' ? String(request.headers['x-forwarded-for'] ?? '').split(',').at(-1)!.trim() : ''
  return forwarded || request.socket.remoteAddress || 'unknown'
}

/**
 * Reads from the connection only when a route asks for the body, so an upload that nobody
 * asked for takes no memory. release() throws away what is left.
 */
function openBody(request: IncomingMessage): { stream: ReadableStream<Uint8Array>; release(): void } {
  let started = false, ended = false
  let onData = (_: Buffer) => {}
  const release = () => {
    ended = true
    request.off('data', onData)
    request.resume()
  }
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (started) { request.resume(); return }
      started = true
      onData = chunk => { request.pause(); controller.enqueue(chunk) }
      request.on('data', onData)
      request.on('end', () => { if (!ended) { ended = true; controller.close() } })
      request.on('error', error => { if (!ended) { ended = true; controller.error(error) } })
    },
    cancel: release,
  }, { highWaterMark: 0 })
  return { stream, release }
}

async function answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const body = openBody(request)
  const headers = new Headers()
  for (let i = 0; i < request.rawHeaders.length; i += 2) headers.append(request.rawHeaders[i], request.rawHeaders[i + 1])
  const method = request.method ?? 'GET'
  // Concatenated, not resolved: a request for "//other.host/" must stay a path on this server.
  const web = new Request(origin + (request.url?.startsWith('/') ? request.url : '/'), {
    method, headers, ...method === 'GET' || method === 'HEAD' ? {} : { body: body.stream, duplex: 'half' },
  } as RequestInit)
  const result = await handle(web, buildEnv({
    db, files, settings: await loadSettings(db), origin, clientIp: clientIp(request),
    localClient: hasLocalHost(web) && isNearby(request.socket.remoteAddress),
    adminPasswordHash: ADMIN_PASSWORD_HASH, devSeed: DEV_SEED, logShapes: LOG_SHAPES,
  }))
  body.release()
  response.statusCode = result.status
  for (const [name, value] of result.headers) if (name !== 'set-cookie') response.setHeader(name, value)
  const cookies = result.headers.getSetCookie()
  if (cookies.length) response.setHeader('Set-Cookie', cookies)
  if (method === 'HEAD' || !result.body) response.end()
  else await pipeline(Readable.fromWeb(result.body as any), response)
}

const server = createServer((request, response) => {
  answer(request, response).catch(error => {
    if (!response.destroyed) console.error(`request failed: ${error?.name}`)
    if (response.headersSent) response.destroy()
    else response.writeHead(500, { Connection: 'close' }).end()
  })
})
server.requestTimeout = 60_000
server.maxConnections = MAX_CONNECTIONS
server.listen(Number(PORT), HOST)
await once(server, 'listening')
const { address, port } = server.address() as AddressInfo
origin = cleanOrigin(PUBLIC_ORIGIN || `http://127.0.0.1:${port}`)
console.log(`listening on ${address}:${port}, public address ${origin}`)
if (!isLocal(origin) && origin.startsWith('http:')) console.warn('warning: PUBLIC_ORIGIN has no HTTPS, so saves and logins can be read on the way')
if (address !== '127.0.0.1' && address !== '::1' && isLocal(origin)) console.warn('warning: other computers can connect, but PUBLIC_ORIGIN is a local address')

function stop(): void {
  server.close(() => { raw.close(); process.exit(0) })
  server.closeIdleConnections()
  setTimeout(() => process.exit(0), 5000).unref()
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
