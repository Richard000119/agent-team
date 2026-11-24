import { readFileSync, writeFileSync } from 'node:fs'

const f = 'projects/workbench-v10/artifacts/P2-005-acceptance.md'
let t = readFileSync(f, 'utf8')

let n = 0
function rep(a, b) {
  if (!t.includes(a)) { console.log('NOT FOUND:', a.slice(0, 70).replace(/\n/g, '\\n')); return }
  t = t.split(a).join(b); n += 1
}

// ── §10 结论：追加 P2-011 轮结论块 ──────────────────────────────────────
const P2011 = `
### P2-011 轮（F1-G1 ~ F1-G5）结论

> **先说清楚**：P2-010 轮声称「F1 已关闭」是**不成立**的。Captain 用与终审相同的
> 手法独立复现（真删 \`projects/workbench-v09/tasks.json\` 11094 字节 → 完整验收命令
> 仍 \`68/68 exit=0\` 绿灯），证明真实守门路径上**没有**生效。本轮如实按「未关闭」处理。

- **F1-G1 关闭**：夹具新增具名判据 \`classifyMissingFromSnapshot(snapshot, baselineSet)\`
  —— **反向**核对基线集合（基线里的每个路径都**应当**出现在快照里），缺席者 =
  \`baselineMissing\` = **破坏**。\`verifyLedgerIntegrity()\` 内部据此抛
  「旧账本基线内的文件缺失（破坏，必须判负）」，消息含**具体路径**。
  与 \`baselineLost\`（复核窗口内消失）是**两个不同来源**，计数与明细**分开记录**。
- **F1-G2 关闭**：真实工作区守门的**内联复核循环整段删除**，改为直接调用夹具的
  \`verifyLedgerIntegrity()\`。真实守门与 T2-01-B / T2-01-C 两个变异体**调用同一个函数对象**。
  由 \`reports/p2-011-same-code-path-proof.mjs\` 静态核验（真实守门段已无内联
  \`sha256File\` / \`ENOENT\` 捕获，剥注释后比对）—— **8/8 通过**。
- **F1-G3 关闭**：新增测试节点 **T2-01-C**「基线内文件在快照时即缺失必须判负」，
  在**临时根**里造出与真实场景同构的形状（快照① → 构造基线集合 → 删文件 → 快照②
  → 快照②里已无该文件）。另设**对照**（另开基线完好的干净根，只删非基线文件）断言**不假红**。
- **F1-G4 关闭**：三组（实为四组）双向实验全部实测通过，见 §1.6 的「双向实验数据」表。
- **F1-G5 关闭**：本节与 §1.6、§4 如实登记本轮情况（含 Captain 的复现过程与结果、
  P2-010 轮为何没关住、本轮自己的一次失败）。

**最关键的一条证据（端到端，不是只跑判据函数）**：

\`reports/p2-011-e2e.mjs\` —— 复制整个工作区到临时根 → 在临时根里删掉
\`projects/workbench-v09/tasks.json\`（**11094 字节**，与 Captain 删的同一个文件）→
在临时根里跑**完全相同的验收命令** → **\`tests=69 pass=68 fail=1 exit=1\`（红灯）**，
判负消息命中「**旧账本基线内的文件缺失**」。
脚本结束时校验真实文件：\`exists=true bytes=11094 sha256=8906961c…c9bad9\` —— **完好**。

> **对照**：同一场景在 P2-011 轮之前是 \`68/68 exit=0\` 绿灯，现在是 \`69/68 fail=1 exit=1\` 红灯。
> 终审硬约束「不得删除或改写真实旧账本文件」**全程守住**（被删的是临时根副本）。

- **稳定性**：**连续 9 轮全绿**（**5 轮真实 \`projects/\` 并发压力** + 4 轮串行），
  每轮 **69/69/0**、exit=0。压力写入器合计创建 **11072** 个目录、**残留 0**。
- **硬边界**：3 个被测实现 sha256 **逐字 MATCH**；48 个基线账本**缺失 0**、
  **可归因改动 0**；探针目录残留 **0**；真实 \`projects/\` 仍为 **12** 个目录。
- **本轮自己的一次失败**：T2-01-C 的对照子场景第一版复用了**已受损**的临时根，
  导致「不假红」断言失败（实际报「旧账本基线内的文件缺失」——那是**正确**的判负，
  是我的对照设计没有区分力）。**改测试不改判据**，对照另开干净根后通过。已登记于 §4。
- **未发现被测实现缺陷**；本轮未删任何用例、未跳过任何用例。

### 交付物清单（P2-011 轮 / t12 改动）

| 文件 | 改动 |
| --- | --- |
| \`plugin/dsh-agent-team/test/acceptance-v2-fixtures.mjs\` | **修改（F1-G1 / F1-G2）**：① 新增具名判据 \`classifyMissingFromSnapshot(snapshot, baselineSet)\`（反向核对基线集合，返回缺席路径，已排序）；② \`verifyLedgerIntegrity()\` 内部新增 \`baselineMissing\` 判据并抛「旧账本基线内的文件缺失（破坏，必须判负）」，返回值新增 \`baselineMissing\` 字段；③ 判定由三条补成四条 |
| \`plugin/dsh-agent-team/test/acceptance-v2.test.js\` | **修改（F1-G1 / F1-G2 / F1-G3）**：① **真实工作区守门的内联复核循环整段删除**，改为直接调用 \`verifyLedgerIntegrity()\`（与变异体共用同一份判据代码）；② 新增 \`baselineMissing\` 断言与证据记录；③ **新增 T2-01-C 变异体测试节点**（含 4 条断言与一条独立对照） |
| \`plugin/dsh-agent-team/test/relation-store.test.js\` | **未改动**（P2-011 轮不需要动） |
| \`plugin/dsh-agent-team/test/acceptance-v2-doubles.mjs\` | **未改动** |
| \`projects/workbench-v10/artifacts/P2-005-acceptance.md\` | 本报告（新增 §1.6 P2-011 专节、T2-01-C 节；更新 §0/§3/§4/§9/§10） |
| \`projects/workbench-v10/reports/p2-011-*\` | **新增 8 个文件**：反向实验脚本与输出、真实守门证明脚本与输出、端到端复现脚本与输出、同代码路径证明脚本与输出、并发压力脚本与输出、报告更新脚本等 |
| \`projects/workbench-v10/reports/p2-010-hardbound-check.mjs\` | **修改（证据脚本）**：探针残留检查增加 \`p2011-stress-*\` 前缀（本轮压力写入器换了前缀，便于区分归属）。**不涉及被测实现** |

**未改动**（硬边界，sha256 已逐文件核对，见 §1.6）：\`src/relation-store.js\`、
\`src/legacy-adapters.js\`、\`src/project-identity.js\`、\`src/index.js\`、
\`src/management.js\`、\`src/manager-store.js\`、\`src/client.js\`、\`lib/client.js\`、
\`package.json\`，以及任何 \`projects/**/{tasks.json,project.json,goal.md,events.jsonl}\`
`

