import { readFileSync, writeFileSync } from 'node:fs'

const f = 'projects/workbench-v10/artifacts/P2-005-acceptance.md'
let t = readFileSync(f, 'utf8')

const F_SECTION = `
### 1.5 终审 P2-009 的 F1 ~ F6 关闭情况（P2-010 轮）

终审 \`P2-009-final-review.md\` 结论 = **rejected**，给出 F1 ~ F6 六条要求。
Captain **独立复现**了核心缺陷（不是采信复审的自述）：备份后真删
\`projects/workbench-v09/tasks.json\`（11094 字节）→ 跑完整验收命令 →
**tests=66 pass=66 fail=0 exit=0**（绿灯）→ 再按原 sha256
\`8906961c2e7bab153e59e0804fc86f15514a1ee6090ce26dcff6caa856c9bad9\` 逐字节还原。

**缺陷性质**：D-1 的假红修复**方法本身是对的**（消除并发假红），但它把
「旧账本文件被**删除**」这一破坏形态整个摘出了守门范围；而阶段二的核心承诺
「旧账本零破坏」正是要挡这个。旧实现把所有「消失」一律计入 \`vanished\`、
只按绝对上限豁免；旧账本实测只有 **48** 个文件，上限 16 ⇒
**最多可静默吞掉 33.33% 的旧账本文件而判绿**。

| 编号 | 严重度 | 终审要求 | 本轮如何关闭 | 证据 |
| --- | --- | --- | --- | --- |
| **F1** | blocker | 引入**权威旧账本基线集合**（来源：P2-001 的 \`reports/baseline-hashes.txt\`，48 文件 sha256 清单）。ENOENT 时先查该集合：属基线 → **必须判负**（不计入 vanished）；上限**只**约束非基线的并发消失。须补「删基线内真实账本文件 → 验收判负」的变异体测试 | ① 夹具新增 \`loadLedgerBaseline()\`（解析基线清单末尾 \`<<<SNAPSHOT-JSON>>>\` 段的 \`entries\` 数组 → \`Map<路径, sha256>\`）与 \`verifyLedgerIntegrity({root, snapshot, baselineSet, concurrentGoneLimit})\`（**root 与 baselineSet 均可注入**）；② T2-01 真实工作区守门改为**三类**判定：基线成员消失 ⇒ **无条件判负**（\`baselineLost.length === 0\`）；③ 新增 **T2-01-B 变异体**用例，走**同一套** \`verifyLedgerIntegrity\` 代码路径 | §3 T2-01；§3 T2-01-B；\`reports/p2-010-reverse-experiments.mjs\`；\`reports/p2-010-reverse-experiments-out.txt\` |
| **F2** | blocker | 「400+ 文件」→ 实测 48；删除「任何破坏都表现为内容变化」；重述 \`VANISHED_ABS_LIMIT\` 的真实语义；另修 §175-186 与 §804-805 | **四处全部改正**（§3 T2-01 的 ③ 小节、§4 失败台账第 6 条、本节、以及代码注释）：删去「400+ 个账本文件」与「破坏只表现为内容变化」两句**假断言**，并写明它们**为何为假**（删除不表现为内容变化；实测 48 个文件）；上限的真实语义重述为「**仅**用于识别『快照窗口内环境剧烈变动、这份快照是否还可信』，**不承担**识别旧账本是否被破坏的责任」，破坏识别**只**由基线集合负责 | §3 T2-01 ③；§4 第 6 条；\`test/acceptance-v2.test.js\` 的 \`VANISHED_ABS_LIMIT\` 注释块 |
| **F3** | medium | 具名判据 \`classifyVanished(files, baselineSet)\`，返回 \`baselineLost\` 与 \`concurrentGone\` 两类**分别计数、分别断言** | 夹具新增具名函数 \`classifyVanished()\`（返回 \`baselineLost[]\` / \`concurrentGone[]\` / 两个计数）；T2-01 用它做分类，并对 **\`baselineLost.length === 0\`**（破坏判负）与 **\`concurrentGone.length <= VANISHED_ABS_LIMIT\`**（快照可信度）**分别断言**；证据表新增 4 条分类明细条目 | \`test/acceptance-v2-fixtures.mjs\` 的 \`classifyVanished()\`；§3 T2-01 证据表 |
| **F4** | low | 报告的「字节数 12868」须加**采集时点限定**，或移出「可复算数字」表 | **加限定**：正文 §3 说明段注明「这三个数字是**某一次采集当时的实测值**，证据文本由用例**运行时现场产生**，重跑即变」；§3 证据表该行标注「**P2-008 轮采集时的值**…重跑即变」；§8 复算表把**字节数单列**并注明「**采集时点值，非不变量**…**不作为验收判据**」 | §3 说明段；§3 证据表；§8 复算表 |
| **F5** | low | \`relation-store.test.js\` 补一条直接的 \`UNKNOWN_REASON_REQUIRED\` 用例（行为已实测正确，但仓库内无回归守着） | 新增用例 \`modelRoute 缺 provider/model 时必须附 unknownReason（UNKNOWN_REASON_REQUIRED）\`，覆盖 **7 个场景**：① 空对象 \`{}\` → 400；② 只有 provider 缺 model → 400；③ \`unknownReason\` 为空串 → 400；④ 拒绝后**不得产生半条记录**；⑤ 补上 unknownReason → **被接受**且原样保留（provider/model **不**被凭空补全）；⑥ 完整 provider+model → 正常接受；⑦ **patch 路径**同样受约束 | \`test/relation-store.test.js\`；§3 T2-01 同款表格；实测 relation-store 套件 **20/20** |
| **F6** | low | 夹具目录名 \`proj-alpha\` 可能与真实目录撞车 → 改成不可撞车的名字 | 三个夹具 slug 全部改为带保留前缀的形式：\`proj-alpha\`/\`proj-beta\`/\`proj-gamma\` → **\`zz-fixture-tmp-a\`/\`zz-fixture-tmp-b\`/\`zz-fixture-tmp-c\`**（常量 \`FIXTURE_SLUG_PREFIX = 'zz-fixture-tmp-'\`）。真实工作区的项目目录一律是 \`team-smoke\`/\`todo-api\`/\`workbench-*\`，\`zz-\` 前缀保证两个命名空间**永不相交**。连带更新 \`p2-008-d4-rule-check.mjs\` 的判别力表与本报告引用 | \`test/acceptance-v2.test.js\` 的 \`FIXTURE_SLUG_*\` 常量块；\`reports/p2-008-d4-rule-check.mjs\` |

---

## 2. 稳定性证明（5 轮连续一致通过，且全部在真实 \`projects/\` 并发写入下运行）
`

