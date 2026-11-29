// The CORRECT external negative test: delete an old ledger FILE that the
// baseline manifest protects, and verify the real acceptance path reports it.
//
// WHY THIS FILE EXISTS (the audit's fifth finding):
//   The previous round's `retest-stage2.mjs` deleted
//     projects/workbench-v10/reports/baseline-hashes.txt
//   That is the baseline MANIFEST, not the old ledger it protects. It
//   proves "a missing manifest stops the acceptance run" (a module-load
//   crash), which is NOT the same as "a deleted old ledger reports red".
//   The report described it as "删除基线账本" -- wrong wording.
//
// TWO RED MUST BE DISTINGUISHED, and this script keeps them apart:
//
//   (A) THE SUITE'S OWN MUTANT CASES -- T2-01-B / T2-01-C in
//       acceptance-v2.test.js already delete a baseline file inside a
//       TEMP root and require the verdict. Those use the FIXTURE slug
//       `zz-fixture-tmp-a`, so their failure message names
//       "projects/zz-fixture-tmp-a/tasks.json". That is the suite
//       working as designed, not a defect.
//
//   (B) THE EXTERNAL CASE -- this script deletes a REAL ledger file
//       (projects/workbench-v08/tasks.json) in a copy of the whole repo,
//       so the REAL-WORKSPACE guard (T2-01, acceptance-v2.test.js:343)
//       must report it. This is the case that proves the real acceptance
//       path -- not a helper -- turns red on a deleted old ledger.
//
// The verdict must name BOTH:
//   - the suite's own fixture victim, and
//   - our externally deleted real ledger file.
//
// SAFETY: all deletion happens inside a TEMP copy. The real ledger is
// fingerprinted before and after and must be byte-identical.
//
// NOTE on temp-dir removal: Node's fs.rmSync does NOT delete directories
// reliably in this environment (MEASURED -- it silently no-ops). For
// directory removal this script shells out to PowerShell Remove-Item.

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, rmSync, cpSync, readdirSync, readFileSync, statSync, unlinkSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'

// ROOT must be the REPO root (the dir holding projects/ and plugin/).
// Derive it from this script's own location so the script produces the
// same result no matter what the current working directory is.
// This file lives at <repo>/plugin/dsh-agent-team/scripts/ -> three up.
const ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)))
const PS = 'powershell.exe'

function removeFileVerified(path) {
  if (!existsSync(path)) return
  try {
    rmSync(path, { force: true })
  } catch {}
  if (existsSync(path)) {
    try {
      unlinkSync(path)
    } catch {}
  }
  if (existsSync(path)) throw new Error(`移除失败（路径仍在）：${path}`)
}

function removeDirVerified(path) {
  if (!existsSync(path)) return
  // Node's rmSync does not reliably delete directories here -> use PowerShell.
  try {
    execFileSync(PS, ['-NoProfile', '-NonInteractive', '-Command', `Remove-Item -LiteralPath '${path.replace(/'/g, "''")}' -Recurse -Force -ErrorAction SilentlyContinue`], { encoding: 'utf8' })
  } catch {}
  if (existsSync(path)) {
    try {
      rmSync(path, { recursive: true, force: true })
    } catch {}
  }
  if (existsSync(path)) throw new Error(`目录移除失败（路径仍在）：${path}`)
}

function counts(out) {
  const n = (re) => {
    const m = out.match(re)
    return m ? Number(m[1]) : 0
  }
  return {
    tests: n(/^.*\btests (\d+)$/m),
    pass: n(/^.*\bpass (\d+)$/m),
    fail: n(/^.*\bfail (\d+)$/m),
  }
}

const PROJECTS = join(ROOT, 'projects')
function ledgerFingerprint() {
  const out = []
  for (const slug of readdirSync(PROJECTS)) {
    const dir = join(PROJECTS, slug)
    if (!statSync(dir).isDirectory()) continue
    for (const f of ['project.json', 'tasks.json', 'goal.md', 'events.jsonl']) {
      const p = join(dir, f)
      if (!existsSync(p)) continue
      const h = createHash('sha256').update(readFileSync(p)).digest('hex').toUpperCase()
      out.push(`${slug}/${f} ${h}`)
    }
  }
  return out.sort()
}
const before = ledgerFingerprint()

function runRunner(cwd, runId) {
  const pluginDir = join(cwd, 'plugin', 'dsh-agent-team')
  try {
    const out = execFileSync(process.execPath, ['test/run-suite.mjs'], {
      cwd: pluginDir,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      env: { ...process.env, SUITE_RUN_ID: runId },
    })
    return { ok: true, out }
  } catch (e) {
    return { ok: false, out: (e.stdout || '') + (e.stderr || '') }
  }
}

