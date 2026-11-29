// Discriminating-power proof for verify-round2-consistency.mjs.
//
// A green check proves nothing unless a red is reachable. This mutates the
// documents in a TEMP copy and requires the checker to go RED for each
// mutation. If any mutation still passes, the checker is blind to that
// class of defect.
//
// MUTATIONS:
//   M1  V09-03: put the old self-contradicting ban back
//   M2  V09-05: remove the "superseded" marker
//   M3  V09-02: restore `admitted` as the live Attempt enum member
//   M4  V09-01 body: put "✅ 已用" back on C3
//   M5  V09-01: flip an S4 unknown back to S4✅
//   M6  V09-02: change one enum member so it no longer matches the code
//   M7  report: remove the §9 heading
//
// Each mutation must make the checker exit non-zero.

import { execFileSync } from 'node:child_process'
import { existsSync, rmSync, cpSync, readFileSync, writeFileSync, statSync, unlinkSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'

// ROOT must be the REPO root (the dir holding projects/ and plugin/).
// This script lives at <repo>/plugin/dsh-agent-team/scripts/, so the repo
// root is three levels up.
// Use fileURLToPath -- import.meta.url is PERCENT-ENCODED, so a raw
// pathname would leave "%E6%8A%80..." in the path.
const ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)))
const PS = 'powershell.exe'
const CHECK = 'plugin/dsh-agent-team/scripts/verify-round2-consistency.mjs'

