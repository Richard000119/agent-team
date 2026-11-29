// Final: append §9.7 (the new cross-document consistency checker and its
// discriminating-power proof) to the disposition report.

import { readFileSync, writeFileSync } from 'node:fs'

const FILE = 'projects/workbench-v09/reports/V09-AUDIT-001-stage1-rework-disposition.md'
let s = readFileSync(FILE, 'utf8')

const ANCHOR = '**本轮未部署、未打包、未重启宿主、未代替用户登记业务签收。**'
if (!s.includes(ANCHOR)) {
  console.error('FAIL: anchor not found')
  process.exit(1)
}

const SEC = `**本轮未部署、未打包、未重启宿主、未代替用户登记业务签收。**

### 9.7 新增的跨文档一致性核对，及其判别力证明

本轮文档改动分散在 4 个契约文件 + 1 个报告里，**手工核对不可靠**。因此新增一道**机器核对**：

\`scripts/verify-round2-consistency.mjs\` —— 逐条核对**本轮报告里写下的断言**，而不是只检查字符串存在：

\`\`\`
=== 第二轮返修：跨文档一致性核对 ===
  PASS  [C1] V09-03 §7.2 的**生效禁令**已不写「任何模块不得写入」（残留处只能是解释性引述）
  PASS  [C2] V09-03 §7.2 已收窄禁令范围并点名不受限的写入方
  PASS  [C3] V09-05 D-5 第 3 项已标注为被 V09-03 §7 取代
  PASS  [C4] V09-02 的 \`admitted\` 只出现在撤回说明/释义中，不作为生效枚举
  PASS  [C5] V09-02 §8.3 消歧表有 4 行
  PASS  [C6] V09-01 正文 B2/B3/C3 不再声称 ✅ 已用
  PASS  [C7] V09-01 §7 速查表：4 个 S4 unknown、0 个 S4✅
  PASS  [C8] V09-03 §8.3 已按实测 journal_mode 分流（p0/dispatch = delete，关系库 = WAL）
  PASS  [C9] V09-03 §8.4 含去重、恢复点、停止条件
  PASS  [C10] 处置报告含 §9，且 §6.2 标题已更正为「删除基线清单文件」
  PASS  [C11] V09-02 §8.2 的 Attempt 枚举与 relation-store.js 逐项一致

合计 11 项，通过 11 项，失败 0 项
\`\`\`

**判别力证明**（\`scripts/verify-round2-discriminating-power.mjs\`）：**绿灯本身不构成证据**，除非能证明红灯可达。该脚本在 TEMP 副本里逐个注入缺陷，要求检查必须变红：

\`\`\`
=== 基线：未变异时必须全绿 ===
  基线检查: 全绿（符合预期）

=== 变异体：每个变异都必须让检查变红 ===
  M1  RED   V09-03 恢复「任何模块不得写入」的自相矛盾禁令
  M2  RED   V09-05 移除 D-5 的「已被取代」标注
  M3  RED   V09-02 把 admitted 恢复为生效枚举成员
  M4  RED   V09-01 正文把 C3 的 S4 改回 ✅ 已用
  M5  RED   V09-01 把一处 S4 unknown 改回 S4✅
  M6  RED   V09-02 改一个枚举成员，使其与代码不再一致
  M7  RED   处置报告移除 §9 标题

=== 结论 ===
  基线全绿: 是
  每个变异都变红: 是
  => 检查具备判别力: 是
\`\`\`

**过程中修正的两个「检查自身的缺陷」（据实登记）**：

1. **C11 两侧格式不同、无法为正确理由通过**。代码侧抽取保留了源码里的单引号（\`'accepted'\`），文档侧剥掉了反引号（\`accepted\`）——两份列表**肉眼相同**但**逐项不等**。这是**检查脚本**的缺陷，不是文档的缺陷；当时若去「修文档」，就会把正确内容改坏。已改为两侧走**同一个**规范化函数。
2. **M6 是一个「坏变异体」**，一度伪装成检查的盲区：目标枚举串在文中**出现 4 处**，而 \`String.replace()\` 只替换**第一处**（第 64 行），**没碰到 C11 真正读取的 §8.2 表行**（第 321 行）。已改为按 §8.2 行前缀精确定位，并让每个变异体**输出它实际改动的行号**——**错位的变异体必须自己暴露**，不能伪装成绿灯。

> 上一轮之所以放过「契约写 \`admitted\`、代码用 \`accepted\`」这个分叉，正是因为**当时没有这道检查**。本轮补上，并且**先证明它能红**，再相信它的绿。`

s = s.replace(ANCHOR, SEC)
writeFileSync(FILE, s, 'utf8')
console.log('OK', FILE)
console.log('bytes:', Buffer.byteLength(s, 'utf8'))
