import { readFileSync, writeFileSync } from 'node:fs'

const f = 'projects/workbench-v10/artifacts/P2-005-acceptance.md'
let t = readFileSync(f, 'utf8')

const reps = [
  [
    '而套件仍然 66/66 全绿。这证明本轮的绿灯不是「因为没看见并发」，而是「看见了、并且正确归因」。',
    '而套件仍然 66/66 全绿（**t9 轮节点数**；P2-010 轮为 68/68）。这证明本轮的绿灯不是「因为没看见并发」，而是「看见了、并且正确归因」。',
  ],
  [
    '最终修复后连续 **5 次运行全部 66/66、exit=0**（`reports/p2-008-phaseB-run1..5.txt`）。',
    '最终修复后连续 **5 次运行全部 66/66、exit=0**（`reports/p2-008-phaseB-run1..5.txt`；**t9 轮节点数**，P2-010 轮为 68/68，见 §2.1）。',
  ],
  [
    '4 文件命令的原始输出。5 次全部 66/66。其中一次的真实工作区快照为',
    '4 文件命令的原始输出。5 次全部 66/66（**t9 轮节点数**）。其中一次的真实工作区快照为',
  ],
  [
    '> 全文共 **210 条**证据，覆盖 **16 个节点**（14 条用例 + `__r5_guard__` + `__evidence__`），\n> 证据文本 **12868 字节**。',
    '> **P2-008 轮（t9）**采集时：全文共 **210 条**证据，覆盖 **16 个节点**（14 条用例 + `__r5_guard__` + `__evidence__`），\n> 证据文本 **12868 字节**。',
  ],
]

let applied = 0
for (const [a, b] of reps) {
  if (!t.includes(a)) { console.log('NOT FOUND:', a.slice(0, 50)); continue }
  t = t.split(a).join(b)
  applied += 1
}
writeFileSync(f, t, 'utf8')
console.log('applied', applied)
