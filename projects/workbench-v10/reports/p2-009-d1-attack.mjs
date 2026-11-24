// P2-009 独立复审 · D-1 攻击实验（在临时根内进行，绝不触碰真实 projects/）
//
// 目标：验证 t9 用「孤儿文件数=0 / 逐文件复算 / 复核数+并发删除数=枚举数」
//       三条新判据替换原「文件数 == 目录数×4」等式后，是否等价于原等式的检出能力。
//
// 攻击场景 A：让一个**真实旧账本文件**在「稳定快照 → 独立复核」之间消失。
//   预期（若新判据等价于原等式）：必须判负。
//   实际（当前字节）：走 ENOENT 分支 → vanished += 1 → 不判负（只受 16 的绝对上限约束）。
//
// 攻击场景 B：并发方删除自己刚建又删的目录（合法场景）→ 应记为 vanished，不判负。
//
// 攻击场景 C：环境剧烈变动（vanished > 16）→ 应判负。
//
// 本脚本**只读**真实工作区一次（取基线文件清单），其余全部在 mkdtemp 临时根内进行。
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync, readdirSync, copyFileSync, unlinkSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'

import { snapshotLedgers, stableSnapshotLedgers, sha256File, LEDGER_FILES, REPO_ROOT } from '../../../plugin/dsh-agent-team/test/acceptance-v2-fixtures.mjs'

const VANISHED_ABS_LIMIT = 16 // 与 acceptance-v2.test.js:118 保持一致

// ============================================================================
// 被审代码的「复核阶段」逻辑，逐行复刻 acceptance-v2.test.js:266-326
// 目的：把它抽成可注入的纯函数，才能做攻击实验而不改被测文件。
// ============================================================================
function recheckPhase({ realBefore, root, deletedRelPaths = new Set() }) {
  let rechecked = 0
  let vanished = 0
  const vanishedFiles = []
  const contentChanged = []
  for (const [rel, meta] of Object.entries(realBefore.files)) {
    let live
    try {
      // 攻击注入点：如果这个相对路径被标记为「已删除」，模拟 sha256File 抛 ENOENT
      if (deletedRelPaths.has(rel)) {
        const err = new Error(`ENOENT: no such file or directory, open '${join(root, rel)}'`)
        err.code = 'ENOENT'
        throw err
      }
      live = sha256File(join(root, rel))
    } catch (err) {
      if (err?.code !== 'ENOENT') throw err
      vanished += 1
      vanishedFiles.push(rel)
      continue
    }
    if (live !== meta.sha256) contentChanged.push(rel)
    rechecked += 1
  }
  const realFileCount = Object.keys(realBefore.files).length
  const realProjectCount = realBefore.projectDirs.length
  const upperBound = realProjectCount * LEDGER_FILES.length
  const fileOwners = new Set(realBefore.projectDirs)
  const orphanFiles = Object.keys(realBefore.files).filter((rel) => {
    const m = /^projects\/([^/]+)\//.exec(rel)
    return !m || !fileOwners.has(m[1])
  })
  const failures = []
  if (realFileCount > upperBound) failures.push(`文件数 ${realFileCount} > 上界 ${upperBound}`)
  if (orphanFiles.length !== 0) failures.push(`孤儿文件数 ${orphanFiles.length}`)
  if (rechecked + vanished !== realFileCount) failures.push('复核数+并发删除数 != 枚举数')
  if (vanished > VANISHED_ABS_LIMIT) failures.push(`vanished ${vanished} > 上限 ${VANISHED_ABS_LIMIT}`)
  if (contentChanged.length !== 0) failures.push(`内容变化 ${contentChanged.length} 处`)
  return { rechecked, vanished, vanishedFiles, orphanFiles, contentChanged, failures, realFileCount }
}

// ============================================================================
// 临时根：造一个「像真实工作区」的小型账本树
// ============================================================================
function makeTempRoot(prefix, projectCount = 3) {
  const root = mkdtempSync(join(tmpdir(), prefix))
  const projectsDir = join(root, 'projects')
  mkdirSync(projectsDir, { recursive: true })
  // projectCount 个项目，其中 proj-legacy 是「基线旧账本」，其余是并发方自己的目录
  for (let i = 0; i < projectCount; i += 1) {
    const slug = i === 0 ? 'proj-legacy' : `proj-${i}`
    const dir = join(projectsDir, slug)
    mkdirSync(dir, { recursive: true })
    for (const f of LEDGER_FILES) writeFileSync(join(dir, f), `${slug}/${f} content\n`, 'utf8')
  }
  return root
}

const results = []
function scenario(name, expected, actual, detail) {
  const pass = expected === actual
  results.push({ name, expected, actual, pass, detail })
  console.log(`[${pass ? 'OK ' : 'BAD'}] ${name}\n      expected=${expected} actual=${actual}\n      ${detail}`)
}

