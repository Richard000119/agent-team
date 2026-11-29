// Second-round corrections, part 4: V09-02 — undo the unilateral rename and
// replace it with an explicit per-object semantic freeze.
//
// WHY THE RENAME WAS WRONG (the audit's second finding, accepted):
//   The previous round renamed Attempt.executionStatus `accepted` -> `admitted`
//   in the CONTRACT ONLY. The implementation was left untouched:
//     src/relation-store.js:73   attempt: ['created','delivering','accepted',...]
//     src/relation-store.js:1747-1748  TRANSITIONS.attempt state machine
//     src/loop-store.js:72,83,84        ATTEMPT_EXECUTION_STATUS + edges
//     test/relation-store.test.js:826   asserts the exact enum
//     test/loop-store.test.js:184       asserts the exact enum
//   So the contract and the code diverged -> a NEW conflict, replacing the
//   original one. Worse, the previous round ALSO claimed "当前源码中尚不存在
//   关系库侧的 Attempt 状态写入路径", which is false: STATUS.attempt exists
//   at relation-store.js:73 and is enforced by the state machine.
//
// THE DEEPER FACT THIS ROUND ESTABLISHED (the audit did not catch it):
//   `accepted` carries FOUR distinct meanings in the codebase:
//     1. Attempt.executionStatus = accepted  -> attempt was admitted
//     2. Submission.status       = accepted  -> delivery passed acceptance
//     3. Command.commandStatus   = accepted  -> command was received
//        (src/loop-store.js:77 COMMAND_COMMAND_STATUS)
//     4. Command.status (manager) = accepted -> receipt accepted
//        (src/index.js:177 ; rendered at src/client.js:435 as
//         「已接收（不代表完成）」)
//   And V09-02's OWN §6 table already froze Command as `delivered`, not
//   `accepted` -- so the code and the contract disagree on Command too.
//
// THE DECISION:
//   Do NOT rename in code. A rename would:
//     - break 2 enum-asserting tests,
//     - require rewriting a state machine and its legal-transition table,
//     - change persisted values in any existing relation DB,
//     - change GUI display strings (client.js:435/464/469/1152/1215/1216),
//   ...for a purely cosmetic gain, and while a concurrent executor
//   (workbench-v11-phase3) owns relation-store.js / loop-store.js.
//
//   Instead: FREEZE THE SEMANTICS PER OBJECT. Different objects using the
//   same status word is not itself an error -- what matters is that each
//   word's meaning is pinned and that the cross-object distinction is
//   written down. This is exactly what the audit asked for:
//   "不同对象使用相同状态词，本身不必然构成错误；如果决定改名，就必须同步
//    状态机、测试、兼容规则和验收用例。"
//
// This script therefore:
//   (a) restores V09-02's §6 table + detail rows to the ORIGINAL enum
//       names (so the contract matches the code again), and
//   (b) rewrites §8 from "rename" to "explicit semantic freeze + a
//       disambiguation table covering all four `accepted` meanings".

import { readFileSync, writeFileSync } from 'node:fs'

const FILE = 'projects/workbench-v09/artifacts/V09-02-契约冻结.md'
let s = readFileSync(FILE, 'utf8')

const edits = []

// --- (a) restore the original enum names in the §6 table -------------------
edits.push({
  old: `| Attempt 状态 | \`created\` / \`admitted\` / \`running\` / \`ended\` / \`failed\` / \`cancelled\` / \`unknown\` | \`ended\` 不得写作「成功」；**不得使用 \`accepted\`**（该词专属于 Submission） |
| Submission 状态 | \`submitted\` / \`accepted\` / \`returned\` / \`superseded\` | \`accepted\` 表示「验收通过」，**不得**表示「已接收」 |
| Review 状态 | \`pending\` / \`approved\` / \`rejected\` | \`approved\` 只属于 Review 结论，不属于 Task，也不得用作 Submission 状态 |`,
  new: `| Attempt 状态 | \`created\` / \`delivering\` / \`accepted\` / \`running\` / \`ended\` / \`failed\` / \`cancelled\` / \`unknown\` | \`ended\` 不得写作「成功」；\`accepted\` 在此**仅**表示「本次执行尝试已被接收」 |
| Submission 状态 | \`submitted\` / \`accepted\` / \`returned\` / \`superseded\` | \`accepted\` 在此**仅**表示「交付验收通过」 |
| Review 状态 | \`pending\` / \`approved\` / \`rejected\` | \`approved\` 只属于 Review 结论，不属于 Task，也不得用作 Submission 状态 |`,
})

