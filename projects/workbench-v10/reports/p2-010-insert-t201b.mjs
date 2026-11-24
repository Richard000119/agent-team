import { readFileSync, writeFileSync } from 'node:fs'

const f = 'projects/workbench-v10/artifacts/P2-005-acceptance.md'
let t = readFileSync(f, 'utf8')

const SECTION = `
#### 并发下的独立复核证据

\`reports/p2-008-phaseB-run1..5.txt\` 是 5 次「真实 \`projects/\` 并发写入下」跑完整
4 文件命令的原始输出。5 次全部 66/66。其中一次的真实工作区快照为
「项目目录数 13 / 枚举文件数 48 / 上界 52」—— **48 ≠ 52，等式口径在此必红，
单调约束 48 ≤ 52 为绿**，这正是 D-1 场景被修好的直接现场证据。

#### T2-01 的基线证据（P2-010 新增）

| 项目 | 实测值 |
| --- | --- |
| 基线清单来源 | \`projects/workbench-v10/reports/baseline-hashes.txt\`（P2-001 产出，**只读**） |
| 基线 label / createdAt | \`p2005r1-after\` / \`2026-11-23T11:09:15.800Z\` |
| 基线文件数 | **48** |
| 基线覆盖的项目目录数 | **12**（team-smoke, todo-api, workbench-acceptance, workbench-install-052, workbench-live-readonly, workbench-p0, workbench-upgrade, workbench-v06, workbench-v07, workbench-v08, workbench-v09, workbench-v10） |
| 基线 totals | \`{projects:12, files:48, ok:48, missing:0, totalBytes:496377, eventLines:236}\` |

---

### T2-01-B 变异体：删除基线内的旧账本文件必须判负；删除非基线文件不得假红 —— ✅ 通过

**这是 P2-010 新增的测试节点**（F1 要求补的变异体测试）。

**它测的是什么**：终审 P2-009 抓到的核心漏洞 —— 旧实现把「消失」一律计入
\`vanished\`、只按绝对上限豁免，导致**真删一个真实旧账本文件也判绿**。
本用例证明新判据对此**判负**，同时**不**对并发噪音假红。

**怎么测而不碰真实文件**（终审硬约束）：**不得删除或改写真实旧账本文件**。
因此本用例在**临时根**里造旧账本，并把这份临时根的账本**登记成一份「基线集合」**
（经由**可注入参数**传入），然后在临时根里删它们。
真实 \`projects/\` 下**一个字节都不会被改**、一个文件都不会被删。
判据走的是**与真实工作区守门完全同一套代码**（\`verifyLedgerIntegrity()\`），
所以测的确实是「守门逻辑本身」，不是另写一份相似逻辑。

#### 三个反向实验的实测结果

| # | 场景 | 期望 | 实测 | 结论 |
| --- | --- | --- | --- | --- |
| 1 | 删除**基线内**的旧账本文件 | **判负** | 判负，消息「旧账本基线内的文件被删除（破坏，必须判负）：[...」 | ✅ |
| 2 | 删除**非基线**的并发文件（16 个 = 上限内） | **不判负**（D-1 修复不得回退） | **未判负** | ✅ |
| 3 | 删除**超过上限**（17 个）的非基线文件 | **判负**（快照不可信） | 判负，消息「非基线文件并发消失数 17 超过上限 16…」 | ✅ |

#### 用**真实基线集合**复现终审场景（独立脚本，非仅夹具自证）

脚本：\`reports/p2-010-reverse-experiments.mjs\`；输出：
\`reports/p2-010-reverse-experiments-out.txt\`

该脚本用**真实的 48 文件基线集合**（真实 sha256 + 真实相对路径）在**临时根**里
复现终审 Captain 的场景 —— 真删 \`projects/workbench-v09/tasks.json\`（Captain
当时删的就是这个文件，11094 字节）：

| 实验 | 数据 | 结论 |
| --- | --- | --- |
| 实验 1 | 删除 \`projects/workbench-v09/tasks.json\`（**属于基线**）→ 验收**判负**，消息「旧账本基线内的文件被删除（破坏，必须判负）」 | ✅ **漏洞已封**（旧实现在此处是 66/66 exit=0 的**绿灯**） |
| 实验 2 | 删除 **16 个非基线**文件（= 上限内）→ 基线成员丢失数 = **0**、并发消失数 = 16 → 验收**未判负** | ✅ **D-1 假红修复未回退** |
| 实验 3（算术） | 旧账本 48 个文件 / 旧上限 16 ⇒ 旧口径最多可静默吞掉 **33.33%** 的旧账本而判绿 | 漏洞量化的实测依据 |

> **两条硬要求同时成立的证据就在上表**：实验 1 判负、实验 2 不假红，
> 且二者用的是**同一个** \`verifyLedgerIntegrity()\` 实现与**同一份**真实基线集合。
> 脚本末尾 \`VERDICT: 两条反向实验同时成立（判负 ✅ / 不假红 ✅）\`，exit=0。

---

### T2-02 迁移预览完整 —— ✅ 通过
`

const anchor = `
#### 并发下的独立复核证据

\`reports/p2-008-phaseB-run1..5.txt\` 是 5 次「真实 \`projects/\` 并发写入下」跑完整
4 文件命令的原始输出。5 次全部 66/66。其中一次的真实工作区快照为
「项目目录数 13 / 枚举文件数 48 / 上界 52」—— **48 ≠ 52，等式口径在此必红，
单调约束 48 ≤ 52 为绿**，这正是 D-1 场景被修好的直接现场证据。

---

### T2-02 迁移预览完整 —— ✅ 通过
`

if (!t.includes(anchor)) {
  console.log('ANCHOR NOT FOUND')
} else {
  t = t.replace(anchor, SECTION)
  console.log('T2-01-B section inserted')
  writeFileSync(f, t, 'utf8')
}
console.log('done')
