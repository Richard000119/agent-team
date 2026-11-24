import { readFileSync, writeFileSync } from 'node:fs'

const f = 'projects/workbench-v10/artifacts/P2-005-acceptance.md'
let t = readFileSync(f, 'utf8')

const SEC = `
### 2.2 P2-011 轮稳定性实测（5 轮真实并发压力 + 4 轮串行 = **连续 9 轮全绿**）

> 本节是**当前最新**一轮的稳定性数据。§2 / §2.1 是 t9 轮 / P2-010 轮的**历史**数据。

**验收命令**（每轮都是这 4 个文件）：

\`\`\`
cd plugin/dsh-agent-team && node --test test/project-identity.test.js test/relation-store.test.js test/legacy-adapters.test.js test/acceptance-v2.test.js
\`\`\`

| 轮次 | 类型 | tests | pass | fail | skipped | exit | 压力目录创建 | 残留 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 真实 \`projects/\` 并发压力 | 69 | 69 | 0 | 0 | 0 | 2234 | 0 |
| 2 | 真实 \`projects/\` 并发压力 | 69 | 69 | 0 | 0 | 0 | 2023 | 0 |
| 3 | 真实 \`projects/\` 并发压力 | 69 | 69 | 0 | 0 | 0 | 2448 | 0 |
| 4 | 真实 \`projects/\` 并发压力 | 69 | 69 | 0 | 0 | 0 | 2274 | 0 |
| 5 | 真实 \`projects/\` 并发压力 | 69 | 69 | 0 | 0 | 0 | 2093 | 0 |
| 6 | 串行 | 69 | 69 | 0 | 0 | 0 | — | — |
| 7 | 串行 | 69 | 69 | 0 | 0 | 0 | — | — |
| 8 | 串行 | 69 | 69 | 0 | 0 | 0 | — | — |
| 9 | 串行 | 69 | 69 | 0 | 0 | 0 | — | — |
| **合计** | — | — | — | — | — | **9/9 全绿** | **11072** | **0** |

原始输出：\`reports/p2-011-concurrency-proof-out.txt\`。

**并发压力是怎么造的**：压力写入器在**真实** \`projects/\` 下不断创建 \`p2011-stress-*\`
临时项目目录，写入账本文件后**反复删除**（一部分立刻删、一部分写齐再删），
从而制造出「目录已建、账本尚未写齐」与「快照与复核之间消失」两种竞态形态。
它**绝不**删除 \`projects/\` 下任何**既有**项目的文件。
退出时逐个核对绝对路径（必须在 \`projects/\` 之内 **且** 带 \`p2011-stress-\` 前缀）后才删除。

> **9 轮全绿说明的是「判据不假红」** —— 在真实并发压力下，
> 另一会话造出的临时目录增删**不会**让本用例误判负。
> **判负能力**由 §1.6 的三组双向实验与端到端复现单独证明。
> 两者是**不同的性质**，不能互相替代。

---

## 3. 逐条用例实测证据
`

const anchor = '\n---\n\n## 3. 逐条用例实测证据\n'
if (!t.includes(anchor)) {
  console.log('anchor NOT FOUND')
} else {
  t = t.replace(anchor, SEC)
  writeFileSync(f, t, 'utf8')
  console.log('section 2.2 inserted')
}
