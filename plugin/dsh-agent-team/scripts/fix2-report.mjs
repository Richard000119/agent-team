// Second-round: append the corrections to the disposition report and fix the
// two passages the audit found wrong (the negative-case description and the
// status-enum disposition).

import { readFileSync, writeFileSync } from 'node:fs'

const FILE = 'projects/workbench-v09/reports/V09-AUDIT-001-stage1-rework-disposition.md'
let s = readFileSync(FILE, 'utf8')

const edits = []

// --- fix 1: the §0 summary row for the enum item ---------------------------
edits.push({
  old: `| 2 | 消除 Submission／Review 状态枚举冲突 | **成立**（V09-02 内部三处枚举互不一致） | 已在 V09-02 增补 §8 枚举收敛表 | 契约核对：Attempt \`accepted\` / Submission \`accepted\` / Review \`approved\` 三处并存 |`,
  new: `| 2 | 消除 Submission／Review 状态枚举冲突 | **成立**（V09-02 内部三处枚举互不一致） | 已在 V09-02 增补 §8 **按对象冻结语义 + 四处 \`accepted\` 消歧表**（第二轮修订：撤回上一版的改名提议） | 契约↔实现枚举**逐项比对 4/4 一致**（\`check-contract-enum-parity.mjs\`） |`,
})

// --- fix 2: the §6.2 negative-case description ----------------------------
edits.push({
  old: `### 6.2 隔离副本删除基线账本

\`\`\`
=== 2. 隔离副本删除基线账本 ===
  副本: C:\\Users\\ADMINI~1\\AppData\\Local\\Temp\\p2-retest-955264
  基线文件删除前存在: true
  删除后仍存在: 否
  隔离副本: tests=76 pass=74 fail=2
  失败直接指向缺失的基线账本 (ENOENT baseline-hashes.txt): 是
  抛错位置: .../test/acceptance-v2-fixtures.mjs:171:15
  触发位置: acceptance-v2.test.js:157（模块顶层求值阶段）
  失败形态: 用例级
\`\`\`

**与用户所述「83 通过 / 1 失败」的差异，如实说明**：

- **原因命中正确** ✅——失败直接指向缺失的基线账本：
  \`\`\`
  Error: ENOENT: no such file or directory, open '...\\projects\\workbench-v10\\reports\\baseline-hashes.txt'
      at loadLedgerBaseline (test/acceptance-v2-fixtures.mjs:171:15)
      at test/acceptance-v2.test.js:157:25
  \`\`\`
- **失败形态不同** ❌——用户观察到的是「1 个用例失败」，本轮实测是**模块顶层求值期崩溃**（\`acceptance-v2.test.js:157\` 是模块顶层语句，不是 \`test()\` 体内）。因此该文件内的 16 条用例**一条都没执行**，总数从「83 通过」变为「74 通过」。
- **根因是本轮之前就存在的脚本缺陷**，不是产品缺陷：复核脚本 \`repro-stage2-evidence.mjs\` 用 \`fs.rmSync(..., { force: true })\` 删除基线文件，而该调用**在本机不生效**——基线其实从未被真正删除，所以那一轮跑的其实是「基线还在」的普通场景。修复删除逻辑后，才第一次真正跑出「基线缺失」场景。
- **结论**：用户所述的「正确命中缺失原因」这一**判断成立**；「83 通过 / 1 失败」这一**具体数字**在当前代码上不再复现，原因是失败形态为文件级而非用例级。**未把当前形态直接归因于原阶段交付**。`,
  new: `### 6.2 反例：**删除基线清单文件**（第二轮已更正命名与结论）

> **【第二轮更正】** 上一版把这一节写作「删除基线账本」，**措辞错误**。该反例删除的是**基线清单文件**
> \`projects/workbench-v10/reports/baseline-hashes.txt\`——即**列出受保护账本文件的清单**，
> **不是**被它保护的旧账本本身。两者证明的是**不同的事**，本节据此重写。

\`\`\`
=== 2. 反例：删除基线清单文件本身（缺清单则无法继续验收） ===
  副本: C:\\Users\\ADMINI~1\\AppData\\Local\\Temp\\p2-retest2-1003772
  清单文件删除前存在: true
  删除后仍存在: 否
  隔离副本: tests=76 pass=74 fail=2
  失败直接指向缺失的清单文件: 是
  失败形态: 模块加载崩溃（缺清单无法加载基线）
\`\`\`

**这个反例证明的是**：**缺少基线清单时，验收无法继续**（\`acceptance-v2.test.js:157\` 在模块顶层加载基线，\`fixtures.mjs:171\` 抛 \`ENOENT\`）。

**这个反例不证明的是**：**旧账本被删除时真实验收路径会报红**。那需要删掉清单所列的**真实账本文件**，由 \`scripts/negative-ledger-deletion.mjs\` 单独执行——见 §6.4。

**与用户所述「83 通过 / 1 失败」的差异，如实说明**：

- **原因命中正确** ✅——失败直接指向缺失的清单文件：
  \`\`\`
  Error: ENOENT: no such file or directory, open '...\\projects\\workbench-v10\\reports\\baseline-hashes.txt'
      at loadLedgerBaseline (test/acceptance-v2-fixtures.mjs:171:15)
      at test/acceptance-v2.test.js:157:25
  \`\`\`
- **失败形态不同** ❌——用户观察到的是「1 个用例失败」，实测是**模块顶层求值期崩溃**（\`acceptance-v2.test.js:157\` 是模块顶层语句，不是 \`test()\` 体内）。因此该文件内的 16 条用例**一条都没执行**，总数从「83 通过」变为「74 通过」。
- **根因是更早一轮就存在的脚本缺陷**，不是产品缺陷：复核脚本用 \`fs.rmSync(..., { force: true })\` 删除文件，而该调用**在本机不生效**——清单其实从未被真正删除，所以那一轮跑的其实是「清单还在」的普通场景。修复删除逻辑后才第一次真正跑出该场景。
- **结论**：用户所述的「正确命中缺失原因」这一**判断成立**；「83 通过 / 1 失败」这一**具体数字**在当前代码上不再复现，原因是失败形态为文件级而非用例级。**未把当前形态直接归因于原阶段交付**。`,
})

