import { readFileSync, writeFileSync } from 'node:fs'

const f = 'projects/workbench-v10/artifacts/P2-005-acceptance.md'
let t = readFileSync(f, 'utf8')

const T201C = `
### T2-01-C 变异体：基线内文件在**快照时**即缺失必须判负（测前已被删的形态）—— ✅ 通过

> 本节点是 **P2-011** 新增。它覆盖的正是 Captain 用与终审相同手法复现出的漏洞形态。

#### 为什么需要这个节点

P2-010 轮的 T2-01-B 只覆盖了「**快照后**删除基线文件」。但 Captain 独立复现证明：
真删一个真实旧账本文件（**在测试开始前就删**）后，完整验收命令**仍是绿灯**。

这两种形态在判据上是**不同的**：

| 形态 | 文件是否出现在快照里 | 判据来源 | P2-010 轮是否覆盖 |
| --- | --- | --- | --- |
| 快照**后**消失（复核窗口内竞态） | **在** | \`classifyVanished\` → \`baselineLost\` | ✅ 覆盖 |
| 快照**前**就已缺失（测前已被删） | **不在** | \`classifyMissingFromSnapshot\` → \`baselineMissing\` | ❌ **漏掉** ← 本节点补上 |

#### 本节点怎么测而不碰真实文件

终审硬约束：**不得删除或改写真实旧账本文件**。所以本节点在**临时根**里
造出与真实场景**同构**的形状：

\`\`\`
临时根：造 2 个项目 × 4 个账本文件
  ↓
快照①（全都在）→ 据此构造「基线集合」（取其中 1 个项目的 4 个文件）
  ↓
删掉基线里的 1 个文件
  ↓
快照②（受害文件**不在**里面）← 这一步与真实场景同构
  ↓
把快照②喂给判据 → 必须判负
\`\`\`

关键点：真实场景里「测试开始前被删」的文件**不会出现在 \`realBefore\` 里** ——
本节点用「快照②」精确复现了这一点。

#### 四条断言

| # | 断言 | 结果 |
| --- | --- | --- |
| ① | 受害文件**不**出现在损坏后的快照里（前提校验，保证实验有区分力） | ✅ \`inSnapshot=false\` |
| ② | 判负，且消息含「**旧账本基线内的文件缺失**」与**具体路径** | ✅ |
| ③ | \`classifyMissingFromSnapshot()\` 返回的缺失清单**恰好**是那个受害文件 | ✅ \`deepEqual([victim])\` |
| ④ | **对照**：另开一个**基线完好**的干净临时根，只删**非基线**文件 → **不判负** | ✅ |

> ④ 的对照必须在**基线完好**的根里做。若沿用同一个根（基线受害者已被删），
> \`baselineMissing\` 仍然成立 → 判负是**正确**的 → 实验就没有区分力了。
> **本轮实测就踩了这个坑**：第一版对照直接复用了已受损的根，测试失败；
> 改为另开干净根后通过。这条失败已如实登记在 §4。

#### 与真实守门的共用性

真实工作区守门（§3 T2-01）与本节点**调用同一个** \`verifyLedgerIntegrity()\`，
且两者都产生 \`baselineMissing\` 判据。共用性由
\`reports/p2-011-same-code-path-proof.mjs\` 静态 + 动态双重核验（8/8 通过）。

#### 证据

| 项 | 值 |
| --- | --- |
| 临时根 首次快照 文件数 | 8 |
| 临时根 基线集合 文件数 | 4 |
| 受害文件 | \`projects/zz-fixture-tmp-a/tasks.json\` |
| 受害文件是否出现在损坏后的快照里 | **false** |
| 损坏后快照 文件数 | 7 |
| 是否判负 | **true** |
| 错误消息 | 「旧账本基线内的文件缺失（破坏，必须判负）：[\\"projects/zz-fixture-tmp-a/tasks.json\\"]」 |
| 基线缺失清单 | \`["projects/zz-fixture-tmp-a/tasks.json"]\` |
| 对照：只删非基线文件 → 是否判负 | **false**（不假红） |

`

const anchor = '\n### T2-02 迁移预览完整 —— ✅ 通过'
if (!t.includes(anchor)) {
  console.log('anchor NOT FOUND')
} else {
  t = t.replace(anchor, T201C + anchor)
  writeFileSync(f, t, 'utf8')
  console.log('T2-01-C section inserted')
}
