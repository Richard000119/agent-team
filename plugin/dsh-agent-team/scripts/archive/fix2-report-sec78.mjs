// Second-round: update §7 (change list) and §8 (open decisions) for the
// second-round corrections.

import { readFileSync, writeFileSync } from 'node:fs'

const FILE = 'projects/workbench-v09/reports/V09-AUDIT-001-stage1-rework-disposition.md'
let s = readFileSync(FILE, 'utf8')

// --- §7 change list ---------------------------------------------------------
const OLD_7 = `| 契约文档 | \`projects/workbench-v09/artifacts/V09-01-capability-matrix.md\` | §7 速查表 4 行 S4 结论改 \`unknown\` + 取证指引 |
| 契约文档 | \`projects/workbench-v09/artifacts/V09-02-契约冻结.md\` | 新增 §8 状态枚举收敛；订正 \`:268\` 汇总行 |
| 契约文档 | \`projects/workbench-v09/artifacts/V09-03-数据权威表.md\` | 新增 §7 权威写入边界（可执行判据）、§8 备份与恢复（账本/SQLite/WAL） |`

const NEW_7 = `| 契约文档 | \`projects/workbench-v09/artifacts/V09-01-capability-matrix.md\` | §7 速查表 4 行 S4 结论改 \`unknown\` + 取证指引。**第二轮**：正文 §3.2 B1/B2/B3、§3.3 C3 与 §5 诚实清单对齐；§3.3 下新增一致性说明 |
| 契约文档 | \`projects/workbench-v09/artifacts/V09-02-契约冻结.md\` | 新增 §8 状态枚举**与语义冻结**；订正 §6 汇总行。**第二轮**：撤回改名，改为 §8.2 权威枚举（与实现一致）+ §8.3 四处 \`accepted\` 消歧表 + §8.5 撤回理由 |
| 契约文档 | \`projects/workbench-v09/artifacts/V09-03-数据权威表.md\` | 新增 §7 权威写入边界、§8 备份与恢复。**第二轮**：§7.2 第 1 条禁令范围收窄；§8.3 按**实测** journal_mode 分流（WAL／非 WAL 两套）；§8.4 补停写／关连接／备份清单／恢复点／事件去重／失败停止条件 |
| 契约文档 | \`projects/workbench-v09/artifacts/V09-05-分歧清单.md\` | **第二轮**：D-5 第 3 项显式标注为**已被 V09-03 §7 取代**（附取代理由）；第 1/2/4/5 项仍有效 |`

if (!s.includes(OLD_7)) {
  console.error('FAIL: §7 change-list anchor not found')
  process.exit(1)
}
s = s.replace(OLD_7, NEW_7)

const OLD_7_TOOLS = `| 工具 | \`plugin/dsh-agent-team/scripts/verify-r5-final.mjs\`、\`scripts/retest-stage2.mjs\` | 守门判别力验证 / 阶段二复测 |`

const NEW_7_TOOLS = `| 工具 | \`plugin/dsh-agent-team/scripts/verify-r5-final.mjs\`、\`scripts/retest-stage2.mjs\` | 守门判别力验证 / 阶段二复测 |
| 工具（第二轮新增） | \`plugin/dsh-agent-team/scripts/check-contract-enum-parity.mjs\` | **契约↔实现枚举一致性核对**（同时读契约表与源码枚举并逐项比对；上一轮缺失的正是这道检查） |
| 工具（第二轮新增） | \`plugin/dsh-agent-team/scripts/negative-ledger-deletion.mjs\` | **真正的外部反例**：删清单所列的真实旧账本文件，要求真实验收路径报红并点名受害文件 |
| 工具（第二轮新增） | \`plugin/dsh-agent-team/scripts/fix2-v09-03-boundary.mjs\`、\`fix2-v09-03-backup.mjs\`、\`fix2-v09-05-supersede.mjs\`、\`fix2-v09-02-enums.mjs\`、\`fix2-v09-01-body-sync.mjs\`、\`fix2-report.mjs\`、\`fix2-report-sec9.mjs\` | 第二轮文档编辑脚本（全部锚点精确匹配，缺锚点即中止不写） |`

if (!s.includes(OLD_7_TOOLS)) {
  console.error('FAIL: §7 tools anchor not found')
  process.exit(1)
}
s = s.replace(OLD_7_TOOLS, NEW_7_TOOLS)

// --- §8 open decisions ------------------------------------------------------
const OLD_8_ITEM2 = `2. **\`Attempt.executionStatus\` 的 \`accepted → admitted\` 改名**是否接受。接受则阶段二实现必须按新枚举落地；不接受则需另选消歧方案（例如保留 \`accepted\` 并在 Submission 侧改用 \`endorsed\`）。`

const NEW_8_ITEM2 = `2. **状态枚举**：~~\`Attempt.executionStatus\` 的 \`accepted → admitted\` 改名~~ —— **本轮已撤回**（见 §9.2）。当前口径是**按对象冻结语义**：枚举名与实现保持一致，\`accepted\` 的四处含义写入 §8.3 消歧表。**如你仍希望改名**，则须一次性同步：\`relation-store.js:73\` 枚举、\`:1747-1748\` 状态机、\`loop-store.js:72,83,84\`、两条断言精确枚举的测试（\`relation-store.test.js:826\`、\`loop-store.test.js:184\`）、既有关系库持久化值、GUI 显示文案——**且须避开与并发执行体 \`workbench-v11-phase3\` 的写入冲突**。**建议维持现状（不改名）**。`

if (!s.includes(OLD_8_ITEM2)) {
  console.error('FAIL: §8 item 2 anchor not found')
  process.exit(1)
}
s = s.replace(OLD_8_ITEM2, NEW_8_ITEM2)

// --- append a second-round decisions note ----------------------------------
const OLD_8_TAIL = `**未做**：未打包、未安装、未重启 DSH、未修改 \`%APPDATA%\` 下的已安装插件、未登记任何业务签收。`

const NEW_8_TAIL = `**未做**：未打包、未安装、未重启 DSH、未修改 \`%APPDATA%\` 下的已安装插件、未登记任何业务签收。

### 8.x 第二轮新增的待决事项

1. **§9.1 的禁令范围收窄**是否认可（把「任何模块不得写入既有库」收窄为「阶段二关系库与只读适配器不得写入既有库」，保留 \`p0-store.py\`／\`model-dispatch-store\` 的合法写入权）。
2. **§9.4 的 WAL 分流口径**：实测 \`p0.sqlite3\` 与 \`dispatch.sqlite3\` 均为 \`delete\` 模式、**无 \`-wal\`**，只有阶段二关系库与阶段三 loop 库用 WAL。这**推翻了上一版报告自己的「§8.3 口径直接适用于新库」表述**——请确认按实测口径为准。
3. **§9.5 的反例更正**：上一版报告把「删除基线清单文件」写作「删除基线账本」，措辞错误且证明的事不同。本轮已更正措辞，并新增**真正的**「删除真实旧账本文件」反例（90 通过 / 1 失败，点名受害文件）。请确认该更正。
4. **是否要实现自动备份／快照／校验器**：§8 目前是**规程不是功能**——代码里没有自动备份任务、没有定时快照、没有备份校验器。是否立项实现，仍待你决定。`

if (!s.includes(OLD_8_TAIL)) {
  console.error('FAIL: §8 tail anchor not found')
  process.exit(1)
}
s = s.replace(OLD_8_TAIL, NEW_8_TAIL)

writeFileSync(FILE, s, 'utf8')
console.log('OK', FILE)
console.log('bytes:', Buffer.byteLength(s, 'utf8'))
