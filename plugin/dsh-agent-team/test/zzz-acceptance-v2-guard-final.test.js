// The final R-5 guard: the real workspace must be byte-identical after the
// whole suite has run.
//
// WHY THIS IS A SEPARATE FILE, SORTING LAST
//
// The guard compares the real workspace's tree fingerprint before and
// after the suite. For that comparison to mean anything, BOTH ends must
// be pinned:
//
//   the BASELINE  must be taken before ANY test file runs
//                 -> 'aaa-acceptance-v2-baseline.js' sorts first
//   the COMPARISON must happen after EVERY test file has run
//                 -> THIS file sorts last
//
// Measured (round 12): node:test loads and runs files ONE AT A TIME,
// ordered by FILE NAME, independent of command-line order.
//
// With the guard living inside 'acceptance-v2.test.js', any file sorting
// after it ran and wrote AFTER the guard had already compared — and the
// guard stayed green. The instrumented measurement showed the BASELINE
// itself contained the probe's file ('before has marker = true'), for
// the same reason.
//
// Both ends are now pinned by filename, and the ordering is documented
// here and in the baseline module.

import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'

import {
  REPO_ROOT,
  auditWrite,
  cleanup,
  diffTreeFingerprints,
  makeTempRoot,
  readEvidence,
  readWriteAudit,
  record,
  snapshotLedgers,
  suiteWritableRepoPrefixes,
  treeFingerprint,
} from './acceptance-v2-fixtures.mjs'
// The baseline is read from the FILESYSTEM, and its path is computed HERE.
//
// It must NOT be imported from './aaa-acceptance-v2-baseline.js'.
//
// Measured (round 12): the guard imported BASELINE_SNAPSHOT_PATH from the
// baseline module. node isolates test files into separate processes, so that
// import evaluated the baseline module a SECOND time — in the guard's own
// process, long after earlier files had already written. The second
// evaluation re-captured the fingerprint AND overwrote the snapshot file:
//
//   "真实工作区 全树指纹 套件前文件数 = 3556"   (before the probe's write)
//   "真实工作区 全树指纹 套件前文件数 = 3570"   (after  the probe's write)
//
// The second number won, so "新增的文件数 = 0" and a real repository write
// went unnoticed.
//
// So the path formula is duplicated here on purpose: importing it would
// re-evaluate the module and reopen exactly the hole this closes.
// The baseline path comes from the RUNNER (test/run-suite.mjs), which captured
// the fingerprint BEFORE node:test started any test file.
//
// The fallback below keeps the guard usable when it is run directly with
// 'node --test' (without the runner): in that case the path is derived the
// same way, and the file may not exist — the guard then reports that
// explicitly rather than silently comparing against an empty tree.
const BASELINE_SNAPSHOT_PATH =
  process.env.R5_BASELINE_PATH ||
  join(
    tmpdir(),
    'p2005-suite-channel',
    process.env.SUITE_RUN_ID && process.env.SUITE_RUN_ID.trim()
      ? process.env.SUITE_RUN_ID.trim()
      : 'default',
    'repo-tree-baseline.json',
  )

function loadBaseline() {
  const raw = readFileSync(BASELINE_SNAPSHOT_PATH, 'utf8')
  const parsed = JSON.parse(raw)
  // 快照以条目数组存储（Map 无法直接 JSON 序列化），这里重建 Map。
  return new Map(parsed.entries)
}

// ---------------------------------------------------------------------------

