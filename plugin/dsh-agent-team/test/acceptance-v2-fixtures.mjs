// P2-005 验收用例共享夹具（T2-01 ~ T2-14）。
//
// 本文件只提供夹具与证据采集工具，不含任何断言。所有断言写在
// test/acceptance-v2.test.js 里，保证「一条命令」即可运行全部 14 条用例。
//
// 硬约束：
//   * 不修改 plugin/dsh-agent-team/src 下任何文件（被测实现只读）。
//   * **所有写入都落在 mkdtemp 出来的临时根目录内**。
//   * 真实工作区（REPO_ROOT）只做只读 snapshot：只以 O_RDONLY 打开账本文件计算 sha256，
//     绝不写 projects/ 下任何文件（含 projects/workbench-v10/mappings.json、
//     reports/p2-002-checkpoint.json、reports/*.txt）。
import { createHash } from 'node:crypto'
import { appendFileSync, closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'

/**
 * 跨文件共享的证据登记器。
 *
 * 【第十二轮返工】原先这两个声明是 acceptance-v2.test.js 的**局部**变量，
 * 于是「守卫用例」无法搬到独立的最后排序文件里（那需要与验收用例共享
 * 同一个登记器）。夹具是它们本来的家。
 *
 * 行为与原实现逐字一致，只是换了位置并加上 export。
 */
// ---------------------------------------------------------------------------
// 跨进程登记通道（第十二轮返工）
//
// 【实测根因】node:test 的默认隔离是 'process'：每个测试文件在自己的子进程里
// 跑，各自有独立的模块注册表。因此本文件里的 `export const evidence = []`
// 与 `export const writeAudit = []` 是**按文件隔离的实例**，不是共享的。
//
// 实测证据：acceptance-v2.test.js 跑 16 条用例、调用 makeTempRoot() ->
// auditWrite() 数十次；而排在最后的守卫文件读到的 writeAudit.length === 0、
// evidence.length === 0。
//
// 【改法】登记器改为**落盘**：
//   · 每次登记 APPEND 一行 JSONL；
//   · 每次读取都重新读文件，于是不同进程里的读者能看到目前为止的全部登记。
//
// 通道目录在系统临时目录内（绝不落进仓库），并且按本次运行隔离
// （SUITE_RUN_ID 由入口注入），避免多次套件运行互相污染。
// ---------------------------------------------------------------------------

/** 本次套件运行的隔离标识（由入口脚本注入；缺省时用进程内默认值）。 */
export const SUITE_RUN_ID =
  process.env.SUITE_RUN_ID && process.env.SUITE_RUN_ID.trim()
    ? process.env.SUITE_RUN_ID.trim()
    : 'default'

/** 跨进程登记通道所在目录（系统临时目录内，非仓库）。 */
export const CHANNEL_DIR = join(tmpdir(), 'p2005-suite-channel', SUITE_RUN_ID)

/** 证据登记通道文件。 */
export const EVIDENCE_CHANNEL = join(CHANNEL_DIR, 'evidence.jsonl')

/** 写入审计登记通道文件。 */
export const WRITE_AUDIT_CHANNEL = join(CHANNEL_DIR, 'write-audit.jsonl')

function ensureChannelDir() {
  try {
    mkdirSync(CHANNEL_DIR, { recursive: true })
  } catch {
    /* ignore: 通道建不起来时，读侧会看到空数组 */
  }
}

function appendChannel(channelPath, value) {
  ensureChannelDir()
  try {
    appendFileSync(channelPath, JSON.stringify(value) + '\n', 'utf8')
  } catch (err) {
    // 【第十二轮返工】这里**不能**静默吞掉错误。
    //
    // 实测踩坑：appendFileSync 一开始没被 import，ReferenceError 被这个
    // catch 吞掉，通道文件始终不产生，表现为「守卫读到 0 条写入」——
    // 而真实原因是**一个拼写错误**，不是「没有写入」。
    //
    // 通道写不进去 = 跨进程证据链断了，守卫会退化成空断言（绿灯）。
    // 这属于「测量装置失灵」，必须**响亮失败**，不能让用例假装通过。
    throw new Error(
      `跨进程登记通道写入失败（${channelPath}）：${err?.code ?? ''} ${err?.message ?? err}。` +
        ' 通道写不进去意味着跨进程证据链断裂，守卫会退化成空断言。',
    )
  }
}

function readChannel(channelPath) {
  if (!existsSync(channelPath)) return []
  let text
  try {
    text = readFileSync(channelPath, 'utf8')
  } catch {
    return []
  }
  const out = []
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    try {
      out.push(JSON.parse(line))
    } catch {
      /* ignore: 半行/坏行不算登记 */
    }
  }
  return out
}

/** 读取至今登记的全部证据（跨进程可见）。 */
export function readEvidence() {
  return readChannel(EVIDENCE_CHANNEL)
}

/** 读取至今登记的全部写入审计条目（跨进程可见）。 */
export function readWriteAudit() {
  return readChannel(WRITE_AUDIT_CHANNEL)
}

/** 登记一条实测证据（落盘，跨进程可见）。 */
export function record(caseId, item, value) {
  appendChannel(EVIDENCE_CHANNEL, { caseId, item, value })
}


import { createMappingResolver, createRelationStore } from '../src/relation-store.js'
import { ID_NAMESPACE, uuidv5 } from '../src/project-identity.js'

/** 仓库根（本文件位于 plugin/dsh-agent-team/test/ 下）。 */
export const REPO_ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)))

/** 旧账本文件（与 agent_team.py 的读写点一致）。 */
export const LEDGER_FILES = Object.freeze(['project.json', 'tasks.json', 'goal.md', 'events.jsonl'])

