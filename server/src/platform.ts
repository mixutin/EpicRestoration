import type { Settings } from './settings.ts'

export type SqlValue = string | number | null
export type Row = Record<string, any>
export interface Statement { sql: string; params?: SqlValue[] }

/** SQLite on both runtimes: D1 on Cloudflare, node:sqlite elsewhere. */
export interface Db {
  get<T = Row>(sql: string, params?: SqlValue[]): Promise<T | null>
  all<T = Row>(sql: string, params?: SqlValue[]): Promise<T[]>
  run(sql: string, params?: SqlValue[]): Promise<{ changes: number }>
  /** One transaction. Returns the rows of every statement, in order. */
  batch(statements: Statement[]): Promise<Row[][]>
}

export interface FileInfo { size: number; md5: string }
export interface Range { offset: number; length: number }

/** Read-only game files. Names must already have passed isFileName(). */
export interface Files {
  head(name: string): Promise<FileInfo | null>
  get(name: string, range?: Range): Promise<ReadableStream<Uint8Array> | null>
}

export interface Env {
  db: Db
  files: Files
  settings: Settings
  /** Scheme, host and port without a slash at the end. */
  publicOrigin: string
  /** Output of `npm run hash-password`. Only admin.ts reads it. */
  adminPasswordHash?: string
  /** Both the configured address and this request are local. Only then do files need no link. */
  local: boolean
  devSeed: boolean
  logShapes: boolean
  /** Rate-limit key only. Never log it. */
  clientIp: string
  /** Unix time in whole seconds. All times in the database use this unit. */
  now(): number
}

const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '[::1]', '10.0.2.2']

export function isLocal(origin: string): boolean {
  try { return LOCAL_HOSTS.includes(new URL(origin).hostname) } catch { return false }
}

/** The address the client used, which can differ from the configured one. */
export function hasLocalHost(request: Request): boolean {
  return isLocal('http://' + (request.headers.get('host') ?? ''))
}

export function cleanOrigin(value: string): string {
  const url = new URL(value)
  if (!/^https?:$/.test(url.protocol) || url.pathname !== '/' || url.search || url.hash || url.username) {
    throw new Error('PUBLIC_ORIGIN must look like https://example.com')
  }
  return url.origin
}

/** Only these kinds of file can be downloaded, whatever else is in the folder. */
export function isFileName(name: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9_.-]{0,150}\.(bytes|txt|assetbundle|mp4)$/.test(name) && !name.includes('..')
}

export function buildEnv(raw: {
  db: Db; files: Files; settings: Settings; origin: string; clientIp: string
  adminPasswordHash?: string; devSeed?: string; logShapes?: string
  /** The client is on this computer or in a private network, and used a local address. */
  localClient: boolean
}): Env {
  const publicOrigin = cleanOrigin(raw.origin)
  const local = isLocal(publicOrigin) && raw.localClient
  return {
    db: raw.db, files: raw.files, settings: raw.settings, publicOrigin, clientIp: raw.clientIp, local,
    adminPasswordHash: raw.adminPasswordHash || undefined,
    // Both are test aids that must never work on a public server.
    devSeed: local && raw.devSeed === '1',
    logShapes: local && raw.logShapes === '1',
    now: () => Math.floor(Date.now() / 1000),
  }
}
