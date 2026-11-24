import { readFileSync, writeFileSync } from 'node:fs'

const f = 'projects/workbench-v10/artifacts/P2-005-acceptance.md'
let t = readFileSync(f, 'utf8')

const reps = []

// ── 头部 ───────────────────────────────────────────────────────────────
reps.push([
  '# P2-005 · 阶段二验收用例自动化（T2-01 ~ T2-14）· R3 返工版（P2-010）\n\n- **本轮任务**：P2-010（团队任务 **t11**，`attempt_id=d5b2a580-4851-4a30-b8d2-2912aca30aa3`）',
  '# P2-005 · 阶段二验收用例自动化（T2-01 ~ T2-14）· R4 返工版（P2-011）\n\n- **本轮任务**：P2-011（团队任务 **t12**，`attempt_id=709f061e-be93-4539-a042-9732a2988807`）\n- **前一轮**：P2-010（团队任务 **t11**，`attempt_id=d5b2a580-4851-4a30-b8d2-2912aca30aa3`）',
])
reps.push([
  '- 执行：qa-tester-m3，t9 轮 2026-11-23 20:00 ~ 21:35 (+08:00)；**t11（P2-010）轮 2026-11-24 09:18 ~ 10:10 (+08:00)**',
  '- 执行：qa-tester-m3，t9 轮 2026-11-23 20:00 ~ 21:35 (+08:00)；t11（P2-010）轮 2026-11-24 09:18 ~ 10:10 (+08:00)；**t12（P2-011）轮 2026-11-24 09:52 ~ 10:20 (+08:00)**',
])
reps.push([
  '- **实测结论：通过 14 / 失败 0**；`acceptance-v2.test.js` 共 **17** 个测试节点\n  （**15** 条验收用例 = T2-01 ~ T2-14 + **T2-01-B 变异体**（P2-010 新增）+ `__r5_guard__` + `__evidence__`）\n- **验收命令实测：68 tests / 68 pass / 0 fail / 0 skipped**（exit=0）\n  （66 → 68：+1 = T2-01-B 变异体，+1 = relation-store 的 `UNKNOWN_REASON_REQUIRED` 回归用例（F5））',
  '- **实测结论：通过 14 / 失败 0**；`acceptance-v2.test.js` 共 **18** 个测试节点\n  （**16** 条验收用例 = T2-01 ~ T2-14 + **T2-01-B 变异体**（P2-010）+ **T2-01-C 变异体**（P2-011 新增）\n  + `__r5_guard__` + `__evidence__`）\n- **验收命令实测：69 tests / 69 pass / 0 fail / 0 skipped**（exit=0）\n  （66 → 68 → 69：+1 = T2-01-B 变异体，+1 = relation-store 的 `UNKNOWN_REASON_REQUIRED` 回归用例（F5），\n  +1 = **T2-01-C 变异体**（P2-011））',
])
reps.push([
  '- **稳定性证明：5 轮连续 68/68、exit=0，且 5 轮全部在真实 `projects/` 并发写入下运行**（见 §2）',
  '- **稳定性证明：P2-011 轮连续 9 轮全绿（5 轮真实 `projects/` 并发压力 + 4 轮串行），每轮 69/69、exit=0**（见 §2.2）',
])

// ── §0 计数 ────────────────────────────────────────────────────────────
reps.push([
  '这是 Captain 指定的验收命令。本轮实测：**68 tests / 68 pass / 0 fail / 0 skipped**（exit=0）。\n\n> 计数说明：68 = 模块套件 51（relation-store **20** + project-identity 16 + legacy-adapters 15）\n> + `acceptance-v2.test.js` **17**（**15** 条验收用例 = T2-01 ~ T2-14 + **T2-01-B 变异体**\n> + `__r5_guard__` + `__evidence__`）。',
  '这是 Captain 指定的验收命令。本轮实测：**69 tests / 69 pass / 0 fail / 0 skipped**（exit=0）。\n\n> 计数说明：69 = 模块套件 51（relation-store **20** + project-identity 16 + legacy-adapters 15）\n> + `acceptance-v2.test.js` **18**（**16** 条验收用例 = T2-01 ~ T2-14 + **T2-01-B 变异体**\n> + **T2-01-C 变异体** + `__r5_guard__` + `__evidence__`）。',
])
reps.push([
  '>  **F6 变更**：`acceptance-v2.test.js` 的夹具目录名由 `proj-alpha` / `proj-beta` / `proj-gamma`\n> 改为 `zz-fixture-tmp-a` / `zz-fixture-tmp-b` / `zz-fixture-tmp-c`（带保留前缀，\n> 与真实项目目录名**永不相交**，消除撞车可能）。',
  '>  **F6 变更**：`acceptance-v2.test.js` 的夹具目录名由 `proj-alpha` / `proj-beta` / `proj-gamma`\n> 改为 `zz-fixture-tmp-a` / `zz-fixture-tmp-b` / `zz-fixture-tmp-c`（带保留前缀，\n> 与真实项目目录名**永不相交**，消除撞车可能）。\n>\n> **P2-011 轮新增节点**：\n>  ③ `T2-01-C 变异体：基线内文件在快照时即缺失必须判负（测前已被删的形态）`\n>     —— 直接覆盖 Captain 独立复现出的那个漏洞形态。',
])

let applied = 0
for (const [a, b] of reps) {
  if (!t.includes(a)) { console.log('NOT FOUND:', a.slice(0, 60)); continue }
  t = t.split(a).join(b)
  applied += 1
}
writeFileSync(f, t, 'utf8')
console.log('applied', applied, 'of', reps.length)