/**
 * 【P2-010 / F1】权威旧账本基线清单的默认位置。
 *
 * 来源：P2-001 产出的 `projects/workbench-v10/reports/baseline-hashes.txt`
 * （由 `projects/workbench-v10/tools/ledger-hash.mjs snapshot` 生成）。
 * 该文件记录了阶段二开工时真实工作区里**每一个旧账本文件的 sha256**，
 * 因此它是「哪些路径属于旧账本」这件事的**权威答案**。
 *
 * 关键性质（也是 F1 的立论基础）：
 *   · 它是**只读**输入，本套件只读它，绝不修改它；
 *   · 它是**权威集合**而不是「当前磁盘状态」—— 正因为是权威集合，
 *     才能区分「这个文件本来就在基线里，现在没了」（= 破坏）
 *     与「这个文件从来就不在基线里，是别处并发新建又删的」（= 并发噪音）。
 */
export const DEFAULT_BASELINE_PATH = 'projects/workbench-v10/reports/baseline-hashes.txt'

/**
 * 【P2-010 / F1】读取权威旧账本基线集合。
 *
 * 解析 `baseline-hashes.txt` 末尾的 `<<<SNAPSHOT-JSON>>>` 段，取其 `entries`
 * 数组，得到 `Map<仓库相对路径, sha256>`。
 *
 * 为什么要机器可读段而不是上面的 `== FILES ==` 文本段：
 *   · JSON 段是工具自己写出的、带 `path` / `sha256` / `bytes` 字段的结构化数据，
 *     不依赖分隔符约定；
 *   · 文本段虽然人可读，但路径在**最后一个** ` | ` 字段里，
 *     靠切分位置来定位，格式一旦变动就会静默解析错。
 * 两者在 P2-001 的产出里是一致的（`p2-010-probe-baseline2.mjs` 做过交叉核对），
 * 这里仍然只取 JSON 段，文本段仅作人工核对用。
 *
 * @param {string} [baselinePath] 仓库相对路径；默认 DEFAULT_BASELINE_PATH
 * @param {string} [root] 仓库根；默认 REPO_ROOT
 * @returns {{paths: Map<string,string>, count: number, label: string|null, createdAt: string|null, source: string}}
 */
export function loadLedgerBaseline({ baselinePath = DEFAULT_BASELINE_PATH, root = REPO_ROOT } = {}) {
  const abs = join(root, baselinePath)
  const raw = readFileSync(abs, 'utf8')
  const marker = '<<<SNAPSHOT-JSON>>>'
  const at = raw.lastIndexOf(marker)
  if (at < 0) throw new Error(`基线文件缺少 ${marker} 段：${abs}`)
  const rest = raw.slice(at + marker.length)
  const end = rest.indexOf('<<<')
  const doc = JSON.parse(rest.slice(0, end > 0 ? end : rest.length))
  const entries = Array.isArray(doc.entries) ? doc.entries : []
  const paths = new Map()
  for (const e of entries) {
    if (!e || typeof e.path !== 'string') continue
    if (typeof e.sha256 !== 'string' || !e.sha256) continue
    paths.set(e.path, e.sha256)
  }
  return {
    paths,
    count: paths.size,
    label: doc.label ?? null,
    createdAt: doc.createdAt ?? null,
    totals: doc.totals ?? null,
    source: baselinePath,
  }
}

/**
 * 【P2-010 / F3】具名判据：把「复核阶段消失的文件」分成两类。
 *
 * 这两类**必须分开计数、分别断言**，因为它们的含义完全相反：
 *
 *   · `baselineLost` —— 这个路径**属于权威旧账本基线集合**，
 *     也就是说它本来就在真实工作区里，是阶段二承诺「一个字节都不能改、
 *     一个文件都不能少」的旧账本文件。它消失了 = **破坏**。
 *     → **一律判负**，不受任何上限豁免。
 *
 *   · `concurrentGone` —— 这个路径**不在基线集合里**，
 *     它是并发写入方（别的会话）自己刚建又删掉的临时目录下的文件，
 *     与旧账本毫无关系。它的消失是**并发噪音**，不是破坏。
 *     → 计入上限（上限只约束这一类）。
 *
 * 设计要点：把「消失」这个**现象**与「消失的东西是什么**性质**」分开。
 * 终审 P2-009 抓到的漏洞正是这两者被混为一谈：
 * 旧实现把所有消失一律计入 `vanished` 并只按绝对上限豁免，
 * 于是「删掉 16 个真实旧账本文件」也能判绿。
 *
 * @param {string[]} vanishedFiles 复核阶段消失的文件路径（仓库相对路径）
 * @param {Map<string,string>|Set<string>} baselineSet 权威基线集合
 * @returns {{baselineLost: string[], concurrentGone: string[], baselineLostCount: number, concurrentGoneCount: number}}
 */
export function classifyVanished(vanishedFiles, baselineSet) {
  const has = (rel) => {
    if (!baselineSet) return false
    if (typeof baselineSet.has === 'function') return baselineSet.has(rel)
    return Object.prototype.hasOwnProperty.call(baselineSet, rel)
  }
  const baselineLost = []
  const concurrentGone = []
  for (const rel of vanishedFiles) {
    if (has(rel)) baselineLost.push(rel)
    else concurrentGone.push(rel)
  }
  return {
    baselineLost,
    concurrentGone,
    baselineLostCount: baselineLost.length,
    concurrentGoneCount: concurrentGone.length,
  }
}

/**
 * 【P2-011 / F1-G1】基线完整性判据：**反向**核对基线集合。
 *
 * `classifyVanished()` 处理的是「快照**之后**消失的文件」——
 * 但如果某个基线文件在**快照之前**就已经被删除，它根本不会出现在
 * 快照的收录清单里，于是永远进不了 vanished 列表，破坏被静默放过。
 * 本函数直接回答另一个问题：
 *   「基线集合里的每个路径，**是否都**出现在快照的收录清单里？」
 * 缺席者 = `baselineMissing` = **旧账本在测试开始前就已缺失** = 破坏。
 *
 * 这与 `classifyVanished()` 是**两个不同来源**的判据，计数与语义分开记录：
 *   · `baselineMissing` —— 快照时就不存在（测前已被删）
 *   · `baselineLost`   —— 快照后在复核窗口内消失（竞态中被删）
 *
 * @param {object} snapshot snapshotLedgers() 的结果
 * @param {Map<string,string>|Set<string>|object} baselineSet 权威基线集合
 * @returns {string[]} 快照中缺席的基线路径（已排序，保证可复现）
 */
