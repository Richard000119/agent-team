// Captain end-of-batch integrity check for P4.
//
// Proves that the whole wiring batch caused ZERO damage to:
//   (a) the p0 database   (.agent-team-workbench-p0/p0.sqlite3)
//   (b) the old ledgers   (projects/*/project.json|tasks.json|goal.md|events.jsonl)
//   (c) the live mapping  (projects/workbench-v10/mappings.json) — expected to CHANGE (D-1 migration)
//
// READ-ONLY. Never writes to p0, to any old ledger, or to the mapping document.
// Exit: 0 = no damage, 1 = damage detected, 2 = harness error.
import { readFileSync, existsSync, statSync, unlinkSync } from 'node:fs'
import { join, resolve, dirname, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(HERE, '..', '..', '..')
const EVIDENCE = join(HERE, 'P4-001-evidence')

const P0_DB = join(REPO, '.agent-team-workbench-p0', 'p0.sqlite3')
const P0_BASELINE = join(EVIDENCE, 'p0-baseline-values.json')
const LEDGER_BASELINE = join(EVIDENCE, 'old-ledger-baseline.json')
const MAPPINGS = join(REPO, 'projects', 'workbench-v10', 'mappings.json')

const NEW_PROJECT_ID = '55ead5e5-eccb-4f87-bae9-c2acbba63684'
const OLD_PROJECT_ID = '9db3a25d-9880-5287-a46b-972ddece09ff'

let failures = 0
const lines = []
function say(s) { lines.push(s); console.log(s) }
function check(ok, label, detail = '') {
  if (!ok) failures += 1
  say(`${ok ? 'OK  ' : 'FAIL'} ${label}${detail ? '  — ' + detail : ''}`)
}

function sha256File(p) {
  return createHash('sha256').update(readFileSync(p)).digest('hex')
}

say('P4 end-of-batch integrity check')
say(`repo    : ${REPO}`)
say(`node    : ${process.version}`)
say('')

// ---------------------------------------------------------------- p0 zero damage
say('--- (a) p0 database zero damage ---')
if (!existsSync(P0_BASELINE)) {
  say(`FAIL baseline missing: ${relative(REPO, P0_BASELINE)}`)
  failures += 1
} else {
  const baseline = JSON.parse(readFileSync(P0_BASELINE, 'utf8'))
  // The helper writes its rows to a JSON file and we read that file
  // (encoding-safe: the console codepage mangles non-ASCII on stdout).
  const helper = join(HERE, 'p4-p0-readonly-dump.py')
  const out = join(process.env.TEMP || '.', `p4-eob-p0-${Date.now()}.json`)
  execFileSync('py', ['-3', helper, REPO, out], { stdio: 'ignore' })
  const current = JSON.parse(readFileSync(out, 'utf8'))
  try { unlinkSync(out) } catch { /* ignore */ }

  const baseTables = Object.keys(baseline).sort()
  const curTables = Object.keys(current).sort()
  check(JSON.stringify(baseTables) === JSON.stringify(curTables),
    'p0 table set identical', `${baseTables.length} tables`)

  let diffs = 0
  const detail = []
  let totalRows = 0
  for (const t of baseTables) {
    const b = baseline[t]
    const c = current[t]
    totalRows += (b?.rowCount ?? 0)
    if (JSON.stringify(b) !== JSON.stringify(c)) {
      diffs += 1
      detail.push(t)
    }
  }
  check(diffs === 0, 'p0 per-table row values identical to pre-migration baseline',
    diffs === 0 ? 'diffs=0' : `diffs=${diffs} in ${detail.join(',')}`)
  say(`     (baseline rows total: ${totalRows})`)
}
const p0Stat = statSync(P0_DB)
say(`     p0 mtime = ${p0Stat.mtime.toISOString()}   (batch started ~2026-11-24 19:50 local => must be older)`)
check(p0Stat.mtime.getTime() < Date.parse('2026-11-24T11:50:00Z'),
  'p0 file not written during this batch', `mtime=${p0Stat.mtime.toISOString()}`)

// ---------------------------------------------------------------- old ledger zero damage
say('')
say('--- (b) old ledgers zero damage ---')
if (!existsSync(LEDGER_BASELINE)) {
  say(`FAIL baseline missing: ${relative(REPO, LEDGER_BASELINE)}`)
  failures += 1
} else {
  const baseline = JSON.parse(readFileSync(LEDGER_BASELINE, 'utf8'))
  // Baseline keys are relative to `projects/` (e.g. "team-smoke/events.jsonl"),
  // NOT to the repo root.
  const files = baseline.files || baseline
  const names = Object.keys(files)
  let changed = 0
  let missing = 0
  const changedNames = []
  for (const name of names) {
    const abs = join(REPO, 'projects', name)
    if (!existsSync(abs)) { missing += 1; changedNames.push(`MISSING:${name}`); continue }
    const want = typeof files[name] === 'string' ? files[name] : files[name].sha256
    if (sha256File(abs) !== want) { changed += 1; changedNames.push(name) }
  }
  check(changed === 0, 'old-ledger files byte-identical to baseline', `changed=${changed}`)
  check(missing === 0, 'no old-ledger file missing', `missing=${missing}`)
  if (changedNames.length) say(`     differing: ${changedNames.slice(0, 10).join(', ')}`)
  say(`     (baseline file count: ${baseline.fileCount ?? names.length})`)
}

// ---------------------------------------------------------------- mapping expected change
say('')
say('--- (c) live mapping (D-1 migration: EXPECTED to have changed) ---')
const mapStat = statSync(MAPPINGS)
const mapSha = sha256File(MAPPINGS)
const mapping = JSON.parse(readFileSync(MAPPINGS, 'utf8'))
say(`     sha256   = ${mapSha}`)
say(`     mtime    = ${mapStat.mtime.toISOString()}`)
say(`     bytes    = ${mapStat.size}`)
check(mapping.schemaVersion === 1, 'mapping schemaVersion stays 1 (reader contract)', `schemaVersion=${mapping.schemaVersion}`)
check(mapping.projects.length === 2, 'mapping has 2 project records', `length=${mapping.projects.length}`)
const cur = mapping.projects.find((p) => p.generationRole === 'current')
const alias = mapping.projects.find((p) => p.generationRole === 'historical-alias')
check(cur?.projectId === NEW_PROJECT_ID, 'current projectId is the host-authoritative NEW id')
check(alias?.projectId === OLD_PROJECT_ID, 'old id retained as historical alias (history not erased)')
check(mapping.missions.length === 12, 'mission count unchanged', `count=${mapping.missions.length}`)
check(mapping.missions.every((m) => m.projectId === NEW_PROJECT_ID), 'all missions carry the NEW projectId')
check(mapping.missions.every((m) => m.projectIdPrevious === OLD_PROJECT_ID), 'all missions retain projectIdPrevious')
check(mapping.stats?.currentProjectId === NEW_PROJECT_ID, 'stats.currentProjectId points at the current identity')
// p0BindingConsistency lives under the current project's workspaceBinding.
const pbc = cur?.workspaceBinding?.p0BindingConsistency
check(pbc?.consistent === false,
  'p0BindingConsistency.consistent=false (host-side defect honestly recorded)',
  `consistent=${pbc?.consistent} reasonCode=${pbc?.reasonCode}`)
check(Array.isArray(pbc?.reasonCodes) && pbc.reasonCodes.length === 3,
  'p0BindingConsistency carries all 3 reason codes', `codes=${(pbc?.reasonCodes || []).length}`)

say('')
say(failures === 0 ? 'VERDICT=ZERO_DAMAGE' : `VERDICT=DAMAGE_DETECTED (${failures} failed check(s))`)
process.exit(failures === 0 ? 0 : 1)
