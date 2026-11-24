import { readFileSync, writeFileSync } from 'node:fs'

const f = 'projects/workbench-v10/artifacts/P2-005-acceptance.md'
let t = readFileSync(f, 'utf8')

const anchor = '**压力写入器的形态**'
if (!t.includes(anchor)) {
  console.log('ANCHOR NOT FOUND')
} else {
  const add = `
**另加 4 轮「无并发压力」的连续串行运行**（同一验收命令，不开压力写入器）：

| 轮次 | tests | pass | fail | skipped | exit | 结论 |
| --- | --- | --- | --- | --- | --- | --- |
| 第 1 轮 | 68 | 68 | 0 | 0 | 0 | **PASS** |
| 第 2 轮 | 68 | 68 | 0 | 0 | 0 | **PASS** |
| 第 3 轮 | 68 | 68 | 0 | 0 | 0 | **PASS** |
| 第 4 轮 | 68 | 68 | 0 | 0 | 0 | **PASS** |

⇒ **P2-010 轮合计连续 9 轮全绿**（5 轮真实并发压力 + 4 轮串行），
每轮均 **68 tests / 68 pass / 0 fail / 0 skipped、exit=0**。

**压力写入器的形态**`
  t = t.replace(anchor, add)
  writeFileSync(f, t, 'utf8')
  console.log('ok')
}