export function classifyMissingFromSnapshot(snapshot, baselineSet) {
  if (!baselineSet || !snapshot || !snapshot.files) return []
  const present = new Set(Object.keys(snapshot.files))
  const missing = []
  if (typeof baselineSet.keys === 'function') {
    for (const rel of baselineSet.keys()) {
      if (!present.has(rel)) missing.push(rel)
    }
  } else {
    for (const rel of Object.keys(baselineSet)) {
      if (!present.has(rel)) missing.push(rel)
    }
  }
  // 排序保证输出可复现（基线集合来自 Map 时顺序已是文件序，这里再排一次更稳）
  return missing.sort()
}

/**
 * 【P2-010 / F1】检查一次快照在「独立复核」窗口内是否遭到破坏。
 *
 * 这是 T2-01 真实工作区那一段的**可复用、可注入**实现：
 *   · `root` 可注入 —— 因此「删基线文件 → 判负」可以在**临时根**里被测到，
 *     **不必真的去删真实旧账本文件**（终审硬约束）；
 *   · `baselineSet` 可注入 —— 测试可以传一份基线清单的副本，
 *     让临时根里的文件被识别为「属于基线」。
 *
 * 判定分四条，互不重叠：
 *   ① 文件仍在但 sha256 变了 → **内容被改** = 破坏 → 抛错；
 *   ② **基线文件在快照时就已缺失**（根本没被快照收录）
 *      → **旧账本在测试开始前就被删了** = 破坏 → 抛错（**不豁免**）；
 *   ③ 文件消失且**属于基线**（快照后在复核窗口内消失）
 *      → **旧账本被删** = 破坏 → 抛错（**不豁免**）；
 *   ④ 文件消失且**不属于基线** → 并发噪音 → 计入上限，超过则抛错。
 *
 * 【P2-011 / F1-G1 的由来 —— 上一版（P2-010）漏在哪】
 * P2-010 版只实现了 ①③④，**漏了 ②**：复核循环遍历的是 `snapshot.files`，
 * 而 `snapshot.files` 是「快照当时**实际存在**的文件」。如果某个基线文件
 * **在测试开始前就已被删除**，它根本不会出现在 `snapshot.files` 里 ⇒
 * 永远进不了 vanished 列表 ⇒ baselineLost 恒为空 ⇒ **判绿**。
 * Captain 用与终审相同的手法独立复现了这个漏检：
 *   真删 `projects/workbench-v09/tasks.json` → 完整验收命令仍是
 *   **tests=68 pass=68 fail=0 exit=0**（绿灯）。
 * 因此这里必须**反向**核对基线集合：基线里的每个路径**都应当**出现在快照里，
 * 缺席者 = `baselineMissing` = 破坏。
 *
 * 【P2-011 / F1-G2】本函数是**唯一**的判据实现。真实工作区守门路径
 * （acceptance-v2.test.js 的 T2-01）也**调用本函数**，不再另写内联循环 ——
 * 上一版真实路径是内联循环、变异体走本函数，两份代码分叉，正是漏检能溜过去的原因。
 *
 * @param {object} opts
 * @param {string} opts.root 被检查的根目录（真实工作区或临时根）
 * @param {object} opts.snapshot snapshotLedgers() 的结果
 * @param {Map<string,string>|Set<string>} opts.baselineSet 权威基线集合
 * @param {number} [opts.concurrentGoneLimit] 非基线并发消失数的上限
 * @returns {{rechecked: number, vanishedFiles: string[], baselineMissing: string[], baselineLost: string[], concurrentGone: string[]}}
 */
export function verifyLedgerIntegrity({ root, snapshot, baselineSet, concurrentGoneLimit = 16 }) {
  const vanishedFiles = []
  const contentChanged = []
  let rechecked = 0
  for (const [rel, meta] of Object.entries(snapshot.files)) {
    let live
    try {
      live = sha256File(join(root, rel))
    } catch (err) {
      if (err?.code !== 'ENOENT') throw err
      vanishedFiles.push(rel)
      continue
    }
    if (live !== meta.sha256) contentChanged.push({ path: rel, expected: meta.sha256, actual: live })
    rechecked += 1
  }

  const classified = classifyVanished(vanishedFiles, baselineSet)

  // 【P2-011 / F1-G1】基线完整性判据：**反向**核对基线集合。
  // 基线里的每个路径都必须在快照里出现；缺席者说明该旧账本文件
  // 在**快照之前**就已经不在了 —— 这是「旧账本被删除」最隐蔽、
  // 也最致命的一种形态（上一版只查「快照后消失」，漏掉了这一种）。
  const baselineMissing = classifyMissingFromSnapshot(snapshot, baselineSet)

  if (contentChanged.length > 0) {
    throw new Error(
      `旧账本内容被修改（破坏）：${JSON.stringify(contentChanged, null, 2)}`,
    )
  }
  if (baselineMissing.length > 0) {
    throw new Error(
      `旧账本基线内的文件缺失（破坏，必须判负）：${JSON.stringify(baselineMissing, null, 2)}`,
    )
  }
  if (classified.baselineLost.length > 0) {
    throw new Error(
      `旧账本基线内的文件被删除（破坏，必须判负）：${JSON.stringify(classified.baselineLost, null, 2)}`,
    )
  }
  if (classified.concurrentGone.length > concurrentGoneLimit) {
    throw new Error(
      `非基线文件并发消失数 ${classified.concurrentGone.length} 超过上限 ${concurrentGoneLimit}，` +
        `快照窗口内环境剧烈变动：${JSON.stringify(classified.concurrentGone.slice(0, 20))}`,
    )
  }
  return {
    rechecked,
    vanishedFiles,
    baselineMissing,
    baselineLost: classified.baselineLost,
    concurrentGone: classified.concurrentGone,
  }
}

/** 固定时间源，保证用例可重复。 */
export const fixedNow = () => '2026-11-23T18:00:00.000Z'

// ---------------------------------------------------------------------------
// 写入守卫（R-5）：登记本套件发生过的每一次写入路径，便于断言「真实工作区零写入」。
// ---------------------------------------------------------------------------