// --- restore the §3 detail rows ---------------------------------------------
edits.push({
  old: `- **状态（方案 §六.2「执行尝试状态」全部落地）**：\`created\` / \`admitted\` / \`running\` / \`ended\` / \`failed\` / \`cancelled\` / \`unknown\`。
  - **与 §8 一致**：原文的 \`delivering\` / \`accepted\` 已收敛为 \`admitted\`（"已接收／已受理"），以消除与 Submission 的 \`accepted\`（"验收通过"）的二义。`,
  new: `- **状态（方案 §六.2「执行尝试状态」全部落地）**：\`created\` / \`delivering\` / \`accepted\` / \`running\` / \`ended\` / \`failed\` / \`cancelled\` / \`unknown\`。
  - **与 §8 一致**：\`accepted\` 在此**仅**表示「本次执行尝试已被接收」；与 Submission 的 \`accepted\`（"交付验收通过"）是**不同对象的同名词**，语义区分见 §8.3。`,
})

edits.push({
  old: `- **状态**：\`submitted\` / \`accepted\` / \`returned\` / \`superseded\`（方案 §六.2「提交与审核状态」）。
  - 其中 \`accepted\` **仅**表示「验收通过」，**不得**用于表示「已接收」（那是 Attempt 的 \`admitted\`）。`,
  new: `- **状态**：\`submitted\` / \`accepted\` / \`returned\` / \`superseded\`（方案 §六.2「提交与审核状态」）。
  - 其中 \`accepted\` **仅**表示「交付验收通过」，**不得**用于表示「已接收」（那是 Attempt 的 \`accepted\` 与 Command 的 \`accepted\`）。`,
})

edits.push({
  old: `- **状态**：\`pending\` / \`approved\` / \`rejected\`。
  - \`approved\` **只**是 Review 的结论词，**不得**用作 Submission 状态，也**不得**用作 Task 完成标志。`,
  new: `- **状态**：\`pending\` / \`approved\` / \`rejected\`。
  - \`approved\` **只**是 Review 的结论词，**不得**用作 Submission 状态，也**不得**用作 Task 完成标志。`,
})

for (const e of edits) {
  if (!s.includes(e.old)) {
    console.error('FAIL: anchor not found:\n' + e.old.slice(0, 150))
    process.exit(1)
  }
  s = s.replace(e.old, e.new)
}

// --- (b) replace §8 wholesale ------------------------------------------------
const OLD_8_START = '\n---\n\n## 8. 状态枚举收敛（权威定义）'
const idx = s.indexOf(OLD_8_START)
if (idx < 0) {
  console.error('FAIL: §8 block not found')
  process.exit(1)
}
s = s.slice(0, idx)

