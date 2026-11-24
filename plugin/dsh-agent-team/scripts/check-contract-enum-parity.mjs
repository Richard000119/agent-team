// Cross-check: does the V09-02 §8.2 contract table now MATCH the code?
//
// This is the check that would have caught the previous round's failure:
// the contract said `admitted`, the code said `accepted`, and nobody
// compared them. It reads BOTH sides and diffs them.
//
// Sources of truth in code:
//   src/relation-store.js   STATUS.assignment / .attempt / .submission / .review
//   src/loop-store.js       ATTEMPT_EXECUTION_STATUS, SUBMISSION_SUBMISSION_STATUS,
//                           COMMAND_COMMAND_STATUS, REVIEW_VERDICT
//
// Contract source:
//   projects/workbench-v09/artifacts/V09-02-契约冻结.md  §8.2 table rows
//
// Exit code 0 only if every comparable row matches EXACTLY.

import { readFileSync } from 'node:fs'

const REL = readFileSync('plugin/dsh-agent-team/src/relation-store.js', 'utf8')
const LOOP = readFileSync('plugin/dsh-agent-team/src/loop-store.js', 'utf8')
const DOC = readFileSync('projects/workbench-v09/artifacts/V09-02-契约冻结.md', 'utf8')

// --- code side -------------------------------------------------------------
function arr(src, name) {
  // match:  name: Object.freeze(['a', 'b', ...])
  const re = new RegExp(name + "\\s*:\\s*Object\\.freeze\\(\\[([^\\]]*)\\]\\)")
  const m = src.match(re)
  if (!m) throw new Error('code: cannot find ' + name)
  return m[1]
    .split(',')
    .map((x) => x.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean)
    .sort()
}
function frozenArr(src, name) {
  // match:  export const NAME = Object.freeze([ ... ])
  const re = new RegExp("export const " + name + "\\s*=\\s*Object\\.freeze\\(\\[([^\\]]*)\\]\\)")
  const m = src.match(re)
  if (!m) throw new Error('code: cannot find ' + name)
  return m[1]
    .split(',')
    .map((x) => x.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean)
    .sort()
}

const code = {
  'Attempt.executionStatus': arr(REL, 'attempt'),
  'Submission.status': arr(REL, 'submission'),
  'Review.status': arr(REL, 'review'),
  'Assignment.assignmentStatus': arr(REL, 'assignment'),
  'Command.commandStatus': frozenArr(LOOP, 'COMMAND_COMMAND_STATUS'),
}

// --- contract side ---------------------------------------------------------
function docRow(label) {
  // Find the §8.2 table row whose first cell mentions the label.
  const lines = DOC.split('\n')
  for (const line of lines) {
    if (!line.startsWith('|')) continue
    if (!line.includes(label)) continue
    const cells = line.split('|').slice(1, -1).map((c) => c.trim())
    if (cells.length < 2) continue
    const enumCell = cells[1]
    const tokens = [...enumCell.matchAll(/`([^`]+)`/g)].map((m) => m[1])
    if (tokens.length) return tokens.flatMap((t) => t.split('/')).map((t) => t.trim()).filter(Boolean).sort()
  }
  return null
}

const map = [
  ['Attempt.executionStatus', 'Attempt.executionStatus'],
  ['Submission.status', 'Submission.status'],
  ['Review.status', 'Review.status'],
  ['Command.commandStatus', 'Command.commandStatus'],
]

let ok = true
console.log('=== 契约 §8.2 ↔ 实现 枚举一致性核对 ===')
console.log('')
for (const [codeKey, docLabel] of map) {
  const c = code[codeKey]
  const d = docRow(docLabel)
  if (!d) {
    console.log(`  ?? ${codeKey}: 契约表中未找到对应行 —— 无法核对`)
    ok = false
    continue
  }
  const same = JSON.stringify(c) === JSON.stringify(d)
  if (!same) ok = false
  console.log(`  ${same ? 'MATCH  ' : 'DIFF   '} ${codeKey}`)
  console.log(`      code: [${c.join(', ')}]`)
  console.log(`      doc : [${d.join(', ')}]`)
}

console.log('')
console.log(ok ? 'RESULT: 契约枚举与实现完全一致' : 'RESULT: 存在不一致')
process.exit(ok ? 0 : 1)
