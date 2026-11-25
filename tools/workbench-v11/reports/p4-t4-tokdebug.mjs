// Debug: compare the token node extracts vs what the log line actually holds.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
const logPath = join(process.env.APPDATA, 'dsh-desktop', 'logs', 'harness.log')
const log = readFileSync(logPath, 'utf8')
const lines = log.split(/\r?\n/)
const hits = []
for (let i = 0; i < lines.length; i++) {
  const mm = lines[i].match(/dsh web: http:\/\/127\.0\.0\.1:(\d+)\/\?token=(\S+)/)
  if (mm) hits.push({ line: i + 1, port: mm[1], token: mm[2], raw: lines[i].slice(-80) })
}
console.log('hits:', hits.length)
const h = hits[hits.length - 1]
console.log('last line no:', h.line, 'port:', h.port, 'toklen:', h.token.length)
console.log('token codepoints tail:', [...h.token].slice(-8).map(c => c.charCodeAt(0)))
console.log('raw tail:', JSON.stringify(h.raw))
// try auth with and without encoding
const port = h.port
for (const variant of [
  ['raw', h.token],
  ['encoded', encodeURIComponent(h.token)],
]) {
  const [name, tok] = variant
  const r = await fetch(`http://127.0.0.1:${port}/?token=${tok}`)
  const cookies = r.headers.getSetCookie?.() ?? []
  console.log(`auth[${name}] HTTP ${r.status} cookies=${cookies.length} names=${cookies.map(c => c.split('=')[0]).join(',')}`)
}
