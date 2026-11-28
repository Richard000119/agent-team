import test from 'node:test'
import assert from 'node:assert/strict'
import { dispatchFixture } from './task-dispatch-fixtures.mjs'

// 操作者裁定（2026-11-28）：指挥站的总指挥是全局角色，允许任何工作区直接向它下发；
// 其他槽位（项目指挥 / 角色 / 成员）仍必须属于签发目录。这条用例把两种方向都钉住，
// 否则“放宽总指挥”很容易顺手把跨工作区的项目指挥也放进来。
const overseerTarget = binding => ({ kind: 'commander', bindingId: binding.bindingId, expectedRevision: binding.revision })

test('a workspace may dispatch to the station overseer even though it lives elsewhere', async t => {
  const f = await dispatchFixture(t, { multi: true })
  // station = b, overseer bound there; workspace = a
  const overseer = await f.bind('root-b', 'b', 'overall-commander', 0)
  assert.equal(overseer.slot, 'overall-commander')
  assert.equal(overseer.workspaceId, 'b')

  const sent = await f.send({
    workspaceId: 'a',
    operationId: 'cross-overseer-1',
    target: overseerTarget(overseer),
    text: '这是工作区 a 向指挥站总指挥上报的一件事',
  })
  assert.equal(sent.status, 200, JSON.stringify(sent.body))
  assert.equal(sent.body.command.status, 'accepted')
  // 指令登记在签发的工作区 a，投递目标是 b 里的总指挥会话。
  assert.equal(sent.body.command.workspaceId, 'a')
  assert.equal(sent.body.command.deliveryTarget.sessionId, 'root-b')
  assert.equal(f.prompts.length, 1)
  assert.equal(f.prompts[0].request.sessionId, 'root-b')
  // 身份说明按 overall-commander 槽位注入，不是项目指挥官。
  const delivered = f.prompts[0].request.content.map(part => part.text ?? '').join('')
  assert.match(delivered, /\[\[DSH-AGENT-TEAM-IDENTITY\]\] slot=overall-commander/)
  assert.match(delivered, /【总指挥】/)
})

test('another workspace\'s PROJECT commander stays refused across directories', async t => {
  const f = await dispatchFixture(t, { multi: true })
  const ownCommander = await f.bind('root-a', 'a', 'project-commander', 0)
  const foreignCommander = await f.bind('root-b', 'b', 'project-commander', 0)
  assert.equal(ownCommander.workspaceId, 'a')
  assert.equal(foreignCommander.workspaceId, 'b')

  const refused = await f.send({
    workspaceId: 'a',
    operationId: 'cross-project-1',
    target: overseerTarget(foreignCommander),
    text: '不应被接受',
  })
  assert.equal(refused.status, 403, JSON.stringify(refused.body))
  assert.equal(refused.body.error.code, 'WORKSPACE_FORBIDDEN')
  assert.equal(f.prompts.length, 0, '拒绝必须发生在投递之前')

  // 本工作区的项目指挥照常可用，放宽没有把正常路径弄坏。
  const ok = await f.send({ workspaceId: 'a', operationId: 'own-project-1', target: overseerTarget(ownCommander), text: '本工作区的指令' })
  assert.equal(ok.status, 200, JSON.stringify(ok.body))
  assert.equal(ok.body.command.deliveryTarget.sessionId, 'root-a')
})

test('the overseer exception still requires an exact binding revision', async t => {
  const f = await dispatchFixture(t, { multi: true })
  const overseer = await f.bind('root-b', 'b', 'overall-commander', 0)
  const stale = await f.send({
    workspaceId: 'a',
    operationId: 'cross-overseer-stale',
    target: { kind: 'commander', bindingId: overseer.bindingId, expectedRevision: overseer.revision + 1 },
    text: '版本不符',
  })
  assert.ok(stale.status >= 400, JSON.stringify(stale.body))
  assert.ok(['BINDING_STALE', 'ROLE_NOT_BOUND'].includes(stale.body.error.code), stale.body.error.code)
  assert.equal(f.prompts.length, 0)
})

test('a forged overseer binding id is refused', async t => {
  const f = await dispatchFixture(t, { multi: true })
  await f.bind('root-b', 'b', 'overall-commander', 0)
  const forged = await f.send({
    workspaceId: 'a',
    operationId: 'cross-overseer-forged',
    target: { kind: 'commander', bindingId: 'forged-binding-id', expectedRevision: 1 },
    text: '伪造绑定',
  })
  assert.ok(forged.status >= 400, JSON.stringify(forged.body))
  assert.equal(f.prompts.length, 0)
})
