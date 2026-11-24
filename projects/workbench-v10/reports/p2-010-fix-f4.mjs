import { readFileSync, writeFileSync } from 'node:fs'

const f = 'projects/workbench-v10/artifacts/P2-005-acceptance.md'
let t = readFileSync(f, 'utf8')

const reps = [
  // 136：说明段 —— 加采集时点限定
  [
    '> 全文共 **210 条**证据，覆盖 **16 个节点**（14 条用例 + `__r5_guard__` + `__evidence__`），\n> 证据文本 **12868 字节**。',
    '> 全文共 **210 条**证据，覆盖 **16 个节点**（14 条用例 + `__r5_guard__` + `__evidence__`），\n> 证据文本 **12868 字节**。\n>\n> **F4 更正（采集时点限定）**：上面这三个数字（条数 / 节点数 / 字节数）是\n> **某一次采集（capture）当时的实测值**，不是恒定不变量 —— 证据文本是**用例运行时\n> 现场产生**的，条数会随新增证据项变化、字节数会随证据文本内容变化。\n> 本报告引用的是 **P2-008 轮**（t7/t9）的采集结果；**P2-010 轮**的证据项已增加\n> （新增基线集合相关条目与 T2-01-B 变异体条目），因此**当前**重跑得到的字节数\n> **不等于** 12868。需要当前值请用下方「复算命令」重新采集，不要以本表为准。',
  ],
  // 629：表格行 —— 加采集时点限定
  [
    '| 证据文本字节数 | 12868 |',
    '| 证据文本字节数（**P2-008 轮采集时的值**；证据为运行时现场产生，重跑即变，当前值以复算命令为准） | 12868 |',
  ],
  // 775：复算表 —— 把字节数移出「可复算数字」并加限定
  [
    '| 证据条数 210 / 节点数 16 / 字节数 12868 | `node projects/workbench-v10/reports/p2-008-capture-evidence.mjs projects/workbench-v10/reports/p2-008-evidence.txt projects/workbench-v10/reports/p2-008-evidence-summary.json` |',
    '| 证据条数 / 节点数（**P2-008 轮采集时**为 210 / 16；P2-010 轮已增加基线与 T2-01-B 条目，重跑即变） | `node projects/workbench-v10/reports/p2-008-capture-evidence.mjs projects/workbench-v10/reports/p2-008-evidence.txt projects/workbench-v10/reports/p2-008-evidence-summary.json` |\n| 证据文本字节数（**采集时点值，非不变量**；P2-008 轮为 12868，证据文本随每次运行变化，重跑即变 —— **不作为验收判据**） | 同上（重新采集后读 summary） |',
  ],
]

for (const [a, b] of reps) {
  if (!t.includes(a)) {
    console.log('NOT FOUND:', JSON.stringify(a.slice(0, 60)))
    continue
  }
  t = t.split(a).join(b)
  console.log('ok:', JSON.stringify(b.slice(0, 60)))
}
writeFileSync(f, t, 'utf8')
console.log('done')
