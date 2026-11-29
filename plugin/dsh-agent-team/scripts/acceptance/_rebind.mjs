import { hostClient } from '../gui-api-probe.mjs'

const base = process.env.DSH_WEB_URL ?? 'http://127.0.0.1:57944'
const c = hostClient(base)
const call = async (action, extra = {}) => {
  const response = await c.call('/api/agent-team', { method: 'POST', body: JSON.stringify({ contractVersion: 1, action, ...extra }) })
  return response
}

const workspaceId = '92ab26c6-5281-4d56-9cb8-3247acdde1db'
const mode = process.argv[2] ?? 'to-me'

const targetSession = mode === 'restore'
  ? 'session-6b0abaac-fcf8-4753-be63-51646edfce05'
  : 'session-a3e4db4a-4ebc-434d-96a2-17bd3d3c5be3'
const expectedRevision = Number(process.argv[3] ?? (mode === 'restore' ? 2 : 1))

const result = await call('session-root-bind', {
  operationId: `rebind-${mode}-${Date.now()}`,
  workspaceId,
  slot: 'project-commander',
  sessionId: targetSession,
  expectedRevision,
})
console.log(JSON.stringify({ mode, targetSession, expectedRevision, status: result.status, body: result.json ?? result.text }, null, 2))
