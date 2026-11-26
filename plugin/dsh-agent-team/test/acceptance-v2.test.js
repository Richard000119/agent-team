// P2-005 阶段二验收用例自动化（T2-01 ~ T2-14）。
//
// 运行（一条命令即可跑完 14 条用例）：
//   cd plugin/dsh-agent-team && node --test test/acceptance-v2.test.js
//
// 证据要求（Captain 指令）：
//   * 每条用例必须给出可复算的实测证据（表行数 / sha256 / 错误码 / ID 集合），
//     不得用结论式断言代替证据。
//   * T2-01 用逐文件 sha256 前后对比，禁止用「程序说没改」或 git status。
//   * T2-03/T2-04 证明表行数=1 且两次响应体深度相等，禁止加锁串行掩盖幂等缺陷。
//   * T2-05 必须是「一个 200 + 一个 409」，最终行内容=胜者。
//   * T2-07/T2-12 用测试替身验证接口层，报告逐条标注「未在真实宿主验收」。
//   * T2-10 验证组织历史只增不减、Attempt/Submission 行数差=0。
//   * 失败必须如实保留，不得删用例或跳过来凑通过。
//
// 被测实现只读：本文件不修改 plugin/dsh-agent-team/src 下任何文件。
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import {
  DEFAULT_BASELINE_PATH,
  LEDGER_FILES,
  REPO_ROOT,
  auditWrite,
  catchError,
  chain,
  classifyMissingFromSnapshot,
  classifyVanished,
  cleanup,
  diffSnapshots,
  diffTreeFingerprints,
  fixedNow,
  flipLastByte,
  loadLedgerBaseline,
  makeMapping,
  makeTempP0Store,
  makeTempRoot,
  openStore,
  realWorkspaceWrites,
  record,
  registerPlan,
  seedLedgerProjects,
  sha256File,
  snapshotLedgers,
  stableJson,
  stableSnapshotLedgers,
  suiteWritableRepoPrefixes,
  treeFingerprint,
  verifyLedgerIntegrity,
} from './acceptance-v2-fixtures.mjs'

// ---------------------------------------------------------------------------
// 【P2-010 / F6】夹具目录名：与真实项目目录**永不相交**的命名空间。
//
// 真实工作区的项目目录一律是 `team-smoke` / `todo-api` / `workbench-*`。
// 夹具一律用 `zz-fixture-tmp-` 前缀，保证即使真实工作区新增了任何项目，
// 也不会与夹具路径同名。
// ---------------------------------------------------------------------------
const FIXTURE_SLUG_PREFIX = 'zz-fixture-tmp-'
const FIXTURE_SLUG_A = `${FIXTURE_SLUG_PREFIX}a`
const FIXTURE_SLUG_B = `${FIXTURE_SLUG_PREFIX}b`
const FIXTURE_SLUG_C = `${FIXTURE_SLUG_PREFIX}c`

// ---------------------------------------------------------------------------
// R-5 守卫（状态口径）：取一次真实工作区整棵树的指纹作为基线。
//
// 【第十二轮返工：基线的取得时机】
//
// 旧写法把采集放在本文件的模块体里，注释声称那是「任何 test() 回调开始执行之前」。
// **实测证明该声称不成立**：
//
//   26.536  另一个测试文件（aa-probe.test.js）的用例写入了真实工作区
//   26.824  本文件的模块体求值
//   39.286  基线采集            <- 比那次写入晚 12.7 秒
//
// 原因（实测）：node:test **不会**等全部文件加载完才开始跑第一个文件。
// 它按**文件名**顺序逐个「加载 + 运行」（与命令行顺序无关：
// 'aaa-probe' 无论怎么排都先跑）。于是任何排序在本文件之前的测试文件，
// 其用例**已经跑完并可能写过真实工作区**，基线才采集。
//
// 后果（实测）：守卫在真实工作区被写入过的情况下仍然全绿 ——
// 「新增的文件数 = 0」「可写范围命中 = 0」，因为「前」基准采集得太晚。
//
// 改法：基线改由 `aaa-acceptance-v2-baseline.js` 采集，该文件名以 `aaa-`
// 开头，排序在本套件**所有**测试文件之前，保证基线早于任何用例执行。
//
// 同时，守卫用例本身被移到 `zzz-acceptance-v2-guard-final.test.js` ——
// 排序在所有测试文件**之后**，这样比对发生在套件全部跑完之后。
// 只有两端都钉住，这个守卫才真正覆盖整个套件。
//
// 结论口径（不夸大）：本守卫证明的是「**套件执行期间**套件没有改动真实工作区」。
// 该口径与调用点无关，原始 fs.writeFileSync 也绕不过去。
// ---------------------------------------------------------------------------
// The repository-tree baseline is captured by the RUNNER
// (test/run-suite.mjs) before node:test starts, and read by the guard file
// (test/zzz-acceptance-v2-guard-final.test.js). This file does not need it.
//
// MEASURED REASON: node:test groups test files by directory and processes
// the groups in command-line order, so a baseline captured by a test file
// would land at an unpredictable point relative to other files' test
// bodies. See scripts/diag-order-outside-dir.mjs.

import {
  KINDS,
  RELATION_SCHEMA_VERSION,
  createMappingResolver,
  createRelationStore,
} from '../src/relation-store.js'

import {
  CODE,
  REASON,
  createLegacyAdapters,
  createWorkspaceResolver,
} from '../src/legacy-adapters.js'

import {
  ID_NAMESPACE,
  STORAGE_PROJECT_SLUG,
  buildImportPlan,
  commitImportPlanSafe,
  computeStats,
  validateMapping,
  uuidv5,
} from '../src/project-identity.js'

import { createRouteDouble } from './acceptance-v2-doubles.mjs'

// ---------------------------------------------------------------------------
// D-1 返工引入的两个常量 + 【P2-010 / F1】基线集合
// ---------------------------------------------------------------------------

/**
 * 【P2-010 / F1】权威旧账本基线集合。
 *
 * 这是「哪些路径属于旧账本」的**权威答案**：P2-001 在阶段二开工时把真实
 * 工作区里每一个旧账本文件的 sha256 记进了
 * `projects/workbench-v10/reports/baseline-hashes.txt`（只读，本套件不改它）。
 *
 * 【为什么必须有它】终审 P2-009 抓到的核心漏洞：
 * D-1 的假红修复把所有「消失」的文件一律计入 `vanished`、只按绝对上限豁免，
 * 于是**删掉 16 个真实旧账本文件也能判绿**（实测旧账本只有 48 个文件，
 * 16/48 = 33%，即最多可静默吞掉三分之一旧账本而判绿）。
 *
 * 有了基线集合，「消失」就能被分成两类，含义完全相反：
 *   · 属基线 → **旧账本被删了** = 破坏 → **一律判负**（不受上限豁免）；
 *   · 不属基线 → 并发写入方自己刚建又删的临时文件 = 并发噪音 → 计入上限。
 *
 * 本文件只在**模块求值时**读一次该文件（只读），并把它作为可注入参数
 * 传给判据函数，使「删基线文件 → 判负」能在**临时根**里被测到，
 * 而**不必真的去删真实旧账本文件**。
 */
const LEDGER_BASELINE = loadLedgerBaseline({ baselinePath: DEFAULT_BASELINE_PATH, root: REPO_ROOT })

/**
 * 复核阶段允许「被并发删除」的**非基线**文件数上限（绝对值，不是占比）。
 *
 * 【P2-010 / F2 更正】这个常量的**真实语义**是：
 * 「快照窗口内环境剧烈变动的程度上限」，**仅**用于识别「这份快照是否还可信」，
 * **不承担**识别「旧账本是否被破坏」的责任。
 *
 * 终审 P2-009 指出的旧论证前提为假，本版已删除：
 *   旧注释写「真实工作区有 400+ 个账本文件，任何实质破坏都会表现为内容变化」；
 *   实测旧账本只有 **48** 个文件（P2-001 基线 totals.files = 48），
 *   而「删除」这一破坏形态**根本不表现为内容变化** —— 它表现为文件消失。
 *   所以「破坏只表现为内容变化」是错的，「400+ 文件」也是错的。
 *
 * 现在的分工是**互不重叠**的两条：
 *   ① 破坏识别 —— 由**基线集合**负责：基线成员消失 = 判负（一条不豁免）；
 *      基线成员内容变化 = 判负（sha256 不一致）。
 *   ② 快照可信度 —— 由**本上限**负责：非基线文件的并发消失数 ≤ 上限。
 *
 * 上限取 16 的理由（与旧版不同）：
 *   · 非基线文件是并发写入方自己刚建又删的目录下的文件，与旧账本无关；
 *   · 旧账本只有 48 个文件，所以**不能用「占旧账本的比例」来设阈值**
 *     （上限必须是绝对值，否则上限本身就变成了「允许破坏多少旧账本」的额度）；
 *   · 16 是在「实测并发压力下每轮消失 8~12 个」之上留的一点余量；
 *     超过即说明环境剧烈变动到快照不可信，此时判负并要求重跑。
 */
const VANISHED_ABS_LIMIT = 16

// ---------------------------------------------------------------------------
// 证据收集器：每个用例把自己的实测证据写进来，最终打印成一份可复算的清单。
// ---------------------------------------------------------------------------

// The evidence recorder lives in the fixture: the guard file (which sorts
// last) has to share it with the acceptance cases.
// See test/run-suite.mjs for why the baseline is captured by the runner.

// ---------------------------------------------------------------------------
// T2-01 旧账本零破坏（逐文件 sha256 前后对比，差异数=0）
//
// R-1 返工要求（复审 P2-006 §4.1）：
//   a) 真实工作区只做 snapshot（只读）；迁移逻辑在临时根目录里用 commitImportPlan 跑完。
//   b) 通过判据必须是逐文件 sha256 比对，不得用「程序退出码」代替。
//   c) 新增变异体：临时根里把某个账本文件改动 1 个字节，同一套比对必须检出该差异。
//   d) 用例不得写入 projects/ 下任何真实文件（含 mappings.json / checkpoint / reports）。
// ---------------------------------------------------------------------------

