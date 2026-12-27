/** The bytes of a saved profile. The game stores Base64 text, and "SDKv1" is LZMA and Base64 around that text. */
export function savedBytes(value: string, encoding: string, maxSize: number): Uint8Array {
  if (encoding === 'SDKv1') value = new TextDecoder('latin1').decode(unpackLzma(fromBase64(value), Math.ceil(maxSize / 3) * 4))
  return fromBase64(value)
}

function fromBase64(text: string): Uint8Array {
  const plain = atob(text), out = new Uint8Array(plain.length)
  for (let i = 0; i < plain.length; i++) out[i] = plain.charCodeAt(i)
  return out
}

/**
 * LZMA decoder for the game's "SDKv1" saves. Neither Node nor Workers has one built in.
 * Layout: 1 byte lc/lp/pb, 4 bytes dictionary size, 8 bytes unpacked size, then the data.
 */
export function unpackLzma(input: Uint8Array, maxSize: number): Uint8Array {
  if (input.length < 18 || input[0] >= 225) throw new Error('not LZMA')
  const size = new DataView(input.buffer, input.byteOffset).getUint32(5, true)
  if (size > maxSize) throw new Error('too large')
  const lc = input[0] % 9, lp = Math.floor(input[0] / 9) % 5, pb = Math.floor(input[0] / 45)
  const out = new Uint8Array(size)
  let at = 18, range = 0xffffffff, code = new DataView(input.buffer, input.byteOffset).getUint32(14)

  const probabilities = (n: number) => new Uint16Array(n).fill(1024)
  function normalize(): void {
    if (range >= 0x1000000) return
    if (at >= input.length) throw new Error('truncated')
    range = (range << 8) >>> 0
    code = ((code << 8) | input[at++]) >>> 0
  }
  function bit(table: Uint16Array, i: number): number {
    const bound = (range >>> 11) * table[i]
    let result = 0
    if (code < bound) {
      range = bound
      table[i] += (2048 - table[i]) >> 5
    } else {
      range -= bound
      code -= bound
      table[i] -= table[i] >> 5
      result = 1
    }
    normalize()
    return result
  }
  function tree(table: Uint16Array, bits: number, offset = 0): number {
    let m = 1
    for (let i = 0; i < bits; i++) m = (m << 1) | bit(table, offset + m)
    return m - (1 << bits)
  }
  function reverseTree(table: Uint16Array, bits: number, offset = 0): number {
    let m = 1, value = 0
    for (let i = 0; i < bits; i++) {
      const b = bit(table, offset + m)
      m = (m << 1) | b
      value |= b << i
    }
    return value
  }
  function direct(bits: number): number {
    let value = 0
    while (bits--) {
      range >>>= 1
      const b = code >= range ? 1 : 0
      if (b) code -= range
      normalize()
      value = (value << 1) | b
    }
    return value
  }
  const lengths = () => {
    const choice = probabilities(2), low = probabilities(128), mid = probabilities(128), high = probabilities(256)
    return (posState: number): number => !bit(choice, 0) ? tree(low, 3, posState << 3)
      : !bit(choice, 1) ? 8 + tree(mid, 3, posState << 3) : 16 + tree(high, 8)
  }

  const literals = probabilities(0x300 << (lc + lp)), isMatch = probabilities(192), isRep = probabilities(12)
  const isRep0 = probabilities(12), isRep1 = probabilities(12), isRep2 = probabilities(12), isRep0Long = probabilities(192)
  const slots = probabilities(256), special = probabilities(128), align = probabilities(16)
  const matchLength = lengths(), repLength = lengths()
  let state = 0, rep0 = 0, rep1 = 0, rep2 = 0, rep3 = 0, pos = 0

  while (pos < size) {
    const posState = pos & ((1 << pb) - 1), index = (state << 4) + posState
    if (!bit(isMatch, index)) {
      const previous = pos ? out[pos - 1] : 0
      const base = 0x300 * (((pos & ((1 << lp) - 1)) << lc) + (previous >> (8 - lc)))
      let symbol = 1
      if (state >= 7) {
        let match = out[pos - rep0 - 1]
        while (symbol < 256) {
          const matchBit = match >> 7
          match = (match << 1) & 255
          const b = bit(literals, base + ((1 + matchBit) << 8) + symbol)
          symbol = (symbol << 1) | b
          if (b !== matchBit) break
        }
      }
      while (symbol < 256) symbol = (symbol << 1) | bit(literals, base + symbol)
      out[pos++] = symbol
      state = state < 4 ? 0 : state < 10 ? state - 3 : state - 6
      continue
    }
    let length: number
    if (bit(isRep, state)) {
      if (!bit(isRep0, state)) {
        if (!bit(isRep0Long, index)) {
          if (rep0 >= pos) throw new Error('bad distance')
          out[pos] = out[pos - rep0 - 1]
          pos++
          state = state < 7 ? 9 : 11
          continue
        }
      } else {
        let distance: number
        if (!bit(isRep1, state)) distance = rep1
        else {
          if (!bit(isRep2, state)) distance = rep2
          else { distance = rep3; rep3 = rep2 }
          rep2 = rep1
        }
        rep1 = rep0
        rep0 = distance
      }
      length = repLength(posState)
      state = state < 7 ? 8 : 11
    } else {
      rep3 = rep2; rep2 = rep1; rep1 = rep0
      length = matchLength(posState)
      state = state < 7 ? 7 : 10
      const slot = tree(slots, 6, Math.min(length, 3) << 6)
      if (slot < 4) rep0 = slot
      else {
        const bits = (slot >> 1) - 1
        rep0 = (2 | (slot & 1)) << bits
        if (slot < 14) rep0 += reverseTree(special, bits, rep0 - slot)
        else rep0 = (rep0 + (direct(bits - 4) << 4) + reverseTree(align, 4)) >>> 0
      }
    }
    length += 2
    if (rep0 >= pos || length > size - pos) throw new Error('bad data')
    while (length--) { out[pos] = out[pos - rep0 - 1]; pos++ }
  }
  return out
}
