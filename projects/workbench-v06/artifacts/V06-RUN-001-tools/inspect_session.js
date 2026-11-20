// Read-only session-log inspector (V06-RUN-001).
// DSH session logs are appended as concatenated zstd frames; node's one-shot
// zstdDecompressSync decodes only the first frame, so frames are located by
// magic and validated by a trial decode.
// Usage: node inspect_session.js <session.v4.jsonl.zstd> [typeFilter] [maxSamples]
const fs = require('node:fs')
const zlib = require('node:zlib')

const MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])
const file = process.argv[2]
const filter = process.argv[3] || ''
const maxSamples = Number(process.argv[4] || 3)

function frameStarts(buf) {
  const offsets = []
  let at = buf.indexOf(MAGIC)
  while (at !== -1) {
    try {
      zlib.zstdDecompressSync(buf.subarray(at))
      offsets.push(at)
    } catch { /* false magic inside compressed payload */ }
    at = buf.indexOf(MAGIC, at + 1)
  }
  return offsets
}

function readLines(buf) {
  const starts = frameStarts(buf)
  const out = []
  for (let i = 0; i < starts.length; i++) {
    const end = i + 1 < starts.length ? starts[i + 1] : buf.length
    let plain
    try { plain = zlib.zstdDecompressSync(buf.subarray(starts[i], end)) } catch {
      try { plain = zlib.zstdDecompressSync(buf.subarray(starts[i])) } catch { continue }
    }
    out.push(plain.toString('utf8'))
  }
  return { text: out.join(''), frames: starts.length }
}

const buf = fs.readFileSync(file)
const { text, frames } = readLines(buf)
const lines = text.split('\n').filter(Boolean)
const counts = new Map()
const samples = new Map()
for (const line of lines) {
  let rec
  try { rec = JSON.parse(line) } catch { continue }
  const type = rec.type || rec.event?.type || '(no-type)'
  counts.set(type, (counts.get(type) || 0) + 1)
  if (filter && type === filter) {
    const list = samples.get(type) || []
    if (list.length < maxSamples) list.push(rec)
    samples.set(type, list)
  }
}
console.log(JSON.stringify({
  file, bytesCompressed: buf.length, bytesPlain: text.length,
  v4Frames: frames, events: lines.length,
  counts: Object.fromEntries([...counts].sort()),
  samples: Object.fromEntries(samples),
}, null, 2))
