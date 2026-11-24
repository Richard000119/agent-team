import { readFileSync, writeFileSync } from 'node:fs'

const f = 'projects/workbench-v10/artifacts/P2-005-acceptance.md'
let t = readFileSync(f, 'utf8')

const SECTION = `
### 1.6 P2-011：F1 在真实守门路径上的漏检 —— 已关闭

#### 先把话说清楚：P2-010 轮的 F1 **没有**关闭

P2-010 轮（本报告上一版）声称「F1 关闭」。**Captain 独立复现证明它没有关闭**，
而且复现手法与终审 P2-009 完全相同。本报告如实登记，不作任何粉饰：

| 项 | 值 |
| --- | --- |
| Captain 的手法 | 备份后**真删** \`projects/workbench-v09/tasks.json\`（**11094 字节**） |
| 跑的命令 | 完整验收命令（4 文件） |
| t11（P2-010）**之前**的结果 | \`tests=66 pass=66 fail=0 exit=0\`（绿灯） |
| t11（P2-010）**之后**的结果 | \`tests=68 pass=68 fail=0 exit=0\`（**依旧绿灯**） |
| 复原 | 按原 sha256 \`8906961c2e7bab153e59e0804fc86f15514a1ee6090ce26dcff6caa856c9bad9\` 逐字节复原，Captain 已验证 MATCH=True，文件完好 |

> **这不是指责，也不是推卸**：P2-010 轮的 \`verifyLedgerIntegrity()\` 实现本身是对的，
> 它的变异体用例也真的跑了。问题出在**两个地方**：
> ① **真实工作区守门没有走那条代码路径** —— 真实路径是**另写的一段内联循环**，
>    变异体走的是夹具里的 \`verifyLedgerIntegrity()\`；两份代码分叉，
>    所以变异体绿灯并不代表真实守门会判负。
> ② **缺少「快照时基线是否齐全」这一判据** —— 这才是那个漏洞的实体。

#### 根因（Captain 已定位，本轮复核确认）

P2-010 轮真实守门的复核循环遍历的是 \`realBefore.files\`（= **快照时实际存在**的文件）：

\`\`\`js
for (const [rel, meta] of Object.entries(realBefore.files)) {
  ...
  catch (err) { if (err?.code !== 'ENOENT') throw err; vanishedFiles.push(rel) }
}
\`\`\`

\`classifyVanished(vanishedFiles, LEDGER_BASELINE.paths)\` 只对**复核窗口内**消失的文件分类。
但如果某个基线文件**在测试开始前就已被删除**，它**根本不在** \`realBefore.files\` 里
⇒ 永远进不了 \`vanishedFiles\` ⇒ \`baselineLost\` 恒为空 ⇒ **全绿**。

P2-010 轮的全仓检索也证实了这一点：\`LEDGER_BASELINE\` 的用途只有
分类、传入、记录、提示消息，**没有任何一处检查基线文件在快照中是否缺失**。

**一句话**：P2-010 轮只堵住了「快照与复核之间发生的删除竞态」，
**没堵住「旧账本文件在测试开始前就已缺失」这一真正的破坏形态**。

#### 本轮的修法（F1-G1 ~ F1-G5）

| 编号 | 严重度 | 要求 | 本轮如何关闭 | 证据 |
| --- | --- | --- | --- | --- |
| **F1-G1** | blocker | 增加**基线完整性判据**：快照后校验 \`LEDGER_BASELINE.paths\` 中每个路径是否都出现在快照里；缺失者 = 破坏，必须判负，消息须点明具体路径与「基线内文件缺失」；与 \`baselineLost\`（复核窗口内消失）**分别统计** | 夹具新增具名判据 \`classifyMissingFromSnapshot(snapshot, baselineSet)\` —— **反向**核对基线集合，返回缺席路径（已排序）。\`verifyLedgerIntegrity()\` 内部新增 \`baselineMissing\` 检查并抛出「旧账本基线内的文件缺失（破坏，必须判负）」。真实守门与变异体**分别记录** \`baselineMissing\`（快照时缺席）与 \`baselineLost\`（复核窗口内消失）两个计数与明细 | §3 T2-01；§3 T2-01-C；\`reports/p2-011-reverse-experiments.mjs\`；\`reports/p2-011-real-guard-proof.mjs\` |
| **F1-G2** | blocker | 真实守门路径必须与变异体**共用同一套判据代码** | 真实工作区守门的**内联复核循环整段删除**，改为**直接调用**夹具的 \`verifyLedgerIntegrity({root, snapshot, baselineSet, concurrentGoneLimit})\`。现在真实守门与 T2-01-B / T2-01-C 两个变异体**调用同一个函数对象** | \`reports/p2-011-same-code-path-proof.mjs\`（8/8 通过，含「真实守门段不再有内联 \`sha256File\` / \`ENOENT\` 捕获」的静态检查，剥注释后比对） |
| **F1-G3** | — | 新增「基线内文件在**快照时**即缺失 → 必须判负」的变异体 | 新增测试节点 **T2-01-C**：临时根里先造旧账本 → 取**首次**快照并据此构造基线集合 → 删掉其中一个基线文件 → **再取快照**（此刻该文件不在快照里，与真实场景同构）→ 断言判负且消息含「旧账本基线内的文件缺失」与具体路径；同节点内另设**对照**（另开一个基线完好的干净临时根，只删非基线文件）断言**不假红** | §3 T2-01-C；\`test/acceptance-v2.test.js\` |
| **F1-G4** | — | 报告给出三组双向实验数据：(a) 快照时缺失 → 判负；(b) 复核窗口内消失 → 判负；(c) 非基线并发消失 → 不假红 | 四组实验全部实测，见下方「双向实验数据」表 | \`reports/p2-011-reverse-experiments.mjs\`（4/4 通过）；\`reports/p2-011-e2e.mjs\`（端到端） |
| **F1-G5** | — | 报告如实登记本轮情况，包括 Captain 的复现过程与结果 | 本节即登记：Captain 的手法与结果、P2-010 轮为何没关住、本轮修法、以及**本轮自己的一次失败**（见 §4） | 本节；§4 |

#### 双向实验数据（用**真实** 48 文件基线集合，临时根内完成）

脚本 \`reports/p2-011-reverse-experiments.mjs\`（exit=0，4/4 通过）。
**全程未删除、未改写任何真实旧账本文件** —— 全部在临时根副本里做。

| # | 场景 | 期望 | 实测 | 结论 |
| --- | --- | --- | --- | --- |
| (a) | 基线内文件在**快照时**即缺失（删 \`projects/workbench-v09/tasks.json\`） | **判负** | 判负，消息「旧账本基线内的文件缺失（破坏，必须判负）：[\\"projects/workbench-v09/tasks.json\\"]」 | ✅ |
| (b) | 基线内文件在**复核窗口内**消失 | **判负** | 判负，消息「旧账本基线内的文件被删除（破坏，必须判负）」 | ✅ |
| (c) | 非基线文件并发消失 **16** 个（= 上限） | **不假红** | **未判负** | ✅ |
| (d) | 非基线文件并发消失 **17** 个（> 上限） | 判负 | 判负，消息「非基线文件并发消失数 17 超过上限 16」 | ✅ |

#### 端到端复现：Captain 的手法在工作区副本上的等价物

脚本 \`reports/p2-011-e2e.mjs\`（exit=0）。这是**最关键**的一条证据 ——
它跑的**就是完整验收命令**，不是只跑判据函数：

| 步骤 | 结果 |
| --- | --- |
| ① 复制整个 \`plugin/\` + \`projects/\` 到临时根 | — |
| ② 在临时根里删掉 \`projects/workbench-v09/tasks.json\`（**11094 字节**，与 Captain 删的同一个文件、同一个大小） | — |
| ③ 在临时根里跑**完全相同的验收命令** | \`tests=69 pass=68 fail=1 exit=1\` —— **红灯** |
| ④ 判负用例 | \`T2-01 旧账本零破坏：逐文件 sha256 比对差异数=0，1 字节篡改必被检出\` |
| ⑤ 判负消息 | 命中「**旧账本基线内的文件缺失**」 |
| ⑥ 脚本结束时校验真实文件 | \`exists=true bytes=11094 sha256=8906961c…c9bad9\` —— **真实文件完好** |

> **对照**：同一脚本里，P2-011 轮之前这个场景是 **68/68 exit=0 绿灯**；
> 现在是 **69/68 fail=1 exit=1 红灯**。
> 终审硬约束「不得删除或改写真实旧账本文件」**全程守住** ——
> 被删的是**临时根副本**里的文件，真实文件经 sha256 校验完好。

#### 真实守门路径的独立证明

脚本 \`reports/p2-011-real-guard-proof.mjs\`（exit=0，3/3 通过）：

| 检查 | 结果 |
| --- | --- |
| 未受损的工作区副本跑真实守门判据 | **不判负**（不假红） |
| 删掉基线内文件后跑真实守门判据 | **判负**，消息含「旧账本基线内的文件缺失」与具体路径 |
| 真实工作区的受害文件 | **完好**（11094 字节） |

#### P2-011 轮稳定性：连续 9 轮全绿

| 类型 | 轮次 | 每轮结果 | 备注 |
| --- | --- | --- | --- |
| **真实 \`projects/\` 并发压力** | 5 轮 | 69/69/0、exit=0 | 压力目录合计 **11072** 个、清理 11072、**残留 0**；每轮都跑完整验收命令 |
| 串行（无压力） | 4 轮 | 69/69/0、exit=0 | — |
| **合计** | **9 轮** | **全部全绿** | 原始输出 \`reports/p2-011-concurrency-proof-out.txt\` |

#### P2-011 轮硬边界自检

\`reports/p2-010-hardbound-check.mjs --since=2026-11-24T09:50:00.000+08:00\`（exit=0）：

| 检查项 | 结果 |
| --- | --- |
| \`src/relation-store.js\` sha256 | **MATCH** \`94f4906762e70909c29a672aac3c3934f2a5e719278d05bcb73723796177b72a\` |
| \`src/legacy-adapters.js\` sha256 | **MATCH** \`9e406b1ac42d3af4ed70cd5cd284233ba46058dbefb126001faf796364b0035e\` |
| \`src/project-identity.js\` sha256 | **MATCH** \`b500f15711c81b2769a59580c74016bc6d37678a5dbd075432777d9afa768a38\` |
| 48 个基线账本文件缺失数 | **0** |
| 48 个基线账本文件**可归因于本轮**的改动数 | **0** |
| 探针目录残留（\`p2010-stress-*\` / \`p2011-stress-*\` / \`p2-008-stress-*\`） | **0** / **0** / **0** |
| 真实 \`projects/\` 项目目录数 | **12**（与基线一致） |

> **硬边界自检脚本本轮的一处改动**：\`p2-010-hardbound-check.mjs\` 的探针残留检查
> 增加了 \`p2011-stress-*\` 前缀（P2-011 轮压力写入器换了前缀，便于区分归属）。
> 这是**证据脚本**的改动，不涉及被测实现。

---

## 2. 稳定性证明（5 轮连续一致通过，且全部在真实 \`projects/\` 并发写入下运行）
`

const anchor = '\n---\n\n## 2. 稳定性证明（5 轮连续一致通过，且全部在真实 `projects/` 并发写入下运行）\n'
if (!t.includes(anchor)) {
  console.log('ANCHOR NOT FOUND')
} else {
  t = t.replace(anchor, SECTION)
  writeFileSync(f, t, 'utf8')
  console.log('section 1.6 inserted')
}
