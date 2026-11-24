// Second-round corrections, part 3: V09-05 §D-5 item 3 must be marked as
// superseded by V09-03 §7.
//
// VERIFIED PROBLEM: V09-05:184 still says
//   "management.json / attention.json / outcomes.json / org.json 降级为适配器只读源；
//    新增写入一律走新库"
// while V09-03 §7.1 gives those same stores their own authority writers.
// The two documents state different implementation routes for the same
// stores, and the audit's first-round finding (the storage-write-rule
// ambiguity) was never closed.
//
// The fix is NOT to silently rewrite V09-05 — it is a historical divergence
// record, and its §D-5 recommendation is what stage two was actually built
// against. The fix is to mark the item explicitly as SUPERSEDED, with a
// pointer to the governing text and an explicit statement of which part of
// it survives and which part does not.
//
// What survives / what does not:
//   SURVIVES  - "新增一个 SQLite 扩展库承载 Assignment/Attempt/Submission/Review"
//   SURVIVES  - "不动 tasks.json / project.json / goal.md / events.jsonl（继续权威）"
//   SURVIVES  - "decisions.json 为孤儿存储，建议废弃或降级为只读历史"
//   SURVIVES  - "保留 p0.sqlite3 作为稳定身份库，不合并"
//   SUPERSEDED- "management.json / attention.json / outcomes.json / org.json
//                降级为适配器只读源；新增写入一律走新库"
//                -> replaced by V09-03 §7.1: each of these keeps its own
//                   single authority writer; only the STAGE-2 FOUR NEW
//                   OBJECTS go to the new library.
//                Reason: "新增写入一律走新库" would have migrated the
//                management/attention/outcomes writes into SQLite, i.e. a
//                far larger change than stage two actually made, and it
//                would have created a second copy of "current state" for
//                management receipts — exactly what the plan §5.3 forbids.

import { readFileSync, writeFileSync } from 'node:fs'

const FILE = 'projects/workbench-v09/artifacts/V09-05-分歧清单.md'
let s = readFileSync(FILE, 'utf8')

const OLD = `3. \`management.json\` / \`attention.json\` / \`outcomes.json\` / \`org.json\` **降级为适配器只读源**（它们目前几乎无数据，切换代价最低）；**新增写入一律走新库**。`

const NEW = `3. ~~\`management.json\` / \`attention.json\` / \`outcomes.json\` / \`org.json\` **降级为适配器只读源**（它们目前几乎无数据，切换代价最低）；**新增写入一律走新库**。~~
   > **【已被取代 · 2026-11-24 返修】** 本条**不生效**。**取代文本 = \`V09-03-数据权威表.md\` §7.1／§7.2**。
   >
   > **生效的规则**：只有**阶段二新增的四类关联对象**（Assignment / Attempt / Submission / Review）写入新 SQLite 库；\`management.json\` / \`attention.json\` / \`outcomes.json\` 各自**保留自己的唯一权威写入方**（插件 \`managerStore\` / \`attentionStore\` / \`commandOutcomes\`），**不降级为只读源**，也**不把它们的写入迁进新库**。
   >
   > **为什么取代**：原文「新增写入一律走新库」实际蕴含的迁移范围远大于阶段二所做的——它要求把管理回执、人工事项、运行时结局的写入也搬进 SQLite。那会同时制造出「同一份当前状态在 JSON 与 SQLite 各存一份」的双写，正是方案 §五.3 明令禁止的；而这些旧存储当时几乎无数据，迁移收益也最低。
   >
   > **本条其余部分（第 1、2、4、5 项）仍然有效**，见下方。`

if (!s.includes(OLD)) {
  console.error('FAIL: V09-05 D-5 item 3 not found')
  process.exit(1)
}
s = s.replace(OLD, NEW)

// Also mark the D-5 heading so a reader sees the item's status at a glance.
const OLD_HEAD = `**建议处置**：**改造 + 新增（不做全量迁移）**`
const NEW_HEAD = `**建议处置**：**改造 + 新增（不做全量迁移）**

> **【返修标注 · 2026-11-24】** 本条的**第 3 项已被 \`V09-03\` §7 取代**（见下方第 3 项内的取代说明）；第 1、2、4、5 项仍然有效，且第 1、2 项已由阶段二实际落地。**当前有效的存储写入路线以 \`V09-03-数据权威表.md\` §7 为准。**`

if (!s.includes(OLD_HEAD)) {
  console.error('FAIL: V09-05 D-5 建议处置 anchor not found')
  process.exit(1)
}
s = s.replace(OLD_HEAD, NEW_HEAD)

writeFileSync(FILE, s, 'utf8')
console.log('OK', FILE)
console.log('bytes:', Buffer.byteLength(s, 'utf8'))
