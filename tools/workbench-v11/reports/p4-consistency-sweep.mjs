// Captain final consistency sweep for the P4 batch.
//
// Checks that every batch artifact tells the SAME story. The failure mode this
// guards against is "document drift": one file still says "D-1 not yet applied",
// another says "400", a third still lists K-3 as effective. Those are exactly
// the D-1..D-4 findings the t4 review raised, and they were fixed by hand.
//
// Each check is deliberately LITERAL: it looks for specific strings that must
// NOT appear, and specific strings that MUST appear, in each file.
//
// READ-ONLY.
import { readFileSync, existsSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

// Resolve relative to THIS FILE's directory, via import.meta.url (never by
// string-munging a file:// URL, which leaks the scheme into the path).
const HERE = dirname(fileURLToPath(import.meta.url))
const V11 = resolve(HERE, '..')

let fails = 0
let checks = 0

function mustContain(file, needle, label) {
  checks++
  const p = join(V11, file)
  if (!existsSync(p)) { console.log(`  FAIL  ${file}: MISSING FILE`); fails++; return }
  const s = readFileSync(p, 'utf8')
  if (s.includes(needle)) console.log(`  OK    ${label}`)
  else { console.log(`  FAIL  ${label}  (missing: ${needle.slice(0, 70)})`); fails++ }
}

function mustNotContain(file, needle, label) {
  checks++
  const p = join(V11, file)
  if (!existsSync(p)) { console.log(`  FAIL  ${file}: MISSING FILE`); fails++; return }
  const s = readFileSync(p, 'utf8')
  if (!s.includes(needle)) console.log(`  OK    ${label}`)
  else { console.log(`  FAIL  ${label}  (still present: ${needle.slice(0, 70)})`); fails++ }
}

console.log('P4 batch — final consistency sweep')
console.log('')

// --- 1. mappings.json fingerprint must be the CURRENT one everywhere --------
console.log('[1] mappings.json fingerprint consistency')
for (const f of [
  'artifacts/P4-000-wiring-contract.md',
  'artifacts/P4-001-identity-migration.md',
  'artifacts/P4-001a-criteria-and-rulings.md',
  'artifacts/P4-003-host-handshake.md',
  'artifacts/P4-005-real-closed-loop.md',
  'artifacts/P4-008-host-restart-verdict.md',
  'artifacts/P4-009-b6-and-t206-verdict.md',
]) {
  mustContain(f, '673936c8', `${f}: carries the current mappings sha`)
}

console.log('')
// --- 2. K-3 must never be presented as effective ---------------------------
console.log('[2] K-3 withdrawal must be visible wherever K-3 is mentioned')
for (const f of [
  'artifacts/P4-001-identity-migration.md',
  'artifacts/P4-001a-criteria-and-rulings.md',
]) {
  mustContain(f, '撤回', `${f}: K-3 marked withdrawn`)
}
mustContain('reports/P4-001-K3-schemaVersion-withdrawal.md', 'K-3', 'the K-3 withdrawal one-pager exists')

console.log('')
// --- 3. the withdrawn bump must not appear as a live instruction ------------
console.log('[3] schemaVersion stays 1 — no live "bump to 2" instruction')
mustNotContain('reports/p4-migrate-projectid.mjs', 'schemaVersion = 2', 'migrate script has no bump')
mustNotContain('reports/p4-criteria.mjs', "schemaVersion === 2", 'criteria no longer assert the literal 2')

console.log('')
// --- 4. WORKSPACE_FORBIDDEN must be 403, not 400 ---------------------------
console.log('[4] WORKSPACE_FORBIDDEN status code')
mustNotContain('artifacts/P4-003-host-handshake.md', '400 `WORKSPACE_FORBIDDEN`', 'P4-003 no longer says 400')

console.log('')
// --- 5. the batch must not claim a live closed loop ------------------------
console.log('[5] evidence-level discipline')
mustContain('artifacts/P4-005-real-closed-loop.md', '本批未执行真实闭环', 'P4-005 states the loop was NOT executed')
mustContain('artifacts/P4-000-wiring-contract.md', '本批零模型调用', 'contract states zero model calls')
mustContain('artifacts/P4-008-host-restart-verdict.md', '不是接线错', 'host verdict: not a wiring error')

console.log('')
// --- 6. the two Captain fixes must be recorded ------------------------------
console.log('[6] B-6 and T2-06 fixes are on record')
mustContain('artifacts/P4-009-b6-and-t206-verdict.md', 'maxBuffer', 'P4-009 documents the maxBuffer fix')
mustContain('artifacts/P4-009-b6-and-t206-verdict.md', '过时判据', 'P4-009 documents the stale-criterion finding')
mustContain('artifacts/P4-000-wiring-contract.md', 'maxBuffer', 'contract mentions B-6')

console.log('')
// --- 7. no leftover "D-1 not yet applied" claims ---------------------------
console.log('[7] no stale "D-1 not applied" claims left standing')
for (const f of ['artifacts/P4-001a-criteria-and-rulings.md', 'artifacts/P4-003-host-handshake.md']) {
  const p = join(V11, f)
  const s = readFileSync(p, 'utf8')
  checks++
  // Any sentence claiming D-1 is not applied must be accompanied by a marker.
  const bad = [...s.matchAll(/D-1[^\n]{0,40}尚未落盘/g)].filter((m) => {
    // Look for a marker in the surrounding CONTEXT. The window must be wide
    // enough to reach a 时效标注 block that covers a whole table (the §6
    // marker sits ~4 lines after the §6 table's last row).
    const line = s.slice(Math.max(0, m.index - 1200), m.index + 1200)
    return !/(已过时|撤回|时效标注|superseded|已落盘|已执行|过时结论)/.test(line)
  })
  if (bad.length === 0) console.log(`  OK    ${f}: no unmarked "D-1 not applied" claim`)
  else { console.log(`  FAIL  ${f}: ${bad.length} unmarked stale claim(s)`); fails++ }
}

console.log('')
console.log(`checks=${checks}  failures=${fails}`)
console.log(`VERDICT=${fails === 0 ? 'CONSISTENT' : 'DRIFT_DETECTED'}`)
process.exit(fails === 0 ? 0 : 1)