const anchor = '\n### 交付物清单（P2-010 轮 / t11 改动）'
if (!t.includes(anchor)) {
  console.log('deliverables anchor NOT FOUND')
} else {
  t = t.replace(anchor, P2011 + anchor)
  n += 1
}

// ── §7 硬边界表：补 P2-011 轮行 ────────────────────────────────────────
rep(
  '| 同上（P2-010 轮） | ✅ | 压力写入器前缀改为 `p2010-stress-`（与 t9 轮前缀**不同**，便于区分归属）；退出前逐个核对绝对路径（必须在 `projects/` 之内 **且** 带该前缀）后删除；实测创建 **14764** 个、**残留 0** 个（§2.1）。**终审要求的「不得删除或改写真实旧账本」**：本轮**从未**删除任何真实账本 —— 验证「删基线文件 → 判负」一律在**临时根**里做，用**可注入的基线集合**（`verifyLedgerIntegrity({root, baselineSet, ...})`） |',
  '| 同上（P2-010 轮） | ✅ | 压力写入器前缀改为 `p2010-stress-`（与 t9 轮前缀**不同**，便于区分归属）；退出前逐个核对绝对路径（必须在 `projects/` 之内 **且** 带该前缀）后删除；实测创建 **14764** 个、**残留 0** 个（§2.1）。**终审要求的「不得删除或改写真实旧账本」**：本轮**从未**删除任何真实账本 —— 验证「删基线文件 → 判负」一律在**临时根**里做，用**可注入的基线集合**（`verifyLedgerIntegrity({root, baselineSet, ...})`） |\n' +
  '| 同上（**P2-011 轮**） | ✅ | 压力写入器前缀 `p2011-stress-`（与前两轮**都不同**）；退出前逐个核对绝对路径后删除；实测创建 **11072** 个、**残留 0** 个（§1.6）。硬边界自检（`reports/p2-010-hardbound-check.mjs --since=2026-11-24T09:50:00.000+08:00`）扩展了 \`p2011-stress-*\` 残留检查，实测残留 **0**。**终审要求的「不得删除或改写真实旧账本」**：本轮**从未**删除任何真实账本 —— 端到端复现（`reports/p2-011-e2e.mjs`）把**整个工作区复制到临时根**后，在**副本**里删掉 \`projects/workbench-v09/tasks.json\`（11094 字节）再跑完整验收命令，判负；脚本结束时校验真实文件 \`sha256=8906961c…c9bad9\` **完好** |',
)

