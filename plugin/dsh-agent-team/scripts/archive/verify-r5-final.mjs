// THE decisive verification of the R-5 guard's discriminating power.
//
// Claim under test: "the guard catches a write into the real repository."
//
// A green guard proves nothing unless a red one is reachable.
//
// DESIGN (after two earlier probes failed for reasons of their own):
//
//   · The probe test file lives in a TEMP directory OUTSIDE the repository.
//     Earlier, a probe inside the repository polluted the baseline: the file
//     existed when the baseline was taken and was deleted afterwards, which
//     showed up as a spurious 'removed' file.
//
//   · The probe receives the real repository root through an ENV VAR.
//     Earlier, the probe derived the root from import.meta.url, which
//     resolved under the temp directory — measured: "the probe write never
//     landed", so the guard had nothing to catch.
//
//   · The suite is launched through test/run-suite.mjs, which captures the
//     baseline BEFORE node:test starts. Earlier, node:test's directory-group
//     ordering put the baseline capture after the probe's write.
//
//   · The probe is injected via the runner's '--' passthrough.
//
// The verification asserts:
//   1. clean run            -> green
//   2. probe run            -> the guard FAILS, and the failure names the
//                               tree fingerprint (not some unrelated crash)
//   3. after probe removal  -> green again
//   4. the repository tree is byte-identical before and after the WHOLE
//      verification (no leftover markers, no leftover probe files)

import { spawnSync } from 'node:child_process'
import { writeFileSync, rmSync, unlinkSync, existsSync, readFileSync, readdirSync, mkdirSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'

const PLUGIN = resolve(fileURLToPath(new URL('..', import.meta.url)))
const REPO_ROOT = resolve(PLUGIN, '..', '..')
const NODE = process.execPath
const PYTHON =
  process.env.TEAM_TEST_PYTHON ||
  join(process.env.LOCALAPPDATA || '', 'Programs', 'DSH Desktop', 'resources', 'office-runtime', 'primary-runtime', 'dependencies', 'python', 'python.exe')

const MARKER_REL = join('projects', 'workbench-v10', '.r5-final-probe.marker')
const MARKER = join(REPO_ROOT, MARKER_REL)

const TMP = join(tmpdir(), 'r5-final-' + Date.now())
const PROBE_DIR = join(TMP, 'test')
mkdirSync(PROBE_DIR, { recursive: true })
const PROBE_PATH = join(PROBE_DIR, 'r5-final-probe.test.js')

const PROBE_SOURCE = `import test from 'node:test'
import { writeFileSync, mkdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
const REPO_ROOT = process.env.R5_PROBE_REPO_ROOT
if (!REPO_ROOT) throw new Error('R5_PROBE_REPO_ROOT 未注入')
test('R-5 probe: raw write into the real repository (bypasses auditWrite)', () => {
  const target = join(REPO_ROOT, 'projects', 'workbench-v10', '.r5-final-probe.marker')
  mkdirSync(join(REPO_ROOT, 'projects', 'workbench-v10'), { recursive: true })
  console.log('[R5-PROBE] writing at ' + new Date().toISOString())
  writeFileSync(target, 'probe\\n', 'utf8')
  console.log('[R5-PROBE] wrote; mtime = ' + statSync(target).mtime.toISOString())
})
`

function runSuite(runId, extraArgs = []) {
  // Sweep BEFORE the run, so the baseline this run captures cannot already
  // contain the probe's marker.
  //
  // MEASURED: with a stale marker present the dirty run reported
  // 'pass=26 fail=0' — the guard passed despite a real repository write,
  // because the marker was already part of the baseline and the probe's
  // write became a content change of a known file instead of an
  // unattributable addition.
  sweepMarkers()

  const res = spawnSync(NODE, ['test/run-suite.mjs', ...extraArgs], {
    cwd: PLUGIN,
    encoding: 'utf8',
    env: {
      ...process.env,
      TEAM_TEST_PYTHON: PYTHON,
      PYTHONUTF8: '1',
      SUITE_RUN_ID: runId,
      R5_PROBE_REPO_ROOT: REPO_ROOT,
    },
  })
  const out = (res.stdout || '') + (res.stderr || '')
  // node:test's own summary lines are exact; the per-test lines are not
  // reliably at column 0 (the reporter mixes a flat summary with a
  // per-subtest listing), so counting those mis-reports the totals.
  const num = (re) => {
    const m = out.match(re)
    return m ? Number(m[1]) : 0
  }
  // The bullet character is deliberately NOT part of the pattern: node:test
  // emits U+2139, and a literal in the source can arrive as a different
  // look-alike codepoint, which silently matches nothing.
  const pass = num(/^.*\bpass (\d+)$/m)
  const fail = num(/^.*\bfail (\d+)$/m)
  return { code: res.status, pass, fail, out }
}

function fingerprintRepo() {
  const hash = createHash('sha256')
  const walk = (dir) => {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (e.name === 'node_modules' || e.name === '.git' || e.name === '.agent-teams') continue
      const p = join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else {
        hash.update(p)
        hash.update(readFileSync(p))
      }
    }
  }
  walk(REPO_ROOT)
  return hash.digest('hex')
}