function removeDirVerified(p) {
  if (!existsSync(p)) return
  try {
    execFileSync(PS, ['-NoProfile', '-NonInteractive', '-Command', `Remove-Item -LiteralPath '${p.replace(/'/g, "''")}' -Recurse -Force -ErrorAction SilentlyContinue`], { encoding: 'utf8' })
  } catch {}
  if (existsSync(p)) {
    try {
      rmSync(p, { recursive: true, force: true })
    } catch {}
  }
  if (existsSync(p)) throw new Error(`目录移除失败：${p}`)
}
function removeFileVerified(p) {
  if (!existsSync(p)) return
  try {
    rmSync(p, { force: true })
  } catch {}
  if (existsSync(p)) {
    try {
      unlinkSync(p)
    } catch {}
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

function runChecker(cwd) {
  try {
    const out = execFileSync(process.execPath, [CHECK], {
      cwd,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    })
    return { ok: true, out }
  } catch (e) {
    return { ok: false, out: (e.stdout || '') + (e.stderr || '') }
  }
}

function mutate(cwd, rel, fn) {
  const p = join(cwd, rel)
  const before = readFileSync(p, 'utf8')
  const after = fn(before)
  if (after === before) throw new Error(`变异未生效（内容未变）：${rel}`)
  writeFileSync(p, after, 'utf8')
  // A mutation that changed the file but NOT the row the corresponding
  // check reads is a mis-targeted mutant. It would masquerade as a
  // green mutant and be misread as a blind spot in the checker.
  // Require the mutation to state which line it touched.
  const touched = []
  const bl = before.split('\n')
  const al = after.split('\n')
  for (let i = 0; i < Math.max(bl.length, al.length); i += 1) {
    if (bl[i] !== al[i]) touched.push({ line: i + 1, before: bl[i], after: al[i] })
  }
  return touched
}

const MUTATIONS = [
  {
    id: 'M1',
    name: 'V09-03 恢复「任何模块不得写入」的自相矛盾禁令',
    rel: 'projects/workbench-v09/artifacts/V09-03-数据权威表.md',
    fn: (s) => s.replace('1. **阶段二关系库与只读适配器不得写入', '1. **任何模块不得写入'),
  },
  {
    id: 'M2',
    name: 'V09-05 移除 D-5 的「已被取代」标注',
    rel: 'projects/workbench-v09/artifacts/V09-05-分歧清单.md',
    fn: (s) => s.replace('已被取代', '已被保留'),
  },
  {
    id: 'M3',
    name: 'V09-02 把 admitted 恢复为生效枚举成员',
    rel: 'projects/workbench-v09/artifacts/V09-02-契约冻结.md',
    fn: (s) => s.replace('| `Attempt.executionStatus` | `created` / `delivering` / `accepted` /', '| `Attempt.executionStatus` | `created` / `admitted` / `accepted` /'),
  },
  {
    id: 'M4',
    name: 'V09-01 正文把 C3 的 S4 改回 ✅ 已用',
    rel: 'projects/workbench-v09/artifacts/V09-01-capability-matrix.md',
    fn: (s) => s.replace('| C3 | 管理总览聚合（overview） | ✅ | ✅ | ✅ | **unknown** |', '| C3 | 管理总览聚合（overview） | ✅ | ✅ | ✅ | ✅ 已用 |'),
  },
  {
    id: 'M5',
    name: 'V09-01 把一处 S4 unknown 改回 S4✅',
    rel: 'projects/workbench-v09/artifacts/V09-01-capability-matrix.md',
    fn: (s) => s.replace('**S4 unknown**', '**S4✅**'),
  },
  {
    id: 'M6',
    name: 'V09-02 改一个枚举成员，使其与代码不再一致',
    rel: 'projects/workbench-v09/artifacts/V09-02-契约冻结.md',
    // Target the §8.2 AUTHORITATIVE row specifically. The enum string
    // occurs in four places; a plain replace() would hit line 64 and
    // never reach the row C11 reads.
    fn: (s) =>
      s.replace(
        '| `Attempt.executionStatus` | `created` / `delivering` / `accepted` / `running` / `ended` / `failed` / `cancelled` / `unknown` |',
        '| `Attempt.executionStatus` | `created` / `delivering` / `accepted` / `running` / `ended` / `failed` / `cancelled` |',
      ),
  },
  {
    id: 'M7',
    name: '处置报告移除 §9 标题',
    rel: 'projects/workbench-v09/reports/V09-AUDIT-001-stage1-rework-disposition.md',
    fn: (s) => s.replace('## 9. 第二轮验收返修处置', '## 9. 标题被改'),
  },
]

console.log('=== 基线：未变异时必须全绿 ===')
const baseIso = join(tmpdir(), `r2-base-${process.pid}`)
copyRepo(baseIso)
const base = runChecker(baseIso)
const basePass = base.ok && !/FAIL/.test(base.out)
console.log(`  基线检查: ${basePass ? '全绿（符合预期）' : '未全绿 <<<'}`)
if (!basePass) {
  console.log(base.out.split('\n').filter((l) => /FAIL|合计/.test(l)).slice(0, 5).join('\n'))
}
removeDirVerified(baseIso)

console.log('')
console.log('=== 变异体：每个变异都必须让检查变红 ===')
let allRed = true
for (const m of MUTATIONS) {
  const iso = join(tmpdir(), `r2-${m.id}-${process.pid}`)
  copyRepo(iso)
  let touched = []
  try {
    touched = mutate(iso, m.rel, m.fn)
  } catch (e) {
    console.log(`  ${m.id}  MUTATE-FAIL  ${e.message}`)
    allRed = false
    removeDirVerified(iso)
    continue
  }
  const r = runChecker(iso)
  const wentRed = !r.ok || /FAIL/.test(r.out)
  if (!wentRed) allRed = false
  const failedIds = [...r.out.matchAll(/\[(C\d+)\]/g)].map((x) => x[1])
  const failing = r.out.split('\n').filter((l) => l.includes('FAIL')).map((l) => l.trim().slice(0, 90))
  console.log(`  ${m.id}  ${wentRed ? 'RED  ' : 'GREEN <<<  '} ${m.name}`)
  for (const t of touched.slice(0, 2)) {
    console.log(`          变异行 L${t.line}: ${String(t.before).slice(0, 70)}`)
    console.log(`              ->  ${String(t.after).slice(0, 70)}`)
  }
  for (const f of failing.slice(0, 3)) console.log(`          ${f}`)
  removeDirVerified(iso)
}

console.log('')
console.log('=== 结论 ===')
console.log(`  基线全绿: ${basePass ? '是' : '否'}`)
console.log(`  每个变异都变红: ${allRed ? '是' : '否'}`)
console.log(`  => 检查具备判别力: ${basePass && allRed ? '是' : '否'}`)
process.exit(basePass && allRed ? 0 : 1)
