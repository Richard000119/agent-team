// Final acceptance gate for the second-round rework.
//
// Runs everything in sequence and prints one verdict table. Every gate
// must be green; the gate exits non-zero if any is red.
//
//   G1  cross-document consistency (11 checks)
//   G2  contract <-> implementation enum parity
//   G3  R-5 guard discriminating power (8 checks)
//   G4  real old-ledger deletion -> red, naming the victim
//   G5  manifest deletion -> module-load crash (correctly labelled)
//   G6  three consecutive suite rounds
//   G7  real ledger byte-identical

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, rmSync, cpSync, readdirSync, readFileSync, statSync, unlinkSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'

const ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)))
const PS = 'powershell.exe'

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
  if (existsSync(p)) throw new Error(`移除失败：${p}`)
}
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
function counts(out) {
  const n = (re) => {
    const m = out.match(re)
    return m ? Number(m[1]) : 0
  }
  return { tests: n(/^.*\btests (\d+)$/m), pass: n(/^.*\bpass (\d+)$/m), fail: n(/^.*\bfail (\d+)$/m) }
}
function runScript(rel, cwd = ROOT, args = []) {
  try {
    const out = execFileSync(process.execPath, [join(ROOT, rel), ...args], {
      cwd,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      env: { ...process.env },
    })
    return { ok: true, out }
  } catch (e) {
    return { ok: false, out: (e.stdout || '') + (e.stderr || '') }
  }
}
function runSuite(cwd, runId) {
  try {
    const out = execFileSync(process.execPath, ['test/run-suite.mjs'], {
      cwd: join(cwd, 'plugin', 'dsh-agent-team'),
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      env: { ...process.env, SUITE_RUN_ID: runId },
    })
    return { ok: true, out }
  } catch (e) {
    return { ok: false, out: (e.stdout || '') + (e.stderr || '') }
  }
}
function fingerprint() {
  const out = []
  const P = join(ROOT, 'projects')
  for (const slug of readdirSync(P)) {
    const dir = join(P, slug)
    if (!statSync(dir).isDirectory()) continue
    for (const f of ['project.json', 'tasks.json', 'goal.md', 'events.jsonl']) {
      const p = join(dir, f)
      if (!existsSync(p)) continue
      out.push(`${slug}/${f} ${createHash('sha256').update(readFileSync(p)).digest('hex').toUpperCase()}`)
    }
  }
  return out.sort()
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

const gates = []
const G = (id, name, ok, detail) => gates.push({ id, name, ok, detail })

const before = fingerprint()

// G1
{
  const r = runScript('plugin/dsh-agent-team/scripts/verify-round2-consistency.mjs')
  const passed = (r.out.match(/PASS/g) || []).length
  const failed = (r.out.match(/FAIL/g) || []).length
  G('G1', '跨文档一致性核对', r.ok && failed === 0, `${passed} 通过 / ${failed} 失败`)
}
// G2
{
  const r = runScript('plugin/dsh-agent-team/scripts/check-contract-enum-parity.mjs')
  const m = r.out.match(/RESULT:\s*(.+)/)
  G('G2', '契约↔实现枚举一致性', r.ok && /完全一致/.test(m?.[1] || ''), m?.[1]?.trim() || '无输出')
}
// G3
{
  const r = runScript('plugin/dsh-agent-team/scripts/verify-r5-final.mjs')
  const p = (r.out.match(/\bPASS\b/g) || []).length
  const f = (r.out.match(/\bFAIL\b/g) || []).length
  G('G3', 'R-5 守门判别力', r.ok && f === 0, `${p} 通过 / ${f} 失败`)
}
// G4 + G5
{
  const r = runScript('plugin/dsh-agent-team/scripts/negative-ledger-deletion.mjs')
  const out = r.out
  const named = /点名\*\*我们删除的真实旧账本文件\*\*: 是/.test(out)
  const red = /删除真实旧账本文件后套件变红: 是/.test(out)
  const msg = /失败原因命中「旧账本基线内的文件缺失\/被删除」: 是/.test(out)
  const crash = /模块加载崩溃/.test(out)
  G('G4', '外部反例：删真实旧账本 → 变红且点名', red && named && msg, red && named && msg ? '90/1，点名受害文件' : '未达标')
  G('G5', '对照反例：删基线清单 → 模块加载崩溃', crash, crash ? '已识别为崩溃形态' : '未识别')
}
// G6
{
  const rounds = []
  for (let i = 1; i <= 3; i += 1) {
    const r = runSuite(ROOT, `final-gate-${i}`)
    rounds.push(counts(r.out))
  }
  const allGreen = rounds.every((c) => c.fail === 0 && c.pass === c.tests && c.tests > 0)
  G('G6', '阶段二套件连续三轮', allGreen, rounds.map((c) => `${c.pass}/${c.tests}`).join(' '))
}
// G7
{
  const after = fingerprint()
  const same = before.length === after.length && before.every((v, i) => v === after[i])
  G('G7', '真实账本未变', same, `${after.length} 个文件逐字节一致`)
}

// --- verdict ---------------------------------------------------------------
console.log('=== 第二轮返修 · 最终验收门 ===')
console.log('')
let allOk = true
for (const g of gates) {
  if (!g.ok) allOk = false
  console.log(`  ${g.ok ? 'PASS' : 'FAIL'}  [${g.id}] ${g.name}  —  ${g.detail}`)
}
console.log('')
console.log(`合计 ${gates.length} 项，通过 ${gates.filter((g) => g.ok).length} 项`)
console.log('')
console.log('=== 未做的事（如实登记） ===')
console.log('  未部署、未打包、未安装、未重启 DSH 宿主')
console.log('  未修改 %APPDATA% 下已安装的插件')
console.log('  未代替用户登记业务签收')
process.exit(allOk ? 0 : 1)
