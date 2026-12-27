/** The game checks downloads with MD5. Web Crypto has it on Workers but not in Node, so it is written out here. */
const SHIFTS = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21]
const SINES = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) | 0)

export function md5(data: Uint8Array): string {
  const padded = new Uint8Array(((data.length + 8 >> 6) + 1) * 64)
  padded.set(data)
  padded[data.length] = 128
  const view = new DataView(padded.buffer)
  view.setUint32(padded.length - 8, data.length * 8, true)
  view.setUint32(padded.length - 4, Math.floor(data.length / 2 ** 29), true)
  const state = [0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476]
  for (let block = 0; block < padded.length; block += 64) {
    let [a, b, c, d] = state
    for (let i = 0; i < 64; i++) {
      const round = i >> 4
      const mix = [(b & c) | (~b & d), (d & b) | (~d & c), b ^ c ^ d, c ^ (b | ~d)][round]
      const word = [i, 5 * i + 1, 3 * i + 5, 7 * i][round] % 16
      const sum = (a + mix + SINES[i] + view.getInt32(block + word * 4, true)) | 0
      const shift = SHIFTS[round * 4 + i % 4]
      ;[a, d, c, b] = [d, c, b, (b + (sum << shift | sum >>> 32 - shift)) | 0]
    }
    state[0] += a; state[1] += b; state[2] += c; state[3] += d
  }
  const out = new DataView(new ArrayBuffer(16))
  state.forEach((word, i) => out.setInt32(i * 4, word, true))
  return Array.from(new Uint8Array(out.buffer), b => b.toString(16).padStart(2, '0')).join('')
}
