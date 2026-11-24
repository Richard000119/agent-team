import test from 'node:test'
import assert from 'node:assert/strict'

import { taskAcceptanceView, taskSubmissionKey } from '../src/management.js'

// The acceptance view is what decides whether a task is waiting for the
// operator's decision. Its contract has three parts:
//
//   - `latest` is the LAST record for this task.
//   - `history` contains ONLY this task's records — another task's records
//     must not leak in.
//   - `stale` is true only when there IS a latest record and its
//     submissionKey differs from the current one.
//
// The eighth-round review recommended pinning these. They are the exact
// values the pending-decision filter in the client reads, so a change in
// them silently changes what the operator is asked to decide.

const task = { id: 'T-1', title: 'Audit', description: 'd', acceptance_criteria: ['a'], artifacts: [], summary: 's', review: { approved: true, reviewer: 'r', at: '2026-01-01T00:00:00Z' } }
const otherTask = { ...task, id: 'T-2' }

const evidence = { artifacts: [{ path: 'artifacts/out.md', status: 'ok', sha256: 'abc' }] }

test('the acceptance view reports the LAST record for the task as the latest one', () => {
  const key = taskSubmissionKey(task, evidence)
  const records = [
    { taskId: 'T-1', submissionKey: key, decision: 'changes_requested', at: '2026-01-01T00:00:00Z' },
    { taskId: 'T-1', submissionKey: key, decision: 'accepted', at: '2026-01-02T00:00:00Z' },
  ]
  const view = taskAcceptanceView(task, records, evidence)
  assert.equal(view.latest.decision, 'accepted')
  assert.equal(view.latest.at, '2026-01-02T00:00:00Z')
  assert.equal(view.stale, false)
})

test('the acceptance history contains ONLY the records of that task', () => {
  const key = taskSubmissionKey(task, evidence)
  const records = [
    { taskId: 'T-1', submissionKey: key, decision: 'accepted', at: '2026-01-01T00:00:00Z' },
    { taskId: 'T-2', submissionKey: key, decision: 'accepted', at: '2026-01-01T00:00:00Z' },
    { taskId: 'T-1', submissionKey: key, decision: 'changes_requested', at: '2026-01-02T00:00:00Z' },
  ]
  const view = taskAcceptanceView(task, records, evidence)
  assert.equal(view.history.length, 2)
  assert.ok(view.history.every(row => row.taskId === 'T-1'))
})

test('a record for another task is not the latest one of this task', () => {
  const key = taskSubmissionKey(task, evidence)
  // Only the OTHER task has a record. This task's latest must be null —
  // otherwise a task would be shown as already decided because of a
  // neighbour's decision.
  const records = [{ taskId: 'T-2', submissionKey: key, decision: 'accepted', at: '2026-01-01T00:00:00Z' }]
  const view = taskAcceptanceView(task, records, evidence)
  assert.equal(view.latest, null)
  assert.equal(view.history.length, 0)
  assert.equal(view.stale, false)
})

test('a record made against an older delivery is stale', () => {
  const oldKey = taskSubmissionKey(task, { artifacts: [{ path: 'artifacts/out.md', status: 'ok', sha256: 'OLD' }] })
  const records = [{ taskId: 'T-1', submissionKey: oldKey, decision: 'accepted', at: '2026-01-01T00:00:00Z' }]
  const view = taskAcceptanceView(task, records, evidence)
  assert.equal(view.stale, true)
  // The stale record is still the latest one — the operator must be asked
  // to decide again, not left looking at a settled task.
  assert.equal(view.latest.decision, 'accepted')
})

test('the submission key changes when the delivery bytes change', () => {
  const a = taskSubmissionKey(task, { artifacts: [{ path: 'artifacts/out.md', status: 'ok', sha256: 'A' }] })
  const b = taskSubmissionKey(task, { artifacts: [{ path: 'artifacts/out.md', status: 'ok', sha256: 'B' }] })
  assert.notEqual(a, b)
})

test('the submission key changes when the declared artifacts change', () => {
  const a = taskSubmissionKey(task, evidence)
  const b = taskSubmissionKey({ ...task, artifacts: ['artifacts/other.md'] }, evidence)
  assert.notEqual(a, b)
})

test('the submission key is stable for the same task and evidence', () => {
  assert.equal(taskSubmissionKey(task, evidence), taskSubmissionKey(task, evidence))
})

test('the submission key is bound to the SUBMITTED FACTS, not to the task identity', () => {
  // Two tasks with identical submitted facts share a key. That is correct
  // and intended: the key answers "is what you are confirming still what
  // you saw?", not "which task is this?".
  //
  // The task is resolved SEPARATELY, by id, in the route
  // (project.tasks.find(row => row.id === body.taskId)), and the key is
  // then computed for THAT task. So a shared key cannot let a decision on
  // one task be accepted for another.
  const a = taskSubmissionKey(task, evidence)
  const b = taskSubmissionKey(otherTask, evidence)
  assert.equal(a, b)

  // What must change the key is a change to the facts.
  assert.notEqual(a, taskSubmissionKey({ ...task, title: 'Different' }, evidence))
  assert.notEqual(a, taskSubmissionKey({ ...task, description: 'different' }, evidence))
  assert.notEqual(a, taskSubmissionKey({ ...task, summary: 'different' }, evidence))
  assert.notEqual(a, taskSubmissionKey({ ...task, acceptance_criteria: ['different'] }, evidence))
  assert.notEqual(a, taskSubmissionKey({ ...task, review: { approved: false, reviewer: 'r', at: '2026-01-01T00:00:00Z' } }, evidence))
})
