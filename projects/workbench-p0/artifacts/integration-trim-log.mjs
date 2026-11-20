// INTEGRATE-001: trim the evidence log at the first occurrence of a step marker.
// Used to drop a superseded step while keeping every other record verbatim.
// Usage: node integration-trim-log.mjs <logFile> <markerSubstring>
import { readFileSync, writeFileSync, existsSync } from 'node:fs'

const [logFile, marker] = process.argv.slice(2)
if (!logFile || !marker) {
  process.stderr.write('usage: integration-trim-log.mjs <logFile> <markerSubstring>\n')
  process.exit(2)
}
if (!existsSync(logFile)) {
  process.stdout.write('log file does not exist; nothing to trim\n')
  process.exit(0)
}
const text = readFileSync(logFile, 'utf8')
const i = text.indexOf(marker)
if (i < 0) {
  process.stdout.write(`marker not found; log unchanged (${text.length} chars)\n`)
  process.exit(0)
}
const kept = text.slice(0, i)
writeFileSync(logFile, kept, { encoding: 'utf8' })
process.stdout.write(`trimmed at char ${i}; kept ${kept.length} chars\n`)
