// Second-round corrections, part 5: V09-01 body/summary sync.
//
// VERIFIED PROBLEM (the audit's third finding): the §7 summary table was
// corrected to `S4 unknown`, but the BODY still claimed `✅ 已用`:
//   - §3.2 B1 (line 100): "产物存在性索引" -> "✅ 已用：v06/v09 等项目均有声明产物"
//   - §3.3 C3 (line 110): "管理总览聚合（overview）" -> "✅ 已用：...GET 元数据在真实 GUI 被调用"
//
// THE DOCUMENT ALREADY CONTRADICTS ITSELF, and the audit's reading is
// confirmed by the document's OWN authoritative list -- §5「真实场景已验证」
// 的诚实清单 (lines 204-228):
//   line 212: "产物证据索引 | 任务 artifacts 声明 + evidence-index 只读读取
//              (GUI 交付维度依据)"  -> listed as CAN assert verified
//   line 227: "五维健康与交付健康在 GUI 的实际渲染（本会话无法观测浏览器）"
//              -> listed under "不能断言已验证 → 全部标 unknown"
//
// So the correct resolution is to make the BODY consistent with §5:
//   - B1 (产物存在性索引): the evidence-index READ path has real disk
//     evidence (declared artifacts exist in v06/v09) -> S4 verified, but
//     the wording must say WHAT was verified (the read/index path over real
//     declared artifacts), not imply the GUI rendering was observed.
//   - C3 (管理总览聚合 overview): its S4 claim rests on "GET 元数据在真实
//     GUI 被调用（§2.4）". §2.4's title is 「真实运行痕迹（唯一一条可引用的
//     真实请求）」 and per line 214 the ONE citable real request is a FAILED
//     one: "harness.log:41457 一条真实 team request failed: 请选择主会话".
//     A FAILED request is NOT evidence that overview aggregation worked.
//     -> C3 must become unknown, with the reason.
//
// This script rewrites §3.2 B1, §3.3 C3, and adds a consistency note so a
// reader landing on either half gets the same answer.

import { readFileSync, writeFileSync } from 'node:fs'

const FILE = 'projects/workbench-v09/artifacts/V09-01-capability-matrix.md'
let s = readFileSync(FILE, 'utf8')

const edits = []

// --- B1: scope the S4 claim to what was actually verified -------------------
edits.push({
  old: `| B1 | 产物存在性索引（ok/missing/invalid-path/unreadable/too-large） | ✅ | ✅ | ✅ | ✅ 已用：v06/v09 等项目均有声明产物 | \`src/evidence-index.js:1-7\`（明示只读）、\`:14\`（8 MiB 上限）、\`:16-30\`（状态枚举）；入口 \`INST/src/index.js:279-291\` |`,
  new: `| B1 | 产物存在性索引（ok/missing/invalid-path/unreadable/too-large） | ✅ | ✅ | ✅ | ✅ 已用（**限索引读取路径**）：v06/v09 等项目均有声明产物，且 \`evidence-index\` 对其完成真实只读索引 | \`src/evidence-index.js:1-7\`（明示只读）、\`:14\`（8 MiB 上限）、\`:16-30\`（状态枚举）；入口 \`INST/src/index.js:279-291\`。**边界**：GUI 侧渲染未观测（见 §5 第 227 行），此处 S4 仅覆盖「索引/读取」本身 |`,
})

// --- B2: the GUI artifact viewer is a GUI rendering claim -------------------
edits.push({
  old: `| B2 | 产物内容只读读取（≤256 KiB、UTF-8） | ✅ | ✅ | ✅ | ✅ 已用：GUI 产物查看 | \`bridge.py:149-164\`、\`:23\` |`,
  new: `| B2 | 产物内容只读读取（≤256 KiB、UTF-8） | ✅ | ✅ | ✅ | ⚠️ 部分：读取路径有源码与桥接实现，但**「GUI 产物查看」这一交互本身未被观测** | \`bridge.py:149-164\`、\`:23\`。**取到 S4 需**一次真实的 GUI 产物查看操作并留存痕迹 |`,
})

// --- B3: overview statistics feed the delivery dimension -------------------
edits.push({
  old: `| B3 | 任务级证据覆盖统计（declared/covered/complete） | ✅ | ✅ | ✅ | ✅ 已用（总览「交付」维度有依据） | \`src/overview.js:26-59\`、\`management.js:34-62\` |`,
  new: `| B3 | 任务级证据覆盖统计（declared/covered/complete） | ✅ | ✅ | ✅ | ⚠️ 部分：统计逻辑有源码，且**账本侧有真实声明产物**可统计；但**总览「交付」维度的 GUI 渲染未被观测** | \`src/overview.js:26-59\`、\`management.js:34-62\`。**取到 S4 需**一次真实的总览渲染观测 |`,
})

// --- C3: the S4 claim rests on a FAILED request ----------------------------
edits.push({
  old: `| C3 | 管理总览聚合（overview） | ✅ | ✅ | ✅ | ✅ 已用：\`V09-00\` 提及总览页，且 GET 元数据在真实 GUI 被调用（§2.4） | \`src/overview.js:61-100\`；\`INST/src/index.js:259\` |`,
  new: `| C3 | 管理总览聚合（overview） | ✅ | ✅ | ✅ | **unknown** | \`src/overview.js:61-100\`；\`INST/src/index.js:259\`。**为什么拿不到**：原文以「GET 元数据在真实 GUI 被调用（§2.4）」作为 S4 证据，但 §2.4 全篇只提供**唯一一条**可引用的真实请求，而它是**失败**的（\`harness.log:41457\` \`team request failed: 请选择主会话\`）——**失败的请求不能证明总览聚合成功**。**取到 S4 需**一次成功的总览请求并留存其返回 |`,
})

// --- add a consistency note under §3.3 -------------------------------------
edits.push({
  old: `### 3.4 优先级与决策中心 / 处理记录`,
  new: `> **本表与 §5 的关系（本轮修订）**：本表 S4 栏的判定标准**以 §5「真实场景已验证」的诚实清单为准**。§5 第 227 行已把「五维健康与交付健康在 GUI 的实际渲染」列入「不能断言已验证 → 全部标 unknown」，因此本表 C1／C2／C3 及 B2／B3 的 S4 结论与之一致。**§7 速查表是本表的摘要，两处结论必须相同**；若不一致，以 §5 与本表为准。

### 3.4 优先级与决策中心 / 处理记录`,
})

for (const e of edits) {
  if (!s.includes(e.old)) {
    console.error('FAIL: anchor not found:\n' + e.old.slice(0, 150))
    process.exit(1)
  }
  s = s.replace(e.old, e.new)
}

writeFileSync(FILE, s, 'utf8')
console.log('OK', FILE)
console.log('applied', edits.length, 'edits')