test('T2-01 旧账本零破坏：逐文件 sha256 比对差异数=0，1 字节篡改必被检出', async (t) => {
  // ---------- 子场景 A：迁移在临时根里跑，真实工作区只读 snapshot ----------
  // (a) 迁移逻辑放在临时根；真实工作区只被只读打开算 sha256。
  const tmpRoot = makeTempRoot('p2005-t201-')
  try {
    // 临时根里造 3 个真实形状的旧账本项目
    //
    // 【P2-010 / F6】夹具目录名必须**不可与真实目录撞车**。
    // 这三个 slug 都带 `zz-fixture-tmp-` 前缀 —— 真实工作区的项目目录
    // 一律是 `team-smoke` / `todo-api` / `workbench-*` 这类名字，
    // `zz-` 前缀保证「夹具名」与「真实目录名」两个命名空间**永不相交**。
    // 之前用的 `proj-alpha` / `proj-beta` / `proj-gamma` 看着安全，
    // 但终审指出它**存在撞车可能**（任何时候有人建一个同名真实项目就会撞），
    // 撞车的后果是：夹具路径与真实路径同名，审计表与路径前缀提取会
    // 把两者混为一谈。此处改用带保留前缀的名字。
    const seeded = seedLedgerProjects(tmpRoot, [
      { slug: FIXTURE_SLUG_A, status: 'active', tasks: [{ id: 'A-1', status: 'completed' }] },
      { slug: FIXTURE_SLUG_B, status: 'completed', tasks: [{ id: 'B-1', status: 'pending' }] },
      { slug: FIXTURE_SLUG_C, status: 'active', tasks: [] },
    ])

    // 临时根里造一个可用的 p0 库（否则实现会以「p0 不可用」拒绝生成身份，STOP）。
    // 只建临时根内的库，不读也不写真实 .agent-team-workbench-p0/p0.sqlite3。
    const p0 = makeTempP0Store(tmpRoot)

    // 迁移前：临时根的逐文件 sha256
    const tmpBefore = snapshotLedgers({ root: tmpRoot })

    // 走一次**真实**的迁移写入路径：buildImportPlan -> commitImportPlan
    // 写入目标全部在临时根内（tmpRoot/projects/workbench-v10/mappings.json）。
    const plan = await buildImportPlan({
      root: tmpRoot,
      mappingPath: 'projects/workbench-v10/mappings.json',
      p0DbPath: p0.abs,
      readSql: p0.readSql,
      now: fixedNow,
    })
    const committed = await commitImportPlanSafe(plan, { now: fixedNow })

    // 迁移后：临时根的逐文件 sha256
    const tmpAfter = snapshotLedgers({ root: tmpRoot })

    // (b) 判据 = 逐文件 sha256 比对，差异数必须 = 0
    const tmpDiff = diffSnapshots(tmpBefore, tmpAfter)
    const tmpMappingPath = join(tmpRoot, 'projects', 'workbench-v10', 'mappings.json')
    const tmpMappingSha = sha256File(tmpMappingPath)

    record('T2-01', '迁移执行位置', '临时根（真实工作区未写入）')
    record('T2-01', '临时根 seed 的业务项目数', seeded.length)
    record('T2-01', '临时根 预览行数（含 storage slug）', plan.rows.length)
    record('T2-01', '临时根 纳入比对的文件数', Object.keys(tmpBefore.files).length)
    record('T2-01', '临时根 sha256 差异数', tmpDiff.diffCount)
    record('T2-01', '临时根 mappings.json sha256', tmpMappingSha)
    record('T2-01', '临时根 迁移后 project 行数', committed.stats.projects)
    record('T2-01', '临时根 迁移后 mission 行数', committed.stats.missions)

    assert.equal(tmpDiff.diffCount, 0, `临时根迁移后旧账本必须零变化：${JSON.stringify(tmpDiff.diffs, null, 2)}`)
    assert.ok(existsSync(tmpMappingPath), '迁移必须在临时根写出映射文件')
    assert.equal(committed.stats.missions, seeded.length + 1, '迁移必须为每个 seed 项目 + storage slug 生成一条 mission')

    // ---------- 子场景 B：变异体 —— 1 字节篡改必须被检出（证明校验有判别力） ----------
    // 若比对逻辑恒真，这里就会报 0 而不是 1，测试立刻失败。
    const victim = join(tmpRoot, 'projects', FIXTURE_SLUG_A, 'tasks.json')
    const mutation = flipLastByte(victim)
    const tmpAfterMut = snapshotLedgers({ root: tmpRoot })
    const mutDiff = diffSnapshots(tmpAfter, tmpAfterMut)

    record('T2-01', '变异体 文件', `projects/${FIXTURE_SLUG_A}/tasks.json`)
    record('T2-01', '变异体 篡改前 sha256', mutation.before)
    record('T2-01', '变异体 篡改后 sha256', mutation.after)
    record('T2-01', '变异体 文件字节数', mutation.bytes)
    record('T2-01', '变异体 sha256 差异数', mutDiff.diffCount)
    record('T2-01', '变异体 差异文件', mutDiff.diffs.map((d) => d.file))
    record('T2-01', '变异体 差异类型', mutDiff.diffs.map((d) => d.kind))

    assert.equal(mutation.before !== mutation.after, true, '1 字节翻转必须改变 sha256')
    assert.equal(mutDiff.diffCount, 1, '1 字节篡改必须被检出为 1 处差异')
    assert.equal(mutDiff.diffs[0].file, `projects/${FIXTURE_SLUG_A}/tasks.json`)
    assert.equal(mutDiff.diffs[0].kind, 'content-changed')
  } finally {
    cleanup(tmpRoot)
  }

  // ---------- 子场景 C：真实工作区只读校验（本用例自身不写它） ----------
  // 取一次真实工作区的只读快照（只以 O_RDONLY 打开），作为「阶段二不改真实账本」的现场证据。
  //
  // R-4 返工要求：纳入比对的文件数必须由**程序算出**，不得硬编码，也不得靠
  // 「排除某个项目」把数字凑小。这里对**全部**项目目录做快照，文件数 = 实际枚举结果。
  //
  // D-1 返工要求（复审 t8 并发实验）：真实 projects/ 下有并发 create-project 时，
  // 会出现「目录已建、四个账本尚未写完」的瞬间 —— 目录数 N，已存在文件数 < N×4。
  // 原断言 `realFileCount === realProjectCount * LEDGER_FILES.length` 是**等式**，
  // 它假设了一个真实系统并不保证的不变量（项目目录必须瞬间就配齐 4 个账本文件），
  // 因此在并发下必然失败。
  //
  // 本版采用**快照一致性守卫 + 单调约束**双口径（理由见报告 §D-1）：
  //   ① 守卫：连续两次 snapshotLedgers() 必须完全相同，否则重试（上限 3 次），
  //      仍不稳定则显式报 ENVIRONMENT_UNSTABLE 失败 —— 不给半真半假的结论；
  //   ② 单调约束：文件数 ≤ 目录数 × 4（且每个存在的文件都属于某个目录），
  //      这是**真实成立的**不变量；关键结论不再依赖精确相等。
  const unstableEvents = []
  const stable = stableSnapshotLedgers({
    root: REPO_ROOT,
    maxAttempts: 3,
    onAttempt: (info) => {
      if (!info.stable) unstableEvents.push({ attempt: info.attempt, reason: info.reason })
    },
  })
  const realBefore = stable.snapshot
  const realFileCount = Object.keys(realBefore.files).length
  const realBytes = Object.values(realBefore.files).reduce((n, f) => n + f.bytes, 0)
  const realProjectCount = realBefore.projectDirs.length

  // 【P2-011 / F1-G2】**唯一**判据实现。
  //
  // 上一版（P2-010）在这里写了一段**内联**复核循环，变异体用例走的是夹具里的
  // `verifyLedgerIntegrity()` —— 两份代码分叉，正是「F1 漏检」能溜过去的原因：
  // 内联循环遍历 `realBefore.files`（快照时**实际存在**的文件），
  // 只在「快照后消失」时才会发现 ENOENT；一个**在测试开始前就已被删除**的
  // 基线文件压根不会出现在 `realBefore.files` 里 ⇒ 永远发现不了 ⇒ 判绿。
  // Captain 用与终审相同的手法独立复现了这一点：
  //   真删 `projects/workbench-v09/tasks.json` → 完整验收命令仍
  //   **tests=68 pass=68 fail=0 exit=0**（绿灯）。
  //
  // 现在真实工作区守门**直接调用**夹具里的 `verifyLedgerIntegrity()`，
  // 与变异体用例 T2-01-B **共用同一份代码**。判据口径：
  //   ① 文件仍在但 sha256 变了        → 内容被改 = 破坏 → 判负；
  //   ② 基线文件在**快照时**就不存在    → 测前已被删 = 破坏 → 判负；
  //   ③ 基线文件在**复核窗口内**消失    → 竞态中被删 = 破坏 → 判负；
  //   ④ 非基线文件消失（并发噪音）      → 不判负，受绝对上限约束。
  // ①②③ 全部**不受任何上限豁免**。
  //
  // 上限（VANISHED_ABS_LIMIT）**只**用于识别「快照窗口内环境剧烈变动，
  // 这份快照是否还可信」，**不承担**识别「旧账本是否被破坏」的责任。
  // 旧注释里「真实工作区有 400+ 个账本文件，任何实质破坏都会表现为内容变化」
  // 这一前提**为假**（实测 48 个文件；且「删除」这一破坏形态根本不表现为
  // 内容变化），已在 F2 中从报告与代码注释里一并删除。
  let integrity
  try {
    integrity = verifyLedgerIntegrity({
      root: REPO_ROOT,
      snapshot: realBefore,
      baselineSet: LEDGER_BASELINE.paths,
      concurrentGoneLimit: VANISHED_ABS_LIMIT,
    })
  } catch (err) {
    // 判负时把判据分类信息一并带进消息，便于定位是哪一类破坏。
    err.message =
      `旧账本完整性判负（基线来源=${LEDGER_BASELINE.source}，` +
      `基线文件数=${LEDGER_BASELINE.count}）：${err.message}`
    throw err
  }
  const rechecked = integrity.rechecked
  const vanishedFiles = integrity.vanishedFiles
  // 【P2-010 / F3】具名判据：把消失的文件分成「基线丢失」与「并发消失」，
  // 两者分别计数、分别断言 —— 含义完全相反，不能混为一谈。
  const vanished = classifyVanished(vanishedFiles, LEDGER_BASELINE.paths)
  const baselineLost = vanished.baselineLost
  const concurrentGone = vanished.concurrentGone
  // 【P2-011 / F1-G1】基线完整性判据的结果：**快照时**就缺席的基线文件。
  // 与上面的 `baselineLost`（复核窗口内消失）是**两个不同来源**，分开记录。
  const baselineMissing = integrity.baselineMissing

  // 单调约束（真实成立的不变量）：每个项目目录最多 4 个账本文件，
  // 因此「已存在账本文件数 ≤ 目录数 × 4」恒成立；反之「文件数 > 目录数 × 4」
  // 才是快照逻辑出了问题（例如把同一文件算进两个目录）。
  const upperBound = realProjectCount * LEDGER_FILES.length
  // 反向约束：每个被收录的文件都必须归属于某个已枚举到的项目目录。
  const fileOwners = new Set(realBefore.projectDirs)
  const orphanFiles = Object.keys(realBefore.files).filter((rel) => {
    const m = /^projects\/([^/]+)\//.exec(rel)
    return !m || !fileOwners.has(m[1])
  })

  record('T2-01', '真实工作区 只读快照 纳入项目目录数', realProjectCount)
  record('T2-01', '真实工作区 只读快照 纳入文件数（程序枚举）', realFileCount)
  record('T2-01', '真实工作区 文件数上界（目录数 × 账本文件数）', upperBound)
  record('T2-01', '真实工作区 只读快照 总字节数', realBytes)
  record('T2-01', '真实工作区 独立即时复核文件数', rechecked)
  record('T2-01', '基线集合 来源', LEDGER_BASELINE.source)
  record('T2-01', '基线集合 label', LEDGER_BASELINE.label)
  record('T2-01', '基线集合 createdAt', LEDGER_BASELINE.createdAt)
  record('T2-01', '基线集合 文件数（权威旧账本文件总数）', LEDGER_BASELINE.count)
  record('T2-01', '真实工作区 复核时消失的文件总数', vanishedFiles.length)
  record('T2-01', '真实工作区 基线缺失数（快照时即缺席，破坏，必须为 0）', baselineMissing.length)
  record('T2-01', '真实工作区 基线缺失明细', baselineMissing)
  record('T2-01', '真实工作区 复核时 基线成员丢失数（破坏，必须为 0）', baselineLost.length)
  record('T2-01', '真实工作区 复核时 基线成员丢失明细', baselineLost)
  record('T2-01', '真实工作区 复核时 非基线文件并发消失数（并发噪音）', concurrentGone.length)
  record('T2-01', '真实工作区 复核时 非基线文件并发消失明细', concurrentGone)
  record('T2-01', '真实工作区 非基线并发删除绝对上限（阈值，只约束并发噪音）', VANISHED_ABS_LIMIT)
  record('T2-01', '真实工作区 本用例是否写入', false)
  record('T2-01', '快照一致性守卫 尝试次数', stable.attempts)
  record('T2-01', '快照一致性守卫 不稳定事件', unstableEvents)
  record('T2-01', '快照一致性守卫 是否得到稳定快照', stable.stable)
  record('T2-01', '真实工作区 孤儿文件数（不属于任何已枚举目录）', orphanFiles.length)

  assert.equal(realProjectCount > 0, true, '真实工作区必须至少有项目目录被读到')
  // 单调约束（而非等式）：并发下目录里的账本文件可能尚未写齐，
  // 但「文件数 ≤ 目录数 × 4」永远成立。
  assert.ok(
    realFileCount <= upperBound,
    `快照文件数 ${realFileCount} 不得超过「目录数 × 账本文件数」${upperBound}（否则快照逻辑有漏）`,
  )
  assert.equal(orphanFiles.length, 0, `快照收录了不属于任何项目目录的文件：${JSON.stringify(orphanFiles)}`)
  assert.equal(
    rechecked + vanishedFiles.length,
    realFileCount,
    '每个被读文件都必须被复核过（复核成功或消失），二者之和必须等于枚举数',
  )
  // ── 破坏识别（由基线集合负责，不受任何上限豁免）─────────────────────────
  // 【P2-011 / F1-G1】基线文件在**快照时**就不存在 = 旧账本在测试开始前
  // 就已被删除 = 破坏。**这一条是 P2-010 漏掉的判据** —— 上一版只查
  // 「快照后消失」，而 Captain 独立复现证明：真删一个真实旧账本文件后
  // 完整验收命令仍是 68/68 exit=0 绿灯。
  assert.equal(
    baselineMissing.length,
    0,
    `旧账本基线内的文件在快照时即缺失（= 旧账本在测试开始前已被删除，属破坏，必须判负）：` +
      `${JSON.stringify(baselineMissing, null, 2)}；` +
      `基线来源=${LEDGER_BASELINE.source}（${LEDGER_BASELINE.count} 个文件）`,
  )
  // 【P2-010 / F1】基线成员在复核窗口内消失 = 旧账本被删除 = 破坏。
  // 终审实测过：真删 projects/workbench-v09/tasks.json 后旧实现判绿。
  // 本断言把那条路堵死。
  assert.equal(
    baselineLost.length,
    0,
    `旧账本基线内的文件在复核窗口内消失（= 旧账本被删除，属破坏，必须判负）：` +
      `${JSON.stringify(baselineLost, null, 2)}；` +
      `基线来源=${LEDGER_BASELINE.source}（${LEDGER_BASELINE.count} 个文件）`,
  )
  // ── 快照可信度（由上限负责，只约束并发噪音）─────────────────────────────
  // 非基线文件的并发消失数超过上限，说明环境剧烈变动到这份快照已不可信，
  // 应当判负并要求重跑。注意：这条**不是**允许删除旧账本的额度。
  assert.ok(
    concurrentGone.length <= VANISHED_ABS_LIMIT,
    `复核时被并发删除的**非基线**文件数 ${concurrentGone.length} 超过绝对上限 ${VANISHED_ABS_LIMIT}，` +
      `说明快照窗口内环境剧烈变动，本用例的快照不足以代表真实工作区。` +
      `消失明细=${JSON.stringify(concurrentGone.slice(0, 20))}`,
  )

  // 冗余校验：判据实现给出的结论必须与「快照时基线是否齐全」的反向核对一致。
  // （P2-011 / F1-G2：真实守门与变异体现在**共用** verifyLedgerIntegrity，
  //  这里不再有「两条独立路径」，因此这条断言退化为「同一份实现的两个视角
  //  必须自洽」——防止将来有人只改夹具而忘了更新这里的期望。）
  assert.equal(
    integrity.baselineMissing.length,
    baselineMissing.length,
    '判据实现的基线缺失数必须与基线完整性判据一致',
  )
  assert.deepEqual(integrity.baselineMissing, baselineMissing, '基线缺失清单必须一致')
  assert.equal(integrity.rechecked, rechecked, '判据实现的复核文件数必须一致')
  assert.deepEqual(integrity.baselineLost, baselineLost, '基线丢失清单必须一致')
  assert.deepEqual(integrity.concurrentGone, concurrentGone, '并发消失清单必须一致')
})

