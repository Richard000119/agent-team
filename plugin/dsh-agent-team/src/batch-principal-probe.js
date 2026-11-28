import { createHash } from 'node:crypto'
import { fail } from './core.js'

const namespace = 'agentTeamPrincipalProbe'
const method = 'observe'
const packageName = 'dsh-agent-team'

const safeId = value => typeof value === 'string' && value.length <= 512 && value.trim().length > 0

export function createPrincipalProbe({ registry, workspaceIds = [], grants = [] }) {
  const enabledWorkspaces = new Set(workspaceIds)
  return (request, principal) => {
    const actor = principal?.actor
    if (principal?.kind !== 'share-viewer' || !safeId(principal.shareId) ||
        ![actor?.providerId, actor?.tenantId, actor?.subjectId].every(safeId)) {
      throw fail('宿主未提供可验证的协作主体', 403, 'PRINCIPAL_UNVERIFIED')
    }
    const { workspaceId, sessionId, batchId, targetId } = request
    const workspace = enabledWorkspaces.has(workspaceId) ? registry.get(workspaceId) : null
    if (!workspace?.sessionIds?.includes(sessionId) || (registry.archivedSessionIds ?? []).includes(sessionId)) {
      throw fail('会话未获准用于主体预检', 403, 'PRINCIPAL_PROBE_SCOPE_FORBIDDEN')
    }
    const identity = JSON.stringify([actor.providerId, actor.tenantId, actor.subjectId])
    const principalKey = 'liveshare:' + createHash('sha256').update(identity).digest('hex')
    const matches = grants.filter(grant => grant.principalKey === principalKey &&
      grant.workspaceId === workspaceId && grant.batchId === batchId && grant.targetId === targetId)
    return {
      principalKey,
      sessionId,
      configuredGrants: {
        submit: matches.some(grant => grant.canSubmit === true),
        review: matches.some(grant => grant.canReview === true),
      },
    }
  }
}

/** Mount only the read-only probe. Typert supplies invocation.peer and enforces LiveShare policy before the handler. */
export function mountPrincipalProbe(ctx, { registry, workspaceIds, grants }, { protocol, remoteInfo, z }) {
  const resolve = createPrincipalProbe({ registry, workspaceIds, grants })
  const id = z.string().min(1).max(512)
  const input = () => z.strictObject({ workspaceId: id, sessionId: id, batchId: id, targetId: id })
  const output = () => z.strictObject({
    principalKey: id,
    sessionId: id,
    configuredGrants: z.strictObject({ submit: z.boolean(), review: z.boolean() }),
  })
  const codec = (name, create) => ({ mode: 'strict', typeSymbol: packageName + '#' + name, create })
  const requestCodec = codec('PrincipalProbeRequest', input)
  const resultCodec = codec('PrincipalProbeResult', output)
  const remote = remoteInfo.createTypertRemoteInfo({
    package: packageName,
    methods: {
      [namespace + '/' + method]: {
        service: namespace,
        description: 'Read the authenticated LiveShare principal and its configured batch preflight grant.',
        invocation: { kind: 'direct' },
        parameters: [{ name: 'request', source: 'json', codec: requestCodec, strictCodec: requestCodec }],
        result: resultCodec,
      },
    },
  }, z)
  const initialize = []
  class PrincipalProbe extends protocol.TypertRemoteService {
    static inject = ['typert']

    constructor(context) {
      super(context, namespace)
      for (const initializer of initialize) initializer.call(this)
      this.ctx.get('typert').register({ package: packageName, face: 'host', invocations: remote.descriptors,
        schemas: [{ name: 'PrincipalProbeRequest', create: input }, { name: 'PrincipalProbeResult', create: output }] })
    }

    observe(request) {
      try {
        return resolve(request, protocol.principalOf(this.ctx.invocation))
      } catch (error) {
        if (error.status !== 403) throw error
        throw new protocol.RemoteError('remote-access/denied', error.message, {
          action: namespace + '/' + method,
          reason: error.code,
        })
      }
    }
  }
  protocol.Remote({ name: method, resources: { session: request => request.sessionId } })(PrincipalProbe.prototype.observe, {
    kind: 'method', name: method, private: false, static: false,
    addInitializer(initializer) { initialize.push(initializer) },
  })
  return ctx.plugin(PrincipalProbe)
}
