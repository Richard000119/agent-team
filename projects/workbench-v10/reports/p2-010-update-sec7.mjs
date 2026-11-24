import { readFileSync, writeFileSync } from 'node:fs'

const f = 'projects/workbench-v10/artifacts/P2-005-acceptance.md'
let t = readFileSync(f, 'utf8')

const reps = [
  [
    '| 不修改任何 `projects/**/tasks.json` / `project.json` / `goal.md` / `events.jsonl` | ✅ | `__r5_guard__` 全树指纹：**可归因 = 0**、**落在套件可写范围 = 0**（并发压力下分别 0 / 0，共 5 轮）；压力写入器只创建/删除 `projects/p2-008-stress-*` 目录，**不触碰任何既有项目的账本** |',
    '| 不修改任何 `projects/**/tasks.json` / `project.json` / `goal.md` / `events.jsonl` | ✅ | `__r5_guard__` 全树指纹：**可归因 = 0**、**落在套件可写范围 = 0**（并发压力下分别 0 / 0，共 5 轮）；压力写入器只创建/删除 `projects/p2-008-stress-*` 目录，**不触碰任何既有项目的账本** |\n| **P2-010 轮**：同一约束 | ✅ | 硬边界自检（`reports/p2-010-hardbound-check.mjs`）：48 个基线账本文件**缺失 0**、**可归因于本轮的改动 0**；3 个被测实现文件 sha256 **逐字 MATCH**（见 §2.1）。P2-010 轮压力写入器前缀为 `p2010-stress-`，创建 **14764** 个、**残留 0** 个 |',
  ],
  [
    '| **不得在真实 `projects/` 下创建探针目录**（上一轮复审的违规项） | ✅ 已修复并登记 | 本轮**唯一**在真实 `projects/` 下创建目录的是 D-1 并发复现压力写入器，目录名前缀固定为 `p2-008-stress-`；退出前逐个核对**绝对路径**（必须在 `projects/` 之内 **且** 目录名带该前缀）后删除；实测创建 **12404** 个、**残留 0** 个。影响范围登记见 §2 |',
    '| **不得在真实 `projects/` 下创建探针目录**（上一轮复审的违规项） | ✅ 已修复并登记 | t9 轮：本轮**唯一**在真实 `projects/` 下创建目录的是 D-1 并发复现压力写入器，目录名前缀固定为 `p2-008-stress-`；退出前逐个核对**绝对路径**（必须在 `projects/` 之内 **且** 目录名带该前缀）后删除；实测创建 **12404** 个、**残留 0** 个。影响范围登记见 §2 |\n| 同上（P2-010 轮） | ✅ | 压力写入器前缀改为 `p2010-stress-`（与 t9 轮前缀**不同**，便于区分归属）；退出前逐个核对绝对路径（必须在 `projects/` 之内 **且** 带该前缀）后删除；实测创建 **14764** 个、**残留 0** 个（§2.1）。**终审要求的「不得删除或改写真实旧账本」**：本轮**从未**删除任何真实账本 —— 验证「删基线文件 → 判负」一律在**临时根**里做，用**可注入的基线集合**（`verifyLedgerIntegrity({root, baselineSet, ...})`） |',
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
