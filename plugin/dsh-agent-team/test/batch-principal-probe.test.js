import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { createPrincipalProbe, mountPrincipalProbe } from '../src/batch-principal-probe.js'

const registry = {
  get: id => id === 'workspace-a' ? { sessionIds: ['session-a', 'session-b', 'archived'] } : undefined,
  archivedSessionIds: ['archived'],
}
const request = { workspaceId: 'workspace-a', sessionId: 'session-a', batchId: 'batch-1', targetId: 'target-1' }
const viewer = (subjectId, shareId = 'share-a', tenantId = 'tenant-a') => ({
  kind: 'share-viewer', shareId, actor: { providerId: 'provider-a', tenantId, subjectId },
})

test('principal requires the host actor and binds capabilities to the exact target', () => {
  const options = { registry, workspaceIds: ['workspace-a'] }
  const open = createPrincipalProbe(options)
  const executor = open(request, viewer('executor')).principalKey
  const reviewer = open(request, viewer('reviewer')).principalKey
  assert.notEqual(executor, reviewer)
  assert.notEqual(executor, open(request, viewer('executor', 'share-a', 'tenant-b')).principalKey)
  assert.equal(executor, open({ ...request, sessionId: 'session-b' }, viewer('executor', 'share-b')).principalKey)
  assert.throws(() => open(request, { kind: 'owner' }), { code: 'PRINCIPAL_UNVERIFIED' })
  assert.throws(() => open(request, { kind: 'share-viewer', shareId: 'share-a', actor: {} }), { code: 'PRINCIPAL_UNVERIFIED' })
  assert.throws(() => open({ ...request, sessionId: 'archived' }, viewer('executor')), { code: 'PRINCIPAL_PROBE_SCOPE_FORBIDDEN' })
  const restricted = createPrincipalProbe({ ...options, grants: [{
    principalKey: reviewer, workspaceId: 'workspace-a', batchId: 'batch-1', targetId: 'target-1', canReview: true,
  }] })
  assert.deepEqual(restricted(request, viewer('executor')).configuredGrants, { submit: false, review: false })
  assert.deepEqual(restricted(request, viewer('reviewer')).configuredGrants, { submit: false, review: true })
  assert.deepEqual(restricted({ ...request, targetId: 'another-target' }, viewer('reviewer')).configuredGrants, { submit: false, review: false })
})

const packages = process.env.AGENT_TEAM_TYPERT_TEST_ROOT
test('released Cordis Gateway passes only the peer principal into the registered probe', {
  skip: packages ? false : 'set AGENT_TEAM_TYPERT_TEST_ROOT to an isolated installation of the production Typert SDK',
}, async () => {
  const require = createRequire(join(packages, 'package.json'))
  const resolve = name => import(pathToFileURL(require.resolve(name)).href)
  const [{ Context, Service }, { TypertRegistry }, { TypertGatewayService }, protocol, remoteInfo, { z }] = await Promise.all([
    resolve('@deepseek-ai/cordis'), resolve('@deepseek-ai/dsh-typert-registry'), resolve('@deepseek-ai/dsh-api-gateway'),
    resolve('@deepseek-ai/dsh-typert-protocol'), resolve('@deepseek-ai/dsh-typert-protocol/remote-info'), resolve('zod'),
  ])
  const ctx = new Context()
  const decisions = []
  class RemoteAccess extends Service {
    constructor(context) { super(context, 'remoteAccess') }
    decide(input) {
      decisions.push(input)
      return input.resources.every(resource => resource.kind === 'session' && ['session-a', 'session-b'].includes(resource.id))
        ? { kind: 'allow' } : { kind: 'deny', reason: 'test-envelope' }
    }
  }
  const core = [await ctx.plugin(TypertRegistry), await ctx.plugin(RemoteAccess), await ctx.plugin(TypertGatewayService)]
  const reviewer = createPrincipalProbe({ registry, workspaceIds: ['workspace-a'] })(request, viewer('reviewer')).principalKey
  const scope = await mountPrincipalProbe(ctx, { registry, workspaceIds: ['workspace-a'], grants: [{
    principalKey: reviewer, workspaceId: 'workspace-a', batchId: 'batch-1', targetId: 'target-1', canReview: true,
  }] }, { protocol, remoteInfo, z })
  const gateway = ctx.get('typertGateway')
  const call = (principal, requested = request) => gateway.invoke({
    namespace: 'agentTeamPrincipalProbe', method: 'observe', args: { request: requested },
    peer: { principal, signal: new AbortController().signal },
  })
  try {
    assert.ok(ctx.get('typert').local.get('agentTeamPrincipalProbe/observe'))
    const first = await call(viewer('executor'))
    const second = await call(viewer('executor', 'share-b'), { ...request, sessionId: 'session-b' })
    const other = await call(viewer('reviewer'))
    assert.equal(first.principalKey, second.principalKey)
    assert.notEqual(first.principalKey, other.principalKey)
    assert.equal(first.configuredGrants.review, false)
    assert.equal(other.configuredGrants.review, true)
    assert.deepEqual(decisions[0].resources, [{ kind: 'session', id: 'session-a' }])
    await assert.rejects(call(viewer('reviewer'), { ...request, principal: viewer('executor') }))
    await assert.rejects(call(viewer('reviewer'), { ...request, sessionId: 'unshared' }))
    await assert.rejects(call({ kind: 'owner' }), error => error.code === 'remote-access/denied')
    const signal = new AbortController().signal
    const wire = await gateway.invokeRpc('agentTeamPrincipalProbe/observe', { args: { request } }, signal, {
      principal: viewer('reviewer'), signal,
    })
    assert.equal(wire.ok, true)
    assert.deepEqual(wire.value, other)
  } finally {
    await scope.dispose()
    for (const fiber of core.reverse()) await fiber.dispose()
  }
})
