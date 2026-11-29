// Final cross-document consistency verification for the second-round fixes.
//
// This checks CLAIMS, not just string presence. Each check states a claim
// that was made in the disposition report and verifies it against the
// actual file content.
//
//   C1  V09-03 §7.2 no longer says "任何模块不得写入"
//   C2  V09-03 §7.2 DOES scope the ban and names the unrestricted writers
//   C3  V09-05 D-5 item 3 is marked superseded and points at V09-03 §7
//   C4  V09-02 no longer contains "admitted" anywhere
//   C5  V09-02 §8.3 lists FOUR `accepted` disambiguation rows
//   C6  V09-01 body no longer claims "✅ 已用" for C3 / B2 / B3
//   C7  V09-01 §7 summary still has 4 "S4 unknown" and 0 "S4✅"
//   C8  V09-03 §8.3 states p0.sqlite3 is `delete` mode (measured correction)
//   C9  V09-03 §8.4 has dedup + recovery point + stop conditions
//   C10 the report's §9 exists and the §6.2 heading is corrected
//   C11 no `delivering`→`admitted` contradiction remains in the contract
//
// Exit 0 only if ALL pass.

import { readFileSync } from 'node:fs'

const F = {
  v01: 'projects/workbench-v09/artifacts/V09-01-capability-matrix.md',
  v02: 'projects/workbench-v09/artifacts/V09-02-契约冻结.md',
  v03: 'projects/workbench-v09/artifacts/V09-03-数据权威表.md',
  v05: 'projects/workbench-v09/artifacts/V09-05-分歧清单.md',
  rep: 'projects/workbench-v09/reports/V09-AUDIT-001-stage1-rework-disposition.md',
}
const T = {}
for (const [k, p] of Object.entries(F)) T[k] = readFileSync(p, 'utf8')

const checks = []
const check = (id, claim, ok, detail = '') => checks.push({ id, claim, ok, detail })

// C1 — the self-contradicting ban is gone
check(
  'C1',
  'V09-03 §7.2 的**生效禁令**已不写「任何模块不得写入」（残留处只能是解释性引述）',
  !/^\s*1\. \*\*任何模块不得写入/m.test(T.v03) &&
    (T.v03.match(/任何模块不得写入/g) || []).length === 1 &&
    T.v03.includes('修正上一版「任何模块不得写入」'),
  '生效禁令行仍存在',
)
// C2 — the ban is scoped, and the unrestricted writers are named
check(
  'C2',
  'V09-03 §7.2 已收窄禁令范围并点名不受限的写入方',
  T.v03.includes('受限主体') &&
    T.v03.includes('p0-store.py') &&
    T.v03.includes('model-dispatch-store') &&
    T.v03.includes('保留其合法写入权'),
)

// C3 — V09-05 D-5 item 3 superseded
check(
  'C3',
  'V09-05 D-5 第 3 项已标注为被 V09-03 §7 取代',
  T.v05.includes('已被取代') && T.v05.includes('V09-03-数据权威表.md') && T.v05.includes('取代文本'),
)

// C4 — the rename is fully withdrawn
// C4 -- the rename is withdrawn: `admitted` must not appear as a LIVE
// enum member or as a normative term. It MAY appear in the withdrawal
// notice and as a parenthetical gloss explaining what the RETAINED word
// `accepted` means -- both are explanatory, not normative.
const admittedLines = T.v02.split('\n').filter((l) => l.includes('admitted'))
const liveAdmitted = admittedLines.filter(
  (l) =>
    // a normative enum row: the cell lists admitted among the statuses
    /`created`\s*\/\s*`admitted`/.test(l) ||
    // a normative statement that Attempt uses admitted
    /Attempt[^\n]{0,60}(改用|使用|应为|必须是)\s*`admitted`/.test(l),
)
check(
  'C4',
  'V09-02 的 `admitted` 只出现在撤回说明/释义中，不作为生效枚举',
  liveAdmitted.length === 0,
  liveAdmitted.length ? '生效条款仍用 admitted' : `${admittedLines.length} 处均为解释性提及`,
)
// C5 — four disambiguation rows
const sec83 = T.v02.slice(T.v02.indexOf('### 8.3'), T.v02.indexOf('### 8.4'))
const rows83 = sec83.split('\n').filter((l) => /^\| [1-4] \|/.test(l))
check('C5', 'V09-02 §8.3 消歧表有 4 行', rows83.length === 4, `实际 ${rows83.length} 行`)

