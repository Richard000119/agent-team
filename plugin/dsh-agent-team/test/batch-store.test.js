import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createBatchStore, batchStorePath, BATCH_SCHEMA_VERSION } from '../src/batch-store.js'

// 批次存储的守门判据直接打在 createBatchStore 暴露的真实读写路径上：
// 生产代码与本用例调用的是同一组函数，不测旁路辅助函数。

function tempRoot() {
  return mkdtempSync(join(tmpdir(), 'batch-store-'))
}

function seedBatch(store, { batchId = 'batch-1', targetId = 'ws-a', workspaceId = 'ws-a' } = {}) {
  const at = '2026-11-28T08:00:00.000Z'
  store.insertBatch({
    batchId, schemaVersion: BATCH_SCHEMA_VERSION, title: '批次', sourceWorkspaceId: 'ws-src',
    creatorSubject: 'owner', creatorKind: 'owner', createdAt: at, revision: 1, state: 'open',
  })
  store.insertTarget({
    batchId, targetId, workspaceId, displayName: '工作区', commanderBindingId: 'bind-1',
    commanderRevision: 3, bindingState: 'bound', createdAt: at,
  })
  store.insertOperation({
    action: 'batch-create', requestId: 'req-1', subject: 'owner', fingerprint: 'fp-1',
    batchId, targetId: null, stage: 'committed', resultRef: batchId, createdAt: at, updatedAt: at,
  })
  return { batchId, targetId, workspaceId, at }
}

test('批次存储路径符合契约 §6 的文件放置', () => {
  const root = tempRoot()
  try {
    const path = batchStorePath(root)
    assert.equal(path, join(root, '.agent-team-manager', 'batch-traceability', 'batches.sqlite3'))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('存储打开后建立契约 §2 的全部实体表', () => {
  const root = tempRoot()
  try {
    const store = createBatchStore({ controlRoot: root })
    const tables = store.open().prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(row => row.name)
    for (const expected of ['audit', 'batches', 'dispatch_links', 'meta', 'operations', 'targets', 'attempts']) {
      assert.ok(tables.includes(expected), `缺少表 ${expected}：${tables.join(',')}`)
    }
    assert.equal(store.open().prepare('SELECT value FROM meta WHERE key=?').get('schemaVersion').value, String(BATCH_SCHEMA_VERSION))
    store.close()
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('Target 唯一键为 (batchId,targetId)', () => {
  const root = tempRoot()
  try {
    const store = createBatchStore({ controlRoot: root })
    const { batchId, targetId, at } = seedBatch(store)
    assert.throws(() => store.insertTarget({
      batchId, targetId, workspaceId: 'ws-a', displayName: '重复', commanderBindingId: 'bind-1',
      commanderRevision: 3, bindingState: 'bound', createdAt: at,
    }), /UNIQUE|constraint/i)
    store.close()
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('Operation 唯一键为 (action,requestId)', () => {
  const root = tempRoot()
  try {
    const store = createBatchStore({ controlRoot: root })
    const { batchId, at } = seedBatch(store)
    assert.throws(() => store.insertOperation({
      action: 'batch-create', requestId: 'req-1', subject: 'owner', fingerprint: 'fp-2',
      batchId, targetId: null, stage: 'committed', resultRef: batchId, createdAt: at, updatedAt: at,
    }), /UNIQUE|constraint/i)
    store.close()
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('Dispatch attempt 唯一键为 (batchId,targetId,attemptNo)，且每条 Command 最多属于一个批次目标', () => {
  const root = tempRoot()
  try {
    const store = createBatchStore({ controlRoot: root })
    const { batchId, targetId, workspaceId, at } = seedBatch(store)
    store.insertAttempt({
      batchId, targetId, attemptNo: 1, workspaceId, operationId: 'op-1', fingerprint: 'fp',
      status: 'accepted', reservedAt: at, updatedAt: at,
    })
    assert.throws(() => store.insertAttempt({
      batchId, targetId, attemptNo: 1, workspaceId, operationId: 'op-2', fingerprint: 'fp',
      status: 'accepted', reservedAt: at, updatedAt: at,
    }), /UNIQUE|constraint/i)
    assert.throws(() => store.insertAttempt({
      batchId, targetId: 'other-target', attemptNo: 1, workspaceId, operationId: 'op-1', fingerprint: 'fp',
      status: 'accepted', reservedAt: at, updatedAt: at,
    }), /UNIQUE|constraint/i)
    store.close()
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('每目标只允许一个未结算投递尝试（契约 §5.2）', () => {
  const root = tempRoot()
  try {
    const store = createBatchStore({ controlRoot: root })
    const { batchId, targetId, workspaceId, at } = seedBatch(store)
    store.insertAttempt({
      batchId, targetId, attemptNo: 1, workspaceId, operationId: 'op-1', fingerprint: 'fp',
      status: 'unknown', reservedAt: at, updatedAt: at,
    })
    assert.throws(() => store.insertAttempt({
      batchId, targetId, attemptNo: 2, workspaceId, operationId: 'op-2', fingerprint: 'fp',
      status: 'reserved', reservedAt: at, updatedAt: at,
    }), /UNIQUE|constraint/i)
    assert.equal(store.findUnsettledAttempt(batchId, targetId).operationId, 'op-1')
    // 已结算的尝试不占用未结算名额。
    store.insertAttempt({
      batchId, targetId, attemptNo: 2, workspaceId, operationId: 'op-2', fingerprint: 'fp',
      status: 'accepted', reservedAt: at, updatedAt: at,
    })
    assert.equal(store.findUnsettledAttempt(batchId, targetId).operationId, 'op-1')
    store.close()
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('写事务失败时意图、业务对象与审计事件一起回滚', () => {
  const root = tempRoot()
  try {
    const store = createBatchStore({ controlRoot: root })
    const at = '2026-11-28T08:00:00.000Z'
    assert.throws(() => store.tx(handle => {
      handle.prepare(`INSERT INTO batches(batch_id,schema_version,title,source_workspace_id,creator_subject,creator_kind,created_at,revision,state)
        VALUES(?,?,?,?,?,?,?,?,?)`).run('batch-x', 1, '标题', 'ws-src', 'owner', 'owner', at, 1, 'open')
      handle.prepare('INSERT INTO audit(event_id,batch_id,target_id,action,subject,request_id,stage,detail,at) VALUES(?,?,?,?,?,?,?,?,?)')
        .run('evt-1', 'batch-x', null, 'batch-create', 'owner', 'req-x', 'committed', null, at)
      throw new Error('模拟中途失败')
    }), /模拟中途失败/)
    assert.equal(store.getBatch('batch-x'), null)
    assert.equal(store.listAudit('batch-x').length, 0)
    store.close()
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