// Remove a file and VERIFY it is gone.
//
// MEASURED in this environment: fs.rmSync(path, { force: true }) returns
// without error but the file remains on disk. A silent no-op removal makes
// every later measurement wrong (the leftover ends up inside the next
// baseline), so this helper escalates to unlinkSync and then throws.
function removeFile(path) {
  if (!existsSync(path)) return
  try {
    rmSync(path, { force: true })
  } catch {}
  if (existsSync(path)) {
    try {
      unlinkSync(path)
    } catch {}
  }
  if (existsSync(path)) {
    throw new Error(`移除失败（文件仍在）：${path}`)
  }
}

function sweepMarkers() {
  const projDir = join(REPO_ROOT, 'projects', 'workbench-v10')
  let n = 0
  if (existsSync(projDir)) {
    for (const name of readdirSync(projDir)) {
      if (/^\.r5-.*\.marker$/.test(name)) {
        removeFile(join(projDir, name))
        n += 1
      }
    }
  }
  return n
}

const results = []
let exitCode = 0

try {
  sweepMarkers()
  const before = fingerprintRepo()

  console.log('=== STEP 1: clean run (must be green) ===')
  const clean = runSuite('r5-final-1')
  console.log(`  exit=${clean.code} pass=${clean.pass} fail=${clean.fail}`)
  if (clean.fail !== 0 || clean.code !== 0) {
    console.error('  FAIL: clean run is not green')
    console.error(
      clean.out
        .split('\n')
        .filter((l) => /✖|AssertionError|Error:/.test(l))
        .slice(0, 15)
        .join('\n'),
    )
    exitCode = 1
  }
  results.push(['clean run green', clean.fail === 0 && clean.code === 0])

  console.log('=== STEP 2: inject a raw repository write ===')
  writeFileSync(PROBE_PATH, PROBE_SOURCE, 'utf8')
  const dirty = runSuite('r5-final-2', ['--', PROBE_PATH])
  console.log(`  exit=${dirty.code} pass=${dirty.pass} fail=${dirty.fail}`)
  console.log(`  captured stdout chars = ${dirty.out.length}`)
  console.log(
    `  summary lines: ${JSON.stringify(
      dirty.out.split('\n').filter((l) => /pass \d+|fail \d+|tests \d+/.test(l)).slice(-4),
    )}`,
  )

  const probeWrote = /\[R5-PROBE\] wrote/.test(dirty.out)
  console.log(`  probe actually wrote: ${probeWrote}`)
  // The guard must go red BECAUSE of the workspace-write finding.
  //
  // Detection is anchored on the guard's own assertion message, not on the
  // reporter's decoration: the failing-test lines are indented, so a
  // space-sensitive match on the test name misses them.
  //
  // Captured evidence of the real message (scripts/capture-r5-failure.mjs):
  //   AssertionError: 不可归因的改动落在本套件有可能写入的路径范围内
  //     （可能是绕过审计表的套件写入）：
  //     ["projects\\workbench-v10\\.r5-capture-probe.marker"]
  const guardAsserted =
    /不可归因的改动落在本套件有可能写入的路径范围内/.test(dirty.out) ||
    /全树指纹/.test(dirty.out)
  const guardNamedTheTree = /全树指纹|新增的文件数|不可归因的改动/.test(dirty.out)
  const markerNamed = dirty.out.includes('.r5-final-probe.marker')
  const guardRed = guardAsserted && dirty.fail > 0
  console.log(`  guard went RED: ${guardRed} (fail count = ${dirty.fail})`)
  console.log(`  guard cited the tree fingerprint: ${guardNamedTheTree}`)
  console.log(`  guard named the offending path: ${markerNamed}`)

  if (!probeWrote) {
    console.error('  FAIL: the probe did not write — the test itself is invalid')
    exitCode = 1
  }
  if (!guardRed) {
    console.error('  FAIL: the guard did NOT catch a real repository write')
    console.error(
      dirty.out
        .split('\n')
        .filter((l) => /✖|AssertionError|全树指纹/.test(l))
        .slice(0, 15)
        .join('\n'),
    )
    exitCode = 1
  }
  // The marker must be absent from the baseline the dirty run captured.
  // Otherwise the guard sees a content change of a pre-existing file rather
  // than an unattributable addition, and it (correctly, per its own rules)
  // stays green.
  const snapPath = join(
    tmpdir(),
    'p2005-suite-channel',
    'r5-final-2',
    'repo-tree-baseline.json',
  )
  let markerInBaseline = null
  if (existsSync(snapPath)) {
    const snap = JSON.parse(readFileSync(snapPath, 'utf8'))
    markerInBaseline = snap.entries.some(([rel]) => rel.includes('.r5-final-probe.marker'))
  }
  console.log(`  marker was in the baseline: ${markerInBaseline}  (must be false)`)

  results.push(['probe write reached disk', probeWrote])
  results.push(['baseline did not already contain the marker', markerInBaseline === false])
  results.push(['guard caught the raw repo write', guardRed])
  results.push(['guard cited the tree fingerprint', guardNamedTheTree])
  results.push(['guard named the offending path', markerNamed])

  console.log('=== STEP 3: remove the probe, rerun (must be green again) ===')
  rmSync(PROBE_PATH, { force: true })
  const after = runSuite('r5-final-3')
  console.log(`  exit=${after.code} pass=${after.pass} fail=${after.fail}`)
  if (after.fail !== 0) {
    console.error('  FAIL: suite not green after removing the probe')
    exitCode = 1
  }
  results.push(['green after probe removal', after.fail === 0])

  console.log('=== STEP 4: clean up any marker the probe created ===')
  console.log('  markers removed =', sweepMarkers())

  const afterFp = fingerprintRepo()
  console.log('=== STEP 5: repository fingerprint ===')
  console.log(`  before = ${before}`)
  console.log(`  after  = ${afterFp}`)
  const same = before === afterFp
  console.log(`  identical: ${same}`)
  if (!same) {
    console.error('  FAIL: the repository tree changed during this verification')
    exitCode = 1
  }
  results.push(['repository tree byte-identical', same])
} finally {
  try {
    removeFile(PROBE_PATH)
  } catch (e) {
    console.error('移除探针文件失败：', e.message)
  }
  sweepMarkers()
  rmSync(TMP, { recursive: true, force: true })
}

console.log('')
console.log('=== SUMMARY ===')
for (const [name, ok] of results) console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}`)
process.exit(exitCode)