/** 所有已打开但尚未关闭的 SQLite 句柄；cleanup 时统一关闭，避免 Windows 上 EPERM。 */
const openStores = new Set()

/**
 * 【第十二轮返工】写入审计改为**落盘**登记，跨进程可见。
 * 原因见上方「跨进程登记通道」：node:test 按文件隔离进程，
 * 内存数组无法把验收用例的写入带到最后排序的守卫文件里。
 *
 * 这里保留 writeAudit 作为一个**同进程视图**（本进程内已登记的条目），
 * 供同进程内直接读取；跨进程读取请用 readWriteAudit()。
 */
export const writeAudit = []

/**
 * 记录一次写入，并**当场**拒绝任何落在真实工作区内的写入。
 * 真实工作区内的写入会让本套件直接失败，而不是事后被人解释掉。
 * @param {string} abs 写入目标的绝对路径
 * @param {string} what 写入内容摘要
 */
export function auditWrite(abs, what) {
  console.log('[AUDIT] auditWrite called:', what, '->', abs)
  const resolved = resolve(abs)
  // The separator must come from the platform, not be hard-coded as '/'.
  //
  // Measured defect (round 12): on Windows REPO_ROOT is
  //   D:\\...\\agent-team
  // so REPO_ROOT + '/' is  D:\\...\\agent-team/  while a child path is
  //   D:\\...\\agent-team\\projects\\...   -- different separator, so
  // startsWith was FALSE and the guard did not fire for ANY child path.
  //
  // The separator is appended (not dropped) so that a sibling directory
  // sharing the same prefix, e.g. '...\\agent-team-evil', is still
  // correctly treated as OUTSIDE the repository.
  const insideRepo = resolved === REPO_ROOT || resolved.startsWith(REPO_ROOT + sep)
  if (insideRepo) {
    // 【第十二轮返工】被**拒绝**的写入要登记，但必须标明 outcome='refused'。
    //
    // 原因：R-12 回归用例故意拿真实仓库子路径去撞 auditWrite，期望它抛错。
    // 旧实现把「尝试」和「真的落盘」混在一条记录里，守卫于是把
    // **被正确拒绝的探针**当成「套件真的写了仓库」——实测抓到 3 条假违规，
    // 守卫因此恒红。
    //
    // 口径：只有 outcome='accepted'（没抛错）才可能真的落盘；
    //       outcome='refused' 表示这次写入**没有发生**，它证明守卫在工作。
    const refused = { path: resolved, what, insideRepo: true, outcome: 'refused' }
    writeAudit.push(refused)
    appendChannel(WRITE_AUDIT_CHANNEL, refused)
    throw new Error(
      `R-5 守卫：拒绝写入真实工作区 ${resolved}（${what}）。` +
        ' 验收用例的所有写入必须落在 mkdtemp 出来的临时根内。',
    )
  }
  const accepted = { path: resolved, what, insideRepo: false, outcome: 'accepted' }
  writeAudit.push(accepted)
  appendChannel(WRITE_AUDIT_CHANNEL, accepted)
  return resolved
}

/**
 * 本套件是否发生过任何**真的落盘**到真实工作区的写入（应恒为 false）。
 *
 * 只看 outcome === 'accepted' 的条目 —— 被拒绝的尝试（outcome === 'refused'）
 * 没有落盘，不算违规，反而是守卫在正常工作的证据。
 */
export function realWorkspaceWrites() {
  return writeAudit.filter((w) => w.insideRepo && w.outcome === 'accepted')
}

// ---------------------------------------------------------------------------
// D-4：本套件「有可能写入」的仓库路径前缀
//
// 守卫的旧口径只看审计表（auditWrite），对「没进审计表的套件写入」完全宽容。
// 这里从**套件自己的源码**里静态提取它提到过的仓库相对路径前缀
// （形如 'projects/...'、'plugin/...'），用作第二条判负依据：
// 若全树指纹发现某个「不可归因」的改动落在这些前缀之下，
// 就必须判负 —— 因为套件确实「有可能」写到那里。
// ---------------------------------------------------------------------------

/** 套件源码里出现的、形如 'projects/...' 的仓库相对路径字面量。 */
const REPO_PATH_LITERAL = /['"`]((?:projects|plugin|protocols|teams|tools)\/[A-Za-z0-9._\-/]+)['"`]/g

/**
 * 提取本套件（3 个测试文件）源码中提到的仓库相对路径。
 *
 * 【D-4 返工要求：口径必须够窄，否则会把外部并发写入误判成本套件写入】
 * 只收「带文件名」的具体路径（如 'projects/workbench-v10/mappings.json'），
 * 并**排除**仓库顶层目录名本身（'projects' / 'plugin' / …）——
 * 否则任何别的会话在 projects/ 下的写入都会被误判。
 *
 * 另外排除源码注释里用于举例的省略号写法（如 'plugin/...'、'projects/...'）：
 * 那不是真实路径，是文档占位符。
 *
 * @returns {string[]} 归一化后的具体路径集合
 */
export function suiteWritableRepoPrefixes() {
  const testDir = resolve(fileURLToPath(new URL('.', import.meta.url)))
  const files = [
    'acceptance-v2.test.js',
    'acceptance-v2-fixtures.mjs',
    'acceptance-v2-doubles.mjs',
  ]
  const paths = new Set()
  for (const name of files) {
    let text
    try {
      text = readFileSync(join(testDir, name), 'utf8')
    } catch {
      continue
    }
    for (const m of text.matchAll(REPO_PATH_LITERAL)) {
      const literal = m[1].replace(/\\/g, '/')
      const segs = literal.split('/')
      // 只收「至少两段」的具体路径，排除 projects / plugin 这种仓库顶层目录
      if (segs.length < 2) continue
      // 排除省略号占位符（'plugin/...'、'projects/...'）
      if (segs.some((s) => s === '...' || s === '')) continue
      paths.add(literal)
      // 同时登记它所在的目录：套件若写到 'projects/workbench-v10/reports/x.txt'，
      // 目录前缀 'projects/workbench-v10/reports' 必须能命中。
      const dir = segs.slice(0, -1).join('/')
      if (dir) paths.add(dir)
    }
  }
  return [...paths].sort()
}

// ---------------------------------------------------------------------------
// R-5 守卫（状态口径）：全树指纹
//
// `auditWrite()` 只能拦住「走了它」的写入；原始 fs.writeFileSync 绕不过去。
// 因此守卫再补一道**状态口径**：对真实工作区整棵树取指纹（路径 + 大小 + sha256），
// 套件跑前跑后各取一次，任何差异都说明套件动了真实工作区——
// 这与调用点无关，无法被绕过。
// ---------------------------------------------------------------------------

/**
 * 递归采集一棵目录树的指纹（相对路径 -> {size, sha256}）。
 * 跳过 node_modules/.git 与临时目录，避免无意义的开销。
 * @param {string} root 目录绝对路径
 * @param {{skipTop?: string[]}} options 需要跳过的顶层目录名
 * @returns {Map<string, {size: number, sha256: string}>}
 */
export function treeFingerprint(root, { skipTop = ['node_modules', '.git', '.agent-teams'] } = {}) {
  const out = new Map()
  const walk = (dir) => {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      const abs = join(dir, e.name)
      if (e.isDirectory()) {
        if (dir === root && skipTop.includes(e.name)) continue
        walk(abs)
      } else if (e.isFile()) {
        try {
          out.set(abs.slice(root.length + 1), { size: statSync(abs).size, sha256: sha256File(abs) })
        } catch {
          /* 文件在枚举期间消失 —— 跳过 */
        }
      }
    }
  }
  walk(root)
  return out
}

