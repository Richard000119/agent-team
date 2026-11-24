// P2-010 / F1 反向实验证明脚本。
//
// 目的：用**真实基线集合**（P2-001 的 baseline-hashes.txt，48 个真实旧账本文件）
// 证明两件事**同时成立**：
//   ① 「删除基线内的真实旧账本文件」→ 验收判负；
//   ② 「删除非基线的并发文件」→ 验收**不**假红（D-1 修复未回退）。
//
// 【绝不触碰真实文件】
// 本脚本在**临时根**里复制一份基线清单的副本（真实 sha256 + 真实相对路径，
// 但文件实体是临时根里造的同名同内容副本），然后在临时根里删除它们。
// 真实 projects/ 下**一个字节都不会被改**、一个文件都不会被删。
//
// 用法：node projects/workbench-v10/reports/p2-010-reverse-experiments.mjs
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync } from 'node:fs'

import {
  classifyVanished,
  loadLedgerBaseline,
  sha256File,
  snapshotLedgers,
  verifyLedgerIntegrity,
} from '../../../plugin/dsh-agent-team/test/acceptance-v2-fixtures.mjs'

const CONCURRENT_GONE_LIMIT = 16

function safeRm(root) {
  for (let i = 0; i < 15; i += 1) {
    try {
      rmSync(root, { recursive: true, force: true })
      return true
    } catch {
      // Windows: SQLite 句柄未关时会 EPERM，退避重试
      const until = Date.now() + 60
      while (Date.now() < until) { /* busy wait */ }
    }
  }
  return false
}

const baseline = loadLedgerBaseline()
console.log('=== 基线集合 ===')
console.log('来源      :', baseline.source)
console.log('label     :', baseline.label)
console.log('createdAt :', baseline.createdAt)
console.log('文件数    :', baseline.count)
console.log('totals    :', JSON.stringify(baseline.totals))

const baselinePaths = [...baseline.paths.keys()].sort()
console.log('\n=== 基线覆盖的真实项目目录（' + new Set(baselinePaths.map((p) => p.split('/')[1])).size + ' 个）===')
for (const slug of [...new Set(baselinePaths.map((p) => p.split('/')[1]))].sort()) {
  console.log('  -', slug)
}

const results = []

// ===========================================================================
// 实验 1：删除**基线内**的真实旧账本文件（模拟终审 Captain 的真删复现）
// ===========================================================================
{
  const tmpRoot = mkdtempSync(join(tmpdir(), 'p2010-rev1-'))
  try {
    // 在临时根里造出基线清单里的**每一个**真实账本文件（内容用占位，
    // 但路径与「是否属于基线」的事实与真实一致 —— 基线集合按路径判定）。
    for (const rel of baselinePaths) {
      const abs = join(tmpRoot, rel)
      mkdirSync(join(abs, '..'), { recursive: true })
      writeFileSync(abs, `{"fixture":"${rel}"}\n`, 'utf8')
    }
    const snap = snapshotLedgers({ root: tmpRoot })
    console.log('\n=== 实验 1：删除基线内的真实旧账本文件 ===')
    console.log('临时根造出的账本文件数:', Object.keys(snap.files).length)

    // 复现 Captain 的做法：真删一个真实旧账本文件
    // （Captain 删的是 projects/workbench-v09/tasks.json）
    const victim = 'projects/workbench-v09/tasks.json'
    rmSync(join(tmpRoot, victim))

    let err = null
    try {
      verifyLedgerIntegrity({
        root: tmpRoot,
        snapshot: snap,
        baselineSet: baseline.paths,
        concurrentGoneLimit: CONCURRENT_GONE_LIMIT,
      })
    } catch (e) {
      err = e
    }
    const classified = classifyVanished([victim], baseline.paths)
    console.log('删除的文件            :', victim)
    console.log('是否属于基线          :', classified.baselineLostCount > 0)
    console.log('验收是否判负          :', err !== null)
    console.log('判负消息              :', err ? err.message.split('\n')[0] : '(无)')
    console.log('=> 结论: 基线内文件被删除 → ' + (err !== null ? '判负 ✅' : '未判负 ❌'))
    results.push({
      name: '实验1 删除基线内真实旧账本文件',
      victim,
      isBaseline: classified.baselineLostCount > 0,
      failed: err !== null,
      message: err ? err.message.split('\n')[0] : null,
      expectFail: true,
    })
  } finally {
    safeRm(tmpRoot)
  }
}