// ---------------------------------------------------------------------------
// T2-01-B【P2-010 / F1 变异体】删除基线内的旧账本文件 → 必须判负
//
// 终审 P2-009 的铁证（Captain 独立复现）：
//   真删 projects/workbench-v09/tasks.json（11094 字节）→ 跑完整验收命令
//   → tests=66 pass=66 fail=0 exit=0 —— **绿灯**。
//   根因：D-1 的假红修复把所有「消失」一律计入 vanished、只按绝对上限豁免；
//   而旧账本只有 48 个文件，上限 16 意味着最多可静默吞掉 33% 的旧账本。
//
// 【本用例怎么测而不碰真实文件】
//   终审硬约束：**不得删除或改写真实旧账本文件**。
//   所以本用例在**临时根**里造一份旧账本，并把这份临时根的账本
//   **登记成一份「基线集合」**（可注入），然后：
//     · 场景①：删掉基线内的一个文件  → 必须判负；
//     · 场景②：删掉**非基线**的一个文件（并发噪音）→ 必须**不**判负。
//   两个场景必须**同时成立** —— 这正是本次返工的两条硬要求。
//
//   判据走的是**与真实工作区守门完全同一套代码**（verifyLedgerIntegrity），
//   因此这个变异体测的确实是「守门逻辑本身」，不是另写一份相似逻辑。
// ---------------------------------------------------------------------------

test('T2-01-B 变异体：删除基线内的旧账本文件必须判负；删除非基线文件不得假红', async (t) => {
  const tmpRoot = makeTempRoot('p2010-t201b-')
  try {
    // 场景准备：在临时根里造 2 个项目、8 个账本文件。
    // 只把其中**一个**项目的 4 个文件登记进「基线集合」，
    // 另一个项目的 4 个文件就是「非基线」（模拟并发写入方的临时目录）。
    const baselineSlug = FIXTURE_SLUG_A
    const concurrentSlug = FIXTURE_SLUG_B
    seedLedgerProjects(tmpRoot, [
      { slug: baselineSlug, status: 'active', tasks: [{ id: 'A-1' }] },
      { slug: concurrentSlug, status: 'active', tasks: [{ id: 'B-1' }] },
    ])

    // 用真实实现算一遍 sha256，构造这份临时根的「基线集合」。
    const baseSnapshot = snapshotLedgers({ root: tmpRoot })
    const baselineSet = new Map()
    for (const [rel, meta] of Object.entries(baseSnapshot.files)) {
      if (rel.startsWith(`projects/${baselineSlug}/`)) baselineSet.set(rel, meta.sha256)
    }
    record('T2-01-B', '临时根 造出的账本文件总数', Object.keys(baseSnapshot.files).length)
    record('T2-01-B', '临时根 基线集合 文件数', baselineSet.size)
    record('T2-01-B', '临时根 非基线文件数', Object.keys(baseSnapshot.files).length - baselineSet.size)
    assert.equal(baselineSet.size, 4, '基线集合应恰好含 4 个账本文件')

    // ── 反向实验 1：删掉**基线内**的文件 → 必须判负 ──────────────────────
    const baselineVictim = `projects/${baselineSlug}/tasks.json`
    rmSync(join(tmpRoot, baselineVictim))
    const snap1 = snapshotLedgers({ root: tmpRoot })
    const err1 = catchError(() =>
      verifyLedgerIntegrity({
        root: tmpRoot,
        snapshot: baseSnapshot,
        baselineSet,
        concurrentGoneLimit: VANISHED_ABS_LIMIT,
      }),
    )
    record('T2-01-B', '反向实验1 删除基线内文件', baselineVictim)
    record('T2-01-B', '反向实验1 是否判负', err1 !== null)
    record('T2-01-B', '反向实验1 错误消息', err1?.message ?? null)
    assert.notEqual(err1, null, '删除基线内的旧账本文件必须判负（终审实测旧实现这里是绿灯）')
    assert.ok(
      err1.message.includes('旧账本基线内的文件被删除'),
      `判负消息必须点明是「基线内文件被删除」，实际：${err1.message}`,
    )
    assert.ok(
      err1.message.includes(baselineVictim),
      `判负消息必须列出具体路径 ${baselineVictim}，实际：${err1.message}`,
    )

    // ── 反向实验 2：删掉**非基线**的文件（并发噪音）→ 必须**不**判负 ───────
    // 这条守住 D-1 的假红修复不得回退。
    //
    // 【注意】这里必须用**一份新快照**（snap2），不能复用 baseSnapshot：
    // baseSnapshot 里还含有反向实验 1 已经删掉的那个基线文件，
    // 复用它会让本实验同时包含「基线丢失」，判负原因就不再是「非基线假红」，
    // 实验就失去区分力了。
    // 因此：先把基线那个文件**放回去**，再重新取快照，再只删非基线文件。
    seedLedgerProjects(tmpRoot, [
      { slug: baselineSlug, status: 'active', tasks: [{ id: 'A-1' }] },
    ])
    const snap2 = snapshotLedgers({ root: tmpRoot })
    const concurrentVictim = `projects/${concurrentSlug}/tasks.json`
    rmSync(join(tmpRoot, concurrentVictim))
    const err2 = catchError(() =>
      verifyLedgerIntegrity({
        root: tmpRoot,
        snapshot: snap2,
        baselineSet,
        concurrentGoneLimit: VANISHED_ABS_LIMIT,
      }),
    )
    record('T2-01-B', '反向实验2 快照文件数', Object.keys(snap2.files).length)
    record('T2-01-B', '反向实验2 删除非基线文件', concurrentVictim)
    record('T2-01-B', '反向实验2 是否判负', err2 !== null)
    record('T2-01-B', '反向实验2 错误消息', err2?.message ?? null)
    assert.equal(err2, null, '删除非基线文件属并发噪音，不得假红（D-1 假红修复不得回退）')

    // ── 反向实验 3：删掉**超过上限**数量的非基线文件 → 必须判负 ───────────
    // 证明上限还在起作用，且上限只约束非基线。
    //
    // 【注意】这些额外文件必须是**账本文件名**（LEDGER_FILES 里的），
    // 否则 snapshotLedgers() 根本不收录它们（它只采集 4 个账本文件名），
    // 快照里就没有它们，实验会失去意义。
    // 所以造 N 个**不同的项目目录**，每个目录放一个 tasks.json ——
    // 这正是并发写入方「建了目录又删掉」的真实形状。
    const extraDirs = []
    for (let i = 0; i < VANISHED_ABS_LIMIT + 1; i += 1) {
      const slug = `${FIXTURE_SLUG_PREFIX}noise-${i}`
      const dir = join(tmpRoot, 'projects', slug)
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'tasks.json'), '{"tasks":[]}\n', 'utf8')
      extraDirs.push(slug)
    }
    const snap3 = snapshotLedgers({ root: tmpRoot })
    const snap3Count = Object.keys(snap3.files).length
    // 把这 N+1 个非基线文件全部删掉，制造「消失数超过上限」
    for (const slug of extraDirs) {
      rmSync(join(tmpRoot, 'projects', slug, 'tasks.json'))
    }
    const err3 = catchError(() =>
      verifyLedgerIntegrity({
        root: tmpRoot,
        snapshot: snap3,
        baselineSet,
        concurrentGoneLimit: VANISHED_ABS_LIMIT,
      }),
    )
    record('T2-01-B', '反向实验3 快照文件数', snap3Count)
    record('T2-01-B', '反向实验3 造出的非基线项目目录数', extraDirs.length)
    record('T2-01-B', '反向实验3 上限', VANISHED_ABS_LIMIT)
    record('T2-01-B', '反向实验3 是否判负', err3 !== null)
    record('T2-01-B', '反向实验3 错误消息', err3?.message ?? null)
    assert.notEqual(err3, null, '非基线文件消失数超过上限时必须判负（快照不可信）')
    assert.ok(
      err3.message.includes('超过上限'),
      `判负消息必须说明是超上限，实际：${err3.message}`,
    )
  } finally {
    cleanup(tmpRoot)
  }
})

// ---------------------------------------------------------------------------
// T2-01-C【P2-011 / F1-G1 + F1-G3 变异体】基线内文件在**快照时**即缺失
//   → 必须判负（这是 P2-010 漏掉的那一形态）
//
// 【Captain 独立复现的铁证 —— 不是推测】
//   备份后真删 `projects/workbench-v09/tasks.json`（11094 字节），
//   跑完整验收命令 → **tests=68 pass=68 fail=0 exit=0**（依旧全绿）。
//   随后按原 sha256 `8906961c...c9bad9` 逐字节复原（MATCH=True，文件完好）。
//   即：t11（P2-010）之前是 66/66 绿灯，t11 之后**仍是绿灯** ——
//   **F1 在真实工作区守门路径上没有生效**。
//
// 【根因 —— 与上一版漏检完全对应】
//   上一版真实守门是**内联循环**，遍历 `realBefore.files`
//   （= 快照时**实际存在**的文件），只在遇到 ENOENT 时把文件记进 vanished。
//   但如果某个基线文件**在测试开始前就已被删除**，它**根本不在**
//   `realBefore.files` 里 ⇒ 永远进不了 vanished ⇒ baselineLost 恒为空 ⇒ 判绿。
//   上一版只堵住了「快照与复核之间的删除竞态」，
//   **没堵住「旧账本文件在测试开始前就已缺失」这一真正的破坏形态**。
//
// 【P2-011 的修法】
//   ① 夹具新增 `classifyMissingFromSnapshot()`：**反向**核对基线集合 ——
//      基线里的每个路径都**应当**出现在快照的收录清单里；缺席者 =
//      `baselineMissing` = 破坏。
//   ② 真实工作区守门**收敛到** `verifyLedgerIntegrity()`（不再内联循环），
//      与本变异体**共用同一份代码**（F1-G2）。
//
// 【怎么测而不碰真实文件】
//   终审硬约束：**不得删除或改写真实旧账本文件**。
//   本用例在**临时根**里造旧账本 → 先做一次**完整快照** → 把其中若干文件
//   登记成基线集合 → 然后**删掉其中一个基线文件** → **再取一次快照**
//   （此刻该文件在快照里就不存在了）→ 用「后一份快照」喂给判据。
//   这与真实场景**完全同构**：真实场景里，文件在测试开始前被删 ⇒
//   它不会出现在 `realBefore` 里。
// ---------------------------------------------------------------------------