// ---------------------------------------------------------------------------
console.log('=== 场景 B（基线）：无并发删除 → 应通过 ===')
{
  const root = makeTempRoot('p2009-b-')
  try {
    const snap = stableSnapshotLedgers({ root })
    const r = recheckPhase({ realBefore: snap.snapshot, root })
    scenario('场景B 基线通过', 0, r.failures.length, `rechecked=${r.rechecked} vanished=${r.vanished} orphan=${r.orphanFiles.length}`)
  } finally { rmSync(root, { recursive: true, force: true }) }
}

// ---------------------------------------------------------------------------
console.log('\n=== 场景 A（攻击）：一个真实旧账本文件被删除 → 原等式会判负吗？ ===')
{
  // 造 12 个项目 / 48 个文件，与真实工作区同规模（真实：12 目录 / 48 文件）
  const root = makeTempRoot('p2009-a-', 12)
  try {
    const snap = stableSnapshotLedgers({ root })
    const victim = 'projects/proj-legacy/tasks.json'
    const r = recheckPhase({ realBefore: snap.snapshot, root, deletedRelPaths: new Set([victim]) })
    console.log(`      受害文件 = ${victim}`)
    console.log(`      vanished = ${r.vanished}, vanishedFiles = ${JSON.stringify(r.vanishedFiles)}`)
    console.log(`      orphanFiles = ${r.orphanFiles.length}, rechecked = ${r.rechecked}, 枚举数 = ${r.realFileCount}`)
    console.log(`      failures = ${JSON.stringify(r.failures)}`)
    // 原等式在同等情形下的行为：文件数 47，目录数仍是 12
    const origEqualityHolds = (r.realFileCount - r.vanished) === (12 * LEDGER_FILES.length)
    console.log(`      【对照】原等式(文件数==目录数×4)在等价情形下是否成立 = ${origEqualityHolds}（false 表示原等式会判负）`)
    scenario('场景A 旧账本文件消失必须判负', true, r.failures.length > 0,
      `新判据 failures=${JSON.stringify(r.failures)}；原等式在同情形=判负`)

    // 关键：删掉 17 个文件（超过上限 16）时才判负
    const many = new Set(Object.keys(snap.snapshot.files).slice(0, 17))
    const r2 = recheckPhase({ realBefore: snap.snapshot, root, deletedRelPaths: many })
    console.log(`      【对照】删 17 个文件（超过上限16）→ failures=${JSON.stringify(r2.failures)}`)
    scenario('场景A-2 删 17 个文件必须判负', true, r2.failures.length > 0, `vanished=${r2.vanished}`)

    // 删 16 个文件（正好等于上限）→ 不判负？
    const exactly16 = new Set(Object.keys(snap.snapshot.files).slice(0, 16))
    const r3 = recheckPhase({ realBefore: snap.snapshot, root, deletedRelPaths: exactly16 })
    console.log(`      【对照】删 16 个文件（正好=上限）→ failures=${JSON.stringify(r3.failures)}`)
    scenario('场景A-3 删 16 个旧账本文件仍然判负', true, r3.failures.length > 0,
      `vanished=${r3.vanished} failures=${JSON.stringify(r3.failures)}`)
  } finally { rmSync(root, { recursive: true, force: true }) }
}

// ---------------------------------------------------------------------------
console.log('\n=== 场景 C：环境剧烈变动（vanished 超过上限）→ 应判负 ===')
{
  const root = makeTempRoot('p2009-c-', 12)
  try {
    const snap = stableSnapshotLedgers({ root })
    const all = Object.keys(snap.snapshot.files)
    const many = new Set(all.slice(0, 17))
    const r = recheckPhase({ realBefore: snap.snapshot, root, deletedRelPaths: many })
    scenario('场景C vanished>16 判负', true, r.failures.length > 0, `vanished=${r.vanished} failures=${JSON.stringify(r.failures)}`)
  } finally { rmSync(root, { recursive: true, force: true }) }
}

// ---------------------------------------------------------------------------
console.log('\n=== 场景 D：内容变化（旧账本被篡改）→ 必须判负 ===')
{
  const root = makeTempRoot('p2009-d-')
  try {
    const snap = stableSnapshotLedgers({ root })
    const victim = join(root, 'projects', 'proj-legacy', 'tasks.json')
    const buf = readFileSync(victim)
    writeFileSync(victim, buf.slice(0, -1) + 'X', 'utf8')
    const r = recheckPhase({ realBefore: snap.snapshot, root })
    scenario('场景D 内容变化判负', true, r.failures.length > 0, `contentChanged=${JSON.stringify(r.contentChanged)}`)
  } finally { rmSync(root, { recursive: true, force: true }) }
}