// --- fix 3: the §2 disposition — the rename was wrong ---------------------
edits.push({
  old: `### 2.2 处置

在 \`V09-02-契约冻结.md\` 新增 **§8「状态枚举收敛（权威定义）」**，规则：

1. **每个状态词只属于一个对象**。为消除 \`accepted\` 的二义，**Attempt 侧改用 \`admitted\`**（已接收/已受理），\`accepted\` 专属于 Submission（验收通过）。
2. 冻结后的权威枚举：

   | 对象 | 权威枚举 |
   |---|---|
   | \`Attempt.executionStatus\` | \`created\` / \`admitted\` / \`running\` / \`ended\` / \`failed\` / \`cancelled\` / \`unknown\` |
   | \`Submission.status\` | \`submitted\` / \`accepted\` / \`returned\` / \`superseded\` |
   | \`Review.status\` | \`pending\` / \`approved\` / \`rejected\` |

3. **同义禁词表**（写入契约，任何实现不得违反）：
   - \`accepted\` **只**表示 Submission 验收通过；Attempt 不得再使用。
   - \`approved\` **只**属于 Review 结论；**不得**用作 Task 完成标志，也不得用作 Submission 状态。
   - \`ended\` ≠ \`approved\`；\`delivered\` ≠ \`succeeded\` ≠ \`verified\`。
   - \`unknown\` 是**合法终态**（证据不足时必须用它，不得省略、不得改写为失败）。
4. \`:268\` 的汇总行按上表订正，\`submitted / approved / returned / superseded\` 这一行已替换。

### 2.3 影响面与据实登记

- 上述收敛是**契约层**的改名。\`Attempt.executionStatus\` 的 \`admitted\` 尚未在代码中落地——当前源码里尚不存在关系库侧的 Attempt 状态写入路径，因此**本次不需要同步改代码**，但**阶段二实现必须按新枚举落地**，否则会与阶段一契约再次分叉。
- 已据实登记为「契约已改、代码未落地」的显式差异，而不是含糊带过。

### 2.4 复测证据

- 契约核对：\`V09-02:64\`、\`:72\`、\`:80\` 三行原文与 §8 新表逐项对照，冲突点 3 条全部有对应改写。
- 无代码变更，因此不产生新的代码回归；阶段二套件三轮 91/91 仍全绿（见 §6）。`,
  new: `### 2.2 处置（**第二轮已修订**）

> **【第二轮修订】** 上一版的处置是**把 Attempt 的 \`accepted\` 改名为 \`admitted\`**。第二轮验收指出这是**处理错了方向**，本轮**撤回改名**，改为**按对象冻结语义**。理由见 §2.3。

在 \`V09-02-契约冻结.md\` 新增 **§8「状态枚举与语义冻结（权威定义）」**：

1. **§8.2 权威枚举**（**与当前实现逐项一致**）：

   | 对象 | 权威枚举 | \`accepted\` 在此的含义 |
   |---|---|---|
   | \`Attempt.executionStatus\` | \`created\` / \`delivering\` / \`accepted\` / \`running\` / \`ended\` / \`failed\` / \`cancelled\` / \`unknown\` | 本次执行尝试**已被接收** |
   | \`Submission.status\` | \`submitted\` / \`accepted\` / \`returned\` / \`superseded\` | 交付**验收通过** |
   | \`Review.status\` | \`pending\` / \`approved\` / \`rejected\` | （无）\`approved\` 才是 Review 结论 |
   | \`Command.commandStatus\` | \`pending\` / \`accepted\` / \`failed\` / \`unknown\` | 命令**已被接收** |
   | \`Command.status\`（管理回执） | \`submitted\` / \`accepted\` / \`unknown\` | 回执**已确认接收** |

2. **§8.3 四处 \`accepted\` 消歧表**（第二轮新增）——本轮查实：\`accepted\` 在代码库里**有四处同名词、四种含义**：

   | # | 出现位置 | 语义 | 证据 |
   |---|---|---|---|
   | 1 | \`Attempt.executionStatus\` | 执行尝试已被接收 | \`src/relation-store.js:73\`、\`src/loop-store.js:72\` |
   | 2 | \`Submission.status\` | 交付验收通过 | \`src/relation-store.js:74\`、\`src/loop-store.js:75\` |
   | 3 | \`Command.commandStatus\` | 命令已被接收 | \`src/loop-store.js:77\` |
   | 4 | \`Command.status\`（管理回执） | 回执已确认接收 | \`src/index.js:177\`；GUI 渲染 \`src/client.js:435\` |

   **推论**：**只有第 2 处**意味着「验收通过」；第 1、3、4 处**都不代表**完成／成功／验收通过。**读任何一处 \`accepted\` 必须连同对象名一起读**。

3. **§8.4 同义禁词表**：\`approved\` 只属 Review 结论；\`ended\` ≠ \`approved\`；\`delivered\` ≠ \`succeeded\` ≠ \`verified\`；\`unknown\` 是合法终态；「成功」一词禁用。
4. **§6 汇总行按上表订正**（原「Submission / Review 状态」合并行已拆成两行，不再丢失枚举项）。

### 2.3 为什么撤回改名（如实登记）

上一版的改名**只改了契约、没改实现**，是处理错了方向：

1. **制造了新的「契约 ≠ 代码」冲突**。实现侧原封未动：\`src/relation-store.js:73\`、\`:1747-1748\`（状态机）、\`src/loop-store.js:72,83,84\`、\`test/relation-store.test.js:826\`、\`test/loop-store.test.js:184\`（两条**断言精确枚举**的测试）全部仍用原枚举。
2. **上一版还错报了现状**——曾写「当前源码中尚不存在关系库侧的 Attempt 状态写入路径」。**该陈述不成立**：\`STATUS.attempt\` 就在 \`src/relation-store.js:73\`，且由 \`TRANSITIONS.attempt\` 状态机强制。
3. **改名的连带面**：状态机与合法迁移表、两条枚举断言测试、既有关系库中的持久化值、GUI 显示文案（\`src/client.js:435/464/469/1152/1215/1216\`）——**纯外观收益，却动到承载语义的既有数据与状态机**。
4. **并发写入风险**：\`relation-store.js\` / \`loop-store.js\` 由并发执行体 \`workbench-v11-phase3\` 所有。
5. **更关键**：\`accepted\` 实为**四处**同名词。只改 Attempt 一处**并不能**消除歧义——真正的歧义源是「同一个词被跨对象复用且未标注含义」，这应由**语义冻结**解决，不是由改名解决。

**结论**：**不同对象使用相同状态词，本身不必然构成错误**。本轮改为**按对象逐一冻结语义**，契约与实现保持一致。

### 2.4 复测证据

- **新增契约↔实现一致性核对脚本** \`scripts/check-contract-enum-parity.mjs\`——它同时读取契约表与源码里的枚举定义并逐项比对，**这正是上一轮缺失的那道检查**：

  \`\`\`
  MATCH   Attempt.executionStatus
      code: [accepted, cancelled, created, delivering, ended, failed, running, unknown]
      doc : [accepted, cancelled, created, delivering, ended, failed, running, unknown]
  MATCH   Submission.status
  MATCH   Review.status
  MATCH   Command.commandStatus
  RESULT: 契约枚举与实现完全一致
  \`\`\`

- 阶段二套件三轮 91/91 仍全绿（见 §6）；无代码变更，不产生新的代码回归。`,
})

for (const e of edits) {
  if (!s.includes(e.old)) {
    console.error('FAIL: anchor not found:\n' + e.old.slice(0, 180))
    process.exit(1)
  }
  s = s.replace(e.old, e.new)
}

writeFileSync(FILE, s, 'utf8')
console.log('OK', FILE)
console.log('applied', edits.length, 'edits')
