export class HttpError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export function json(body: unknown, status = 200): Response {
  return reply(new TextEncoder().encode(JSON.stringify(body)), 'application/json', status)
}

/** With an exact length, so that neither runtime has to send the answer in chunks. */
export function reply(body: Uint8Array<ArrayBuffer>, type: string, status = 200): Response {
  return new Response(body, { status, headers: { 'Content-Type': type, 'Content-Length': String(body.length), 'Cache-Control': 'no-store' } })
}

export async function readBytes(request: Request, max: number): Promise<Uint8Array<ArrayBuffer>> {
  if (Number(request.headers.get('content-length') ?? 0) > max) throw new HttpError(413, 'too large')
  const chunks: Uint8Array[] = []
  let size = 0
  if (request.body) {
    const reader = request.body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > max) {
        await reader.cancel()
        throw new HttpError(413, 'too large')
      }
      chunks.push(value)
    }
  }
  const all = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) { all.set(chunk, at); at += chunk.byteLength }
  return all
}

export async function readJson(request: Request, max = 65536): Promise<any> {
  const text = new TextDecoder().decode(await readBytes(request, max))
  try { return JSON.parse(text) } catch { throw new HttpError(400, 'invalid JSON') }
}

const MAX_FIELDS = 20

/** Cuts a form into its parts. Parsing first and counting later would let a form with many names block the server. */
function cut(text: string, separator: string): string[] {
  const parts = text.split(separator, MAX_FIELDS + 2)
  if (parts.length > MAX_FIELDS) throw new HttpError(400, 'too many fields')
  return parts
}

/** Form fields, sent either URL-encoded (also without a content type, as curl may do) or as multipart. */
export async function readForm(request: Request, max: number): Promise<Map<string, string>> {
  const bytes = await readBytes(request, max)
  const type = request.headers.get('content-type') ?? ''
  const text = new TextDecoder().decode(bytes)
  const fields = new Map<string, string>()
  if (type.toLowerCase().startsWith('multipart/form-data')) {
    // The first line is the separator between the parts.
    const separator = /^\s*(--[^\r\n]{1,200})/.exec(text.slice(0, 300))?.[1]
    if (!separator) throw new HttpError(400, 'invalid form')
    cut(text, separator)
    let form: FormData
    try { form = await new Response(bytes, { headers: { 'Content-Type': type } }).formData() } catch { throw new HttpError(400, 'invalid form') }
    for (const [key, value] of form) if (typeof value === 'string') fields.set(key, value)
  } else {
    for (const part of cut(text, '&')) for (const [key, value] of new URLSearchParams(part)) fields.set(key, value)
  }
  return fields
}

/** Finds the first array with this name anywhere in a request, because some layouts are not known yet. */
export function findArray(value: unknown, name: string, depth = 0): unknown[] | null {
  if (typeof value !== 'object' || value === null || depth > 5) return null
  if (!Array.isArray(value) && Array.isArray((value as any)[name])) return (value as any)[name]
  for (const child of Object.values(value)) {
    const found = findArray(child, name, depth + 1)
    if (found) return found
  }
  return null
}

export function strings(values: unknown[] | null, max: number): string[] {
  return [...new Set((values ?? []).filter((v): v is string => typeof v === 'string' && v.length <= 300))].slice(0, max)
}