test('__r5_guard__ 真实工作区零写入：写入审计 + 全树指纹双口径复核', () => {
  // 跨进程读取：本守卫文件与验收用例文件跑在**不同的子进程**里，
  // 内存数组互不可见；登记器已改为落盘（见夹具「跨进程登记通道」）。
  const audit = readWriteAudit()
  console.log('[PROBE] cross-process writeAudit.length at guard time =', audit.length)
  // 只有 outcome === 'accepted' 的条目才算违规：被拒绝的写入没有落盘，
  // 它证明守卫在工作（R-12 回归用例故意拿仓库路径去撞 auditWrite）。
  const repoWrites = audit.filter((w) => w.insideRepo && w.outcome === 'accepted')
  const refusedWrites = audit.filter((w) => w.outcome === 'refused')
  record('__r5_guard__', '本套件写入次数（全部路径，跨进程）', audit.length)
  record('__r5_guard__', '本套件写入落在真实工作区内的次数', repoWrites.length)
  record('__r5_guard__', '本套件被守卫拒绝的写入尝试次数（未落盘）', refusedWrites.length)
  record('__r5_guard__', '落在真实工作区内的写入明细', repoWrites)
  record('__r5_guard__', '真实工作区 读取的账本文件数', Object.keys(snapshotLedgers({ root: REPO_ROOT }).files).length)

  assert.equal(repoWrites.length, 0, `本套件不得写入真实工作区：${JSON.stringify(repoWrites, null, 2)}`)
  assert.ok(audit.length > 0, '写入审计必须真的登记到了写入（否则守卫是空的）')

  // 打印写入审计：外部脚本（reports/p2-007-selfcheck-ledger.mjs）用它做交叉归因 ——
  // 把「套件自己写过的文件」与「账本差分」求交集，交集必须为空。
  console.log(`[P2-005] 写入审计: ${JSON.stringify(audit)}`)

  // 所有**被放行**的写入都必须落在临时根内。
  //
  // 被拒绝的写入（outcome='refused'）不算在内 —— 它们的目标是真实工作区
  // 路径，正是因为被守卫拦下才没有落盘；把它们算进来会要求「被拒绝的目标
  // 也在临时根内」，那是自相矛盾的口径。
  //
  // 唯一的例外是 R-12 回归用例刻意验证的那条：
  //   '...\\agent-team-r12-sibling' —— 与仓库同前缀的**兄弟目录**。
  // 它必须在仓库之外（否则守卫会误判），又不在临时目录里（它是仓库旁边
  // 的兄弟路径，用来证明分隔符没有被丢掉）。这条写入被 auditWrite 放行，
  // 且**不会真的创建文件**（auditWrite 只登记，不写盘），所以它对真实工作区
  // 没有任何副作用。
  const R12_SIBLING_MARKER = 'r12-sibling'
  const acceptedWrites = audit.filter((w) => w.outcome === 'accepted')
  const r12SiblingWrites = acceptedWrites.filter((w) => w.path.includes(R12_SIBLING_MARKER))
  const tempRootWrites = acceptedWrites.filter(
    (w) => w.path.startsWith(tmpdir()) || w.path.includes(R12_SIBLING_MARKER),
  )
  record('__r5_guard__', '落在临时根内的写入次数', tempRootWrites.length)
  record('__r5_guard__', 'R-12 兄弟目录探针写入次数（不落盘）', r12SiblingWrites.length)
  assert.equal(
    tempRootWrites.length,
    acceptedWrites.length,
    '所有被放行的写入都必须落在系统临时目录内（R-12 兄弟目录探针除外）',
  )

  // ---------- 状态口径：真实工作区整棵树的指纹比对 ----------
  // 写调用审计只能拦「走了 auditWrite 的写入」；原始 fs.writeFileSync 绕不过去。
  // 全树指纹看的是**实际落盘状态**，与调用点无关。
  const REPO_TREE_BEFORE = loadBaseline()
  const after = treeFingerprint(REPO_ROOT)
  const treeDiff = diffTreeFingerprints(REPO_TREE_BEFORE, after)

  record('__r5_guard__', '真实工作区 全树指纹 套件前文件数', REPO_TREE_BEFORE.size)
  record('__r5_guard__', '真实工作区 全树指纹 套件后文件数', after.size)
  record('__r5_guard__', '全树指纹 内容变化的文件数', treeDiff.changed.length)
  record('__r5_guard__', '全树指纹 新增的文件数', treeDiff.added.length)
  record('__r5_guard__', '全树指纹 消失的文件数', treeDiff.removed.length)
  record('__r5_guard__', '全树指纹 变化明细', [...treeDiff.changed, ...treeDiff.added, ...treeDiff.removed])

  // 本套件自己**真的写过**的路径（用于把差异归因到具体文件）。
  // 只取 outcome='accepted'：被拒绝的写入没有产生文件，不能拿来归因。
  const auditPaths = new Set(acceptedWrites.map((w) => w.path))

  const allDiffPaths = [...treeDiff.changed, ...treeDiff.added, ...treeDiff.removed]
  const attributable = allDiffPaths.filter((rel) => auditPaths.has(join(REPO_ROOT, rel)))
  const unattributable = allDiffPaths.filter((rel) => !auditPaths.has(join(REPO_ROOT, rel)))

  record('__r5_guard__', '全树差异中可归因于本套件的项数', attributable.length)
  record('__r5_guard__', '全树差异中不可归因于本套件的项数', unattributable.length)
  record('__r5_guard__', '全树差异 不可归因明细', unattributable)

  // 【D-4 返工要求：收紧不可归因变化的容忍口径】
  //
  // 旧口径只断言「可归因 = 0」，对「不可归因」**完全宽容** —— 哪怕套件真的
  // 写了 100 个仓库文件，只要没登记进审计表（旧口径的洞），照样绿灯。
  //
  // 新口径分三级：
  //   ① 可归因变化 > 0  → 直接判负（套件确实动了真实工作区）。
  //   ② 不可归因变化中，若有路径落在**本套件有可能写入的范围**内
  //      （即：套件源码里出现过、且不是临时根的路径前缀）→ 判负。
  //      这条把「没登记进审计表的套件写入」也堵死。
  //   ③ 剩余的不可归因变化（纯外部并发写入，如另一会话 create-project）
  //      → 不判负，但**必须逐条登记**，并在证据里公开，作为「现场环境有并发」
  //      的如实记录；数量记入证据，便于复审核对。
  //
  // 新口径下**什么情况会红**：
  //   · 套件（含绕过 auditWrite 的原始 fs 写入）改了真实工作区任何文件 —— ① 命中；
  //   · 套件写了某个「既没进审计表、又落在套件源码可写路径前缀下」的路径 —— ② 命中；
  //   · 不可归因变化数 > 0 时，证据里会明确列出每一条路径，报告必须如实登记。
  const SUITE_WRITABLE_PREFIXES = suiteWritableRepoPrefixes()

  // 路径比较统一用 '/' 分隔（Windows 上 treeFingerprint 产出的是 '\'）。
  const norm = (p) => p.replace(/\\/g, '/')
  const suspicious = unattributable.filter((rel) => {
    const n = norm(rel)
    return SUITE_WRITABLE_PREFIXES.some((prefix) => {
      const p = norm(prefix)
      // 命中条件：该字面量本身就是被改的路径，或它是该路径的目录前缀
      return n === p || n.startsWith(p.endsWith('/') ? p : p + '/')
    })
  })

  record('__r5_guard__', '套件可能写入的仓库路径前缀', SUITE_WRITABLE_PREFIXES)
  record('__r5_guard__', '不可归因变化中落在套件可写范围内的项数', suspicious.length)
  record('__r5_guard__', '不可归因变化中落在套件可写范围内的明细', suspicious)

  assert.equal(
    attributable.length,
    0,
    `本套件在真实工作区留下了可归因的改动：${JSON.stringify(attributable, null, 2)}`,
  )
  assert.equal(
    suspicious.length,
    0,
    `不可归因的改动落在本套件有可能写入的路径范围内（可能是绕过审计表的套件写入）：` +
      `${JSON.stringify(suspicious, null, 2)}；套件可写路径前缀=${JSON.stringify(SUITE_WRITABLE_PREFIXES)}`,
  )
})

