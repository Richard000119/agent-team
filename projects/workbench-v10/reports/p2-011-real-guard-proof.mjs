// P2-011 真实守门路径验证：
// 复制整个工作区到临时根 → 删掉一个**真实基线**旧账本文件 →
// 用**真实工作区守门用的同一套判据**（verifyLedgerIntegrity，真实路径已收敛到它）
// 对该临时根跑一遍 → 必须判负。
//
// 这是 Captain 复现场景的**安全等价物**：
// Captain 真删 `projects/workbench-v09/tasks.json` 后跑完整验收命令 → 绿灯。
// 本脚本用临时根副本复现同一场景，**不碰任何真实旧账本文件**。
//
// 同时验证：真实工作区（未受损）跑同一套判据 → 必须**不**判负（不得假红）。
import { mkdtempSync, rmSync, cpSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import {
  loadLedgerBaseline,
  snapshotLedgers,
  verifyLedgerIntegrity,
} from '../../../plugin/dsh-agent-team/test/acceptance-v2-fixtures.mjs'

const REPO_ROOT = fileURLToPath(new URL('../../..', import.meta.url)).replace(/^\/([A-Za-z]:)/, '$1')
const VICTIM = 'projects/workbench-v09/tasks.json'

const results = []
function check(name, ok, detail) {
  results.push({ name, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}\n      ${detail}`)
}

// ── 步骤 1：复制工作区的 projects/ 与基线清单到临时根 ──────────────────────
const root = mkdtempSync(join(tmpdir(), 'p2011-guard-'))
try {
  cpSync(join(REPO_ROOT, 'projects'), join(root, 'projects'), { recursive: true })
  // 基线清单也复制一份（模拟「基线集合指向临时根里的文件」）
  const baselineRel = 'projects/workbench-v10/reports/baseline-hashes.txt'
  const baseSrc = join(REPO_ROOT, baselineRel)
  const baseDst = join(root, 'projects/workbench-v10/reports/baseline-hashes.txt')
  await import('node:fs').then((fs) => {
    fs.mkdirSync(join(root, 'projects/workbench-v10/reports'), { recursive: true })
    fs.copyFileSync(baseSrc, baseDst)
  })

  const base = loadLedgerBaseline({ baselinePath: baselineRel, root })
  console.log(`基线：label=${base.label} 文件数=${base.count} 含受害文件=${base.paths.has(VICTIM)}`)

  // ── 步骤 2：未受损的临时根 → 跑真实守门判据 → 必须**不**判负 ──────────
  {
    const snap = snapshotLedgers({ root })
    let err = null
    try {
      verifyLedgerIntegrity({
        root,
        snapshot: snap,
        baselineSet: base.paths,
        concurrentGoneLimit: 16,
      })
    } catch (e) {
      err = e
    }
    check(
      '未受损的真实工作区副本 → 不得判负',
      err === null,
      err === null ? '通过（未判负）' : `误判负：${err.message.slice(0, 300)}`,
    )
  }

  // ── 步骤 3：删掉基线内的真实旧账本文件 → 跑真实守门判据 → 必须判负 ────
  const victimAbs = join(root, VICTIM)
  const beforeBytes = readFileSync(victimAbs).length
  rmSync(victimAbs)
  console.log(`\n已删除（临时根内）：${VICTIM}（${beforeBytes} 字节）`)

  {
    // 这一份快照就是真实场景里的 realBefore —— 受害文件**不在**里面
    const snap = snapshotLedgers({ root })
    const inSnap = Object.prototype.hasOwnProperty.call(snap.files, VICTIM)
    console.log(`受害文件是否出现在快照里=${inSnap}（必须为 false）`)

    let err = null
    try {
      verifyLedgerIntegrity({
        root,
        snapshot: snap,
        baselineSet: base.paths,
        concurrentGoneLimit: 16,
      })
    } catch (e) {
      err = e
    }
    const msg = err?.message ?? ''
    check(
      '真实守门判据：基线内文件在快照时即缺失 → 判负',
      err !== null && msg.includes('旧账本基线内的文件缺失') && msg.includes(VICTIM),
      `failed=${err !== null}\n      message=${JSON.stringify(msg.slice(0, 300))}`,
    )
  }
} finally {
  rmSync(root, { recursive: true, force: true })
}

// ── 步骤 4：确认真实工作区本身**完好**（本脚本从未碰过它）──────────────
{
  const realVictim = join(REPO_ROOT, VICTIM)
  const exists = existsSync(realVictim)
  const bytes = exists ? readFileSync(realVictim).length : -1
  check(
    '真实工作区的受害文件仍然完好（本脚本未碰真实文件）',
    exists && bytes === 11094,
    `exists=${exists} bytes=${bytes}（应为 11094）`,
  )
}

const failed = results.filter((r) => !r.ok)
console.log(`\n=== 汇总：${results.length - failed.length}/${results.length} 通过 ===`)
console.log(
  failed.length === 0
    ? 'VERDICT: 真实守门路径已能识别「基线内文件在快照时即缺失」，且未受损时不假红'
    : `VERDICT: 有 ${failed.length} 项未成立`,
)
process.exit(failed.length === 0 ? 0 : 1)
