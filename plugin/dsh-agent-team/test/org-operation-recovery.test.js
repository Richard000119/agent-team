// 组织写操作（org-bind / org-unbind）以前只 reserve、不结算：一旦在里面抛错，
// operations 表里就留下一条永远 `reserved` 的记录，既没有人能提交它，`session-root-abandon`
// 也因为动作名不在白名单而拒绝作废 —— 面板上「未结算」会一直挡着后续动作。
//
// 这里钉住两条新入口：`org-reconcile`（查证：只读目标槽位，写回结论）与
// `org-abandon`（作废：只改本地记录，宿主绑定不动），并钉住失败时立即落 `rejected`。
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRootAuthority } from '../src/root-authority.js'
import { createSessionRootStore, rootFingerprint } from '../src/session-root-store.js'
import { createWorkspaceContextFactory } from '../src/workspace-context.js'
import { readFileSync } from 'node:fs'

const selection = { provider: 'p', model: 'm' }

function harness(t) {
  const root = mkdtempSync(join(tmpdir(), 'org-ops-'))
  const projectPath = join(root, 'project')
  mkdirSync(projectPath)
  const workspaces = new Map([['project', { id: 'project', path: projectPath, sessionIds: ['session-real'] }]])
  const registry = { get: id => workspaces.get(id), list: () => [...workspaces.values()], archivedSessionIds: [] }
  for (const dir of ['.agent-team-manager']) mkdirSync(join(projectPath, dir))
  writeFileSync(join(projectPath, '.agent-team-manager', 'workspace.json'), '{}')
  writeFileSync(join(projectPath, 'agent_team.py'), '# fixture')
  const sessions = new Map([['session-real', { meta: { id: 'session-real', cwd: projectPath }, events: [] }]])
  const host = {
    async inspect(id) {
      if (!sessions.has(id)) throw Object.assign(Error('session/not-found'), { code: 'session/not-found', status: 404 })
      return structuredClone(sessions.get(id))
    },
    async create() { throw Error('组织操作不应创建会话') },
    async selectModel() { throw Error('组织操作不应改模型') },
  }
  const lookup = name => ({ sessionController: host })[name]
  const contexts = createWorkspaceContextFactory({ registry, controlRoot: root, python: 'fixture-python', lookup })
  const authority = createRootAuthority({ controlRoot: root, registry, lookup, authorizeWorkspace: (id, operation) => contexts.resolveContext(id, operation) })
  t.after(() => rmSync(root, { recursive: true, force: true }))
  // Mirror root-authority.js:66 exactly: the reservation is what a stuck write leaves behind.
  const reserve = (operationId, action, input) => {
    const store = createSessionRootStore({ root })
    try {
      store.reserve({ actor: 'org-owner', operationId, action, fingerprint: rootFingerprint({ action, envelope: input }), input })
    } finally { store.close() }
  }
  const bindReal = (operationId = 'org-ok') => authority.orgWrite('org-bind', { slot: 'project-commander' }, {
    operationId, workspaceId: 'project', slot: 'project-commander', sessionId: 'session-real', expectedRevision: 0,
  })
  return { root, authority, reserve, bindReal }
}

test('组织写入成功时不留未结算记录', async t => {
  const h = harness(t)
  const result = await h.bindReal()
  assert.equal(result.binding.sessionId, 'session-real')
  const rows = await h.authority.orgOperations()
  assert.equal(rows.length, 1)
  assert.equal(rows[0].state, 'created')
  assert.equal(rows[0].binding?.bindingId, result.binding.bindingId)
})

test('组织写入抛错时立刻落 rejected，不再永久 pending', async t => {
  const h = harness(t)
  await assert.rejects(h.authority.orgWrite('org-bind', { slot: 'project-commander' }, {
    operationId: 'org-fail', workspaceId: 'project', slot: 'project-commander', sessionId: 'session-ghost', expectedRevision: 0,
  }))
  const rows = await h.authority.orgOperations()
  const stuck = rows.find(row => row.operationId === 'org-fail')
  assert.equal(stuck.state, 'rejected')
  assert.ok(stuck.error?.code, '失败要有错误码，便于界面解释')
})