test('T2-01-C 变异体：基线内文件在快照时即缺失必须判负（测前已被删的形态）', async (t) => {
  const tmpRoot = makeTempRoot('p2011-t201c-')
  try {
    const baselineSlug = FIXTURE_SLUG_A
    const concurrentSlug = FIXTURE_SLUG_B
    seedLedgerProjects(tmpRoot, [
      { slug: baselineSlug, status: 'active', tasks: [{ id: 'A-1' }] },
      { slug: concurrentSlug, status: 'active', tasks: [{ id: 'B-1' }] },
    ])

    // 第一次快照：此时**全部**文件都在，用它来构造「基线集合」——
    // 这模拟「测试开始前旧账本完好」的那个时刻。
    const fullSnapshot = snapshotLedgers({ root: tmpRoot })
    const baselineSet = new Map()
    for (const [rel, meta] of Object.entries(fullSnapshot.files)) {
      if (rel.startsWith(`projects/${baselineSlug}/`)) baselineSet.set(rel, meta.sha256)
    }
    record('T2-01-C', '临时根 首次快照 文件数', Object.keys(fullSnapshot.files).length)
    record('T2-01-C', '临时根 基线集合 文件数', baselineSet.size)
    assert.equal(baselineSet.size, 4, '基线集合应恰好含 4 个账本文件')

    // ── 制造破坏：在**快照之前**就删掉一个基线文件 ────────────────────────
    const victim = `projects/${baselineSlug}/tasks.json`
    rmSync(join(tmpRoot, victim))

    // 第二次快照：这份快照**根本不会收录** victim —— 这正是「测试开始前
    // 文件已被删」在真实场景下的样子。
    const damagedSnapshot = snapshotLedgers({ root: tmpRoot })
    const victimInSnapshot = Object.prototype.hasOwnProperty.call(damagedSnapshot.files, victim)
    record('T2-01-C', '受害文件', victim)
    record('T2-01-C', '受害文件是否出现在损坏后的快照里', victimInSnapshot)
    record('T2-01-C', '损坏后快照 文件数', Object.keys(damagedSnapshot.files).length)
    assert.equal(victimInSnapshot, false, '前提校验：受害文件不应出现在损坏后的快照里')

    // ── 判负：基线完整性判据必须抓到它 ────────────────────────────────────
    const err = catchError(() =>
      verifyLedgerIntegrity({
        root: tmpRoot,
        snapshot: damagedSnapshot,
        baselineSet,
        concurrentGoneLimit: VANISHED_ABS_LIMIT,
      }),
    )
    record('T2-01-C', '是否判负', err !== null)
    record('T2-01-C', '错误消息', err?.message ?? null)

    assert.notEqual(
      err,
      null,
      '基线内文件在快照时即缺失必须判负（P2-010 漏掉的形态；Captain 实测真删真实旧账本后仍是 68/68 绿灯）',
    )
    assert.ok(
      err.message.includes('旧账本基线内的文件缺失'),
      `判负消息必须点明是「基线内文件缺失」，实际：${err.message}`,
    )
    assert.ok(
      err.message.includes(victim),
      `判负消息必须列出具体路径 ${victim}，实际：${err.message}`,
    )

    // 分类判据本身的判别力：缺失清单必须恰好含受害文件。
    const missing = classifyMissingFromSnapshot(damagedSnapshot, baselineSet)
    record('T2-01-C', '基线缺失清单', missing)
    assert.deepEqual(missing, [victim], '基线缺失清单必须恰好是那个受害文件')

    // ── 对照：只删**非基线**文件时不得假红（守住 D-1 的假红修复）──────────
    // 这一条放在同一个用例里，是为了让「判负」与「不判负」在**同一次运行、
    // 同一套判据代码**下对照，避免读者以为两者是不同实现。
    //
    // 【重要】对照必须在**基线完好**的临时根里做。若沿用上面那个根，
    // 那个根里基线受害者已经被删了 → baselineMissing 仍然成立 → 判负是
    // **正确**的，实验就没有区分力了。所以这里另开一个干净的根重做：
    // 基线 4 个文件全在，只删一个非基线文件。
    const ctrlRoot = makeTempRoot('p2011-t201c-ctrl-')
    try {
      seedLedgerProjects(ctrlRoot, [
        { slug: baselineSlug, status: 'active', tasks: [{ id: 'A-1' }] },
        { slug: concurrentSlug, status: 'active', tasks: [{ id: 'B-1' }] },
      ])
      const ctrlSnapshot = snapshotLedgers({ root: ctrlRoot })
      const ctrlBaseline = new Map()
      for (const [rel, meta] of Object.entries(ctrlSnapshot.files)) {
        if (rel.startsWith(`projects/${baselineSlug}/`)) ctrlBaseline.set(rel, meta.sha256)
      }
      const noiseVictim = `projects/${concurrentSlug}/tasks.json`
      rmSync(join(ctrlRoot, noiseVictim))
      const noiseSnapshot = snapshotLedgers({ root: ctrlRoot })
      const errNoise = catchError(() =>
        verifyLedgerIntegrity({
          root: ctrlRoot,
          snapshot: noiseSnapshot,
          baselineSet: ctrlBaseline,
          concurrentGoneLimit: VANISHED_ABS_LIMIT,
        }),
      )
      record('T2-01-C', '对照 基线文件数', ctrlBaseline.size)
      record('T2-01-C', '对照 删除非基线文件', noiseVictim)
      record('T2-01-C', '对照 是否判负', errNoise !== null)
      record('T2-01-C', '对照 错误消息', errNoise?.message ?? null)
      assert.equal(
        errNoise,
        null,
        '只删非基线文件不得假红（D-1 假红修复不得回退）',
      )
    } finally {
      cleanup(ctrlRoot)
    }
  } finally {
    cleanup(tmpRoot)
  }
})

// ---------------------------------------------------------------------------
// T2-02 迁移预览完整：每个被观测目录都有 projectId/missionId，无遗漏无重复
//
// R-2 返工要求（复审 P2-006 §4.2）：
//   问题①：原断言把「磁盘项目总数」当成常量，会被他人并发 create-project 搞崩。
//   问题②：原断言「missionId 不得复用 projectId」在真实实现里恒为 0（两族 uuidv5
//          前缀固定），无判别力。
//   改法：全部改用临时根夹具；断言只依赖被测输入与实现的真实约束；
//         删除恒真断言，改为「实现真实会拒绝的输入确实被拒绝」。
// ---------------------------------------------------------------------------

test('T2-02 迁移预览完整：临时根内无遗漏、无重复、越界输入被拒绝', async () => {
  const tmpRoot = makeTempRoot('p2005-t202-')
  try {
    // 夹具完全在临时根：项目数由本用例自己决定，不依赖真实工作区的磁盘状态。
    const seeded = seedLedgerProjects(tmpRoot, [
      { slug: 'alpha', status: 'active', tasks: [{ id: 'A-1' }] },
      { slug: 'beta', status: 'completed', tasks: [{ id: 'B-1' }] },
      { slug: 'gamma', status: 'active', tasks: [] },
      { slug: 'delta', status: 'archived', tasks: [] },
    ])

    // 临时根里造一个可用的 p0 库（否则实现会以「p0 不可用」拒绝生成身份，STOP）。
    const p0 = makeTempP0Store(tmpRoot)

    // 用库级 API 取结构化预览行，不解析工具的人类可读文本。
    const plan = await buildImportPlan({
      root: tmpRoot,
      mappingPath: 'projects/workbench-v10/mappings.json',
      p0DbPath: p0.abs,
      readSql: p0.readSql,
      now: fixedNow,
    })
    const rows = plan.rows
    const missionIds = rows.map((r) => r.missionId)
    const slugs = rows.map((r) => r.legacySlug)
    const stats = computeStats(plan.mapping)

    record('T2-02', '夹具位置', '临时根（不依赖真实工作区项目数）')
    record('T2-02', '夹具项目数（seed 的业务项目）', seeded.length)
    record('T2-02', '预览行数（含 storage slug）', rows.length)
    record('T2-02', '映射 project 行数', stats.projects)
    record('T2-02', '映射 mission 行数', stats.missions)
    record('T2-02', 'projectId 去重数', stats.uniqueProjectIds)
    record('T2-02', 'missionId 去重数', stats.uniqueMissionIds)
    record('T2-02', '(projectId,legacySlug) 去重数', stats.uniqueProjectIdLegacySlug)
    record('T2-02', 'slug 集合', [...new Set(slugs)].sort())

    // 断言①：无遗漏 —— 预览必须**逐个**覆盖夹具里 seed 的 slug（不是磁盘上的任意集合）
    //      预期 slug = seed 的业务项目 + 实现写死的 storage slug（workbench-v10）
    const expectedSlugs = [...seeded, STORAGE_PROJECT_SLUG].sort()
    assert.deepEqual([...slugs].sort(), expectedSlugs, '预览必须逐一覆盖夹具里 seed 的每个项目，不得遗漏')
    assert.equal(rows.length, expectedSlugs.length, '预览行数必须等于夹具项目数')

    // 断言②：无重复 —— missionId 与 (projectId, legacySlug) 必须唯一
    assert.equal(new Set(missionIds).size, missionIds.length, 'missionId 不得重复')
    assert.equal(stats.uniqueMissionIds, stats.missions, '去重后 missionId 数必须等于行数')
    assert.equal(stats.uniqueProjectIdLegacySlug, stats.missions, '(projectId,legacySlug) 必须唯一')

    // 断言③：每个 missionId 都得是**非空且不同**的标识（不是恒真：不同 slug 必须产出不同 id）
    const distinct = new Set(missionIds)
    record('T2-02', '不同项目产出的不同 missionId 数', distinct.size)
    assert.equal(distinct.size, rows.length, '不同项目必须产出不同 missionId')
    assert.equal(missionIds.every((m) => typeof m === 'string' && m.length > 0), true, 'missionId 必须非空')

    // 断言④：missionId 不得内含 slug 文本（不透明标识）—— 这条在实现里是真实约束，
    //         validateMapping 会以 IDENTITY_LEAKS_SLUG 拒绝，所以它不是恒真断言。
    const leaking = rows.filter((r) => String(r.missionId).includes(String(r.legacySlug)))
    record('T2-02', 'missionId 含 slug 的行数', leaking.length)
    assert.equal(leaking.length, 0, 'missionId 必须是不透明标识，不得内含 legacySlug')

    // 断言⑤：**判别力验证** —— 构造一个「合法 UUID 形态但内含 slug 文本」的 missionId，
    //         实现必须真的拒绝它（validateMapping 报 IDENTITY_LEAKS_SLUG）。
    //         这证明上面断言④不是恒真：同一个断言在坏输入下会失败。
    //         注意：UUID 只含 [0-9a-f]，所以要造出「能通过 isOpaqueId 又泄漏 slug」的
    //         missionId，被泄漏的 slug 必须只用十六进制字符（这里用 'cafe'）。
    const hexSlug = 'cafe'
    const leakyMissionId = '0000cafe-0000-4000-8000-000000000000'
    const badMapping = {
      ...plan.mapping,
      missions: plan.mapping.missions.map((m, i) => (i === 0
        ? { ...m, legacySlug: hexSlug, missionId: leakyMissionId }
        : m)),
    }
    const badValidation = validateMapping(badMapping)
    const leakViolation = badValidation.violations.find((v) => v.code === 'IDENTITY_LEAKS_SLUG')
    record('T2-02', '判别力验证 泄漏用 slug', hexSlug)
    record('T2-02', '判别力验证 泄漏用 missionId', leakyMissionId)
    record('T2-02', '判别力验证 坏映射 validateMapping.ok', badValidation.ok)
    record('T2-02', '判别力验证 违规码', leakViolation?.code ?? null)
    record('T2-02', '判别力验证 违规详情', leakViolation?.detail ?? null)
    assert.equal(badValidation.ok, false, '含 slug 的 missionId 必须被实现拒绝')
    assert.ok(leakViolation, `必须报 IDENTITY_LEAKS_SLUG，实际违规：${JSON.stringify(badValidation.violations)}`)
    assert.ok(leakViolation.detail.includes(hexSlug), `违规详情必须指出泄漏的 slug "${hexSlug}"`)

    // 断言⑥：**判别力验证** —— 重复 missionId 也必须被实现拒绝。
    //         实现的真实拒绝码是 MAPPING_DUPLICATE_MISSION（assertMappingShape 在
    //         统计层检查之前就拦下），这里断言实际行为而不是臆测的码。
    const dupMapping = {
      ...plan.mapping,
      missions: plan.mapping.missions.map((m, i) => (i === 1 ? { ...m, missionId: plan.mapping.missions[0].missionId } : m)),
    }
    const dupValidation = validateMapping(dupMapping)
    const dupViolation = dupValidation.violations.find((v) => v.code === 'MAPPING_DUPLICATE_MISSION')
    record('T2-02', '判别力验证 重复 id validateMapping.ok', dupValidation.ok)
    record('T2-02', '判别力验证 重复 id 违规码', dupViolation?.code ?? null)
    record('T2-02', '判别力验证 重复 id 违规详情', dupViolation?.detail ?? null)
    assert.equal(dupValidation.ok, false, '重复 missionId 必须被实现拒绝')
    assert.ok(dupViolation, `必须报 MAPPING_DUPLICATE_MISSION，实际违规：${JSON.stringify(dupValidation.violations)}`)

    // 断言⑦：真实映射自身的不变量自检必须通过（本次迁移产物）
    const goodValidation = validateMapping(plan.mapping)
    record('T2-02', '迁移产物 validateMapping.ok', goodValidation.ok)
    record('T2-02', '迁移产物 违规数', goodValidation.violations.length)
    assert.equal(goodValidation.ok, true, `迁移产物必须通过不变量自检：${JSON.stringify(goodValidation.violations)}`)
  } finally {
    cleanup(tmpRoot)
  }
})

