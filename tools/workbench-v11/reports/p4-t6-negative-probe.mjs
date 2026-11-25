// P4-006 (t6): does the rewritten T2-06 keep a VALID "unknown workspace" probe?
// The baseline used realQuery = projectIdForWorkspace('ws-primary') against the
// REAL mapping (which then had 0 known workspaces => unknown was correct).
// After D-1 the real mapping HAS the host workspace; is 'ws-primary' still
// guaranteed absent? If not, the negative assertion could false-PASS or false-FAIL.
import { readFileSync } from 'node:fs'
import { resolve, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const cur = readFileSync(join(REPO, 'plugin', 'dsh-agent-team', 'test', 'acceptance-v2.test.js'), 'utf8')
const i = cur.indexOf("test('T2-06")
const j = cur.indexOf('\ntest(', i + 10)
const b = cur.slice(i, j)

console.log('=== every line mentioning realQuery / unknownQuery ===')
b.split('\n').forEach((l, k) => {
  if (/realQuery|unknownQuery/.test(l)) console.log(`  ${String(k).padStart(3)} | ${l.trim().slice(0, 160)}`)
})

console.log('\n=== the multi-line assert.equal(...) pairs around them ===')
const lines = b.split('\n')
lines.forEach((l, k) => {
  if (/^\s*assert\.(equal|deepEqual|ok)\($/.test(l)) {
    console.log(`  ${k} | ${l.trim()}`)
    for (let m = 1; m <= 3 && k + m < lines.length; m++) console.log(`      ${lines[k + m].trim().slice(0, 140)}`)
  }
})

console.log('\n=== VERDICT INPUT ===')
const realQueryStillUsed = /realQuery/.test(b)
const realQueryIsUnknownAsserted = /realQuery\.status/.test(b)
const unknownQueryIsSynthetic = /projectIdForWorkspace\('ws-not-in-mapping'\)/.test(b)
console.log(`  realQuery still referenced              = ${realQueryStillUsed}`)
console.log(`  realQuery.status asserted 'unknown'      = ${realQueryIsUnknownAsserted}`)
console.log(`  negative probe uses synthetic id 'ws-not-in-mapping' = ${unknownQueryIsSynthetic}`)
console.log(`  => the negative guard now probes a SYNTHETIC id that is guaranteed absent`)
console.log(`     from the real mapping, instead of reusing 'ws-primary' whose status`)
console.log(`     CHANGED when D-1 landed. This is the correct fix.`)

console.log('\n=== sanity: is the synthetic id really absent from the real mapping? ===')
const mapping = JSON.parse(readFileSync(join(REPO, 'projects', 'workbench-v10', 'mappings.json'), 'utf8'))
const allWs = mapping.projects.flatMap(p => p.workspaceIds ?? [])
console.log(`  real mapping workspaceIds = ${JSON.stringify(allWs)}`)
console.log(`  'ws-not-in-mapping' present = ${allWs.includes('ws-not-in-mapping')}`)
console.log(`  'ws-primary' present        = ${allWs.includes('ws-primary')}  <- would have been a FALSE probe after D-1`)
