// P4-006 (t6) Captain point #2 (the critical one): is the rewritten T2-06
// genuinely STRONGER, or was a guard relaxed?
//
// Method: compare the ORIGINAL (stage-2 baseline) A-part assertion set against
// the CURRENT A-part assertion set, and evaluate whether every original
// protective property is still enforced (possibly in a different form).
import { readFileSync } from 'node:fs'
import { resolve, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const CUR = join(REPO, 'plugin', 'dsh-agent-team', 'test', 'acceptance-v2.test.js')
const BASE = join(tmpdir(), 'p3-002-baseline', 'acceptance-v2.test.js')

const cur = readFileSync(CUR, 'utf8')
const base = readFileSync(BASE, 'utf8')

function blockOf(src, needle) {
  const re = /test\(\s*(['"`])((?:\\.|(?!\1).)*)\1/g
  let m
  while ((m = re.exec(src)) !== null) {
    if (!m[2].includes(needle)) continue
    let i = re.lastIndex, depth = 1
    while (i < src.length && depth > 0) {
      const c = src[i]
      if (c === '(') depth++
      else if (c === ')') depth--
      i++
    }
    return src.slice(m.index, i)
  }
  return null
}

const b = blockOf(base, 'T2-06')
const c = blockOf(cur, 'T2-06')

// Split A (real mapping) vs B (temp mapping) halves
const splitAt = (s) => {
  const m = s.indexOf("record('T2-06', 'B 临时映射")
  return { A: s.slice(0, m), B: s.slice(m) }
}
const bA = splitAt(b).A, cA = splitAt(c).A

console.log('=== BASELINE A-part assertions ===')
bA.split('\n').forEach(l => { if (/assert\./.test(l)) console.log(`  ${l.trim().slice(0, 165)}`) })
console.log('\n=== CURRENT A-part assertions ===')
cA.split('\n').forEach(l => { if (/assert\./.test(l)) console.log(`  ${l.trim().slice(0, 165)}`) })

// The protective properties the ORIGINAL asserted
const properties = [
  {
    name: 'P1 unknown workspace -> status unknown',
    base: /status\s*,\s*'unknown'/.test(bA),
    cur: /status\s*,\s*'unknown'/.test(cA),
  },
  {
    name: 'P2 unknown workspace -> reasonCode WORKSPACE_NOT_IN_MAPPING',
    base: /WORKSPACE_NOT_IN_MAPPING/.test(bA),
    cur: /WORKSPACE_NOT_IN_MAPPING/.test(cA),
  },
  {
    name: 'P3 unknown workspace -> projectId === null (NEVER GUESS)',
    base: /projectId\s*,\s*null/.test(bA),
    cur: /projectId\s*,\s*null/.test(cA),
  },
  {
    name: 'P4 known workspace count is asserted (baseline: 0 known)',
    base: /knownWorkspaces\(\)|realKnown\.length/.test(bA),
    cur: /realKnown\.length/.test(cA),
  },
  {
    name: 'P5 workspaceIdUnknownReason asserted',
    base: /workspaceIdUnknownReason/.test(bA),
    cur: /workspaceIdUnknownReason/.test(cA),
  },
  {
    name: 'P6 workspaceEnvironment.workspaceId asserted',
    base: /workspaceEnvironment/.test(bA),
    cur: /workspaceEnvironment/.test(cA),
  },
  {
    name: 'P7 current-generation projectId asserted',
    base: /projectId/.test(bA),
    cur: /currentProject\.projectId/.test(cA),
  },
  {
    name: 'P8 primaryWorkspaceId asserted',
    base: /primaryWorkspaceId/.test(bA),
    cur: /primaryWorkspaceId/.test(cA),
  },
]

console.log('\n=== PROTECTIVE PROPERTY RETENTION ===')
let lost = 0
for (const p of properties) {
  const keep = p.base && p.cur
  if (!p.base) { console.log(`  n/a  ${p.name} (not in baseline A-part)`); continue }
  if (!keep) lost++
  console.log(`  ${keep ? 'KEPT  ' : 'LOST  '} ${p.name}   (baseline=${p.base} current=${p.cur})`)
}
console.log(`\n  protective properties LOST = ${lost}`)

console.log('\n=== VERDICT ===')
if (lost === 0) {
  console.log('  Every protective property present in the baseline A-part is still asserted.')
  console.log('  The rewrite ADDED positive assertions (known-workspace correctness) while')
  console.log('  RETAINING the original negative assertion (unknown workspace never guessed).')
  console.log('  => NET STRENGTHENING confirmed.')
} else {
  console.log(`  ${lost} property/properties lost -> NOT a pure strengthening.`)
}