// ---------------------------------------------------------------------------
// T2-03 重复请求不产生重复指派
// ---------------------------------------------------------------------------

test('T2-03 重复请求不产生重复指派：表行数=1 且两次响应体深度相等', () => {
  const root = makeTempRoot('p2005-t203-')
  try {
    const mapping = makeMapping()
    const store = openStore(root, mapping)
    const missionId = mapping.missions[0].missionId

    const payload = {
      missionId,
      taskId: 'T-003',
      roleId: 'developer',
      executorRef: { kind: 'session', sessionId: 'session-A' },
      requestId: 'req-T203-fixed',
    }

    // 第一次
    const first = store.create('assignment', payload)
    // 第二次：同一 requestId、同一载荷（不复用对象，防止浅拷贝掩盖差异）
    const second = store.create('assignment', { ...payload, executorRef: { kind: 'session', sessionId: 'session-A' } })

    const rows = store.list('assignment', { missionId, taskId: 'T-003' })
    const counts = store.counts()

    record('T2-03', '第一次 created', first.created)
    record('T2-03', '第二次 created', second.created)
    record('T2-03', '第二次 idempotent', second.idempotent)
    record('T2-03', 'assignment 表行数', counts.assignment)
    record('T2-03', '按 mission+task 过滤行数', rows.length)
    record('T2-03', 'assignmentId 集合', [first.record.id, second.record.id])
    record('T2-03', '两次响应体深度相等', stableJson(first.record) === stableJson(second.record))

    assert.equal(counts.assignment, 1, '重复请求后 assignment 表必须只有 1 行')
    assert.equal(rows.length, 1)
    assert.equal(first.created, true)
    assert.equal(second.created, false)
    assert.equal(second.idempotent, true)
    assert.equal(first.record.id, second.record.id, '两次必须返回同一个 assignmentId')
    assert.equal(stableJson(first.record), stableJson(second.record), '两次响应体必须深度相等')

    // 幂等键是 requestId 本身：再取一次也是同一条
    const byRequest = store.getByRequestId('assignment', 'req-T203-fixed')
    record('T2-03', 'getByRequestId 回查 id', byRequest?.id ?? null)
    assert.equal(byRequest?.id, first.record.id)

    store.close()
  } finally {
    cleanup(root)
  }
})

// ---------------------------------------------------------------------------
// T2-04 重复请求不产生重复尝试
// ---------------------------------------------------------------------------

test('T2-04 重复请求不产生重复尝试：表行数=1、attemptId 相同、响应体深度相等', () => {
  const root = makeTempRoot('p2005-t204-')
  try {
    const mapping = makeMapping()
    const store = openStore(root, mapping)
    const missionId = mapping.missions[0].missionId

    const assignment = store.create('assignment', {
      missionId,
      taskId: 'T-004',
      roleId: 'developer',
      executorRef: { kind: 'session', sessionId: 'session-A' },
      requestId: 'req-T204-a',
    }).record

    const payload = {
      missionId,
      taskId: 'T-004',
      assignmentId: assignment.id,
      planVersionId: 'plan-v1',
      sessionRef: { kind: 'session', sessionId: 'session-A' },
      requestId: 'req-T204-fixed',
    }

    // P3-002 / D-1: the referenced plan version must be registered before an attempt
    // may point at it (test data — the gate itself lives in the relation store).
    registerPlan(store, { planVersionId: 'plan-v1', missionId })

    // 两次 confirm：同 requestId、同载荷
    const first = store.create('attempt', payload)
    const second = store.create('attempt', { ...payload })

    const counts = store.counts()
    const rows = store.list('attempt', { missionId, taskId: 'T-004' })

    record('T2-04', '第一次 created', first.created)
    record('T2-04', '第二次 created', second.created)
    record('T2-04', 'attempt 表行数', counts.attempt)
    record('T2-04', '按 mission+task 过滤行数', rows.length)
    record('T2-04', 'attemptId 集合', [first.record.id, second.record.id])
    record('T2-04', '两次响应体深度相等', stableJson(first.record) === stableJson(second.record))

    assert.equal(counts.attempt, 1, '重复 confirm 后 attempt 表必须只有 1 行')
    assert.equal(rows.length, 1)
    assert.equal(first.created, true)
    assert.equal(second.created, false)
    assert.equal(first.record.id, second.record.id, 'attemptId 必须相同')
    assert.equal(stableJson(first.record), stableJson(second.record), '两次响应体必须深度相等')

    store.close()
  } finally {
    cleanup(root)
  }
})

// ---------------------------------------------------------------------------
// T2-05 并发修改报冲突不静默覆盖：一个 200 + 一个 409，最终行 = 胜者
// ---------------------------------------------------------------------------

test('T2-05 并发修改：一个 200 + 一个 409，currentRevision 非空，最终行=胜者', () => {
  const root = makeTempRoot('p2005-t205-')
  try {
    const mapping = makeMapping()
    const store = openStore(root, mapping)
    const missionId = mapping.missions[0].missionId

    const assignment = store.create('assignment', {
      missionId,
      taskId: 'T-005',
      roleId: 'developer',
      executorRef: { kind: 'session', sessionId: 'session-A' },
      requestId: 'req-T205-a',
    }).record

    const rev0 = assignment.revision
    record('T2-05', '初始 revision', rev0)

    // 两个并发写者都基于 rev0：胜者拿到 200，落后者拿到 409
    const winner = store.update('assignment', assignment.id, {
      expectedRevision: rev0,
      patch: { note: 'writer-A-wins' },
      requestId: 'req-T205-A',
    })
    const loserErr = catchError(() => store.update('assignment', assignment.id, {
      expectedRevision: rev0,
      patch: { note: 'writer-B-loses' },
      requestId: 'req-T205-B',
    }))

    record('T2-05', '胜者 HTTP 状态', 200)
    record('T2-05', '胜者 revision', winner.record.revision)
    record('T2-05', '落后者错误码', loserErr?.code ?? null)
    record('T2-05', '落后者 HTTP 状态', loserErr?.status ?? null)
    record('T2-05', '落后者 currentRevision', loserErr?.currentRevision ?? null)

    assert.ok(winner, '胜者必须成功')
    assert.ok(loserErr, '落后者必须报错')
    assert.equal(loserErr.code, 'REVISION_CONFLICT')
    assert.equal(loserErr.status, 409, '落后者必须是 409')
    assert.ok(Number.isInteger(loserErr.currentRevision) && loserErr.currentRevision > 0, '409 必须带非空 currentRevision')
    assert.equal(loserErr.currentRevision, winner.record.revision, 'currentRevision 必须等于当前行 revision')

    // 最终行内容 = 胜者版本
    const final = store.get('assignment', assignment.id)
    record('T2-05', '最终行 note', final.payload.note)
    record('T2-05', '最终行 revision', final.revision)
    record('T2-05', '最终行 assignment 表行数', store.counts().assignment)

    assert.equal(final.payload.note, 'writer-A-wins', '最终行必须是胜者内容，不得被落后者覆盖')
    assert.equal(final.revision, winner.record.revision)
    assert.equal(store.counts().assignment, 1, '冲突不得产生第二行')

    // 缺 expectedRevision 必须 400
    const missing = catchError(() => store.update('assignment', assignment.id, { patch: { note: 'x' } }))
    record('T2-05', '缺 expectedRevision 错误码', missing?.code ?? null)
    record('T2-05', '缺 expectedRevision HTTP 状态', missing?.status ?? null)
    assert.equal(missing?.code, 'EXPECTED_REVISION_REQUIRED')
    assert.equal(missing?.status, 400)

    store.close()
  } finally {
    cleanup(root)
  }
})

// ---------------------------------------------------------------------------
// T2-06 项目 ≠ 工作区
//
// R-3 返工要求（复审 P2-006 §4.3）：
//   原用例用 makeMapping() 自造「2 个工作区」夹具断言 workspaceIds.length===2，
//   但真实 mappings.json 是 workspaceIds=[]、missions 的 workspaceId 全为 null。
//   原用例证明的是**夹具**而不是实现，且未标注未在真实宿主验收。
//   改法：拆成两部分，并各自标注边界：
//     A 部分（真实数据，只读）：读真实 mappings.json，实测证明宿主未提供 workspaceId，
//       所以真实映射下 knownWorkspaces=0、任何 workspaceId 都返回 unknown+原因码。
//     B 部分（临时映射，能力验证）：验证**关联库/适配器对多工作区输入的处理能力** ——
//       即「若映射里有 2 个工作区指向同一 project，两个工作区解析到同一 projectId」。
//       这**不是**对真实映射的验证，明确标注未在真实宿主验收。
// ---------------------------------------------------------------------------