/**
 * 比较两棵树指纹，返回差异明细。
 * @returns {{changed: string[], added: string[], removed: string[]}}
 */
export function diffTreeFingerprints(before, after) {
  const changed = []
  const added = []
  const removed = []
  for (const [p, meta] of after) {
    if (!before.has(p)) { added.push(p); continue }
    if (before.get(p).sha256 !== meta.sha256) changed.push(p)
  }
  for (const p of before.keys()) if (!after.has(p)) removed.push(p)
  return { changed, added, removed }
}

/**
 * 逐文件 sha256。只读打开（O_RDONLY），与 ledger-hash.mjs 的实现相互独立，
 * 用来交叉复核工具输出，避免「同一个程序自证清白」。
 * @param {string} abs
 * @returns {string} hex sha256
 */
export function sha256File(abs) {
  const hash = createHash('sha256')
  const fd = openSync(abs, 'r') // 只读打开
  try {
    const buf = Buffer.allocUnsafe(1 << 20)
    let n
    while ((n = readSync(fd, buf, 0, buf.length, null)) > 0) hash.update(buf.subarray(0, n))
  } finally {
    closeSync(fd)
  }
  return hash.digest('hex')
}

/**
 * 采集所有 projects/<slug>/<ledger> 的 sha256 清单。
 *
 * R-4 返工要求：纳入比对的文件数必须由程序枚举得出，且**不得存在**任何
 * 「排除某些项目」的开关——排除开关会让文件数被悄悄缩小。本函数因此
 * **不接受** excludeProjects 参数，一律全量采集。
 *
 * @param {{root?: string}} options
 * @returns {{files: Record<string, {sha256: string, bytes: number, mtimeMs: number}>, projectDirs: string[]}}
 */
export function snapshotLedgers({ root = REPO_ROOT } = {}) {
  const projectsDir = join(root, 'projects')
  const files = {}
  const projectDirs = []
  let entries = []
  try {
    entries = readdirSync(projectsDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, 'en'))
  } catch {
    // projects/ 目录不存在 —— 视为空快照
    return { files, projectDirs }
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue
    projectDirs.push(entry.name)
    const dir = join(projectsDir, entry.name)
    for (const name of LEDGER_FILES) {
      const abs = join(dir, name)
      let st
      try {
        st = statSync(abs)
      } catch {
        continue
      }
      if (!st.isFile()) continue
      const rel = `projects/${entry.name}/${name}`
      // 【D-1】并发删除竞态：statSync 成功之后、sha256File 之前，别的会话可能
      // 恰好把这个文件删了。此时跳过该文件（它已经不在快照里了），
      // 而不是让整个快照抛 ENOENT。
      let sha
      try {
        sha = sha256File(abs)
      } catch (err) {
        if (err?.code === 'ENOENT') continue
        throw err
      }
      files[rel] = { sha256: sha, bytes: st.size, mtimeMs: st.mtimeMs }
    }
  }
  return { files, projectDirs }
}

/**
 * 比较两份清单。
 * @returns {{diffCount: number, diffs: Array<{file: string, kind: string, before?: object, after?: object}>}}
 */
export function diffSnapshots(before, after) {
  const diffs = []
  const names = new Set([...Object.keys(before.files), ...Object.keys(after.files)])
  for (const name of [...names].sort()) {
    const a = before.files[name]
    const b = after.files[name]
    if (!a) { diffs.push({ file: name, kind: 'added', after: b }); continue }
    if (!b) { diffs.push({ file: name, kind: 'removed', before: a }); continue }
    if (a.sha256 !== b.sha256) { diffs.push({ file: name, kind: 'content-changed', before: a, after: b }); continue }
    if (a.bytes !== b.bytes) { diffs.push({ file: name, kind: 'size-changed', before: a, after: b }); continue }
    if (a.mtimeMs !== b.mtimeMs) { diffs.push({ file: name, kind: 'mtime-changed', before: a, after: b }); continue }
  }
  return { diffCount: diffs.length, diffs }
}

// ---------------------------------------------------------------------------
// D-1：快照一致性守卫
//
// 复审 t8 的并发实验发现：真实 projects/ 下有后台 create-project 时，
// T2-01 会在「目录已建、四个账本尚未写完」的瞬间读到
//   目录数 = N，但已存在账本文件数 < N × 4
// 于是「文件数 == 目录数 × 4」这条**等式**断言必然失败。
//
// 根因是**断言口径**问题，不是被测实现缺陷：一个项目目录在四个账本文件
// 全部落盘之前，本来就只可能有 1~3 个文件。等式假设了一个真实系统并不保证的
// 不变量。
//
// 本守卫提供「环境是否稳定」的判据：连续两次 snapshotLedgers() 的
// （目录集合、文件集合、各文件 sha256）完全相同，才认为这个窗口是稳定的。
// ---------------------------------------------------------------------------

