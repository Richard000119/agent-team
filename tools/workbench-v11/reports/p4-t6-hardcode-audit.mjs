// P4-006 (t6) Captain point #3: does T2-06 hardcode host-specific IDs in a way
// that would false-fail on the next migration / different host?
import { readFileSync } from 'node:fs'
import { resolve, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const s = readFileSync(join(REPO, 'plugin', 'dsh-agent-team', 'test', 'acceptance-v2.test.js'), 'utf8')
const i = s.indexOf("test('T2-06")
const j = s.indexOf('\ntest(', i + 10)
const b = s.slice(i, j)
const lines = b.split('\n')
console.log(`T2-06 block: ${lines.length} lines / ${b.length} chars\n`)

const interesting = /HOST_|^\s*const |assert\.|24730db3|55ead5e5|9db3a25d|fetch|api\/agent-team|process\.env|readFileSync|mappings\.json/
lines.forEach((l, k) => {
  if (interesting.test(l)) console.log(`  ${String(k).padStart(3)} | ${l.trim().slice(0, 165)}`)
})

console.log('\n=== where are HOST_* constants defined? (whole file) ===')
s.split('\n').forEach((l, k) => {
  if (/HOST_WORKSPACE_ID|HOST_PROJECT_ID/.test(l)) console.log(`  L${k + 1}: ${l.trim().slice(0, 165)}`)
})

console.log('\n=== hardcoded host IDs OUTSIDE the constants? ===')
const constLines = new Set()
lines.forEach(l => { if (/^\s*const\s+HOST_/.test(l)) constLines.add(l.trim()) })
const inline = lines.filter(l => /24730db3|55ead5e5/.test(l) && !constLines.has(l.trim()))
inline.forEach(l => console.log(`  INLINE: ${l.trim().slice(0, 165)}`))
console.log(`  inline hardcoded-ID lines = ${inline.length}`)

console.log('\n=== does the test read mappings.json from disk (data-driven) or hardcode the mapping? ===')
const readsMapping = /mappings\.json/.test(b)
console.log(`  reads mappings.json            = ${readsMapping}`)
console.log(`  uses makeMapping() (temp root)  = ${/makeMapping\(/.test(b)}`)
console.log(`  uses realMapping (real file)    = ${/realMapping/.test(b)}`)

console.log('\n=== is the real mapping read fresh each run (not a literal snapshot)? ===')
s.split('\n').forEach((l, k) => {
  if (/realMapping\s*=/.test(l)) console.log(`  L${k + 1}: ${l.trim().slice(0, 165)}`)
})