const NEW_8 = `

---

## 8. 状态枚举与语义冻结（权威定义）

> **返修补入（2026-11-24），第二轮修订**。本节解决状态枚举的**语义歧义**问题，是 §6 状态词汇冻结的**规范性展开**，二者不一致时**以本节为准**。
>
> **第二轮修订说明**：上一版曾提议把 Attempt 的 \`accepted\` 改名为 \`admitted\`。本轮**撤回该改名**——它只改了契约、没改实现，反而制造了新的「契约与代码不一致」。详见 §8.5。

### 8.1 冲突原状（本轮逐行核实）

| 位置 | 对象 | 枚举 | 问题 |
|---|---|---|---|
| §6 表 / §3 明细 | Attempt.executionStatus | \`created\` / \`delivering\` / \`accepted\` / \`running\` / \`ended\` / \`failed\` / \`cancelled\` / \`unknown\` | \`accepted\` 与 Submission 的 \`accepted\` **同名不同义** |
| §3 明细 | Submission.status | \`submitted\` / \`accepted\` / \`returned\` / \`superseded\` | 同上 |
| §3 明细 | Review.status | \`pending\` / \`approved\` / \`rejected\` | — |
| §6 表汇总行（原） | 「Submission / Review 状态」 | \`submitted\` / \`approved\` / \`returned\` / \`superseded\` | **把两个枚举并成一行**：丢失 Submission 的 \`accepted\`，丢失 Review 的 \`pending\`/\`rejected\`，与明细行**直接矛盾** |

### 8.2 冻结后的权威枚举

| 对象 | 权威枚举 | \`accepted\` 在此的含义 |
|---|---|---|
| \`Attempt.executionStatus\` | \`created\` / \`delivering\` / \`accepted\` / \`running\` / \`ended\` / \`failed\` / \`cancelled\` / \`unknown\` | **本次执行尝试已被接收**（admitted） |
| \`Submission.status\` | \`submitted\` / \`accepted\` / \`returned\` / \`superseded\` | **交付验收通过** |
| \`Review.status\` | \`pending\` / \`approved\` / \`rejected\` | （无）\`approved\` 才是 Review 结论 |
| \`Command.commandStatus\` | \`pending\` / \`accepted\` / \`failed\` / \`unknown\` | **命令已被接收** |
| \`Command.status\`（管理回执） | \`submitted\` / \`accepted\` / \`unknown\` | **回执已确认接收** |

### 8.3 \`accepted\` 的四处含义消歧表（本轮新增）

同一状态词出现在**四个不同对象**上。**读任何一处 \`accepted\` 时，必须连同对象名一起读**——单看这个词无法判断含义：

| # | 出现位置 | 语义 | 中文口径 | 证据 |
|---|---|---|---|---|
| 1 | \`Attempt.executionStatus\` | 本次执行尝试已被接收（admitted） | 已接收 | \`src/relation-store.js:73\`、\`src/loop-store.js:72\` |
| 2 | \`Submission.status\` | 交付**验收通过** | 验收通过 | \`src/relation-store.js:74\`、\`src/loop-store.js:75\` |
| 3 | \`Command.commandStatus\` | 命令**已被接收** | 已接收 | \`src/loop-store.js:77\` \`COMMAND_COMMAND_STATUS\` |
| 4 | \`Command.status\`（管理回执） | 回执已确认接收 | 已接收（不代表完成） | \`src/index.js:177\`；GUI 渲染 \`src/client.js:435\` |

**推论规则**：

- 只有**第 2 处**（Submission）才意味着「验收通过」。
- 第 1、3、4 处**都不代表**任何形式的「完成」「成功」「验收通过」。
- \`Review.approved\` 同样**不等于** Task 完成（Task 状态由 \`tasks.json\` 的 \`Task.status\` 决定）。
- 中文口径必须写「已接收」「执行已结束」「验收通过」三选一；**「成功」禁用**（§6 末段）。

### 8.4 同义禁词表

- \`approved\` → **只**属于 Review 结论；不得用作 Task 完成标志，也不得用作 Submission 状态。
- \`ended\` ≠ \`approved\`；\`delivered\` ≠ \`succeeded\` ≠ \`verified\`。
- \`unknown\` 是**合法终态**（证据不足时必须用它，不得省略、不得改写为失败）。
- **「成功」一词禁用。**

### 8.5 为什么本轮撤回改名提议（如实登记）

上一版提议把 Attempt 的 \`accepted\` 改名为 \`admitted\`。本轮**撤回**，理由逐条：

1. **它只改了契约、没改实现**。实现侧 \`src/relation-store.js:73\`、\`:1747-1748\`（状态机）、\`src/loop-store.js:72,83,84\`、\`test/relation-store.test.js:826\`、\`test/loop-store.test.js:184\` 全部仍用原枚举——结果是**用一个新的「契约≠代码」冲突替换掉原来的「同名不同义」冲突**。
2. **上一版还错报了现状**：曾写「当前源码中尚不存在关系库侧的 Attempt 状态写入路径」。**该陈述不成立**——\`STATUS.attempt\` 就在 \`src/relation-store.js:73\`，且由 \`TRANSITIONS.attempt\` 状态机强制。
3. **改名会连带改动**：状态机与其合法迁移表、两条断言精确枚举的测试、任何既有关系库中的持久化值、GUI 显示文案（\`src/client.js:435/464/469/1152/1215/1216\`）——**纯外观收益，却动到承载语义的既有数据与状态机**。
4. **并发写入风险**：\`relation-store.js\` / \`loop-store.js\` 由并发执行体 \`workbench-v11-phase3\` 所有，改动会与其写入冲突。
5. **本轮确认的更重要事实**：\`accepted\` 实为**四处**同名词（§8.3），只改 Attempt 一处**并不能**消除歧义——真正的歧义源是「同一个词被跨对象复用且未标注含义」，而这正应由**语义冻结**解决，不是由改名解决。

**结论**：**不同对象使用相同状态词，本身不必然构成错误**。本轮改为**按对象逐一冻结语义**（§8.2 + §8.3），契约与实现保持一致。

### 8.6 落地状态

本节为**契约层的语义澄清**，**不产生代码改动**：枚举名与实现保持一致（§8.2 即当前实现的实际枚举）。新增的 §8.3 消歧表与 §8.4 禁词表对**后续实现**具有约束力——阶段三及以后新增字段时必须遵守。
`

s = s.replace(/\s+$/, '') + NEW_8
writeFileSync(FILE, s, 'utf8')
console.log('OK', FILE)
console.log('bytes:', Buffer.byteLength(s, 'utf8'))