/**
 * 比较两份 snapshotLedgers() 结果是否「完全一致」。
 * 目录集合、文件集合、每个文件的 sha256 三者都必须相同。
 * @param {{files: object, projectDirs: string[]}} a
 * @param {{files: object, projectDirs: string[]}} b
 * @returns {{stable: boolean, reason?: string, dirDiff?: string[], fileDiff?: string[], hashDiff?: string[]}}
 */
export function snapshotsIdentical(a, b) {
  const dirA = [...a.projectDirs].sort()
  const dirB = [...b.projectDirs].sort()
  const dirDiff = [
    ...dirA.filter((d) => !dirB.includes(d)).map((d) => `-${d}`),
    ...dirB.filter((d) => !dirA.includes(d)).map((d) => `+${d}`),
  ]
  if (dirDiff.length) return { stable: false, reason: 'project-dirs-changed', dirDiff }

  const nameA = Object.keys(a.files).sort()
  const nameB = Object.keys(b.files).sort()
  const fileDiff = [
    ...nameA.filter((n) => !nameB.includes(n)).map((n) => `-${n}`),
    ...nameB.filter((n) => !nameA.includes(n)).map((n) => `+${n}`),
  ]
  if (fileDiff.length) return { stable: false, reason: 'ledger-files-changed', fileDiff }

  const hashDiff = nameA.filter((n) => a.files[n].sha256 !== b.files[n].sha256)
  if (hashDiff.length) return { stable: false, reason: 'ledger-content-changed', hashDiff }

  return { stable: true }
}

/**
 * 在环境稳定时才返回快照；若连续 `maxAttempts` 次都读不到稳定快照，
 * 则抛出 ENVIRONMENT_UNSTABLE，让用例**显式失败**而不是给出一个
 * 半真半假的结论。
 *
 * @param {{root?: string, maxAttempts?: number, onAttempt?: Function}} options
 * @returns {{snapshot: object, attempts: number, stable: boolean, history: Array<object>}}
 */
export function stableSnapshotLedgers({ root = REPO_ROOT, maxAttempts = 3, onAttempt } = {}) {
  const history = []
  let last = null
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const snap = snapshotLedgers({ root })
    last = snap
    if (attempt > 1) {
      const cmp = snapshotsIdentical(history[history.length - 1].snapshot, snap)
      history[history.length - 1].next = { attempt, ...cmp }
      if (!cmp.stable) {
        history.push({ attempt, snapshot: snap })
        if (typeof onAttempt === 'function') onAttempt({ attempt, ...cmp, snapshot: snap })
        continue
      }
    }
    history.push({ attempt, snapshot: snap })
    if (typeof onAttempt === 'function') onAttempt({ attempt, stable: true, snapshot: snap })
    return { snapshot: snap, attempts: attempt, stable: true, history }
  }
  const err = new Error(
    `ENVIRONMENT_UNSTABLE：连续 ${maxAttempts} 次读取真实工作区快照都未得到稳定结果，` +
    `最后一次原因=${history[history.length - 1]?.next?.reason ?? 'unknown'}。` +
    `这是环境并发写入所致，不是被测实现的缺陷。`,
  )
  err.code = 'ENVIRONMENT_UNSTABLE'
  err.history = history
  throw err
}

/**
 * 生成一份 P2-002 形状的映射文档（projectId / missionId 全部由 uuidv5 派生，不手写 UUID）。
 * @param {{missions?: Array<{legacySlug: string}>, projectName?: string}} options
 */
export function makeMapping({ missions = [{ legacySlug: 'workbench-v09' }, { legacySlug: 'workbench-v10' }], projectName = 'p2-005-fixture' } = {}) {
  const projectId = uuidv5(ID_NAMESPACE, `project:p2-005-fixture/${projectName}`)
  return {
    mappingId: uuidv5(ID_NAMESPACE, `mapping:${projectName}`),
    schemaVersion: 1,
    createdAt: fixedNow(),
    updatedAt: fixedNow(),
    workspaceEnvironment: { workspaceId: null, workspaceIdUnknownReason: 'WORKSPACE_ID_NOT_HOST_PROVIDED' },
    derivation: { namespace: ID_NAMESPACE },
    projects: [{ projectId, name: projectName, status: 'active' }],
    missions: missions.map((m) => ({
      missionId: uuidv5(ID_NAMESPACE, `mission-unregistered:${projectId}/${m.legacySlug}`),
      projectId,
      legacySlug: m.legacySlug,
      status: 'active',
    })),
  }
}

/**
 * 在临时根里造一个 **p0 身份库**（SQLite），让 `readP0MissionIdentities()` 判定
 * `p0.available === true`。
 *
 * 为什么需要它（复审 P2-006 R-1/R-2 返工）：
 *   `analyseProjects()` 在 `!p0.available` 时一律把目录判为 STOP
 *   （"无法确认身份是否已登记，拒绝生成"）。因此要在临时根里跑完整迁移路径，
 *   必须提供一个可用的 p0 库。本夹具只建**临时根内**的库，不碰真实 p0.sqlite3。
 *
 * @param {string} root 临时根
 * @param {{workspaceKey?: string, projectId?: string, registryId?: string, canonicalPath?: string}} opts
 * @returns {{abs: string, readSql: (sql: string) => Promise<any[]>, close: () => Promise<void>}}
 */