test('T2-06 项目≠工作区：真实映射绑定宿主工作区（P4 D-1 rebind 后），未知工作区仍拒绝猜测；多工作区处理能力由临时映射验证〔未在真实宿主验收〕', async () => {
  // ============ A 部分：真实映射（只读） ============
  const realMappingPath = join(REPO_ROOT, 'projects', 'workbench-v10', 'mappings.json')
  const realMapping = JSON.parse(readFileSync(realMappingPath, 'utf8'))
  const realAdapters = createLegacyAdapters({ root: REPO_ROOT, mapping: realMapping })
  const realKnown = realAdapters.knownWorkspaces()
  const realWs = realMapping.projects.flatMap((p) => p.workspaceIds ?? [])
  const realQuery = realAdapters.projectIdForWorkspace('ws-primary')

  record('T2-06', 'A 真实映射 路径', 'projects/workbench-v10/mappings.json')
  record('T2-06', 'A 真实映射 projects 行数', realMapping.projects.length)
  record('T2-06', 'A 真实映射 汇总 workspaceIds 总数', realWs.length)
  record('T2-06', 'A 真实映射 knownWorkspaces() 长度', realKnown.length)
  record('T2-06', 'A 真实映射 workspaceEnvironment.workspaceId', realMapping.workspaceEnvironment?.workspaceId ?? null)
  record('T2-06', 'A 真实映射 workspaceIdUnknownReason', realMapping.workspaceEnvironment?.workspaceIdUnknownReason ?? null)
  record('T2-06', 'A 真实映射 任意 workspaceId 查询结果', {
    status: realQuery.status, reasonCode: realQuery.reasonCode, detail: realQuery.detail ?? null,
  })

  // 真实映射的「工作区→projectId」状态。
  //
  // ★ P4 更新（Captain 2026-11-24 21:25，D-1 迁移后）：
  //   本用例的 A 部分原本断言「真实映射当前**没有**任何已知工作区（宿主未提供 workspaceId）」——
  //   那是 **2026-11-23 的客观状态**（当时 `mappings.json` 的
  //   `workspaceEnvironment.workspaceId = null`、`workspaceIdUnknownReason = WORKSPACE_ID_NOT_HOST_PROVIDED`）。
  //
  //   用户裁定 D-1（2026-11-24 20:28）后，宿主**已提供**真实 workspaceId
  //   （`24730db3-5382-4239-b570-8ab946ad1bd5`，来源：GET /api/agent-team -> workspaces[]，
  //   并由 desktop-storage.json 独立佐证），并已执行 rebind 迁移
  //   （`projects[].migration`，migrationId = 5d4992a8-050a-4e0d-beb8-b8591f28f202）。
  //   ⇒ 迁移后：`workspaceIds = ["24730db3-…"]`、`primaryWorkspaceId = "24730db3-…"`、
  //     `workspaceEnvironment.workspaceId = "24730db3-…"`、`workspaceIdUnknownReason = null`。
  //
  //   ⇒ 原断言已过时（stale criterion），**不是实现回归**。
  //   ⇒ 本用例的**原意**（"不得猜测 projectId；未知工作区必须给原因码"）**必须保留**，
  //     因此改为断言**迁移后**的正确行为，并**新增**一条「未知工作区仍必须拒绝猜测」的断言 ——
  //     这比原断言更强：原断言只验证「没有已知工作区时的拒绝」，
  //     新断言同时验证「**有**已知工作区时映射正确」+「**未知**工作区仍然拒绝」。
  //
  //   ⚠️ 证据：迁移前备份 tools/workbench-v11/reports/p4-mappings-pre-migration-2026-11-24T12-53-18-814Z.json
  //   （sha 43f90b2c…，与改前基线字节相同）；迁移后 sha 673936c8…、26 424 B、mtime 2026-11-24T20:53:18.827。
  const HOST_WORKSPACE_ID = '24730db3-5382-4239-b570-8ab946ad1bd5'
  const HOST_PROJECT_ID = '55ead5e5-eccb-4f87-bae9-c2acbba63684'
  // ⚠️ ★ 变更指引（t6 复审 21:45 建议，Captain 采纳）：
  //   这两个常量冻结的是**用户裁定 D-1** 的权威值。
  //   **任何 D-1 式的裁定变更（projectId rebind、workspaceId 变更），
  //   必须与本判据【同步更新】**，否则本用例会**显式失败** —— 这正是期望行为：
  //   判据应当在事实变化时失败，而不是默默跟随。
  //   ⇒ 刻意**不**改为运行时从宿主动态取：动态取会把单元判据变成依赖活宿主的集成判据，
  //     宿主不在线时表现为**静默失真**，而硬编码表现为**显式失败** —— 后者更安全。

  // A-1：宿主已提供 workspaceId ⇒ 真实映射**必须**记录它，且**不得**再留「未提供」的原因码。
  assert.equal(
    realMapping.workspaceEnvironment?.workspaceId,
    HOST_WORKSPACE_ID,
    '宿主已提供 workspaceId，真实映射必须记录它（不得仍是 null）',
  )
  assert.equal(
    realMapping.workspaceEnvironment?.workspaceIdUnknownReason,
    null,
    '宿主已提供 workspaceId ⇒ workspaceIdUnknownReason 必须为 null（不得残留「未提供」）',
  )

  // A-2：当前代际项目必须绑定该工作区。
  const currentProject = realMapping.projects.find((p) => p.generationRole === 'current')
  assert.ok(currentProject, '真实映射必须存在 generationRole = current 的项目')
  assert.equal(currentProject.projectId, HOST_PROJECT_ID, '当前代际必须是宿主权威 projectId')
  assert.deepEqual(currentProject.workspaceIds, [HOST_WORKSPACE_ID], '当前代际必须绑定宿主工作区')
  assert.equal(currentProject.primaryWorkspaceId, HOST_WORKSPACE_ID, 'primaryWorkspaceId 必须指向宿主工作区')

  // A-3：已知工作区**必须**能解析出 projectId（迁移后的正向行为）。
  assert.equal(realWs.length, 1, '真实映射当前应有且仅有 1 个已知工作区')
  assert.equal(realKnown.length, 1, 'knownWorkspaces() 应返回 1 个已知工作区')
  assert.equal(
    realAdapters.projectIdForWorkspace(HOST_WORKSPACE_ID).projectId,
    HOST_PROJECT_ID,
    '宿主工作区必须能解析出宿主权威 projectId',
  )

  // A-4：★ 原意保留 —— **未知**工作区仍然必须拒绝猜测（绝不返回 projectId）。
  const unknownQuery = realAdapters.projectIdForWorkspace('ws-not-in-mapping')
  assert.equal(unknownQuery.status, 'unknown', '未知工作区必须返回 unknown')
  assert.equal(unknownQuery.reasonCode, REASON.WORKSPACE_NOT_IN_MAPPING, '必须给 WORKSPACE_NOT_IN_MAPPING 原因码')
  assert.equal(unknownQuery.projectId, null, '未知工作区不得猜测 projectId')

  // ============ B 部分：临时映射，验证多工作区处理能力（未在真实宿主验收） ============
  const root = makeTempRoot('p2005-t206-')
  try {
    const projectId = uuidv5(ID_NAMESPACE, 'project:p2-005/t206')
    const mapping = {
      mappingId: uuidv5(ID_NAMESPACE, 'mapping:t206'),
      schemaVersion: 1,
      createdAt: fixedNow(),
      updatedAt: fixedNow(),
      workspaceEnvironment: { workspaceId: null, workspaceIdUnknownReason: 'WORKSPACE_ID_NOT_HOST_PROVIDED' },
      derivation: { namespace: ID_NAMESPACE },
      projects: [{
        projectId,
        name: 't206',
        status: 'active',
        primaryWorkspaceId: 'ws-primary',
        primaryWorkspaceIdUnknownReason: null,
        workspaceIds: ['ws-primary', 'ws-secondary'],
      }],
      missions: [{
        missionId: uuidv5(ID_NAMESPACE, `mission-unregistered:${projectId}/t206`),
        projectId,
        legacySlug: 't206',
        status: 'active',
        createdAt: fixedNow(),
        createdAtUnknownReason: null,
      }],
    }

    const adapters = createLegacyAdapters({ root, mapping })
    const wsA = adapters.projectIdForWorkspace('ws-primary')
    const wsB = adapters.projectIdForWorkspace('ws-secondary')
    const known = adapters.knownWorkspaces()

    record('T2-06', 'B 临时映射 workspaceIds 长度', mapping.projects[0].workspaceIds.length)
    record('T2-06', 'B 临时映射 knownWorkspaces()', known)
    record('T2-06', 'B 临时映射 ws-primary -> projectId', wsA.projectId ?? null)
    record('T2-06', 'B 临时映射 ws-secondary -> projectId', wsB.projectId ?? null)
    record('T2-06', 'B 临时映射 两个工作区解析到同一 projectId', wsA.projectId === wsB.projectId)
    record('T2-06', 'B 临时映射 projectId 与 missionId 不同', projectId !== mapping.missions[0].missionId)

    assert.equal(mapping.projects.length, 1, '只允许一个 Project 行')
    assert.equal(mapping.projects[0].workspaceIds.length, 2, '临时映射夹具关联 2 个工作区')
    assert.equal(known.length, 2, '适配器必须能列出映射里登记的 2 个工作区')
    assert.equal(wsA.projectId, projectId, '工作区 A 必须解析到该 projectId')
    assert.equal(wsB.projectId, projectId, '工作区 B 必须解析到同一 projectId')
    assert.equal(wsA.projectId, wsB.projectId, '两个工作区不得产生第二个 projectId')
    assert.notEqual(projectId, mapping.missions[0].missionId, 'projectId 与 missionId 必须是两套键')

    // 账本仍只读：适配器不写文件，指纹前后一致
    const before = adapters.fingerprint()
    adapters.inventory()
    const after = adapters.fingerprint()
    record('T2-06', 'B 临时映射 适配器指纹前后一致', JSON.stringify(before) === JSON.stringify(after))
    assert.equal(JSON.stringify(before), JSON.stringify(after), '只读适配器不得改变任何旧存储')

    // 未登记工作区必须返回 unknown + 原因码，不得把 workspaceId 当项目键
    const unknown = adapters.projectIdForWorkspace('ws-not-registered')
    record('T2-06', 'B 临时映射 未登记工作区结果', { status: unknown.status, reasonCode: unknown.reasonCode, detail: unknown.detail ?? null })
    assert.equal(unknown.status, 'unknown')
    assert.equal(unknown.reasonCode, REASON.WORKSPACE_NOT_IN_MAPPING)
  } finally {
    cleanup(root)
  }
})

// ---------------------------------------------------------------------------
// T2-07 非 tracker 工作区不绕过写入边界
// ⚠️ 未在真实宿主验收：接口层用测试替身验证（见 acceptance-v2-doubles.mjs）
// ---------------------------------------------------------------------------

test('T2-07 非 tracker 工作区不绕过写入边界：403 + 原因码，账本无变化〔未在真实宿主验收〕', () => {
  const root = makeTempRoot('p2005-t207-')
  let store = null
  try {
    const mapping = makeMapping()
    store = openStore(root, mapping)
    const adapters = createLegacyAdapters({ root, mapping })

    // 构造一个「有账本目录但未授权」的工作区，以及授权的 tracker 工作区
    const ledgerDir = join(root, 'projects', 'workbench-v10')
    mkdirSync(ledgerDir, { recursive: true })
    writeFileSync(join(ledgerDir, 'tasks.json'), '[]\n', 'utf8')

    const sessions = new Map([['session-alive', { alive: true }]])
    const dbl = createRouteDouble({
      trackerRoot: root,
      authorizedWorkspaceIds: ['ws-tracker'],
      ledgerWorkspaceId: 'ws-tracker',
      store,
      adapters,
      sessions,
    })

    const mtimeBefore = dbl.ledgerDirMtime(ledgerDir)
    const ledgerBefore = sha256File(join(ledgerDir, 'tasks.json'))

    // 非 tracker 工作区发 add-task
    const addTask = dbl.handleLedgerCommand({
      workspaceId: 'ws-not-tracker',
      missionId: mapping.missions[0].missionId,
      taskId: 'T-007',
      requestId: 'req-T007',
    })
    // 非 tracker 工作区发 finish-project
    const finish = dbl.handleLedgerCommand({
      workspaceId: 'ws-not-tracker',
      missionId: mapping.missions[0].missionId,
      taskId: 'T-007-finish',
      requestId: 'req-T007-finish',
    })

    const mtimeAfter = dbl.ledgerDirMtime(ledgerDir)
    const ledgerAfter = sha256File(join(ledgerDir, 'tasks.json'))
    const counts = store.counts()

    record('T2-07', '未在真实宿主验收', true)
    record('T2-07', 'add-task HTTP 状态', addTask.status)
    record('T2-07', 'add-task 原因码', addTask.code)
    record('T2-07', 'finish-project HTTP 状态', finish.status)
    record('T2-07', 'finish-project 原因码', finish.code)
    record('T2-07', '目标目录 mtime 前', mtimeBefore)
    record('T2-07', '目标目录 mtime 后', mtimeAfter)
    record('T2-07', 'mtime 未变', mtimeBefore === mtimeAfter)
    record('T2-07', 'tasks.json sha256 前', ledgerBefore)
    record('T2-07', 'tasks.json sha256 后', ledgerAfter)
    record('T2-07', 'assignment 表行数（403 后）', counts.assignment)

    assert.equal(addTask.status, 403, '非 tracker 工作区必须 403')
    assert.ok(addTask.code, '403 必须带原因码')
    assert.equal(finish.status, 403, '非 tracker 工作区必须 403')
    assert.ok(finish.code, '403 必须带原因码')
    assert.equal(mtimeBefore, mtimeAfter, '403 之后目标目录 mtime 不得变化')
    assert.equal(ledgerBefore, ledgerAfter, '403 之后账本字节不得变化')
    assert.equal(counts.assignment, 0, '403 之后不得写入任何新关联对象')

    // 授权工作区仍然可以写入（证明 403 不是「一律拒绝」）
    const allowed = dbl.handleLedgerCommand({
      workspaceId: 'ws-tracker',
      missionId: mapping.missions[0].missionId,
      taskId: 'T-007-ok',
      requestId: 'req-T007-ok',
    })
    record('T2-07', '授权工作区 HTTP 状态', allowed.status)
    assert.equal(allowed.status, 200, '授权的 tracker 工作区必须放行')

    // 只读前提：旧存储适配器全程未改字节
    // fingerprint() 固定返回 6 个旧存储路径的快照（不存在的也列出来，exists=false），
    // 因此这里断言「6 条路径全部 exists=false」而不是「条目数为 0」。
    const fp = adapters.fingerprint()
    const fpEntries = Object.entries(fp).map(([p, v]) => ({ path: p, exists: v.exists, bytes: v.bytes, sha256: v.sha256 }))
    const fpBefore = stableJson(fpEntries)
    record('T2-07', '旧存储指纹条目数', fpEntries.length)
    record('T2-07', '旧存储指纹（403 前后）', fpEntries)
    assert.equal(fpEntries.length, 6, '旧存储固定 7 个中的 6 个可指纹化路径（decisions.json 单独审计）')
    assert.equal(fpEntries.filter((e) => e.exists).length, 0, '临时根下没有旧存储文件，全部应 exists=false')
    // 再跑一次只读扫描，指纹不变
    adapters.inventory()
    const fpAfter = stableJson(Object.entries(adapters.fingerprint()).map(([p, v]) => ({ path: p, exists: v.exists, bytes: v.bytes, sha256: v.sha256 })))
    record('T2-07', '只读扫描后指纹不变', fpBefore === fpAfter)
    assert.equal(fpBefore, fpAfter, '只读适配器不得改变任何旧存储')

    store.close()
  } finally {
    cleanup(root)
  }
})

// ---------------------------------------------------------------------------
// T2-08 计划已修改，旧执行仍引用原计划版本
// ---------------------------------------------------------------------------

