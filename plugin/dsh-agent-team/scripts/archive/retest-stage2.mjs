// Second-round correction to retest-stage2.mjs: the negative case was
// MISLABELLED. It deletes the baseline MANIFEST, not the old ledger.
//
//   Previous wording in the report: "隔离副本删除基线账本"
//   What it actually did:      deleted
//     projects/workbench-v10/reports/baseline-hashes.txt
//   i.e. the manifest that LISTS the protected ledger files.
//
// The manifest-deletion case is still worth running -- it proves "a missing
// manifest stops the acceptance run" -- but it must be NAMED correctly, and
// the real "deleted old ledger reports red" case now lives in
// scripts/negative-ledger-deletion.mjs.
//
// This script therefore:
//   - renames the case to what it actually does,
//   - delegates the real ledger-deletion negative to the dedicated script,
//   - keeps the three-round retest and the real-ledger-unchanged check.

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
console.log(`=== 真实账本基线：${before.length} 个文件 ===`)

console.log('')
console.log('=== 1. 连续三轮（经套件运行器） ===')
const rounds = []
for (let round = 1; round <= 3; round += 1) {
  const r = runRunner(ROOT, `stage2-retest2-${round}`)
  const c = counts(r.out)
  rounds.push(c)
  console.log(`  第 ${round} 轮: tests=${c.tests} pass=${c.pass} fail=${c.fail}  ${c.fail === 0 ? 'PASS' : '<<< 不符'}`)
  if (c.fail > 0) {
    for (const l of r.out.split('\n')) {
      if (/AssertionError|Error:|not ok|✖ /.test(l) && !/AUDIT/.test(l)) console.log('      ' + l.trim().slice(0, 200))
    }
  }
}
const allGreen = rounds.every((c) => c.fail === 0 && c.pass === c.tests && c.tests > 0)

console.log('')
console.log('=== 2. 反例：删除基线清单文件本身（缺清单则无法继续验收） ===')
const iso = join(tmpdir(), `p2-retest2-${process.pid}`)
removeDirVerified(iso)
cpSync(ROOT, iso, {
  recursive: true,
  filter: (src) => {
    const rel = src.slice(ROOT.length)
    return !rel.includes('node_modules') && !rel.includes('.agent-teams') && !rel.includes('.git')
  },
})
const manifest = join(iso, 'projects', 'workbench-v10', 'reports', 'baseline-hashes.txt')
console.log(`  副本: ${iso}`)
console.log(`  清单文件删除前存在: ${existsSync(manifest)}`)
removeFileVerified(manifest)
console.log(`  删除后仍存在: ${existsSync(manifest) ? '是 <<<' : '否'}`)

const isoRun = runRunner(iso, 'stage2-retest2-manifest-deleted')
const ic = counts(isoRun.out)
const enoent = /ENOENT[\s\S]{0,300}baseline-hashes\.txt/.test(isoRun.out)
console.log(`  隔离副本: tests=${ic.tests} pass=${ic.pass} fail=${ic.fail}`)
console.log(`  失败直接指向缺失的清单文件: ${enoent ? '是' : '否'}`)
console.log(`  失败形态: ${enoent ? '模块加载崩溃（缺清单无法加载基线）' : '其它'}`)
console.log('  >>> 注意：此反例**不是**「旧账本被删会报红」；后者见 scripts/negative-ledger-deletion.mjs')
removeDirVerified(iso)

console.log('')
console.log('=== 3. 真实账本是否被改动 ===')
const after = ledgerFingerprint()
const same = before.length === after.length && before.every((v, i) => v === after[i])
console.log(`  改动前 ${before.length} 个文件，改动后 ${after.length} 个文件`)
console.log(`  逐文件 sha256 完全一致: ${same ? '是' : '否 <<<'}`)
if (!same) {
  for (const v of before) if (!after.includes(v)) console.log(`      消失/改变: ${v}`)
  for (const v of after) if (!before.includes(v)) console.log(`      新增/改变: ${v}`)
}

console.log('')
console.log('=== 结论 ===')
console.log(`  三轮全绿: ${allGreen ? '是' : '否'}`)
console.log(`  每轮用例数: ${rounds.map((c) => c.tests).join(' / ')}`)
console.log(`  真实账本未变: ${same ? '是' : '否'}`)
process.exit(allGreen && same ? 0 : 1)