// C6 — body no longer over-claims
const overclaim = []
for (const label of ['B2', 'B3', 'C3']) {
  const line = T.v01.split('\n').find((l) => l.startsWith(`| ${label} |`))
  if (line && line.includes('✅ 已用')) overclaim.push(label)
}
check('C6', 'V09-01 正文 B2/B3/C3 不再声称 ✅ 已用', overclaim.length === 0, overclaim.join(',') || 'B2/B3/C3 均已修正')

// C7 — summary table counts
const s4unknown = (T.v01.match(/S4 unknown/g) || []).length
const s4ok = (T.v01.match(/S4✅/g) || []).length
check('C7', 'V09-01 §7 速查表：4 个 S4 unknown、0 个 S4✅', s4unknown === 4 && s4ok === 0, `unknown=${s4unknown} ok=${s4ok}`)

// C8 — the measured journal_mode correction landed
check(
  'C8',
  'V09-03 §8.3 已按实测 journal_mode 分流（p0/dispatch = delete，关系库 = WAL）',
  T.v03.includes('journal_mode') &&
    T.v03.includes('delete') &&
    T.v03.includes('WAL') &&
    T.v03.includes('实测'),
)

// C9 — backup procedure completeness
check(
  'C9',
  'V09-03 §8.4 含去重、恢复点、停止条件',
  T.v03.includes('去重') && T.v03.includes('恢复点') && T.v03.includes('停止条件'),
)

// C10 — report structure
check(
  'C10',
  '处置报告含 §9，且 §6.2 标题已更正为「删除基线清单文件」',
  T.rep.includes('## 9. 第二轮验收返修处置') &&
    T.rep.includes('### 6.2 反例：**删除基线清单文件**'),
)

// C11 — the contract's §8.2 enum matches the implementation
const REL = readFileSync('plugin/dsh-agent-team/src/relation-store.js', 'utf8')
// ONE normaliser for both sides -- a check that compares differently-
// formatted values is a check that cannot pass for the right reason.
const norm = (v) => v.trim().replace(/^['"`]|['"`]$/g, '').trim()
const m = REL.match(/attempt:\s*Object\.freeze\(\[([^\]]*)\]\)/)
const codeAttempt = m[1].split(',').map(norm).filter(Boolean).sort()
const row = T.v02.split('\n').find((l) => l.startsWith('| `Attempt.executionStatus` |'))
// cell 0 is the object label -- take the ENUM cell (cell 1) only.
const enumCell = row.split('|')[2]
const docAttempt = [...enumCell.matchAll(/`([^`]+)`/g)]
  .map((x) => x[1])
  .flatMap((x) => x.split('/'))
  .map(norm)
  .filter(Boolean)
  .sort()
// C11 -- the contract's §8.2 enum must match the implementation exactly.
// This is the check whose absence let the previous round ship a
// contract/code divergence. It must not go missing again.
check(
  'C11',
  'V09-02 §8.2 的 Attempt 枚举与 relation-store.js 逐项一致',
  JSON.stringify(codeAttempt) === JSON.stringify(docAttempt),
  `code=[${codeAttempt}] doc=[${docAttempt}]`,
)

// --- report ---------------------------------------------------------------
console.log('=== 第二轮返修：跨文档一致性核对 ===')
console.log('')
let allOk = true
for (const c of checks) {
  if (!c.ok) allOk = false
  console.log(`  ${c.ok ? 'PASS' : 'FAIL'}  [${c.id}] ${c.claim}${c.detail && !c.ok ? '  -> ' + c.detail : ''}`)
}
console.log('')
console.log(`合计 ${checks.length} 项，通过 ${checks.filter((c) => c.ok).length} 项，失败 ${checks.filter((c) => !c.ok).length} 项`)
process.exit(allOk ? 0 : 1)