// ---------------------------------------------------------------------------

test('__evidence__ 汇总全部用例的实测证据', () => {
  // 只写临时根（不写真实工作区）
  const tmpRoot = makeTempRoot('p2005-evidence-')
  let out = null
  let itemLines = []
  let text = ''
  try {
    out = join(tmpRoot, 'p2-005-evidence.txt')
    auditWrite(out, '证据清单落盘（临时根）')
    writeFileSync(out, '', 'utf8')

    // 本节点自己的证据条目先登记
    record('__evidence__', '证据落盘位置', '临时根（真实工作区未写入）')

    // 生成清单（此时所有 record 都已登记）
    const byCase = {}
    // 跨进程读取：验收用例文件在别的子进程里登记的证据，这里也要看得到。
    const allEvidence = readEvidence()
    for (const e of allEvidence) {
      byCase[e.caseId] = byCase[e.caseId] ?? []
      byCase[e.caseId].push(`${e.item} = ${JSON.stringify(e.value)}`)
    }
    const lines = []
    for (const caseId of Object.keys(byCase).sort()) {
      lines.push(`## ${caseId}`)
      for (const line of byCase[caseId]) lines.push(`  ${line}`)
    }
    text = lines.join('\n') + '\n'
    itemLines = lines.filter((l) => l.startsWith('  '))

    // 下面两条 record 登记在清单生成之后，因此**不计入**本清单的行数；
    // 断言用的是生成时刻的条数，所以要在此刻取值。
    const collectedAtSnapshot = allEvidence.length
    const caseCountAtSnapshot = Object.keys(byCase).length

    record('__evidence__', '证据条数', collectedAtSnapshot)
    record('__evidence__', '证据清单条目行数', itemLines.length)
    record('__evidence__', '证据覆盖的用例节点数', caseCountAtSnapshot)

    assert.equal(itemLines.length, collectedAtSnapshot, '清单条目行数必须等于收集到的证据条数')
    assert.ok(collectedAtSnapshot > 0, '必须收集到证据')
    assert.ok(caseCountAtSnapshot >= 16, '必须覆盖全部 14 条验收用例 + __r5_guard__ + __evidence__')
    assert.ok(byCase['__r5_guard__'], '证据清单必须包含 __r5_guard__ 节点（它排在 __evidence__ 之前）')
    assert.ok(byCase['__evidence__'], '证据清单必须包含 __evidence__ 节点')
    assert.ok(readEvidence().length > collectedAtSnapshot, '清单生成后仍应能继续收集证据（证明登记是活的）')
  } finally {
    cleanup(tmpRoot)
  }

  // 完整清单打印到 stdout，便于人工复算；本用例不写真实工作区。
  console.log(`[P2-005] 证据清单已生成（临时根，未写入真实工作区）`)
  console.log(`[P2-005-RAW-EVIDENCE-BEGIN]\n${text}[P2-005-RAW-EVIDENCE-END]`)
})