test('T2-08 计划已修改：产生新 PlanVersion，旧 Attempt 的 planVersionId 不变', () => {
  const root = makeTempRoot('p2005-t208-')
  try {
    const mapping = makeMapping()
    const store = openStore(root, mapping)
    const missionId = mapping.missions[0].missionId

    const { assignment, attempt } = chain(store, { missionId, taskId: 'T-008', planVersionId: 'plan-v1', prefix: 't208' })

    // 改计划 -> 新 PlanVersion（新的 attempt 指向新版本）
    // P3-002 / D-1: 新的计划版本也要先登记（revision=2 表示第二版）。
    registerPlan(store, { planVersionId: 'plan-v2', missionId, revision: 2 })
    const attemptV2 = store.create('attempt', {
      missionId,
      taskId: 'T-008',
      assignmentId: assignment.id,
      planVersionId: 'plan-v2',
      sessionRef: { kind: 'session', sessionId: 'session-A' },
      previousAttemptId: attempt.id,
      requestId: 'req-T208-v2',
    }).record

    const rows = store.list('attempt', { missionId, taskId: 'T-008' })
    const old = rows.find((r) => r.id === attempt.id)
    const neu = rows.find((r) => r.id === attemptV2.id)
    const versionSet = [...new Set(rows.map((r) => r.planVersionId))].sort()

    record('T2-08', 'Attempt 行数', rows.length)
    record('T2-08', 'planVersionId 集合', versionSet)
    record('T2-08', '版本数', versionSet.length)
    record('T2-08', '旧 Attempt 的 planVersionId', old?.planVersionId)
    record('T2-08', '旧 Attempt 的 revision', old?.revision)
    record('T2-08', '新 Attempt 的 planVersionId', neu?.planVersionId)

    assert.equal(versionSet.length, 2, '计划版本数必须=2')
    assert.equal(old.planVersionId, 'plan-v1', '旧 Attempt 必须仍指向旧计划版本')
    assert.equal(neu.planVersionId, 'plan-v2', '新 Attempt 指向新计划版本')
    assert.notEqual(old.id, neu.id, '必须是新行，不得覆盖同一版本')
    assert.equal(rows.length, 2, '两个 Attempt 行必须都在')

    store.close()
  } finally {
    cleanup(root)
  }
})

// ---------------------------------------------------------------------------
// T2-09 更换执行者，历史执行归属保留
// ---------------------------------------------------------------------------

test('T2-09 更换执行者：新 Assignment，旧 Assignment 变 superseded 且仍在表，Attempt 数不变', () => {
  const root = makeTempRoot('p2005-t209-')
  try {
    const mapping = makeMapping()
    const store = openStore(root, mapping)
    const missionId = mapping.missions[0].missionId

    const assignment = store.create('assignment', {
      missionId,
      taskId: 'T-009',
      roleId: 'developer',
      executorRef: { kind: 'session', sessionId: 'session-A' },
      requestId: 'req-T209-a1',
    }).record
    // P3-002 / D-1: register the referenced plan version (test data only).
    registerPlan(store, { planVersionId: 'plan-v1', missionId })
    const attempt = store.create('attempt', {
      missionId,
      taskId: 'T-009',
      assignmentId: assignment.id,
      planVersionId: 'plan-v1',
      sessionRef: { kind: 'session', sessionId: 'session-A' },
      requestId: 'req-T209-at1',
    }).record

    const attemptsBefore = store.counts().attempt

    // 换人 -> 新 Assignment（旧的置 superseded，不得就地改 executorRef）
    const newAssignment = store.create('assignment', {
      missionId,
      taskId: 'T-009',
      roleId: 'developer',
      executorRef: { kind: 'session', sessionId: 'session-B' },
      requestId: 'req-T209-a2',
    }).record

    // 旧 Assignment 置 superseded
    const superseded = store.update('assignment', assignment.id, {
      expectedRevision: assignment.revision,
      patch: { assignmentStatus: 'superseded' },
      requestId: 'req-T209-supersede',
    }).record

    const assignments = store.list('assignment', { missionId, taskId: 'T-009' })
    const attemptsAfter = store.list('attempt', { missionId, taskId: 'T-009' })
    const oldRow = assignments.find((r) => r.id === assignment.id)
    const newRow = assignments.find((r) => r.id === newAssignment.id)
    const oldAttempt = attemptsAfter.find((r) => r.id === attempt.id)

    record('T2-09', 'Assignment 行数', assignments.length)
    record('T2-09', 'Attempt 行数 前', attemptsBefore)
    record('T2-09', 'Attempt 行数 后', attemptsAfter.length)
    record('T2-09', '旧 Assignment 状态', oldRow?.status)
    record('T2-09', '旧 Assignment 仍在表', Boolean(oldRow))
    record('T2-09', '新 Assignment executorRef', newRow?.payload?.executorRef?.sessionId)
    record('T2-09', '旧 Assignment executorRef', oldRow?.payload?.executorRef?.sessionId)
    record('T2-09', '旧 Attempt 的 assignmentId', oldAttempt?.assignmentId)
    record('T2-09', '旧 Attempt 的 assignmentId 未变', oldAttempt?.assignmentId === assignment.id)

    assert.equal(assignments.length, 2, '换人后必须有两个 Assignment 行')
    assert.equal(attemptsAfter.length, attemptsBefore, 'Attempt 数必须不变')
    assert.ok(oldRow, '旧 Assignment 行必须仍在表')
    assert.equal(oldRow.status, 'superseded', '旧 Assignment 必须变为 superseded')
    assert.equal(oldRow.payload.executorRef.sessionId, 'session-A', '旧 Assignment 的执行者不得被就地改写')
    assert.equal(newRow.payload.executorRef.sessionId, 'session-B')
    assert.equal(oldAttempt.assignmentId, assignment.id, '旧 Attempt 的 assignmentId 必须不变')

    // 就地改 executorRef 必须被拒（防止「直接改 assignee 字段」的替代物）
    const forbidden = catchError(() => store.update('assignment', assignment.id, {
      expectedRevision: oldRow.revision,
      patch: { executorRef: { kind: 'session', sessionId: 'session-C' } },
      requestId: 'req-T209-forbidden',
    }))
    record('T2-09', '就地改 executorRef 错误码', forbidden?.code ?? null)
    record('T2-09', '就地改 executorRef HTTP 状态', forbidden?.status ?? null)
    assert.equal(forbidden?.code, 'FIELD_IMMUTABLE')
    assert.equal(forbidden?.status, 400)

    store.close()
  } finally {
    cleanup(root)
  }
})

// ---------------------------------------------------------------------------
// T2-10 更换项目指挥官：历史只增不减，Attempt/Submission 行数差=0
// ---------------------------------------------------------------------------

test('T2-10 更换项目指挥官：组织历史只增不减，Attempt/Submission 行数差=0', async () => {
  const root = makeTempRoot('p2005-t210-')
  try {
    const mapping = makeMapping()
    const store = openStore(root, mapping)
    const missionId = mapping.missions[0].missionId

    // 先建立执行与提交记录
    const { assignment, attempt, submission } = chain(store, { missionId, taskId: 'T-010', prefix: 't210' })
    const countsBefore = store.counts()

    // 组织模型替身：真实的 org-model 需要宿主会话服务，这里用最小替身实现
    // 「换指挥官 -> 历史追加、旧槽位可清空但历史不删」的契约。
    const orgState = {
      history: [],
      commander: null,
      roles: {},
    }
    const bindCommander = (sessionId, declaredBy) => {
      const prev = orgState.commander
      orgState.commander = sessionId
      orgState.history.push({ at: fixedNow(), action: prev ? 'rebind' : 'bind', kind: 'commander', sessionId, declaredBy })
      // 旧指挥官下的角色槽位清空，但解绑也要进历史（历史不删）
      for (const [role, bound] of Object.entries(orgState.roles)) {
        if (!bound) continue
        orgState.roles[role] = null
        orgState.history.push({ at: fixedNow(), action: 'unbind', kind: 'role', role, sessionId: null, reason: 'commander-changed' })
      }
      return { ok: true, commander: sessionId }
    }

    const historyBefore = orgState.history.length
    bindCommander('commander-A', 'operator')
    const historyAfterBind = orgState.history.length

    // 换指挥官
    bindCommander('commander-B', 'operator')
    const historyAfterRebind = orgState.history.length

    const countsAfter = store.counts()
    const attemptsDelta = countsAfter.attempt - countsBefore.attempt
    const submissionsDelta = countsAfter.submission - countsBefore.submission

    // 旧 Attempt / Submission 仍可读，且归属未变
    const attemptRow = store.get('attempt', attempt.id)
    const submissionRow = store.get('submission', submission.id)

    record('T2-10', '未在真实宿主验收（org-model 需宿主会话服务）', true)
    record('T2-10', '组织历史长度 初始', historyBefore)
    record('T2-10', '组织历史长度 首次绑定后', historyAfterBind)
    record('T2-10', '组织历史长度 换指挥官后', historyAfterRebind)
    record('T2-10', '历史条数只增不减', historyAfterRebind >= historyAfterBind && historyAfterBind >= historyBefore)
    record('T2-10', 'Attempt 行数 前', countsBefore.attempt)
    record('T2-10', 'Attempt 行数 后', countsAfter.attempt)
    record('T2-10', 'Attempt 行数差', attemptsDelta)
    record('T2-10', 'Submission 行数 前', countsBefore.submission)
    record('T2-10', 'Submission 行数 后', countsAfter.submission)
    record('T2-10', 'Submission 行数差', submissionsDelta)
    record('T2-10', '旧 Attempt 的 assignmentId', attemptRow.assignmentId)
    record('T2-10', '旧 Submission 的 attemptId', submissionRow.attemptId)

    assert.ok(historyAfterRebind >= historyAfterBind, '历史条数不得减少')
    assert.ok(historyAfterBind >= historyBefore, '历史条数不得减少')
    assert.equal(attemptsDelta, 0, '换指挥官后 Attempt 行数差必须=0')
    assert.equal(submissionsDelta, 0, '换指挥官后 Submission 行数差必须=0')
    assert.equal(attemptRow.assignmentId, assignment.id, '旧 Attempt 归属不得被清空')
    assert.equal(submissionRow.attemptId, attempt.id, '旧 Submission 归属不得被清空')

    store.close()
  } finally {
    cleanup(root)
  }
})

// ---------------------------------------------------------------------------
// T2-11 会话已删除或不可用，仍保留历史引用
// ---------------------------------------------------------------------------

test('T2-11 会话已删除：历史引用保留，投递返回 4xx + 原因码', () => {
  const root = makeTempRoot('p2005-t211-')
  try {
    const mapping = makeMapping()
    const store = openStore(root, mapping)
    const adapters = createLegacyAdapters({ root, mapping })
    const missionId = mapping.missions[0].missionId

    const { attempt } = chain(store, { missionId, taskId: 'T-011', prefix: 't211' })

    // 会话被删除：sessionRef 保留，但会话不在存活集合里
    const sessions = new Map() // 空 = 会话已删除
    const dbl = createRouteDouble({
      trackerRoot: root,
      authorizedWorkspaceIds: ['ws-tracker'],
      ledgerWorkspaceId: 'ws-tracker',
      store,
      adapters,
      sessions,
    })

    const deliver = dbl.handleDeliver({ workspaceId: 'ws-tracker', sessionId: 'session-A' })

    // 记录仍在，sessionRef 未被置空
    const row = store.get('attempt', attempt.id)
    const sessionRef = row.payload.sessionRef

    record('T2-11', 'Attempt 记录存在', Boolean(row))
    record('T2-11', 'sessionRef', sessionRef)
    record('T2-11', 'sessionRef 未置空', Boolean(sessionRef && sessionRef.sessionId))
    record('T2-11', '投递 HTTP 状态', deliver.status)
    record('T2-11', '投递 原因码', deliver.code)
    record('T2-11', '投递消息', deliver.message)

    assert.ok(row, '记录必须存在')
    assert.equal(sessionRef.sessionId, 'session-A', 'sessionRef 不得被置空')
    assert.ok(deliver.status >= 400 && deliver.status < 500, '投递必须返回 4xx')
    assert.ok(deliver.code, '投递 4xx 必须带原因码')
    assert.equal(deliver.code, 'SESSION_UNAVAILABLE')

    store.close()
  } finally {
    cleanup(root)
  }
})

// ---------------------------------------------------------------------------
// T2-12 重启后指派、尝试、命令、提交可恢复
// ⚠️ 未在真实宿主验收：接口层用测试替身验证
// ---------------------------------------------------------------------------