// ── §8 证据文件清单：补 P2-011 轮 ──────────────────────────────────────
rep(
  '| `projects/workbench-v10/reports/p2-010-concurrency-proof-out.txt` | **P2-010 轮 5 轮**并发压力原始输出（每轮 **68/68/0**，exit=0，压力目录合计 14764、残留 0） |',
  '| `projects/workbench-v10/reports/p2-010-concurrency-proof-out.txt` | **P2-010 轮 5 轮**并发压力原始输出（每轮 **68/68/0**，exit=0，压力目录合计 14764、残留 0） |\n' +
  '| `projects/workbench-v10/reports/p2-011-reverse-experiments.mjs` / `-out.txt` | **P2-011 轮**双向实验脚本与输出（用**真实** 48 文件基线集合，临时根内做）：(a) 快照时缺失 → 判负、(b) 复核窗口内消失 → 判负、(c) 非基线 16 个 → 不假红、(d) 非基线 17 个 → 超上限判负。**4/4 通过**，exit=0 |\n' +
  '| `projects/workbench-v10/reports/p2-011-real-guard-proof.mjs` / `-out.txt` | **P2-011 轮**真实守门路径独立证明：未受损副本**不判负**、删基线文件后**判负**、真实受害文件**完好**。**3/3 通过**，exit=0 |\n' +
  '| `projects/workbench-v10/reports/p2-011-e2e.mjs` / `-out.txt` | **P2-011 轮**端到端复现（**最关键**）：工作区副本里删掉 \`projects/workbench-v09/tasks.json\`（11094 字节）→ 跑**完全相同的验收命令** → **69/68 fail=1 exit=1 红灯**，消息命中「旧账本基线内的文件缺失」；真实文件 sha256 校验完好 |\n' +
  '| `projects/workbench-v10/reports/p2-011-same-code-path-proof.mjs` / `-out.txt` | **P2-011 轮**共用性证明（F1-G4）：真实守门段调用 \`verifyLedgerIntegrity\`、已无内联 \`sha256File\`/\`ENOENT\` 捕获（剥注释后比对）、变异体调用同一函数。**8/8 通过**，exit=0 |\n' +
  '| `projects/workbench-v10/reports/p2-011-concurrency-proof.mjs` / `-out.txt` | **P2-011 轮 5 轮**真实并发压力原始输出（每轮 **69/69/0**，exit=0，压力目录合计 **11072**、残留 **0**） |',
)

writeFileSync(f, t, 'utf8')
console.log('applied', n, 'replacements')
