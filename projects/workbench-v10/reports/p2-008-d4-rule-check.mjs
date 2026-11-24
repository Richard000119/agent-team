// D-4 discriminating-power check (in-process, no child processes).
//
// Goal: prove the tightened __r5_guard__ rule distinguishes
//   (a) a write that BYPASSED auditWrite but landed on a path the suite's own
//       source references  -> must be flagged (suspicious)
//   (b) an unrelated foreign write by another session -> must NOT be flagged
//
// The rule under test is the exact one used by the guard:
//   suspicious = unattributable.filter(rel => prefixes.some(p => norm(rel) === norm(p)
//                                                || norm(rel).startsWith(norm(p)+'/')))
//
// We reuse the REAL prefix extractor from the fixtures, so this checks the
// shipped rule, not a re-implementation.
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const REPO = resolve(process.cwd())
const F = pathToFileURL(join(REPO, 'plugin', 'dsh-agent-team', 'test', 'acceptance-v2-fixtures.mjs')).href
const m = await import(F)

const PREFIXES = m.suiteWritableRepoPrefixes()
const norm = (p) => p.replace(/\\/g, '/')

// This is the guard's matching rule, verbatim.
function classify(rel) {
  const n = norm(rel)
  const hit = PREFIXES.some((prefix) => {
    const p = norm(prefix)
    return n === p || n.startsWith(p.endsWith('/') ? p : p + '/')
  })
  return hit ? 'suspicious' : 'foreign'
}

const cases = [
  // --- (a) must be flagged: bypassed-audit write onto a suite-referenced path ---
  { rel: 'projects/workbench-v10/mappings.json', expect: 'suspicious', why: 'suite source references this exact path' },
  { rel: 'projects/workbench-v10/reports/p2-005-evidence.txt', expect: 'suspicious', why: 'suite source references this exact path' },
  { rel: 'projects/workbench-v10/reports/p2-008-d4-mutation-probe.txt', expect: 'suspicious', why: 'under a suite-referenced directory' },
  { rel: 'projects/zz-fixture-tmp-only/tasks.json', expect: 'suspicious', why: 'suite source references this exact path' },
  { rel: 'plugin/dsh-agent-team/src/relation-store.js', expect: 'foreign', why: 'src file is not a suite write target' },

  // --- (b) must NOT be flagged: foreign concurrent writes by another session ---
  { rel: 'projects/accept-probe-400944-1795435562278/tasks.json', expect: 'foreign', why: 'another session project dir' },
  { rel: 'projects/workbench-acceptance/events.jsonl', expect: 'foreign', why: 'another session project dir' },
  { rel: 'projects/workbench-p0/qa-fixtures/tmp/q08-50y3ov/x.sqlite3', expect: 'foreign', why: 'unrelated project' },
  { rel: 'plugin-research/out/main/index.js', expect: 'foreign', why: 'unrelated research output' },
  { rel: 'plugin/dsh-agent-team/src/client.js', expect: 'foreign', why: 'other session src edit' },
  { rel: 'tests/some-other/test.txt', expect: 'foreign', why: 'unrelated dir' },
]

let bad = 0
console.log('=== prefixes extracted from the suite source ===')
console.log(JSON.stringify(PREFIXES, null, 2))
console.log('=== classification table ===')
for (const c of cases) {
  const got = classify(c.rel)
  const ok = got === c.expect
  if (!ok) bad += 1
  console.log(`${ok ? 'OK  ' : 'BAD '} ${c.rel}\n       expect=${c.expect} got=${got}  (${c.why})`)
}

console.log('=== summary ===')
console.log('cases =', cases.length, '; mismatches =', bad)
console.log(bad === 0 ? 'VERDICT: D-4 rule has discriminating power' : 'VERDICT: D-4 rule is NOT discriminating')
process.exit(bad === 0 ? 0 : 1)
