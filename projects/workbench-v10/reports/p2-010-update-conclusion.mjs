import { readFileSync, writeFileSync } from 'node:fs'

const f = 'projects/workbench-v10/artifacts/P2-005-acceptance.md'
let t = readFileSync(f, 'utf8')

const reps = [
  [
    '- **前提声明**：**多轮全绿的前提是 `projects/` 目录结构在快照窗口内稳定**；\n  若并发剧烈到复核期消失文件数 > 16，本用例会**主动判负**（§3）。',
    '- **前提声明**：**多轮全绿的前提是 `projects/` 目录结构在快照窗口内稳定**；\n  若并发剧烈到**非基线**文件在复核期消失数 > 16，本用例会**主动判负**（§3）。\n  注意：**旧账本文件的消失不受此上限豁免** —— 基线成员消失**一律判负**（F1）。',
  ],
  [
    '- 全量回归 5 个失败属另一会话在途工作，非本任务引入，本报告不代为修复。',
    '- 全量回归 **12 个**失败属另一会话在途工作（**隔离复现**证明与本次返工无因果关系，§9），\n  非本任务引入，本报告不代为修复。\n\n### P2-010 轮（F1 ~ F6）结论\n\n- **F1 关闭**：引入**权威旧账本基线集合**（P2-001 的 `baseline-hashes.txt`，**48** 文件 / **12** 项目目录，\n  只读）。复核由「两类」改为**三类**：基线成员消失 ⇒ **无条件判负**；非基线并发消失 ⇒ 受上限约束。\n  **终审 Captain 的复现场景已封**：真删 `projects/workbench-v09/tasks.json` → 旧实现 **66/66 exit=0 绿灯**，\n  新实现**判负**（用真实基线集合在临时根复现，实验 1）。\n- **F2 关闭**：删去「400+ 个账本文件」与「任何破坏都表现为内容变化」两句**假断言**，\n  并写明它们**为何为假**；`VANISHED_ABS_LIMIT` 的真实语义重述为「仅用于识别环境剧烈变动，\n  **不承担**识别旧账本是否被破坏」。\n- **F3 关闭**：具名判据 `classifyVanished(files, baselineSet)`，`baselineLost` 与 `concurrentGone`\n  **分别计数、分别断言**。\n- **F4 关闭**：证据条数 / 节点数 / 字节数加**采集时点限定**，字节数单列并注明「非不变量、不作验收判据」。\n- **F5 关闭**：新增 `UNKNOWN_REASON_REQUIRED` 回归用例（7 个场景，含 patch 路径）。\n- **F6 关闭**：夹具目录名改为 `zz-fixture-tmp-*`，与真实项目目录名**永不相交**。\n- **两条硬要求同时成立的实测数据**：实验 1（删基线文件）**判负** ✅；\n  实验 2（删 16 个非基线文件）**不假红** ✅；二者用**同一套** `verifyLedgerIntegrity()`\n  与**同一份**真实基线集合。脚本 `reports/p2-010-reverse-experiments.mjs`，exit=0。\n- **稳定性**：**连续 9 轮全绿**（5 轮真实并发压力 + 4 轮串行），每轮 68/68/0、exit=0。\n- **硬边界**：3 个被测实现 sha256 **逐字 MATCH**；48 个基线账本**缺失 0**、\n  **可归因改动 0**；探针目录残留 **0**。\n- **未发现被测实现缺陷**；本轮未删任何用例、未跳过任何用例。',
  ],
]

let applied = 0
for (const [a, b] of reps) {
  if (!t.includes(a)) { console.log('NOT FOUND:', a.slice(0, 60)); continue }
  t = t.split(a).join(b)
  applied += 1
}
writeFileSync(f, t, 'utf8')
console.log('applied', applied)
