// Read-only scan: decode every DSH session log under one directory and report
// which contain command/run or command/done events (V06-RUN-001).
const fs = require('node:fs')
const path = require('node:path')
const zlib = require('node:zlib')

const MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])
const root = process.argv[2]

function readLines(buf) {
  const starts = []
  let at = buf.indexOf(MAGIC)
  while (at !== -1) {
    try { zlib.zstdDecompressSync(buf.subarray(at)); starts.push(at) } catch { /* false magic */ }
    at = buf.indexOf(MAGIC, at + 1)
  }
  const out = []
  for (let i = 0; i < starts.length; i++) {
    const end = i + 1 < starts.length ? starts[i + 1] : buf.length
    try { out.push(zlib.zstdDecompressSync(buf.subarray(starts[i], end)).toString('utf8')) } catch { /* skip */ }
  }
  return out.join('')
}

let files = 0, events = 0, withRun = 0, withDone = 0, withTurnEnd = 0
const hits = []
for (const dir of fs.readdirSync(root)) {
  const file = path.join(root, dir, 'session.v4.jsonl.zstd')
  if (!fs.existsSync(file)) continue
  files++
  const text = readLines(fs.readFileSync(file))
  let run = 0, done = 0, te = 0
  for (const line of text.split('\n')) {
    if (!line) continue
    let rec
    try { rec = JSON.parse(line) } catch { continue }
    events++
    if (rec.type === 'command/run') run++
    if (rec.type === 'command/done') done++
    if (rec.type === 'turn/end') te++
  }
  if (run) { withRun++; hits.push(`${dir}: command/run x${run}`) }
  if (done) { withDone++; hits.push(`${dir}: command/done x${done}`) }
  if (te) withTurnEnd++
}
console.log(JSON.stringify({ root, files, events, sessionsWithTurnEnd: withTurnEnd, sessionsWithCommandRun: withRun, sessionsWithCommandDone: withDone, hits }, null, 2))
