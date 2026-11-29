// 只读：打印 overall-commander 绑定原文，确认它的 workspaceId 到底是什么。
import { DatabaseSync } from 'node:sqlite'
const db = new DatabaseSync('D:/技术研发部/agent-team/.agent-team-session-roots/roots.sqlite3', { readOnly: true })
try {
  const row = db.prepare("SELECT binding_id,slot,scope,session_id,revision,value FROM bindings WHERE slot='overall-commander'").get()
  console.log('row:', row.binding_id, row.slot, 'scope=' + row.scope, row.session_id, 'rev=' + row.revision)
  const value = JSON.parse(row.value || '{}')
  console.log('value keys:', Object.keys(value).join(', '))
  console.log('workspaceId:', JSON.stringify(value.workspaceId), '| role:', JSON.stringify(value.role), '| modelState:', JSON.stringify(value.modelState))
  const revisions = db.prepare("SELECT * FROM slot_revisions").all()
  console.log('slot_revisions:', JSON.stringify(revisions))
} finally { db.close() }
