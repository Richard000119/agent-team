// Exercise the workbench session-link surface against the running host, the way
// the role-binding panel does. Each step is the exact POST the UI sends, so a pass
// here means the button works; a failure carries the same error code the panel
// would render.
//
//   node scripts/gui-flow-check.mjs <base> list
//   node scripts/gui-flow-check.mjs <base> inspect <operationId>
//   node scripts/gui-flow-check.mjs <base> ensure <sessionId>
//   node scripts/gui-flow-check.mjs <base> bind <sessionId> <slot> <expectedRevision>
//   node scripts/gui-flow-check.mjs <base> unbind <sessionId> <slot> <bindingId> <expectedRevision>
//   node scripts/gui-flow-check.mjs <base> send <targetBindingId> <expectedRevision> <text>
//   node scripts/gui-flow-check.mjs <base> model <sessionId>
//   node scripts/gui-flow-check.mjs <base> repair <sessionId> <operationId> <provider> <model>
import { randomUUID } from 'node:crypto'
import { hostClient } from './gui-api-probe.mjs'

const WORKSPACE_ID = '92ab26c6-5281-4d56-9cb8-3247acdde1db'

const [base, command, ...rest] = process.argv.slice(2)
if (!base || !command) {
  console.error('usage: node scripts/gui-flow-check.mjs <base> <command> [args]')
  process.exit(2)
}
const client = hostClient(base)

async function link (body) {
  const out = await client.call('/api/agent-team/session-link', {
    method: 'POST',
    body: JSON.stringify({ contractVersion: 1, ...body }),
  })
  const label = body.action
  console.log(`\n=== ${label} -> HTTP ${out.status} ===`)
  console.log(JSON.stringify(out.json ?? out.text, null, 1))
  return out
}

const show = value => console.log(JSON.stringify(value, null, 1))

switch (command) {
  case 'list': {
    await link({ action: 'session-root-list', workspaceId: WORKSPACE_ID })
    break
  }
  case 'inspect': {
    await link({ action: 'session-root-inspect', workspaceId: WORKSPACE_ID, operationId: rest[0] })
    break
  }
  case 'ensure': {
    const sessionId = rest[0]
    const operationId = randomUUID()
    console.log('operationId ' + operationId)
    await link({
      action: 'session-root-ensure',
      workspaceId: WORKSPACE_ID,
      operationId,
      mode: 'existing',
      modelPolicy: 'preserve',
      sessionId,
    })
    break
  }
  case 'bind': {
    const [sessionId, slot, expectedRevision] = rest
    const operationId = randomUUID()
    console.log('operationId ' + operationId)
    await link({
      action: 'session-root-bind',
      workspaceId: WORKSPACE_ID,
      operationId,
      slot,
      sessionId,
      expectedRevision: Number(expectedRevision),
    })
    break
  }
  case 'unbind': {
    const [sessionId, slot, bindingId, expectedRevision] = rest
    const operationId = randomUUID()
    console.log('operationId ' + operationId)
    await link({
      action: 'session-root-unbind',
      workspaceId: WORKSPACE_ID,
      operationId,
      slot,
      sessionId,
      bindingId,
      expectedRevision: Number(expectedRevision),
    })
    break
  }
  case 'send': {
    const [targetBindingId, expectedRevision, text] = rest
    const requestId = randomUUID()
    console.log('requestId ' + requestId)
    await link({
      action: 'command-message-send',
      requestId,
      targetBindingId,
      expectedRevision: Number(expectedRevision),
      body: text,
    })
    break
  }
  case 'catalog': {
    const out = await client.call('/api/agent-team/session-link', {
      method: 'POST',
      body: JSON.stringify({ contractVersion: 1, action: 'model-catalog', workspaceId: WORKSPACE_ID }),
    })
    console.log(`\n=== model-catalog -> HTTP ${out.status} ===`)
    console.log(JSON.stringify(out.json ?? out.text).slice(0, 6000))
    break
  }
  case 'model': {
    await link({ action: 'session-root-model-check', workspaceId: WORKSPACE_ID, sessionId: rest[0] })
    break
  }
  case 'repair': {
    const [sessionId, operationId, provider, model] = rest
    await link({
      action: 'session-root-model-repair',
      workspaceId: WORKSPACE_ID,
      sessionId,
      operationId,
      selection: { provider, model },
    })
    break
  }
  case 'full': {
    // The whole panel sequence in one run: reuse the session, bind the slot,
    // then read the bindings back. Each step is the POST its button sends.
    const [sessionId, slot = 'overall-commander'] = rest
    const ensureId = randomUUID()
    const ensured = await link({
      action: 'session-root-ensure',
      workspaceId: WORKSPACE_ID,
      operationId: ensureId,
      mode: 'existing',
      modelPolicy: 'preserve',
      sessionId,
    })
    if (ensured.json?.ok !== true || ensured.json?.data?.operation?.state !== 'created') {
      console.log('\nSTOP: the panel would still refuse to bind — see the error above.')
      break
    }
    const listed = await client.call('/api/agent-team/session-link', {
      method: 'POST',
      body: JSON.stringify({ contractVersion: 1, action: 'session-root-list', workspaceId: WORKSPACE_ID }),
    })
    const revision = listed.json?.data?.revision ?? 0
    await link({
      action: 'session-root-bind',
      workspaceId: WORKSPACE_ID,
      operationId: randomUUID(),
      slot,
      sessionId,
      expectedRevision: revision,
    })
    await link({ action: 'session-root-list', workspaceId: WORKSPACE_ID })
    break
  }
  case 'state': {
    const out = await client.call('/api/agent-team')
    show({ version: out.json?.version, sessionLink: out.json?.sessionLink })
    break
  }
  default:
    console.error('unknown command ' + command)
    process.exit(2)
}
