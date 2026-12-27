/**
 * Makes the value for ADMIN_PASSWORD_HASH. Asks for the password without showing it,
 * or reads one line from a pipe. The password is not stored or sent anywhere.
 */
import { createInterface } from 'node:readline'
import { hashAdminPassword } from './admin.ts'

function askHidden(question: string): Promise<string> {
  const { stdin, stderr } = process
  stderr.write(question)
  stdin.setRawMode(true)
  stdin.setEncoding('utf8')
  stdin.resume()
  return new Promise(done => {
    let typed = ''
    const read = (chunk: string) => {
      for (const char of chunk) {
        if (char === '\u0003') { stdin.setRawMode(false); stderr.write('\n'); process.exit(130) }
        if (char === '\r' || char === '\n') {
          stdin.off('data', read)
          stdin.setRawMode(false)
          stdin.pause()
          stderr.write('\n')
          return done(typed)
        }
        if (char === '\u007f' || char === '\b') typed = [...typed].slice(0, -1).join('')
        else if (char >= ' ') typed += char
      }
    }
    stdin.on('data', read)
  })
}

async function readLine(): Promise<string> {
  for await (const line of createInterface({ input: process.stdin })) return line
  return ''
}

const hidden = !!process.stdin.isTTY
const password = hidden ? await askHidden('Admin password (not shown): ') : await readLine()
let problem = password.length < 12 ? 'Use at least 12 characters.' : ''
if (!problem && hidden && await askHidden('Type it again: ') !== password) problem = 'The two passwords are different.'
if (problem) {
  console.error(problem)
  process.exitCode = 1
} else console.log(await hashAdminPassword(password))