test('遗留未结算的 org-bind：查证给出 uncertain 结论，并保留可作废状态', async t => {
  const h = harness(t)
  h.reserve('org-legacy', 'org-bind', { operationId: 'org-legacy', workspaceId: 'project', slot: 'project-commander', sessionId: 'session-real', expectedRevision: 0 })
  const inspected = await h.authority.orgReconcile('org-legacy')
  const operation = inspected.operation
  assert.equal(operation.state, 'unknown')
  assert.equal(operation.error.code, 'ORG_WRITE_UNVERIFIED')
  assert.match(operation.error.message, /现在没有/)
})

test('遗留未结算的 org-bind：槽位已被别人占用时明确报出主体差异', async t => {
  const h = harness(t)
  h.reserve('org-moved', 'org-bind', { operationId: 'org-moved', workspaceId: 'project', slot: 'project-commander', sessionId: 'session-old', expectedRevision: 0 })
  await h.bindReal('org-other')
  const operation = (await h.authority.orgReconcile('org-moved')).operation
  assert.equal(operation.state, 'unknown')
  assert.equal(operation.error.code, 'ORG_SLOT_CHANGED')
  assert.match(operation.error.message, /session-real/)
})

test('查证把「其实已经写成」的遗留记录收口为 created', async t => {
  const h = harness(t)
  await h.bindReal('org-winner')
  h.reserve('org-late', 'org-bind', { operationId: 'org-late', workspaceId: 'project', slot: 'project-commander', sessionId: 'session-real', expectedRevision: 1 })
  const operation = (await h.authority.orgReconcile('org-late')).operation
  assert.equal(operation.state, 'created')
  assert.equal(operation.binding.sessionId, 'session-real')
})

test('org-unbind 查证：绑定已不在即视为完成，仍在则保留 unknown', async t => {
  const h = harness(t)
  const bound = await h.bindReal('org-bound')
  h.reserve('org-unbound-late', 'org-unbind', { operationId: 'org-unbound-late', workspaceId: 'project', slot: 'project-commander', sessionId: 'session-real', bindingId: bound.binding.bindingId, expectedRevision: 1 })
  const still = (await h.authority.orgReconcile('org-unbound-late')).operation
  assert.equal(still.state, 'unknown')
  assert.equal(still.error.code, 'ORG_UNBIND_UNVERIFIED')
  await h.authority.unbind({ operationId: 'org-real-unbind', workspaceId: 'project', slot: 'project-commander', sessionId: 'session-real', bindingId: bound.binding.bindingId, expectedRevision: 1 })
  const done = (await h.authority.orgReconcile('org-unbound-late')).operation
  assert.equal(done.state, 'created')
  assert.equal(done.revoked.bindingId, bound.binding.bindingId)
})

test('作废只改本地记录，宿主绑定与槽位版本都不动', async t => {
  const h = harness(t)
  await h.bindReal('org-kept')
  h.reserve('org-abandon-me', 'org-bind', { operationId: 'org-abandon-me', workspaceId: 'project', slot: 'project-commander', sessionId: 'session-real', expectedRevision: 0 })
  const before = await h.authority.inspect('project')
  const result = await h.authority.orgAbandon('org-abandon-me')
  assert.equal(result.abandoned, true)
  assert.equal(result.operation.state, 'rejected')
  assert.equal(result.operation.error.code, 'ABANDONED_BY_OPERATOR')
  assert.match(result.operation.error.message, /绑定没有被改动/)
  const after = await h.authority.inspect('project')
  assert.deepEqual(after.bindings, before.bindings)
  assert.deepEqual(after.slotRevisions, before.slotRevisions)
  const again = await h.authority.orgAbandon('org-abandon-me')
  assert.equal(again.abandoned, false, '重复作废是幂等的')
})

test('已落定的组织操作不可作废（成功写入仍要能被查到）', async t => {
  const h = harness(t)
  await h.bindReal('org-done')
  await assert.rejects(h.authority.orgAbandon('org-done'), error => /OPERATION_ALREADY_(CREATED|BOUND)/.test(error.code))
})

test('入口接线：组织模型与 HTTP 路由都认识查证与作废', () => {
  const model = readFileSync(new URL('../src/org-model.js', import.meta.url), 'utf8')
  const index = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8')
  assert.match(model, /body\.action === 'org-reconcile'/)
  assert.match(model, /body\.action === 'org-abandon'/)
  assert.match(model, /authority\.orgReconcile/)
  assert.match(model, /authority\.orgAbandon/)
  assert.match(model, /result\.orgOperations = await orgOperations\(\)/)
  assert.match(index, /'org-reconcile','org-abandon'/)
})
