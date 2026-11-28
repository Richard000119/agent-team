import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { createBatchStore } from '../src/batch-store.js'

// 独立复核 B-5 回归：旧形状的批次库（principals 没有 session_id）打开即崩，
// 因为 principals_session 索引曾排在 ALTER 之前。这里用真实旧库复现升级路径。

function legacyDatabase(file) {
  const db = new DatabaseSync(file)
  db.exec(`CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT NOT NULL)`)
  db.exec(`CREATE TABLE batches(
    batch_id TEXT PRIMARY KEY, schema_version INTEGER NOT NULL, title TEXT NOT NULL,
    state TEXT NOT NULL, revision INTEGER NOT NULL, created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL, created_by TEXT NOT NULL, request_id TEXT NOT NULL)`)
  db.exec(`CREATE TABLE targets(
    batch_id TEXT NOT NULL, target_id TEXT NOT NULL, workspace_id TEXT NOT NULL, display_name TEXT,
    task_ref TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    PRIMARY KEY(batch_id, target_id))`)
  // rc.55 之前的主体表：只有登记与撤销字段，没有 session_id
  db.exec(`CREATE TABLE principals(
    principal_key TEXT PRIMARY KEY, label TEXT, workspace_id TEXT,
    roles TEXT NOT NULL, identity_source TEXT NOT NULL, registered_by TEXT,
    revision INTEGER NOT NULL, revoked_at TEXT, revoke_reason TEXT, note TEXT,
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`)
  db.prepare(`INSERT INTO principals(
    principal_key,label,workspace_id,roles,identity_source,registered_by,revision,
    revoked_at,revoke_reason,note,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    'user:legacy', 'legacy', 'ws-a', '["executor"]', 'owner-registration', 'owner:owner', 1,
    null, null, null, '2026-11-27T00:00:00+08:00', '2026-11-27T00:00:00+08:00',
  )
  db.close()
}

test('旧库缺 session_id 时也能打开，并补齐列与索引', () => {
  const root = mkdtempSync(join(tmpdir(), 'batch-migrate-'))
  try {
    const file = join(root, 'batches.sqlite3')
    legacyDatabase(file)

    const store = createBatchStore({ controlRoot: root, file })
    try {
      // 打开阶段不抛「no such column: session_id」
      store.open()
      const principal = store.getPrincipal('user:legacy')
      assert.equal(principal.principalKey, 'user:legacy')
      assert.equal(principal.sessionId, null)
      assert.deepEqual(principal.roles, ['executor'])

      const probe = new DatabaseSync(file)
      try {
        const columns = probe.prepare('PRAGMA table_info(principals)').all().map(row => row.name)
        assert.ok(columns.includes('session_id'), '迁移后应有 session_id 列')
        const indexes = probe.prepare('PRAGMA index_list(principals)').all().map(row => row.name)
        assert.ok(indexes.includes('principals_session'), '迁移后应补建 principals_session 索引')
      } finally { probe.close() }

      // 迁移后仍能按会话绑定新主体
      store.upsertPrincipal({
        principalKey: 'user:new', label: 'new', workspaceId: 'ws-a', roles: ['reviewer'],
        identitySource: 'owner-registration', registeredBy: 'owner:owner', sessionId: 'sess-new',
        note: null, at: '2026-11-29T00:00:00+08:00',
      })
      assert.equal(store.getPrincipalBySession('sess-new').principalKey, 'user:new')
    } finally { store.close() }
  } finally { rmSync(root, { recursive: true, force: true }) }
})
