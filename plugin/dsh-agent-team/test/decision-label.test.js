import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// Pin the wording of the three decision labels.
//
// The eighth-round review removed the unreachable fourth branch of
// `decisionLabel` (V-2's fix deleted the "unknown decision" label, because
// an unrecognised decision must never be shown as approved). What it did
// NOT pin is the wording of the three branches that remain — and the
// wording is what the operator actually reads.
//
// The banner renders:
//   ${task.id} ${task.title}${decisionLabel(task)}
//
// so the label is the ONLY thing that tells the operator WHY a task is
// waiting. "（审核已通过）" and "（验收过时）" look similar enough that
// changing one to the other would be easy to miss and hard to notice.
//
// The label function lives inside the client module, so it is exercised
// through the SOURCE rather than by importing it: the client is a bundled
// browser module with no export of that helper.

const source = readFileSync(resolve(process.cwd(), 'src/client.js'), 'utf8')

function labelFor(task) {
  // Mirror the exact expression from the client, and assert the source
  // still contains it, so this test cannot drift away from the product.
  const expected = "task.userAcceptance?.latest?.decision==='changes_requested'?'（修改后待复验）':task.userAcceptance?.stale?'（验收过时）':'（审核已通过）'"
  assert.ok(source.includes(expected), 'the decision label expression changed — update this test with it')
  if (task.userAcceptance?.latest?.decision === 'changes_requested') return '（修改后待复验）'
  if (task.userAcceptance?.stale) return '（验收过时）'
  return '（审核已通过）'
}

test('a task the operator already asked to change is labelled as awaiting re-verification', () => {
  assert.equal(labelFor({ userAcceptance: { latest: { decision: 'changes_requested' }, stale: false } }), '（修改后待复验）')
})

test('a task whose delivery changed after acceptance is labelled as stale', () => {
  assert.equal(labelFor({ userAcceptance: { latest: { decision: 'accepted' }, stale: true } }), '（验收过时）')
})

test('a task with a fresh technical review is labelled as awaiting the operator', () => {
  assert.equal(labelFor({ userAcceptance: { latest: { decision: 'accepted' }, stale: false } }), '（审核已通过）')
})

test('the operator has been asked to change something, so that label wins over the stale one', () => {
  // The operator's own instruction is the most actionable fact, so it takes
  // precedence over "the delivery changed". The banner's ordering makes
  // the same choice for the list order.
  assert.equal(labelFor({ userAcceptance: { latest: { decision: 'changes_requested' }, stale: true } }), '（修改后待复验）')
})

test('the label function has exactly three branches and no catch-all', () => {
  // A catch-all branch would be reachable only for an unrecognised
  // decision, and would then present unknown state as settled. The V-2 fix
  // removed it; this pins that it stays removed.
  const match = source.match(/const decisionLabel=task=>.*$/m)
  assert.ok(match, 'the decision label expression is gone')
  const line = match[0]
  // Count the TERNARY operators only. The optional-chaining `?.` also
  // contains a `?`, so a naive count would be wrong — this line has three
  // `?.` occurrences and two ternaries.
  //
  // The two ternaries produce THREE outcomes: `a ? A : (b ? B : C)`. The
  // count that matters is the number of distinct labels, which is what the
  // operator reads.
  const optionalChaining = (line.match(/\?\./g) || []).length
  const ternaries = (line.match(/\?/g) || []).length - optionalChaining
  assert.equal(ternaries, 2, `the decision label must use two ternaries (three outcomes), found ${ternaries}`)
  // The labels are the three known ones, and nothing else.
  // The comparison value 'changes_requested' is also a quoted string on
  // this line, so it is excluded before the labels are counted.
  const labels = [...line.matchAll(/'([^']+)'/g)].map(m => m[1]).filter(l => l !== 'changes_requested')
  const known = ['（修改后待复验）', '（验收过时）', '（审核已通过）']
  assert.equal(labels.length, 3, `the decision label must carry exactly three labels, found ${labels.length}`)
  for (const label of labels) {
    assert.ok(known.includes(label), `unexpected label text: ${label}`)
  }
})