// ===========================================================================
// 实验 2：删除**非基线**的并发文件 → 必须**不**假红
// ===========================================================================
{
  const tmpRoot = mkdtempSync(join(tmpdir(), 'p2010-rev2-'))
  try {
    // 造 1 个基线项目（用基线里的真实路径之一）
    const baselineRel = baselinePaths.find((p) => p.endsWith('/tasks.json'))
    const abs = join(tmpRoot, baselineRel)
    mkdirSync(join(abs, '..'), { recursive: true })
    writeFileSync(abs, '{"fixture":1}\n', 'utf8')

    // 造 N 个**非基线**项目目录（模拟并发写入方建了又删）
    const noiseDirs = []
    for (let i = 0; i < CONCURRENT_GONE_LIMIT; i += 1) {
      const slug = `zz-concurrent-noise-${i}`
      const d = join(tmpRoot, 'projects', slug)
      mkdirSync(d, { recursive: true })
      writeFileSync(join(d, 'tasks.json'), '{"noise":1}\n', 'utf8')
      noiseDirs.push(slug)
    }

    const snap = snapshotLedgers({ root: tmpRoot })
    console.log('\n=== 实验 2：删除非基线的并发文件（上限内） ===')
    console.log('快照文件数            :', Object.keys(snap.files).length)
    console.log('基线文件数            :', Object.keys(snap.files).filter((p) => baseline.paths.has(p)).length)
    console.log('非基线文件数          :', Object.keys(snap.files).filter((p) => !baseline.paths.has(p)).length)

    // 删掉**全部**非基线文件（模拟并发方把它们都删了）
    const deleted = []
    for (const slug of noiseDirs) {
      const rel = `projects/${slug}/tasks.json`
      rmSync(join(tmpRoot, rel))
      deleted.push(rel)
    }

    let err = null
    try {
      verifyLedgerIntegrity({
        root: tmpRoot,
        snapshot: snap,
        baselineSet: baseline.paths,
        concurrentGoneLimit: CONCURRENT_GONE_LIMIT,
      })
    } catch (e) {
      err = e
    }
    const classified = classifyVanished(deleted, baseline.paths)
    console.log('删除的非基线文件数    :', deleted.length)
    console.log('其中基线成员丢失数    :', classified.baselineLostCount)
    console.log('其中并发消失数        :', classified.concurrentGoneCount)
    console.log('验收是否判负          :', err !== null)
    console.log('=> 结论: 非基线并发删除 → ' + (err === null ? '不判绿之外无假红 ✅（未假红）' : '假红 ❌'))
    results.push({
      name: '实验2 删除非基线并发文件（上限内）',
      deletedCount: deleted.length,
      baselineLostCount: classified.baselineLostCount,
      concurrentGoneCount: classified.concurrentGoneCount,
      failed: err !== null,
      message: err ? err.message.split('\n')[0] : null,
      expectFail: false,
    })
  } finally {
    safeRm(tmpRoot)
  }
}

// ===========================================================================
// 实验 3：旧实现的漏洞量化 —— 删 16 个基线文件（正好不超上限）旧口径判绿
// ===========================================================================
{
  console.log('\n=== 实验 3：量化旧实现的漏洞（只做算术，不改任何文件）===')
  const total = baseline.count
  const limit = CONCURRENT_GONE_LIMIT
  const pct = (limit / total) * 100
  console.log(`旧账本文件总数        : ${total}`)
  console.log(`旧实现的消失上限      : ${limit}`)
  console.log(`→ 旧口径最多可静默吞掉: ${limit} 个基线文件 = ${pct.toFixed(2)}%`)
  console.log('旧实现在这 16 个文件被删时判绿（终审实测：真删 1 个即 66/66 exit=0）')
  console.log('新实现：基线成员消失一律判负，0 个可豁免')
  results.push({
    name: '实验3 旧实现漏洞量化（算术）',
    baselineFileCount: total,
    oldLimit: limit,
    silentSwallowPct: Number(pct.toFixed(2)),
  })
}

// ===========================================================================
// 汇总
// ===========================================================================
console.log('\n=== 汇总 ===')
let allOk = true
for (const r of results) {
  if (r.expectFail === undefined) {
    // 纯算术类：没有 failed 字段，只报事实
    console.log(`INFO  ${r.name}  ${JSON.stringify(r)}`)
    continue
  }
  const ok = r.failed === r.expectFail
  if (!ok) allOk = false
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${r.name}  failed=${r.failed} expect=${r.expectFail}`)
}
console.log('\nVERDICT:', allOk ? '两条反向实验同时成立（判负 ✅ / 不假红 ✅）' : '存在不一致 ❌')
process.exit(allOk ? 0 : 1)
