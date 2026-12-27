/** Minimal protobuf reader and writer. The caller knows the field numbers and types. */
export interface Field { tag: number; wire: number; value: bigint | Uint8Array }

function readVarint(bytes: Uint8Array, at: number): [bigint, number] {
  let value = 0n
  for (let shift = 0n; shift < 70n; shift += 7n) {
    if (at >= bytes.length) break
    const byte = bytes[at++]
    value |= BigInt(byte & 127) << shift
    if (byte < 128) return [BigInt.asUintN(64, value), at]
  }
  throw new Error('bad varint')
}

export function decode(bytes: Uint8Array): Field[] {
  const fields: Field[] = []
  for (let at = 0; at < bytes.length;) {
    let key: bigint, value: bigint | Uint8Array
    ;[key, at] = readVarint(bytes, at)
    const wire = Number(key & 7n), tag = Number(key >> 3n)
    if (tag === 0) throw new Error('bad tag')
    if (wire === 0) [value, at] = readVarint(bytes, at)
    else {
      let size: number
      if (wire === 2) {
        const [n, next] = readVarint(bytes, at)
        size = Number(n); at = next
      } else if (wire === 1) size = 8
      else if (wire === 5) size = 4
      else throw new Error('bad wire type')
      if (size > bytes.length - at) throw new Error('truncated')
      value = bytes.subarray(at, at + size)
      at += size
    }
    fields.push({ tag, wire, value })
  }
  return fields
}

/** Every value of one bytes field. For large data from players: it makes no object for the other fields. */
export function* scan(bytes: Uint8Array, wanted: number): Generator<Uint8Array> {
  let at = 0
  const varint = (): number => {
    let value = 0
    for (let shift = 1; at < bytes.length && shift < 2 ** 70; shift *= 128) {
      const byte = bytes[at++]
      value += (byte & 127) * shift
      if (byte < 128) return value
    }
    throw new Error('bad varint')
  }
  while (at < bytes.length) {
    const key = varint(), wire = key % 8, tag = Math.floor(key / 8)
    if (tag === 0) throw new Error('bad tag')
    if (wire === 0) { varint(); continue }
    const size = wire === 2 ? varint() : wire === 1 ? 8 : wire === 5 ? 4 : NaN
    if (!(size <= bytes.length - at)) throw new Error('truncated or bad wire type')
    if (tag === wanted && wire === 2) yield bytes.subarray(at, at + size)
    at += size
  }
}

/** A missing number means 0, as the game leaves out zeros. */
export function getInt(fields: Field[], tag: number): number {
  const field = fields.findLast(f => f.tag === tag)
  if (!field) return 0
  if (typeof field.value !== 'bigint') throw new Error('expected a number')
  return Number(BigInt.asIntN(64, field.value))
}

export function getBytes(fields: Field[], tag: number): Uint8Array | null {
  const field = fields.findLast(f => f.tag === tag)
  if (!field) return null
  if (field.wire !== 2) throw new Error('expected bytes')
  return field.value as Uint8Array
}

export function getString(fields: Field[], tag: number): string {
  const bytes = getBytes(fields, tag)
  return bytes ? new TextDecoder('utf-8', { fatal: true }).decode(bytes) : ''
}

function varint(n: bigint): number[] {
  const out: number[] = []
  for (n = BigInt.asUintN(64, n); n > 127n; n >>= 7n) out.push(Number(n & 127n) | 128)
  out.push(Number(n))
  return out
}

export function concat(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0))
  let at = 0
  for (const part of parts) { out.set(part, at); at += part.length }
  return out
}

export function int(tag: number, value: number): Uint8Array {
  return Uint8Array.from([...varint(BigInt(tag) << 3n), ...varint(BigInt(value))])
}

export function bytes(tag: number, value: Uint8Array): Uint8Array {
  return concat([Uint8Array.from([...varint(BigInt(tag) << 3n | 2n), ...varint(BigInt(value.length))]), value])
}

export function str(tag: number, value: string): Uint8Array {
  return bytes(tag, new TextEncoder().encode(value))
}

export function msg(tag: number, ...parts: Uint8Array[]): Uint8Array {
  return bytes(tag, concat(parts))
}
