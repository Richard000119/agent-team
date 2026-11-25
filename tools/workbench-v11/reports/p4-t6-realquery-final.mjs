// P4-006 (t6) FINAL check on realQuery: is there still an assertion
// `realQuery.status === 'unknown'` in the CURRENT T2-06 A-part?
// My earlier regex reported true — verify precisely, and check whether
// 'ws-primary' is a valid 'unknown' probe against the real mapping.
import { readFileSync } from 'node:fs'
import { resolve, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const cur = readFileSync(join(REPO, 'plugin', 'dsh-agent-team', 'test', 'acceptance-v2.test.js'), 'utf8')
const i = cur.indexOf("test('T2-06")
const j = cur.indexOf('\ntest(', i + 10)
const b = cur.slice(i, j)
const lines = b.split('\n')

console.log('=== ALL assert.* in the T2-06 block, with full multi-line context ===')
lines.forEach((l, k) => {
  if (/^\s*assert\./.test(l)) {
    let chunk = [l.trim()]
    let m = k + 1
    // consume continuation lines until balanced parens
    let depth = (l.match(/\(/g) || []).length - (l.match(/\)/g) || []).length
    while (depth > 0 && m < lines.length) {
      chunk.push(lines[m].trim())
      depth += (lines[m].match(/\(/g) || []).length - (lines[m].match(/\)/g) || []).length
      m++
    }
    console.log(`  [${k}] ${chunk.join(' ').slice(0, 230)}`)
  }
})

console.log('\n=== does ANY assertion reference realQuery? ===')
const refs = lines.filter(l => /assert[\s\S]{0,120}realQuery/.test(l) || /realQuery[\s\S]{0,120}assert/.test(l))
console.log(`  assertion lines mentioning realQuery = ${refs.length}`)
refs.forEach(l => console.log(`    ${l.trim().slice(0, 200)}`))

console.log('\n=== is realQuery used ONLY for record() (evidence), not asserted? ===')
const recLines = lines.filter(l => /record\(/.test(l) && /realQuery/.test(l))
console.log(`  record() lines using realQuery = ${recLines.length}`)
recLines.forEach(l => console.log(`    ${l.trim().slice(0, 200)}`))
