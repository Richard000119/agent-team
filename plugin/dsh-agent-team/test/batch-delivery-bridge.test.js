import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, rmSync } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { runBridge } from '../src/core.js'
import { fixture, python } from './helpers/p0-fixture.js'

const bridge = fileURLToPath(new URL('../src/bridge.py', import.meta.url))
const creationId = () => createHash('sha256').update(randomUUID()).digest('hex')

async function createdTask(workspace) {
  const { workspaceId, workspaceKey, missionIdentity } = workspace.scope
  const creation = creationId()
  const result = await runBridge(python, bridge, workspace.root, {
    action: 'batch-resolve-task', workspaceId, creationId: creation, mode: 'created',
    selection: {
      workspaceId, workspaceKey,
      missionId: missionIdentity.missionId, missionGeneration: missionIdentity.generation,
      taskId: 'BT-1', title: '批次交付任务', team: 'engineering', role: 'developer',
      acceptance: '成果 | 证据',
    },
  })
  assert.ok(result.taskRef, JSON.stringify(result))
  return { taskRef: result.taskRef, creation }
}

function ledger(workspace) {
  return JSON.parse(readFileSync(join(workspace.root, 'projects', 'crm-options', 'tasks.json'), 'utf8'))
}

test('bridge 把批次提交登记进任务账本，同一提交标识重放不重复写入', async t => {
  const workspace = await fixture()
  t.after(() => rmSync(workspace.root, { recursive: true, force: true }))
  const { taskRef } = await createdTask(workspace)
  const entry = {
    submissionId: 'sub-1', summary: '完成交付', manifestHash: 'a'.repeat(64),
    manifest: [{ path: 'artifacts/BT-1/out.md', role: 'deliverable', sha256: 'b'.repeat(64), size: 3 }],
    principal: { key: 'user:alice', source: 'owner-registration', verified: false },
  }
  const first = await runBridge(python, bridge, workspace.root, { action: 'batch-task-submit', taskRef, entry })
  assert.equal(first.ok, true, JSON.stringify(first))
  assert.equal(first.record.submissionId, 'sub-1')
  assert.equal(first.record.taskStatus, 'pending')
  const bytes = readFileSync(join(workspace.root, 'projects', 'crm-options', 'tasks.json'), 'utf8')
  const task = JSON.parse(bytes).tasks.find(row => row.id === 'BT-1')
  assert.equal(task.batch_submissions.length, 1)
  assert.equal(task.batch_submissions[0].manifestHash, entry.manifestHash)
  assert.equal(task.batch_submissions[0].principal.key, 'user:alice')

  // 同一 submissionId 重放是幂等的：账本字节不变。
  const replay = await runBridge(python, bridge, workspace.root, { action: 'batch-task-submit', taskRef, entry })
  assert.equal(replay.ok, true, JSON.stringify(replay))
  assert.equal(readFileSync(join(workspace.root, 'projects', 'crm-options', 'tasks.json'), 'utf8'), bytes)

  // 同一 submissionId 换清单哈希必须被拒，不能静默覆盖。
  await assert.rejects(
    () => runBridge(python, bridge, workspace.root, {
      action: 'batch-task-submit', taskRef, entry: { ...entry, manifestHash: 'c'.repeat(64) },
    }),
    /同一提交版本的清单哈希不一致/,
  )
})

test('bridge 登记审核结论，并拒绝不再解析的任务引用', async t => {
  const workspace = await fixture()
  t.after(() => rmSync(workspace.root, { recursive: true, force: true }))
  const { taskRef } = await createdTask(workspace)
  const review = {
    reviewId: 'rev-1', submissionId: 'sub-1', decision: 'approved', feedback: '独立复核通过',
    manifestHash: 'd'.repeat(64), principal: { key: 'user:bob', source: 'owner-registration', verified: false },
  }
  const recorded = await runBridge(python, bridge, workspace.root, { action: 'batch-task-review', taskRef, entry: review })
  assert.equal(recorded.ok, true, JSON.stringify(recorded))
  const task = ledger(workspace).tasks.find(row => row.id === 'BT-1')
  assert.equal(task.batch_reviews.length, 1)
  assert.equal(task.batch_reviews[0].decision, 'approved')
  assert.equal(task.batch_reviews[0].principal.key, 'user:bob')

  const replay = await runBridge(python, bridge, workspace.root, { action: 'batch-task-review', taskRef, entry: review })
  assert.equal(replay.ok, true, JSON.stringify(replay))
  assert.equal(ledger(workspace).tasks.find(row => row.id === 'BT-1').batch_reviews.length, 1)

  // 任务代际变化后旧引用不再解析：账本不得被写入。
  await assert.rejects(
    () => runBridge(python, bridge, workspace.root, {
      action: 'batch-task-review', taskRef: { ...taskRef, taskGeneration: 'deadbeef' },
      entry: { ...review, reviewId: 'rev-2' },
    }),
    /Task generation mismatch/,
  )
  assert.equal(ledger(workspace).tasks.find(row => row.id === 'BT-1').batch_reviews.length, 1)
})