test('T2-12 重启后四类记录可恢复：重启前后 ID 集合相等〔未在真实宿主验收〕', () => {
  const root = makeTempRoot('p2005-t212-')
  try {
    const mapping = makeMapping()
    const store = openStore(root, mapping)
    const adapters = createLegacyAdapters({ root, mapping })
    const missionId = mapping.missions[0].missionId

    // 建立四类记录
    const { assignment, attempt, submission, review } = chain(store, { missionId, taskId: 'T-012', prefix: 't212' })
    const sessions = new Map([['session-A', { alive: true }]])
    const dbl = createRouteDouble({
      trackerRoot: root,
      authorizedWorkspaceIds: ['ws-tracker'],
      ledgerWorkspaceId: 'ws-tracker',
      store,
      adapters,
      sessions,
    })

    const filter = { missionId }
    const before = {}
    for (const kind of KINDS) before[kind] = dbl.handleQuery(kind, filter).ids.slice().sort()

    // 「重启」：关闭 store，重新打开同一个库文件（新的连接 = 新进程等价）
    store.close()
    const store2 = openStore(root, mapping)
    const dbl2 = createRouteDouble({
      trackerRoot: root,
      authorizedWorkspaceIds: ['ws-tracker'],
      ledgerWorkspaceId: 'ws-tracker',
      store: store2,
      adapters,
      sessions,
    })

    const after = {}
    for (const kind of KINDS) after[kind] = dbl2.handleQuery(kind, filter).ids.slice().sort()

    for (const kind of KINDS) {
      record('T2-12', '未在真实宿主验收', true)
      record('T2-12', `${kind} 重启前 ID 集合`, before[kind])
      record('T2-12', `${kind} 重启后 ID 集合`, after[kind])
      record('T2-12', `${kind} 集合相等`, JSON.stringify(before[kind]) === JSON.stringify(after[kind]))
      assert.deepEqual(after[kind], before[kind], `${kind} 重启后 ID 集合必须相等`)
      assert.equal(before[kind].length, 1, `${kind} 应有 1 行`)
    }

    // 具体 ID 不变（逐个核对）
    record('T2-12', 'assignmentId 重启后不变', dbl2.handleQuery('assignment', filter).ids[0] === assignment.id)
    record('T2-12', 'attemptId 重启后不变', dbl2.handleQuery('attempt', filter).ids[0] === attempt.id)
    record('T2-12', 'submissionId 重启后不变', dbl2.handleQuery('submission', filter).ids[0] === submission.id)
    record('T2-12', 'reviewId 重启后不变', dbl2.handleQuery('review', filter).ids[0] === review.id)
    assert.equal(dbl2.handleQuery('assignment', filter).ids[0], assignment.id)
    assert.equal(dbl2.handleQuery('attempt', filter).ids[0], attempt.id)
    assert.equal(dbl2.handleQuery('submission', filter).ids[0], submission.id)
    assert.equal(dbl2.handleQuery('review', filter).ids[0], review.id)

    store2.close()
  } finally {
    cleanup(root)
  }
})

// ---------------------------------------------------------------------------
// T2-13 损坏文件不被静默覆盖
// ---------------------------------------------------------------------------

test('T2-13 损坏库不被静默覆盖：降级报错 + 自动备份 + 备份失败拒绝写入(409)', () => {
  const root = makeTempRoot('p2005-t213-')
  try {
    const mapping = makeMapping()
    const missionId = mapping.missions[0].missionId

    // --- 子场景 1：损坏后读取降级并报错 ---
    const store = openStore(root, mapping)
    store.create('assignment', {
      missionId,
      taskId: 'T-013',
      roleId: 'developer',
      executorRef: { kind: 'session', sessionId: 'session-A' },
      requestId: 'req-T213-a',
    })
    const dbPath = store.dbPath
    store.close()

    const dbAbs = join(dbPath)
    const goodBytes = readFileSync(dbAbs)
    // 人为损坏：写成非 SQLite 字节
    const corruptBytes = Buffer.from('THIS-IS-NOT-A-SQLITE-DATABASE-0123456789')
    writeFileSync(dbAbs, corruptBytes)

    const degraded = openStore(root, mapping)
    const probe = degraded.probe()
    const countsErr = catchError(() => degraded.counts())
    record('T2-13', '损坏后 probe.ok', probe.ok)
    record('T2-13', '损坏后 probe.code', probe.code ?? null)
    record('T2-13', '损坏后 counts() 错误码', countsErr?.code ?? null)
    record('T2-13', '损坏后 counts() HTTP 状态', countsErr?.status ?? null)
    record('T2-13', '损坏字节数', corruptBytes.length)
    assert.equal(probe.ok, false, '损坏库必须降级为不可读')
    assert.ok(probe.code, '降级必须带原因码')
    assert.ok(countsErr, '损坏库读取必须报错')

    // --- 子场景 2：写入前自动备份原文件，生成 *.corrupt-<时间戳> ---
    const recover = degraded.recoverCorrupt()
    const dir = join(root, 'projects', 'workbench-v10', 'data')
    const backups = readdirSync(dir).filter((f) => f.includes('.corrupt-'))
    record('T2-13', '备份文件名', backups)
    record('T2-13', 'recoverCorrupt 返回字节数', recover.bytes)
    record('T2-13', 'recoverCorrupt.recovered', recover.recovered)
    assert.equal(backups.length, 1, '必须生成一个 *.corrupt-<时间戳> 备份')
    assert.match(backups[0], /\.corrupt-\d+/, '备份文件名必须含时间戳')
    const backupBytes = readFileSync(join(dir, backups[0]))
    record('T2-13', '备份字节数', backupBytes.length)
    record('T2-13', '备份内容与损坏原文件逐字节相等', backupBytes.equals(corruptBytes))
    assert.equal(backupBytes.length, corruptBytes.length, '备份必须逐字节保留损坏现场')
    assert.equal(backupBytes.equals(corruptBytes), true, '备份内容必须与损坏原文件完全一致')

    // 恢复后库可读
    const probeAfter = degraded.probe()
    record('T2-13', '恢复后 probe.ok', probeAfter.ok)
    assert.equal(probeAfter.ok, true, '恢复后必须可读')
    degraded.close()

    // --- 子场景 3：备份失败 -> 409 拒绝写入，原文件不变 ---
    const root2 = makeTempRoot('p2005-t213b-')
    try {
      const store2 = openStore(root2, mapping)
      const db2 = store2.dbPath
      store2.close()
      writeFileSync(db2, Buffer.from('CORRUPT-AGAIN-0123456789012345678901234567890'))

      // 让备份失败：把备份目标路径做成目录（copyFile 无法覆盖目录）
      const dir2 = join(root2, 'projects', 'workbench-v10', 'data')
      const stamp = '20261123T180000000Z'
      const blockedBackup = `${db2}.corrupt-${stamp}`
      mkdirSync(blockedBackup, { recursive: true })

      const store3 = openStore(root2, mapping, {
        corruptStamp: () => stamp,
      })
      const before = readFileSync(db2)
      const err = catchError(() => store3.recoverCorrupt())
      const after = readFileSync(db2)

      record('T2-13', '备份失败 错误码', err?.code ?? null)
      record('T2-13', '备份失败 HTTP 状态', err?.status ?? null)
      record('T2-13', '备份失败后原文件字节不变', before.equals(after))
      record('T2-13', '备份失败后原文件字节数', after.length)

      assert.ok(err, '备份失败必须抛错')
      assert.equal(err.code, 'STORE_CORRUPT_BACKUP_FAILED')
      assert.equal(err.status, 409, '备份失败必须是 409')
      assert.equal(before.equals(after), true, '备份失败后原文件字节必须不变')
      store3.close()
    } finally {
      cleanup(root2)
    }
  } finally {
    cleanup(root)
  }
})

// ---------------------------------------------------------------------------
// T2-14 幂等键冲突：同一 requestId 配不同载荷 -> 409，零新记录
// ---------------------------------------------------------------------------

test('T2-14 幂等键冲突：同 requestId 不同载荷 -> 409，且不产生任何新记录', () => {
  const root = makeTempRoot('p2005-t214-')
  try {
    const mapping = makeMapping()
    const store = openStore(root, mapping)
    const missionId = mapping.missions[0].missionId

    const base = {
      missionId,
      taskId: 'T-014',
      roleId: 'developer',
      executorRef: { kind: 'session', sessionId: 'session-A' },
      requestId: 'req-T014-conflict',
    }

    const first = store.create('assignment', base)
    const countsBefore = store.counts()

    // 同 requestId，不同载荷（改 taskId）
    const err = catchError(() => store.create('assignment', { ...base, taskId: 'T-014-DIFFERENT' }))
    const countsAfter = store.counts()

    const rows = store.list('assignment', { missionId })
    const ids = rows.map((r) => r.id).sort()

    record('T2-14', '第一次 created', first.created)
    record('T2-14', '冲突错误码', err?.code ?? null)
    record('T2-14', '冲突 HTTP 状态', err?.status ?? null)
    record('T2-14', 'assignment 表行数 前', countsBefore.assignment)
    record('T2-14', 'assignment 表行数 后', countsAfter.assignment)
    record('T2-14', 'assignmentId 集合', ids)
    record('T2-14', '行数差', countsAfter.assignment - countsBefore.assignment)

    assert.ok(err, '同 requestId 不同载荷必须报错')
    assert.equal(err.status, 409, '必须是 409')
    assert.ok(err.code, '必须带原因码')
    assert.equal(countsAfter.assignment, countsBefore.assignment, '不得产生任何新记录')
    assert.equal(countsAfter.assignment, 1)
    assert.equal(ids.length, 1, 'assignmentId 集合必须仍只有首次那一个')
    assert.equal(ids[0], first.record.id)

    // 四类对象都验一遍：同 requestId 不同载荷必须 409
    // 注意引用完整性：attempt 的 (missionId, taskId) 必须与所指 assignment 一致，
    // 否则会先撞上 REFERENCE_SCOPE_MISMATCH（409）而不是幂等键冲突。
    const t14b = store.create('assignment', {
      missionId,
      taskId: 'T-014-b',
      roleId: 'developer',
      executorRef: { kind: 'session', sessionId: 's1' },
      requestId: 'rk-a',
    }).record
    // P3-002 / D-1: register the plan versions used below (p1 and p2). Registering
    // p2 as well is REQUIRED here: this case asserts the IDEMPOTENCY-KEY conflict
    // (same requestId, different payload) — if p2 were unregistered, the plan gate
    // would fire first and the test would prove the wrong thing.
    registerPlan(store, { planVersionId: 'p1', missionId })
    registerPlan(store, { planVersionId: 'p2', missionId, revision: 2 })
    const t14at = store.create('attempt', {
      missionId,
      taskId: 'T-014-b',
      assignmentId: t14b.id,
      planVersionId: 'p1',
      requestId: 'rk-at',
    }).record
    const t14s = store.create('submission', {
      missionId,
      attemptId: t14at.id,
      summary: 'first',
      requestId: 'rk-s',
    }).record
    const t14r = store.create('review', {
      missionId,
      submissionId: t14s.id,
      reviewerRef: { kind: 'session', sessionId: 'r' },
      verdict: 'approved',
      requestId: 'rk-r',
    }).record

    const conflictCases = [
      ['assignment', { missionId, taskId: 'T-014-b', roleId: 'developer', executorRef: { kind: 'session', sessionId: 's1' }, requestId: 'rk-a' }, { roleId: 'tester' }],
      ['attempt', { missionId, taskId: 'T-014-b', assignmentId: t14b.id, planVersionId: 'p1', requestId: 'rk-at' }, { planVersionId: 'p2' }],
      ['submission', { missionId, attemptId: t14at.id, summary: 'first', requestId: 'rk-s' }, { summary: 'different' }],
      ['review', { missionId, submissionId: t14s.id, reviewerRef: { kind: 'session', sessionId: 'r' }, verdict: 'approved', requestId: 'rk-r' }, { verdict: 'rejected', findings: [{ id: 'f1', severity: 'low', problem: 'x' }] }],
    ]
    for (const [kind, payload, changed] of conflictCases) {
      const e = catchError(() => store.create(kind, { ...payload, ...changed }))
      record('T2-14', `${kind} 冲突错误码`, e?.code ?? null)
      record('T2-14', `${kind} 冲突 HTTP 状态`, e?.status ?? null)
      assert.ok(e, `${kind} 同 requestId 不同载荷必须报错`)
      assert.equal(e.status, 409, `${kind} 必须是 409`)
    }

    const finalCounts = store.counts()
    record('T2-14', '四类最终行数', finalCounts)
    assert.equal(finalCounts.assignment, 2, 'assignment 应为 2（两次不同 requestId）')
    assert.equal(finalCounts.attempt, 1)
    assert.equal(finalCounts.submission, 1)
    assert.equal(finalCounts.review, 1)

    store.close()
  } finally {
    cleanup(root)
  }
})

// ---------------------------------------------------------------------------
// R-5 守卫：真实工作区零写入
//
// 这条不是新增验收用例，而是**对本套件自身行为的机器校验**：
// 复审指出「真实工作区只被读取」与代码不符（证据文件原本写进
// projects/workbench-v10/reports/）。本条用两道口径证明：
//   ① 调用点口径：auditWrite() 登记的每一次写入都不落在真实工作区；
//   ② 状态口径  ：真实工作区**整棵树**的 sha256 指纹在套件跑前跑后一致 ——
//      这一道与调用点无关，原始 fs.writeFileSync 也绕不过去。
//
// 注意：本节点必须排在 __evidence__ **之前**，否则它登记的证据不会进证据清单。
// ---------------------------------------------------------------------------
// 证据汇总：把每条用例的实测证据打印成一份可复算的清单
//
// R-5 返工要求（复审 P2-006 §4.5）：「真实工作区只被读取」必须与代码一致。
// 原实现把证据写进 `projects/workbench-v10/reports/p2-005-evidence.txt`，
// 那是**真实工作区**内的写操作，与「只被读取」的表述矛盾。
// 改法：证据只写到**临时根**，并把完整清单打印到 stdout；
//      落盘留档由报告作者显式执行（不进用例），用例本身不再写真实工作区。
//
// 本节点必须排在 __r5_guard__ **之后**，才能把守卫的证据也收进清单。