export function makeTempP0Store(root, opts = {}) {
  const workspaceKey = opts.workspaceKey ?? uuidv5(ID_NAMESPACE, 'p0-workspace-key:fixture')
  const projectId = opts.projectId ?? uuidv5(ID_NAMESPACE, 'p0-project-id:fixture')
  const registryId = opts.registryId ?? uuidv5(ID_NAMESPACE, 'p0-registry-id:fixture')
  const canonicalPath = opts.canonicalPath ?? root
  const dir = join(root, '.agent-team-workbench-p0')
  mkdirSync(dir, { recursive: true })
  const abs = join(dir, 'p0.sqlite3')

  const db = new DatabaseSync(abs)
  db.exec(`
    CREATE TABLE bindings(
      workspace_key TEXT PRIMARY KEY,
      project_id TEXT UNIQUE NOT NULL,
      registry_id TEXT NOT NULL,
      canonical_path TEXT NOT NULL,
      aliases_json TEXT NOT NULL,
      revision INTEGER NOT NULL,
      record_json TEXT NOT NULL
    );
    CREATE TABLE identities(
      workspace_key TEXT NOT NULL REFERENCES bindings(workspace_key),
      kind TEXT NOT NULL,
      locator TEXT NOT NULL,
      generation TEXT NOT NULL,
      entity_id TEXT UNIQUE NOT NULL,
      parent_mission_id TEXT,
      active INTEGER NOT NULL,
      source_origin_json TEXT
    );
  `)
  db.prepare(
    'INSERT INTO bindings(workspace_key,project_id,registry_id,canonical_path,aliases_json,revision,record_json) VALUES(?,?,?,?,?,?,?)',
  ).run(workspaceKey, projectId, registryId, canonicalPath, '[]', 1, '{}')
  db.close()

  // 只读打开供 buildImportPlan 的 readSql 使用（与 migrate 工具同口径）。
  const readDb = new DatabaseSync(abs, { readOnly: true })
  const readSql = async (sql) => readDb.prepare(sql).all()
  let closed = false
  const close = async () => {
    if (closed) return
    closed = true
    try { readDb.close() } catch { /* ignore */ }
    // Windows 上未关闭的 SQLite 句柄会让临时根目录删不掉 —— 必须登记到
    // openStores，cleanup() 才会先关它再 rmSync。
    openStores.delete(handle)
  }
  // 用一个「可 close 的壳」登记，使 cleanup() 能统一关掉 p0 句柄。
  const handle = { close: () => { closed = true; try { readDb.close() } catch { /* ignore */ } } }
  openStores.add(handle)
  return { abs, readSql, close, workspaceKey, projectId }
}

/**
 * 建一个临时「工作区」。
 *
 * 目录形状与真实工作区一致：
 *   projects/workbench-v10/{project.json,tasks.json,goal.md,events.jsonl,data/}
 *   projects/workbench-v10/data/  ← relation-store 默认路径的守卫要求它存在
 *
 * `workbench-v10` 是实现里写死的 storage slug（`STORAGE_PROJECT_SLUG`），
 * 预览会为 `projects/` 下**每个**目录生成一行，所以它也必须有完整账本骨架，
 * 否则迁移会以「workbench-v10 无来源物」判 STOP。
 *
 * @param {string} prefix
 * @returns {string} 临时根绝对路径
 */
export function makeTempRoot(prefix = 'p2005-acceptance-') {
  const root = mkdtempSync(join(tmpdir(), prefix))
  const storageDir = join(root, 'projects', 'workbench-v10')
  mkdirSync(join(storageDir, 'data'), { recursive: true })
  auditWrite(join(storageDir, 'project.json'), '临时根 storage project.json')
  writeFileSync(
    join(storageDir, 'project.json'),
    `${JSON.stringify({
      slug: 'workbench-v10',
      goal: '临时根夹具：阶段二验收',
      status: 'active',
      created_at: '2026-01-01T00:00:00.000Z',
    }, null, 2)}\n`,
    'utf8',
  )
  auditWrite(join(storageDir, 'tasks.json'), '临时根 storage tasks.json')
  writeFileSync(join(storageDir, 'tasks.json'), `${JSON.stringify({ tasks: [] }, null, 2)}\n`, 'utf8')
  auditWrite(join(storageDir, 'goal.md'), '临时根 storage goal.md')
  writeFileSync(join(storageDir, 'goal.md'), '# workbench-v10\n\n临时根夹具生成的 goal。\n', 'utf8')
  auditWrite(join(storageDir, 'events.jsonl'), '临时根 storage events.jsonl')
  writeFileSync(join(storageDir, 'events.jsonl'), '', 'utf8')
  return root
}

/**
 * 在临时根目录里造 N 个「真实形状」的旧账本项目骨架。
 *
 * 用途（R-1 / R-2 返工要求）：迁移逻辑必须在**临时根**里跑完整路径，
 * 真实工作区只做只读 snapshot。因此这里复刻 `observeProjectDir()` 认识的
 * 账本形状：project.json（含 slug/status/created_at）+ tasks.json + goal.md + events.jsonl。
 *
 * 造出来的内容完全在临时根内，不碰真实工作区。
 *
 * @param {string} root 临时根
 * @param {Array<{slug: string, status?: string, createdAt?: string, tasks?: any[]}>} projects
 * @returns {Array<string>} 造出的 legacySlug 列表
 */
export function seedLedgerProjects(root, projects) {
  for (const p of projects) {
    const dir = join(root, 'projects', p.slug)
    mkdirSync(dir, { recursive: true })
    const createdAt = p.createdAt ?? '2026-01-01T00:00:00.000Z'
    const projectJson = {
      slug: p.slug,
      name: p.slug,
      status: p.status ?? 'active',
      created_at: createdAt,
    }
    auditWrite(join(dir, 'project.json'), `seed ${p.slug} project.json`)
    writeFileSync(join(dir, 'project.json'), `${JSON.stringify(projectJson, null, 2)}\n`, 'utf8')
    const tasks = p.tasks ?? []
    auditWrite(join(dir, 'tasks.json'), `seed ${p.slug} tasks.json`)
    writeFileSync(join(dir, 'tasks.json'), `${JSON.stringify({ tasks }, null, 2)}\n`, 'utf8')
    auditWrite(join(dir, 'goal.md'), `seed ${p.slug} goal.md`)
    writeFileSync(join(dir, 'goal.md'), `# ${p.slug}\n\n临时根夹具生成的 goal。\n`, 'utf8')
    auditWrite(join(dir, 'events.jsonl'), `seed ${p.slug} events.jsonl`)
    writeFileSync(join(dir, 'events.jsonl'), '', 'utf8')
  }
  return projects.map((p) => p.slug)
}

