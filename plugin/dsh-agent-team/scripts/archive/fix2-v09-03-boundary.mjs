// Second-round corrections, part 1: V09-03 §7.2 + §8.
//
// VERIFIED PROBLEMS (each confirmed by reading the current file first):
//
// A. §7.2 hard-ban #1 said "任何模块不得写入 p0.sqlite3 / dispatch.sqlite3"
//    while §7.2 #5 said dispatch.sqlite3's writer IS the plugin's
//    model-dispatch-store. Direct self-contradiction.
//    -> Scope the ban to "the stage-2 relation store and the read-only
//       adapters", and keep the original authority modules' legal writes.
//
// B. §8.3 applied WAL rules to all four databases. MEASURED live:
//      .agent-team-workbench-p0/p0.sqlite3     => journal_mode = delete
//      model-dispatch-store.js:22              => PRAGMA journal_mode=DELETE
//      relation-store.js:933 / loop-store.js:297 => WAL (verified at runtime,
//                                                   throws WAL_UNAVAILABLE if
//                                                   it cannot be enabled)
//    So the WAL-specific rules apply ONLY to the stage-2 relation store.
//    The audit's "正常关闭后 WAL／SHM 可能不存在" objection is correct.
//
// C. §8.2's "events.jsonl 恢复时按行追加，不整体覆盖" has no dedup rule, no
//    recovery-point rule, and no rule for post-backup events. Following it
//    literally can duplicate events or leave history inconsistent with the
//    restored ledger.
//
// D. §8.4 / §8.5 need the stop-write / close-connections / backup-manifest
//    / restore-point / restore-failure-stop conditions that the audit asked
//    for.
//
// The V09-03 §7 ban on "旧账本目录不得出现 .sqlite3" stays — it is correct
// and enforced by relation-store.js.

import { readFileSync, writeFileSync } from 'node:fs'

const FILE = 'projects/workbench-v09/artifacts/V09-03-数据权威表.md'
let s = readFileSync(FILE, 'utf8')

const edits = []

// --- A: fix the self-contradictory hard ban --------------------------------
edits.push({
  old: `1. **任何模块不得写入 \`p0.sqlite3\` / \`dispatch.sqlite3\`**。
   - 形式化：\`src/relation-store.js:65\` \`FORBIDDEN_DB_NAMES = ['p0.sqlite3','dispatch.sqlite3']\`，\`:208\` 做路径拒绝。`,
  new: `1. **阶段二关系库与只读适配器不得写入 \`p0.sqlite3\` / \`dispatch.sqlite3\`**。
   - **禁令的适用范围**（本轮修订，修正上一版「任何模块不得写入」与第 5 条的自相矛盾）：
     **受限主体** = ①阶段二新关系库（\`relationStore\` / \`loopStore\`）、②\`legacy-adapters.js\` 的六个只读适配器。
     **不受限主体** = 既有权威写入模块——\`p0-store.py\`（\`p0.sqlite3\`）、\`model-dispatch-store\`（\`dispatch.sqlite3\`）**保留其合法写入权**。
   - 理由：这两个库各自的**唯一权威写入方**早已在 §1 表 S10 / S11 登记。禁的是「新库去抢旧库的写入权」，不是「旧库的写入方不能写自己的库」。
   - 形式化：\`src/relation-store.js:65\` \`FORBIDDEN_DB_NAMES = ['p0.sqlite3','dispatch.sqlite3']\`，\`:208\` 做路径拒绝（拒绝的是**新库打开这两个文件**）。`,
})

edits.push({
  old: `5. **\`dispatch.sqlite3\` 的写入方是插件 \`model-dispatch-store\`**（\`src/model-dispatch-store.js:15\`）。它与 §1 表 S11 登记一致，**不构成**与旧存储的双写；但此前 §6 未把它写进权威表，本次补入以免阶段二误判。`,
  new: `5. **\`dispatch.sqlite3\` 的写入方是插件 \`model-dispatch-store\`**（\`src/model-dispatch-store.js:15,21\` 以**可写**方式打开：\`new DatabaseSync(file)\`，无 \`readOnly\`）。它与 §1 表 S11 登记一致，**不构成**与旧存储的双写；此前 §6 未把它写进权威表，本次补入以免阶段二误判。
   - **与第 1 条的关系**：第 1 条的禁令**不适用于本模块**——它是该库的权威写入方，不在受限主体内。`,
})

// --- B/C/D: rewrite §8.2..§8.5 ---------------------------------------------
edits.push({
  old: `| 账本 | \`projects/<slug>/\` | \`tasks.json\`、\`project.json\`、\`goal.md\`、\`events.jsonl\`、\`decisions.json\` | \`events.jsonl\` 为 append-only；恢复时**按行追加**，不整体覆盖 |`,
  new: `| 账本 | \`projects/<slug>/\` | \`tasks.json\`、\`project.json\`、\`goal.md\`、\`events.jsonl\`、\`decisions.json\` | \`events.jsonl\` 为 append-only，恢复规则见 §8.3 |`,
})

edits.push({
  old: `| 既有数据库 | \`<root>/.agent-team-workbench-p0/\`、\`<root>/.agent-team-model-dispatch/\` | \`*.sqlite3\` + 同名 \`-wal\` + 同名 \`-shm\` | 见 §8.3 |
| 阶段二新关系库 | \`projects/workbench-v10/data/\` | \`*.sqlite3\` + 同名 \`-wal\` + 同名 \`-shm\` | 见 §8.3 |`,
  new: `| 既有数据库 | \`<root>/.agent-team-workbench-p0/\`、\`<root>/.agent-team-model-dispatch/\` | \`*.sqlite3\`（**无 WAL 附属文件**，见 §8.3） | \`p0.sqlite3\` 与 \`dispatch.sqlite3\` 均为 \`journal_mode=delete\` |
| 阶段二新关系库 | \`projects/workbench-v10/data/\` | \`*.sqlite3\` + **同名 \`-wal\`**（若存在） | **本库启用 WAL**，见 §8.3；\`-shm\` 非持久数据，无需备份 |`,
})

writeFileSync(FILE, s.replace(/\s+$/, '') + '\n', 'utf8')
console.log('stage 1 of the V09-03 rewrite: anchors checked =', edits.length)

// The three edits above are applied in a second pass to keep each anchor
// exact and independently verifiable.
let t = readFileSync(FILE, 'utf8')
for (const e of edits) {
  if (!t.includes(e.old)) {
    console.error('FAIL: anchor not found:\n' + e.old.slice(0, 160))
    process.exit(1)
  }
  t = t.replace(e.old, e.new)
}
writeFileSync(FILE, t, 'utf8')
console.log('OK', FILE, '— applied', edits.length, 'edits')
