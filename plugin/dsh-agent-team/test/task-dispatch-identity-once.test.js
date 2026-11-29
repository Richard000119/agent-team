import test from 'node:test'
import assert from 'node:assert/strict'
import { createTaskDispatchService } from '../src/task-dispatch-service.js'
import { IDENTITY_MARK } from '../src/identity-prompts.js'

test('task-dispatch attaches identity only on the first dispatch to a (sessionId, slot) pair', async () => {
  const saved = []
  const delivered = []
  const manager = {
    findCommand: async (wsId, opId) => saved.find(c => c.workspaceId === wsId && c.operationId === opId) || null,
    commands: async () => saved.map(c => ({ ...c })),
    reserve: async row => {
      const cmd = { ...row, id: `cmd-${saved.length + 1}`, status: 'submitted' }
      saved.push(cmd)
      return { existing: false, command: cmd }
    },
    finishDelivery: async (id, patch) => {
      const cmd = saved.find(c => c.id === id)
      Object.assign(cmd, patch)
      return { ...cmd }
    },
  }
  const outcomes = {
    registerDurable: async () => ({ ok: true }),
    describe: () => null,
  }
  const svc = createTaskDispatchService({
    resolveContext: async wsId => ({ workspaceId: wsId, title: 'demo', canonicalRoot: 'D:/demo', stores: { manager, outcomes } }),
    authorizeTarget: async () => ({ sessionId: 's-proj', mechanism: 'session-controller-prompt', slot: 'project-commander' }),
    authorizeRead: async () => {},
    validateTaskRef: async () => ({}),
    delivery: {
      deliver: async ({ text }) => {
        delivered.push(text)
        return { status: 'accepted', accepted: true }
      },
    },
  })
  try {
    await svc.request('task-dispatch', { kind: 'owner' }, {
      workspaceId: 'ws-1', operationId: 'op-1', target: { kind: 'auto' }, text: '第一条任务', confirmed: true,
    })
    await svc.request('task-dispatch', { kind: 'owner' }, {
      workspaceId: 'ws-1', operationId: 'op-2', target: { kind: 'auto' }, text: '第二条任务', confirmed: true,
    })
    assert.equal(delivered.length, 2)
    assert.ok(delivered[0].includes(IDENTITY_MARK), 'first dispatch must include identity descriptor')
    assert.ok(delivered[0].endsWith('第一条任务'))
    assert.equal(delivered[1], '第二条任务', 'second dispatch to same (sessionId, slot) must send raw text only')
  } finally {
    await svc.close()
  }
})