/**
 * 把某个账本文件的**最后一个字节**翻转（1 字节篡改）。
 *
 * 用途（R-1 变异体）：证明 T2-01 的逐文件 sha256 比对**有判别力**——
 * 如果把 1 个字节改了比对照样报出 diffCount=0，那这条校验就是恒真的。
 *
 * @param {string} abs 目标文件绝对路径
 * @returns {{before: string, after: string, bytes: number}} 篡改前后的 sha256 与字节数
 */
export function flipLastByte(abs) {
  const before = sha256File(abs)
  const buf = readFileSync(abs)
  if (buf.length === 0) throw new Error(`不能对空文件做 1 字节篡改: ${abs}`)
  buf[buf.length - 1] = buf[buf.length - 1] ^ 0xff
  auditWrite(abs, '1 字节变异体篡改')
  writeFileSync(abs, buf)
  const after = sha256File(abs)
  return { before, after, bytes: buf.length }
}

/** 打开一个关系库（临时根目录内）。 */
export function openStore(root, mapping, overrides = {}) {
  const store = createRelationStore({ root, resolver: createMappingResolver(mapping), now: fixedNow, ...overrides })
  // 关系库文件写在 root 下（临时根）；登记一次，防止将来误把 root 指向真实工作区。
  if (store.dbPath) auditWrite(store.dbPath, 'relation-store 库文件')
  openStores.add(store)
  return store
}

/** 关闭并注销一个关系库（幂等）。 */
export function closeStore(store) {
  if (!store) return
  try {
    store.close()
  } catch {
    /* ignore */
  }
  openStores.delete(store)
}

/**
 * P3-002 / D-1: register a plan version so an attempt may reference it.
 *
 * This is TEST DATA ONLY. The gate under test lives in `relation-store.js`
 * `validateParents` (the real write path); registering a plan does not relax it — an
 * unregistered planVersionId is still refused with 409 PLAN_REFERENCE_NOT_FOUND, and
 * that refusal is asserted directly in `acceptance-v2.test.js`.
 */
export function registerPlan(store, { planVersionId, missionId, revision = 1, contentHash }) {
  store.registerPlanReference({
    planVersionId,
    missionId,
    revision,
    contentHash: contentHash ?? `sha256:${planVersionId}-fixture`,
    confirmationStatus: 'confirmed',
    confirmationEvidenceRef: 'test/acceptance-v2-fixtures.mjs#fixture-plan',
    confirmationUnknownReason: 'PLAN_CONFIRMATION_NOT_HOST_VERIFIED',
    source: 'manual',
  })
}

/**
 * 造一条完整的 Assignment -> Attempt -> Submission -> Review 链路。
 * @returns {{assignment: object, attempt: object, submission: object, review: object}}
 */
export function chain(store, { missionId, taskId = 'T-001', planVersionId = 'plan-v1', sessionId = 'session-A', prefix = 'r' }) {
  // P3-002 / D-1: an attempt may only reference a REGISTERED plan version. The
  // registration is test data; the gate itself lives in the relation store's write path.
  registerPlan(store, { planVersionId, missionId })
  const assignment = store.create('assignment', {
    missionId,
    taskId,
    roleId: 'developer',
    executorRef: { kind: 'session', sessionId },
    requestId: `${prefix}-a-${missionId}-${taskId}`,
  }).record
  const attempt = store.create('attempt', {
    missionId,
    taskId,
    assignmentId: assignment.id,
    planVersionId,
    sessionRef: { kind: 'session', sessionId },
    requestId: `${prefix}-at-${missionId}-${taskId}`,
  }).record
  const submission = store.create('submission', {
    missionId,
    attemptId: attempt.id,
    artifactRefs: [`artifacts/${taskId}.md`],
    verificationEvidence: [`evidence/${taskId}.txt`],
    summary: `${taskId} 交付`,
    submittedBy: { kind: 'session', sessionId },
    requestId: `${prefix}-s-${missionId}-${taskId}`,
  }).record
  const review = store.create('review', {
    missionId,
    submissionId: submission.id,
    reviewerRef: { kind: 'session', sessionId: 'session-reviewer' },
    verdict: 'approved',
    findings: [],
    requestId: `${prefix}-r-${missionId}-${taskId}`,
  }).record
  return { assignment, attempt, submission, review }
}

/**
 * 清理临时根目录（测试结束用）。
 *
 * Windows 上 SQLite 的 WAL/-shm 影子文件可能仍被句柄占用，直接 rmSync 会 EPERM。
 * 这里做有限次重试；重试仍失败时不抛错（残留临时目录不应让用例判失败），
 * 但把残留路径返回出来，便于报告里如实登记。
 */
export function cleanup(root) {
  if (!root || !root.startsWith(tmpdir())) return { removed: false, reason: 'not-a-temp-root' }
  // 先关掉仍打开的库：Windows 上未关闭的 SQLite 句柄会让 rmSync 报 EPERM。
  for (const store of [...openStores]) {
    try {
      store.close()
    } catch {
      /* ignore */
    }
    openStores.delete(store)
  }
  let lastErr = null
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 60 })
      return { removed: true, attempts: attempt + 1 }
    } catch (err) {
      lastErr = err
      // 同步退避：让 SQLite 释放句柄
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 120)
    }
  }
  return { removed: false, reason: lastErr?.code ?? 'unknown', path: root }
}

/** 把任意值序列化为可比较的规范 JSON（用于「两次响应体深度相等」）。 */
export function stableJson(value) {
  return JSON.stringify(value, (key, val) => {
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      return Object.keys(val).sort().reduce((acc, k) => { acc[k] = val[k]; return acc }, {})
    }
    return val
  })
}

/** 断言辅助：抛出的错误必须带 code/status。 */
export function catchError(fn) {
  try {
    fn()
    return null
  } catch (err) {
    return err
  }
}