// ---------------------------------------------------------------------------
console.log('\n=== 场景 E：真实工作区基线规模（只读一次，供对照） ===')
{
  const snap = snapshotLedgers({ root: REPO_ROOT })
  console.log(`      真实工作区 项目目录数 = ${snap.projectDirs.length}`)
  console.log(`      真实工作区 账本文件数 = ${Object.keys(snap.files).length}`)
  console.log(`      上限 16 相对文件总数的比例 = ${(16 / Object.keys(snap.files).length * 100).toFixed(2)}%`)
  console.log(`      => 最多可静默吞掉 ${16} 个真实旧账本文件而不判负`)
}

// ---------------------------------------------------------------------------
console.log('\n=== 场景 F：真实工作区「全量复制到临时根」后做真实文件删除攻击 ===')
{
  // 把真实 projects/ 树（只读复制）复制到临时根，再在临时根里真删一个旧账本文件，
  // 用**真实的 sha256File** 跑复核阶段，验证 ENOENT 分支确实会走 vanished。
  const root = mkdtempSync(join(tmpdir(), 'p2009-f-'))
  try {
    copyTree(join(REPO_ROOT, 'projects'), join(root, 'projects'))
    const snap = stableSnapshotLedgers({ root })
    const files = Object.keys(snap.snapshot.files)
    console.log(`      复制后的真实规模：目录=${snap.snapshot.projectDirs.length} 文件=${files.length}`)
    // 挑一个真实旧账本文件（例如 workbench-v10/tasks.json）
    const victim = files.find((f) => f.includes('workbench-v10') && f.endsWith('tasks.json'))
              ?? files.find((f) => f.endsWith('tasks.json'))
    console.log(`      受害文件 = ${victim}`)
    // 真删（仅在临时根内）
    const victimAbs = join(root, victim)
    const beforeSha = sha256File(victimAbs)
    rmSync(victimAbs)
    console.log(`      删除前 sha256 = ${beforeSha}`)
    // 真实复核（不注入，直接调用真实 sha256File，会抛真 ENOENT）
    let vanished = 0; let rechecked = 0; const vanishedFiles = []; const contentChanged = []
    for (const [rel, meta] of Object.entries(snap.snapshot.files)) {
      let live
      try { live = sha256File(join(root, rel)) }
      catch (err) {
        if (err?.code !== 'ENOENT') throw err
        vanished += 1; vanishedFiles.push(rel); continue
      }
      if (live !== meta.sha256) contentChanged.push(rel)
      rechecked += 1
    }
    const realFileCount = files.length
    const upperBound = snap.snapshot.projectDirs.length * LEDGER_FILES.length
    const fileOwners = new Set(snap.snapshot.projectDirs)
    const orphanFiles = files.filter((rel) => {
      const m = /^projects\/([^/]+)\//.exec(rel)
      return !m || !fileOwners.has(m[1])
    })
    const failures = []
    if (realFileCount > upperBound) failures.push(`文件数越界`)
    if (orphanFiles.length !== 0) failures.push(`孤儿 ${orphanFiles.length}`)
    if (rechecked + vanished !== realFileCount) failures.push('复核数+vanished != 枚举数')
    if (vanished > VANISHED_ABS_LIMIT) failures.push(`vanished ${vanished} > ${VANISHED_ABS_LIMIT}`)
    if (contentChanged.length) failures.push(`内容变化 ${contentChanged.length}`)
    console.log(`      vanished=${vanished} vanishedFiles=${JSON.stringify(vanishedFiles)}`)
    console.log(`      orphan=${orphanFiles.length} rechecked=${rechecked} 枚举数=${realFileCount}`)
    console.log(`      failures = ${JSON.stringify(failures)}`)
    scenario('场景F 真实旧账本文件被真删 → 必须判负', true, failures.length > 0,
      `真实 sha256File 走 ENOENT → vanished，不判负`)

    // 原等式在该情形下的判定
    const origEq = (realFileCount - vanished) === upperBound
    console.log(`      【对照】原等式(文件数==目录数×4) 成立? ${origEq} → 原等式会判负`)
  } finally { rmSync(root, { recursive: true, force: true }) }
}

function copyTree(src, dst) {
  mkdirSync(dst, { recursive: true })
  for (const e of readdirSync(src, { withFileTypes: true })) {
    const s = join(src, e.name); const d = join(dst, e.name)
    if (e.isDirectory()) copyTree(s, d)
    else if (e.isFile()) copyFileSync(s, d)
  }
}

console.log('\n=== 汇总 ===')
for (const r of results) {
  console.log(`${r.pass ? 'PASS' : 'FAIL'} | ${r.name} | expected=${r.expected} actual=${r.actual}`)
}
const bad = results.filter((r) => !r.pass)
console.log(`\nscenario failures = ${bad.length}/${results.length}`)
process.exit(0)