const anchor = '\n---\n\n## 2. 稳定性证明（5 轮连续一致通过，且全部在真实 `projects/` 并发写入下运行）\n'
if (!t.includes(anchor)) {
  console.log('ANCHOR NOT FOUND for F section')
} else {
  t = t.replace(anchor, F_SECTION)
  console.log('F section inserted')
}

// ---- §2.1：P2-010 轮并发压力实测 ----
const CONC_SECTION = `
### 2.1 P2-010 轮并发压力实测（5 轮 · 68/68 · 压力目录 14764 · 残留 0）

脚本：\`reports/p2-010-concurrency-proof.mjs\`（异步 \`spawn\`，**不**用 \`spawnSync\` ——
t9 轮的第 7 条失败记录正是「\`spawnSync\` 阻塞事件循环，压力写入器根本没被调度过，
那 5 轮并非在并发下跑」；本轮用 promise + 异步 \`spawn\` 修正）。

原始输出：\`reports/p2-010-concurrency-proof-out.txt\`

| 轮次 | tests | pass | fail | skipped | exit | 压力写入器创建目录数 | 清理后残留 | 结论 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 第 1 轮 | 68 | 68 | 0 | 0 | 0 | 3369 | 0 | **PASS** |
| 第 2 轮 | 68 | 68 | 0 | 0 | 0 | 2384 | 0 | **PASS** |
| 第 3 轮 | 68 | 68 | 0 | 0 | 0 | 3364 | 0 | **PASS** |
| 第 4 轮 | 68 | 68 | 0 | 0 | 0 | 2828 | 0 | **PASS** |
| 第 5 轮 | 68 | 68 | 0 | 0 | 0 | 2819 | 0 | **PASS** |
| **合计** | — | — | — | — | — | **14764** | **0** | **5/5 PASS** |

**压力写入器的形态**：在真实 \`projects/\` 下以 \`p2010-stress-\` 前缀建目录 → 写
\`project.json\`+\`tasks.json\` → 有的立刻删掉、有的补齐 4 个账本文件再删 ——
这正是 D-1 复现实验里造出的「目录已建、账本未写齐就被删」与
「快照与复核之间消失」两种形态。**它绝不删除 \`projects/\` 下任何既有项目的文件。**

**硬边界自检**（\`reports/p2-010-hardbound-check.mjs\`，输出
\`reports/p2-010-hardbound-out.txt\`）：

| 检查项 | 结果 |
| --- | --- |
| \`src/relation-store.js\` sha256 | **MATCH** \`94f4906762e70909c29a672aac3c3934f2a5e719278d05bcb73723796177b72a\` |
| \`src/legacy-adapters.js\` sha256 | **MATCH** \`9e406b1ac42d3af4ed70cd5cd284233ba46058dbefb126001faf796364b0035e\` |
| \`src/project-identity.js\` sha256 | **MATCH** \`b500f15711c81b2769a59580c74016bc6d37678a5dbd075432777d9afa768a38\` |
| 48 个基线账本文件**缺失数** | **0** |
| 48 个基线账本文件**可归因于本轮的改动数** | **0** |
| \`projects/\` 下 \`p2010-stress-*\` 残留 | **0** |
| \`projects/\` 下 \`p2-008-stress-*\` 残留 | **0** |
| 真实 \`projects/\` 项目目录数 | **12**（与基线一致，无新增无缺失） |

> **诚实说明（基线漂移归因）**：自检脚本报出 48 个基线文件里有 **2** 个
> （\`projects/workbench-acceptance/tasks.json\`、\`projects/workbench-acceptance/events.jsonl\`）
> 的 sha256 与 P2-001 基线**不同**。这**不是**本次返工造成的 ——
> 它们的 mtime 是 **2026-11-23T15:27:59Z**（= 11-23 23:27:59 +08:00），
> **早于**本次返工起始时刻（11-24 09:15 +08:00）约 **10 小时**，属于**别的会话**
> 在真实 \`projects/\` 下活动造成的漂移。归因口径：以本次返工起始时刻为界，
> mtime 早于该时刻 ⇒ 与本轮无关。
> 独立佐证：本轮 session 期间（近 3 小时）扫描 \`projects/**\` 全部
> \`*.json\`/\`*.jsonl\`/\`*.md\`，**没有任何账本文件**被修改 ——
> 被改动的只有本报告与他人会话的报告/备份文件。
`

const concAnchor = '\n### D-1 的复现与修复有效性（两条独立证据线）\n'
if (!t.includes(concAnchor)) {
  console.log('CONC ANCHOR NOT FOUND')
} else {
  t = t.replace(concAnchor, CONC_SECTION + concAnchor)
  console.log('conc section inserted')
}

writeFileSync(f, t, 'utf8')
console.log('done')