function copyRepo(dest) {
  removeDirVerified(dest)
  cpSync(ROOT, dest, {
    recursive: true,
    filter: (src) => {
      const rel = src.slice(ROOT.length)
      return !rel.includes('node_modules') && !rel.includes('.agent-teams') && !rel.includes('.git')
    },
  })
}

console.log('=== 反例 A：删除基线清单所保护的真实旧账本文件 ===')
const iso = join(tmpdir(), `p2-negA-${process.pid}`)
copyRepo(iso)

const manifestPath = join(iso, 'projects', 'workbench-v10', 'reports', 'baseline-hashes.txt')
const raw = readFileSync(manifestPath, 'utf8')
const at = raw.lastIndexOf('<<<SNAPSHOT-JSON>>>')
const rest = raw.slice(at + '<<<SNAPSHOT-JSON>>>'.length)
const end = rest.indexOf('<<<')
const doc = JSON.parse(rest.slice(0, end > 0 ? end : rest.length))
const listed = (doc.entries || []).map((e) => e.path).filter(Boolean)

// Pick a victim that IS in the manifest and IS a real ledger file.
const victimRel = listed.find((p) => /tasks\.json$/.test(p) && p.includes('workbench-v08'))
if (!victimRel) {
  console.error('FAIL: 找不到合适的受害文件')
  process.exit(1)
}
const victim = join(iso, victimRel)
console.log(`  清单列出 ${listed.length} 个受保护文件`)
console.log(`  选定受害文件（真实旧账本）: ${victimRel}`)
console.log(`  删除前存在: ${existsSync(victim)}`)
removeFileVerified(victim)
console.log(`  删除后仍存在: ${existsSync(victim) ? '是 <<<' : '否'}`)

const neg = runRunner(iso, 'p2-negA-ledger-deleted')
const nc = counts(neg.out)
console.log(`  隔离副本: tests=${nc.tests} pass=${nc.pass} fail=${nc.fail}`)

const baselineMsg = /旧账本基线内的文件(缺失|被删除)/.test(neg.out)
const namedOurVictim = neg.out.includes(victimRel)
const namedFixture = neg.out.includes('zz-fixture-tmp-a')
console.log(`  套件确实变红: ${nc.fail > 0 ? '是' : '否'}`)
console.log(`  失败消息命中「旧账本基线内的文件缺失/被删除」: ${baselineMsg ? '是' : '否'}`)
console.log(`  失败消息点名**我们删除的真实旧账本文件**: ${namedOurVictim ? '是' : '否'}`)
console.log(`  （套件自带的变异体用例另点了自己的 fixture 受害者）: ${namedFixture ? '是' : '否'}`)

console.log('  --- 失败原文（节选）---')
for (const l of neg.out.split('\n').filter((l) => /旧账本基线内的文件|旧账本完整性判负/.test(l)).slice(0, 3)) {
  console.log('      ' + l.trim().slice(0, 240))
}

removeDirVerified(iso)

console.log('')
console.log('=== 对照反例 B：删除基线清单文件本身（上一轮做的那个） ===')
const iso2 = join(tmpdir(), `p2-negB-${process.pid}`)
copyRepo(iso2)
const m2 = join(iso2, 'projects', 'workbench-v10', 'reports', 'baseline-hashes.txt')
removeFileVerified(m2)
console.log(`  基线清单删除后仍存在: ${existsSync(m2) ? '是 <<<' : '否'}`)
const neg2 = runRunner(iso2, 'p2-negB-manifest-deleted')
const nc2 = counts(neg2.out)
const isCrash = /ENOENT[\s\S]{0,300}baseline-hashes\.txt/.test(neg2.out)
console.log(`  隔离副本: tests=${nc2.tests} pass=${nc2.pass} fail=${nc2.fail}`)
console.log(`  失败形态: ${isCrash ? '模块加载崩溃（ENOENT 清单文件）' : '其它'}`)
console.log('  >>> 此反例证明的是「缺清单则无法继续验收」，**不是**「旧账本被删会报红」')
removeDirVerified(iso2)

console.log('')
console.log('=== 真实账本是否被改动 ===')
const after = ledgerFingerprint()
const same = before.length === after.length && before.every((v, i) => v === after[i])
console.log(`  改动前 ${before.length} 个文件，改动后 ${after.length} 个文件`)
console.log(`  逐文件 sha256 完全一致: ${same ? '是' : '否 <<<'}`)

const allGood = nc.fail > 0 && namedOurVictim && baselineMsg && same
console.log('')
console.log('=== 结论 ===')
console.log(`  删除真实旧账本文件后套件变红: ${nc.fail > 0 ? '是' : '否'}`)
console.log(`  失败原因命中「旧账本基线内的文件缺失/被删除」: ${baselineMsg ? '是' : '否'}`)
console.log(`  失败点名被删的真实旧账本文件: ${namedOurVictim ? '是' : '否'}`)
console.log(`  真实账本未变: ${same ? '是' : '否'}`)
process.exit(allGood ? 0 : 1)
