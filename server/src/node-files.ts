import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { isFileName, type Files } from './platform.ts'

export function openFolder(folder: string): Files {
  const checksums = new Map<string, { stamp: string; md5: string }>()

  // Looking the name up in the folder listing, instead of opening a path made from it, rules out
  // traversal, links and special Windows names.
  async function find(name: string): Promise<string | null> {
    if (!isFileName(name)) return null
    try {
      const entries = await readdir(folder, { withFileTypes: true })
      return entries.some(e => e.isFile() && e.name === name) ? join(folder, name) : null
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw error
    }
  }

  return {
    async head(name) {
      const path = await find(name)
      if (!path) return null
      const { size, mtimeMs } = await stat(path)
      const stamp = `${size} ${mtimeMs}`
      let known = checksums.get(name)
      if (known?.stamp !== stamp) {
        const hash = createHash('md5')
        for await (const chunk of createReadStream(path)) hash.update(chunk)
        known = { stamp, md5: hash.digest('hex') }
        checksums.set(name, known)
      }
      return { size, md5: known.md5 }
    },
    async get(name, range) {
      const path = await find(name)
      if (!path) return null
      const options = range && { start: range.offset, end: range.offset + range.length - 1 }
      return Readable.toWeb(createReadStream(path, options)) as ReadableStream<Uint8Array>
    },
  }
}
