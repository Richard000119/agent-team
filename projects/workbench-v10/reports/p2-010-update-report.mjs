// P2-010 报告更新：把过期的计数/断言改成当前实测值，并新增 P2-010 章节。
//
// 所有数字都来自本轮实测（见 p2-010-*.txt / *-out.txt），不做人工臆测。
import { readFileSync, writeFileSync } from 'node:fs'

const f = 'projects/workbench-v10/artifacts/P2-005-acceptance.md'
let t = readFileSync(f, 'utf8')

const reps = [
  // ---- 头部元信息 ----
  [
    '# P2-005 · 阶段二验收用例自动化（T2-01 ~ T2-14）· R2 返工版\n\n- 任务：P2-008（团队任务 **t9**，`attempt_id=01b4f4ab-54a3-4b19-b65d-f24a780906d2`）',
    '# P2-005 · 阶段二验收用例自动化（T2-01 ~ T2-14）· R3 返工版（P2-010）\n\n- **本轮任务**：P2-010（团队任务 **t11**，`attempt_id=d5b2a580-4851-4a30-b8d2-2912aca30aa3`）\n- 前序轮次：P2-008（团队任务 **t9**，`attempt_id=01b4f4ab-54a3-4b19-b65d-f24a780906d2`）',
  ],
  [
    '- 执行：qa-tester-m3，2026-11-23 20:00 ~ 21:35 (+08:00)',
    '- 执行：qa-tester-m3，t9 轮 2026-11-23 20:00 ~ 21:35 (+08:00)；**t11（P2-010）轮 2026-11-24 09:18 ~ 10:10 (+08:00)**',
  ],
  [
    '- 本轮返工依据：`projects/workbench-v10/reports/P2-006-review.md` §9 的 **D-1 / D-2 / D-3 / D-4**（复审结论 = rejected）',
    '- t9 轮返工依据：`projects/workbench-v10/reports/P2-006-review.md` §9 的 **D-1 / D-2 / D-3 / D-4**（复审结论 = rejected）\n- **t11（P2-010）轮返工依据**：终审 `projects/workbench-v10/reports/P2-009-final-review.md`（结论 = rejected）的 **F1 ~ F6**（见 §1.5）',
  ],
  [
    '- **实测结论：通过 14 / 失败 0**（测试节点 16 = 14 条用例 + `__r5_guard__` + `__evidence__`）\n- **稳定性证明：5 轮连续 66/66、exit=0，且 5 轮全部在真实 `projects/` 并发写入下运行**（见 §2）',
    '- **实测结论：通过 14 / 失败 0**；`acceptance-v2.test.js` 共 **17** 个测试节点\n  （**15** 条验收用例 = T2-01 ~ T2-14 + **T2-01-B 变异体**（P2-010 新增）+ `__r5_guard__` + `__evidence__`）\n- **验收命令实测：68 tests / 68 pass / 0 fail / 0 skipped**（exit=0）\n  （66 → 68：+1 = T2-01-B 变异体，+1 = relation-store 的 `UNKNOWN_REASON_REQUIRED` 回归用例（F5））\n- **稳定性证明：5 轮连续 68/68、exit=0，且 5 轮全部在真实 `projects/` 并发写入下运行**（见 §2）',
  ],

  // ---- §0 计数说明 ----
  [
    '这是 Captain 指定的验收命令。本轮实测：**66 tests / 66 pass / 0 fail / 0 skipped**（exit=0）。\n\n> 计数说明：66 = 模块套件 50（relation-store 19 + project-identity 16 + legacy-adapters 15）\n> + `acceptance-v2.test.js` 16（14 条验收用例 + `__r5_guard__` + `__evidence__`）。',
    '这是 Captain 指定的验收命令。本轮实测：**68 tests / 68 pass / 0 fail / 0 skipped**（exit=0）。\n\n> 计数说明：68 = 模块套件 51（relation-store **20** + project-identity 16 + legacy-adapters 15）\n> + `acceptance-v2.test.js` **17**（**15** 条验收用例 = T2-01 ~ T2-14 + **T2-01-B 变异体**\n> + `__r5_guard__` + `__evidence__`）。\n>\n> **P2-010 相对 t9 轮的新增节点（2 个）**：\n>  ① `T2-01-B 变异体：删除基线内的旧账本文件必须判负；删除非基线文件不得假红`\n>     —— 验收用例文件里的**新测试节点**；\n>  ② `modelRoute 缺 provider/model 时必须附 unknownReason（UNKNOWN_REASON_REQUIRED）`\n>     —— relation-store 套件里的**新回归用例**（F5；终审指出该行为虽已实测正确，\n>     但仓库内无回归守着）。\n>\n> **F6 变更**：`acceptance-v2.test.js` 的夹具目录名由 `proj-alpha` / `proj-beta` / `proj-gamma`\n> 改为 `zz-fixture-tmp-a` / `zz-fixture-tmp-b` / `zz-fixture-tmp-c`（带保留前缀，\n> 与真实项目目录名**永不相交**，消除撞车可能）。',
  ],

  // ---- §2 稳定性轮次表 ----
  [
    '| 第 1 轮 | 66 | 66 | 0 | 0 | 0 | 0 / 8 / 12 | **0** | **0** | `reports/p2-008-stability-round1.txt` |\n| 第 2 轮 | 66 | 66 | 0 | 0 | 0 | 见原文件 | **0** | **0** | `reports/p2-008-stability-round2.txt` |\n| 第 3 轮 | 66 | 66 | 0 | 0 | 0 | 0 / 4 / 12 | **0** | **0** | `reports/p2-008-stability-round3.txt` |\n| 第 4 轮 | 66 | 66 | 0 | 0 | 0 | 见原文件 | **0** | **0** | `reports/p2-008-stability-round4.txt` |\n| 第 5 轮 | 66 | 66 | 0 | 0 | 0 | 1 / 0 / 8 | **0** | **0** | `reports/p2-008-stability-round5.txt` |',
    '> **P2-010 轮的稳定性数据另见 §2.1**（本轮新增：5 轮并发压力实测，全部 68/68）。\n> 下表是 **t9 轮（P2-008）** 的原始数据，保留以便对照 —— 计数为 66 是因为那是当时的节点数。\n\n| 第 1 轮 | 66 | 66 | 0 | 0 | 0 | 0 / 8 / 12 | **0** | **0** | `reports/p2-008-stability-round1.txt` |\n| 第 2 轮 | 66 | 66 | 0 | 0 | 0 | 见原文件 | **0** | **0** | `reports/p2-008-stability-round2.txt` |\n| 第 3 轮 | 66 | 66 | 0 | 0 | 0 | 0 / 4 / 12 | **0** | **0** | `reports/p2-008-stability-round3.txt` |\n| 第 4 轮 | 66 | 66 | 0 | 0 | 0 | 见原文件 | **0** | **0** | `reports/p2-008-stability-round4.txt` |\n| 第 5 轮 | 66 | 66 | 0 | 0 | 0 | 1 / 0 / 8 | **0** | **0** | `reports/p2-008-stability-round5.txt` |',
  ],

  // ---- §8 交付物清单里的节点数 ----
  [
    '| `plugin/dsh-agent-team/test/acceptance-v2.test.js` | 14 条用例 + `__evidence__` + `__r5_guard__`（16 个测试节点） |',
    '| `plugin/dsh-agent-team/test/acceptance-v2.test.js` | **15** 条用例（T2-01 ~ T2-14 + T2-01-B 变异体）+ `__evidence__` + `__r5_guard__`（**17** 个测试节点） |',
  ],
  [
    '| `projects/workbench-v10/reports/p2-008-evidence.txt` | **210 条**实测证据（16 个节点，程序统计） |',
    '| `projects/workbench-v10/reports/p2-008-evidence.txt` | **210 条**实测证据（16 个节点，**P2-008 轮**程序统计；P2-010 轮实测为 **231 条 / 17 节点 / 13813 字节**，见 §2.1） |',
  ],
  [
    '| `projects/workbench-v10/reports/p2-008-stability-round1..5.txt` | **5 轮**原始输出（每轮 66/66/0，exit=0，**均在真实 `projects/` 并发写入下**） |',
    '| `projects/workbench-v10/reports/p2-008-stability-round1..5.txt` | **5 轮**原始输出（每轮 66/66/0，exit=0，**均在真实 `projects/` 并发写入下**）—— t9 轮数据 |\n| `projects/workbench-v10/reports/p2-010-concurrency-proof-out.txt` | **P2-010 轮 5 轮**并发压力原始输出（每轮 **68/68/0**，exit=0，压力目录合计 14764、残留 0） |',
  ],

  // ---- §10 结论 ----
  [
    '本任务的验收命令 4 文件 **66/66**，其中 5 轮全部在真实并发下通过（§2）。',
    '本任务的验收命令 4 文件 **68/68**（P2-010 轮），其中 5 轮全部在真实并发下通过（§2.1）。',
  ],
  [
    '- 真实并发：5 轮 66/66（压力写入器实际创建 12404 个目录，残留 0）；',
    '- 真实并发：**P2-010 轮 5 轮 68/68**（压力写入器实际创建 **14764** 个目录，残留 **0**）；\n  t9 轮为 5 轮 66/66（压力写入器实际创建 12404 个目录，残留 0）；',
  ],
  [
    '- **稳定性：5 轮连续 66/66、exit=0，且 5 轮全部在真实 `projects/` 并发写入下跑通**，',
    '- **稳定性：P2-010 轮 5 轮连续 68/68、exit=0，且 5 轮全部在真实 `projects/` 并发写入下跑通**，',
  ],
]

let applied = 0
let missed = 0
for (const [a, b] of reps) {
  if (!t.includes(a)) {
    console.log('NOT FOUND:', JSON.stringify(a.slice(0, 70)))
    missed += 1
    continue
  }
  t = t.split(a).join(b)
  applied += 1
}
writeFileSync(f, t, 'utf8')
console.log(`applied=${applied} missed=${missed}`)
