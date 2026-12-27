import { handle } from './app.ts'
import { toHex } from './auth.ts'
import { buildEnv, hasLocalHost, type Db, type Files, type Row, type SqlValue } from './platform.ts'
import { loadSettings } from './settings.ts'

// Only the parts of the Cloudflare API that are used here, so no type package is needed.
interface D1Prepared { bind(...values: SqlValue[]): D1Prepared; first(): Promise<any>; all(): Promise<{ results: any[] }>; run(): Promise<{ meta: { changes: number } }> }
interface D1 { prepare(sql: string): D1Prepared; batch(statements: D1Prepared[]): Promise<{ results?: Row[] }[]> }
interface R2Info { size: number; checksums: { md5?: ArrayBuffer } }
interface R2 {
  head(key: string): Promise<R2Info | null>
  get(key: string, options?: { range: { offset: number; length: number } }): Promise<(R2Info & { body: ReadableStream<Uint8Array>; arrayBuffer(): Promise<ArrayBuffer> }) | null>
}
interface Bindings { DB: D1; FILES: R2; PUBLIC_ORIGIN: string; ADMIN_PASSWORD_HASH?: string; DEV_SEED?: string; LOG_SHAPES?: string }

function openDb(d1: D1): Db {
  const prepare = (sql: string, params: SqlValue[] = []) => params.length ? d1.prepare(sql).bind(...params) : d1.prepare(sql)
  return {
    get: (sql, params) => prepare(sql, params).first(),
    all: async (sql, params) => (await prepare(sql, params).all()).results,
    run: async (sql, params) => ({ changes: (await prepare(sql, params).run()).meta.changes }),
    batch: async statements => (await d1.batch(statements.map(s => prepare(s.sql, s.params)))).map(r => r.results ?? []),
  }
}

function openFiles(bucket: R2): Files {
  return {
    async head(name) {
      const info = await bucket.head(name)
      if (!info) return null
      if (info.checksums.md5) return { size: info.size, md5: toHex(info.checksums.md5) }
      // R2 keeps no MD5 for files that were uploaded in several parts.
      const file = await bucket.get(name)
      return file && { size: file.size, md5: toHex(await crypto.subtle.digest('MD5', await file.arrayBuffer())) }
    },
    get: async (name, range) => (await bucket.get(name, range && { range }))?.body ?? null,
  }
}

export default {
  async fetch(request: Request, bindings: Bindings): Promise<Response> {
    const db = openDb(bindings.DB)
    return handle(request, buildEnv({
      db, files: openFiles(bindings.FILES), settings: await loadSettings(db), origin: bindings.PUBLIC_ORIGIN,
      clientIp: request.headers.get('cf-connecting-ip') ?? 'unknown', localClient: hasLocalHost(request),
      adminPasswordHash: bindings.ADMIN_PASSWORD_HASH, devSeed: bindings.DEV_SEED, logShapes: bindings.LOG_SHAPES,
    }))
  },
}
