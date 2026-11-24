// P2-011 验证脚本：用**真实基线集合**在**临时根**里复现 Captain 的场景，
// 并证明 **真实工作区守门用的那条代码路径**（verifyLedgerIntegrity）
// 现在能抓到「基线内文件在快照时即缺失」。
//
// 关键：不得删除或改写真实旧账本文件 —— 全部在临时根里做。
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, cpSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import {
  loadLedgerBaseline,
  snapshotLedgers,
  verifyLedgerIntegrity,
} from '../../../plugin/dsh-agent-team/test/acceptance-v2-fixtures.mjs'

const REPO_ROOT = fileURLToPath(new URL('../../..', import.meta.url)).replace(/^\/([A-Za-z]:)/, '$1')

function copyBaselineInto(root) {
  // 把基线里的 48 个文件复制到临时根（保持相对路径）
  const base = loadLedgerBaseline({ root: REPO_ROOT })
  let copied = 0
  for (const rel of base.paths.keys()) {
    const src = join(REPO_ROOT, rel)
    const dst = join(root, rel)
    mkdirSync(dirname(dst), { recursive: true })
    cpSync(src, dst)
    copied += 1
  }
  return { base, copied }
}

const results = []
function check(name, ok, detail) {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail}`)
}

const VICTIM = 'projects/workbench-v09/tasks.json'

// ─────────────────────────────────────────────────────────────
// 实验 (a)：基线内文件在**快照时**即缺失 → 必须判负
// ─────────────────────────────────────────────────────────────
{
  const root = mkdtempSync(join(tmpdir(), 'p2011-exp-a-'))
  try {
    const { base } = copyBaselineInto(root)
    // 基线集合来自**真实**的 baseline-hashes.txt（48 条路径）
    console.log(`  基线文件数=${base.count}，含受害文件=${base.paths.has(VICTIM)}`)

    // 先删（模拟「测试开始前就已被删」）
    rmSync(join(root, VICTIM))

    // 取快照 —— 受害文件**不会**出现在快照里
    const snap = snapshotLedgers({ root })
    const inSnap = Object.prototype.hasOwnProperty.call(snap.files, VICTIM)
    console.log(`  受害文件是否出现在快照里=${inSnap}（必须为 false，否则本实验无区分力）`)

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
      '实验(a) 基线内文件在快照时即缺失 → 判负',
      err !== null && msg.includes('旧账本基线内的文件缺失') && msg.includes(VICTIM),
      `failed=${err !== null} message=${JSON.stringify(msg.slice(0, 160))}`,
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

// ─────────────────────────────────────────────────────────────
// 实验 (b)：基线内文件在**复核窗口内**消失 → 必须判负
// ─────────────────────────────────────────────────────────────
{
  const root = mkdtempSync(join(tmpdir(), 'p2011-exp-b-'))
  try {
    const { base } = copyBaselineInto(root)
    const snap = snapshotLedgers({ root })
    // 快照**之后**才删
    rmSync(join(root, VICTIM))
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
      '实验(b) 基线内文件在复核窗口内消失 → 判负',
      err !== null && msg.includes('旧账本基线内的文件被删除') && msg.includes(VICTIM),
      `failed=${err !== null} message=${JSON.stringify(msg.slice(0, 160))}`,
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

// ─────────────────────────────────────────────────────────────
// 实验 (c)：非基线文件并发消失（≤ 上限）→ 不假红
// ─────────────────────────────────────────────────────────────
{
  const root = mkdtempSync(join(tmpdir(), 'p2011-exp-c-'))
  try {
    const { base } = copyBaselineInto(root)
    // 造 16 个非基线的项目目录（并发写入方的形状）
    for (let i = 0; i < 16; i += 1) {
      const d = join(root, 'projects', `p2011-noise-${i}`)
      mkdirSync(d, { recursive: true })
      writeFileSync(join(d, 'tasks.json'), '{"tasks":[]}\n', 'utf8')
    }
    const snap = snapshotLedgers({ root })
    for (let i = 0; i < 16; i += 1) {
      rmSync(join(root, 'projects', `p2011-noise-${i}`, 'tasks.json'))
    }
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
      '实验(c) 非基线文件并发消失 16 个（= 上限）→ 不假红',
      err === null,
      `failed=${err !== null} message=${JSON.stringify((err?.message ?? '').slice(0, 160))}`,
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

// ─────────────────────────────────────────────────────────────
// 实验 (d)：非基线文件并发消失 17 个（> 上限）→ 必须判负
// ─────────────────────────────────────────────────────────────
{
  const root = mkdtempSync(join(tmpdir(), 'p2011-exp-d-'))
  try {
    const { base } = copyBaselineInto(root)
    for (let i = 0; i < 17; i += 1) {
      const d = join(root, 'projects', `p2011-noise-${i}`)
      mkdirSync(d, { recursive: true })
      writeFileSync(join(d, 'tasks.json'), '{"tasks":[]}\n', 'utf8')
    }
    const snap = snapshotLedgers({ root })
    for (let i = 0; i < 17; i += 1) {
      rmSync(join(root, 'projects', `p2011-noise-${i}`, 'tasks.json'))
    }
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
      '实验(d) 非基线文件并发消失 17 个（> 上限）→ 判负',
      err !== null && (err?.message ?? '').includes('超过上限'),
      `failed=${err !== null} message=${JSON.stringify((err?.message ?? '').slice(0, 160))}`,
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

const failed = results.filter((r) => !r.ok)
console.log(`\n=== 汇总：${results.length - failed.length}/${results.length} 通过 ===`)
console.log(
  failed.length === 0
    ? 'VERDICT: 四组双向实验全部成立（a 判负 ✅ / b 判负 ✅ / c 不假红 ✅ / d 超上限判负 ✅）'
    : `VERDICT: 有 ${failed.length} 项未成立`,
)
process.exit(failed.length === 0 ? 0 : 1)
