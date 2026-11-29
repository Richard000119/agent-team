// Probe: what does task-dispatch return when the workspace gate is closed, and
// which failures reach the client's "definite rejection" journal?
//   node scripts/probe-dispatch-gate.mjs
import { mkdtemp, mkdir, cp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { validateDispatchInput } from '../src/task-dispatch-service.js'

const REPO = resolve('../..')
const PYTHON = process.env.TEAM_TEST_PYTHON ||
  join(process.env.LOCALAPPDATA || '', 'Programs', 'DSH Desktop', 'resources', 'office-runtime', 'primary-runtime', 'dependencies', 'python', 'python.exe')
const { apply } = await import(pathToFileURL(resolve('src/index.js')).href)

const control = await mkdtemp(join(tmpdir(), 'probe2-control-'))
const root = await mkdtemp(join(tmpdir(), 'probe2-ws-'))
await cp(join(REPO, 'agent_team.py'), join(root, 'agent_team.py'))
const id = 'ws-gate'

const routes = new Map()
const map = new Map([[id, { id, path: root, title: 'gate' }]])
const ctx = {
  connection: { fetch: { register: r => routes.set(r.path, r) } },
  workspaceRegistry: { get: key => map.get(key), list: () => [...map.values()] },
  sessions: { get: () => undefined },
  sessionPersistence: { stat: async () => null },
  subagents: { listDescendants: async () => [], prompt: async () => ({ messageId: 'm' }), interruptByParent: () => {} },
  sessionController: { inspect: async key => ({ meta: { id: key } }), prompt: async () => ({ messageId: 'm' }) },
  logger: { warn: () => {} },
  on: () => () => {},
}
apply(ctx, { workspaceRoot: control, python: PYTHON, features: { multiWorkspaceLedger: true, unifiedDispatch: true } })
const route = routes.get('/api/agent-team')
const post = async body => {
  const response = await route.fetch(new Request('http://t/api/agent-team', { method: 'POST', body: JSON.stringify(body) }))
  return { status: response.status, body: await response.json() }
}

try {
  console.log('\n== A. uninitialized workspace, multiline text ==')
  const multiline = '第一行：目标\n第二行：验收\n第三行：证据路径 D:\\tmp\\x'
  const r = await post({
    action: 'task-dispatch', workspaceId: id, operationId: 'op-multiline-1',
    target: { kind: 'session', sessionId: 'session-x' }, text: multiline, confirmed: true, clientTimeZone: 'Asia/Shanghai',
  })
  console.log(JSON.stringify(r))

  console.log('\n== B. same text, initialized workspace ==')
  const control2 = await mkdtemp(join(tmpdir(), 'probe2-control2-'))
  const root2 = await mkdtemp(join(tmpdir(), 'probe2-ws2-'))
  await cp(join(REPO, 'agent_team.py'), join(root2, 'agent_team.py'))
  await mkdir(join(root2, '.agent-team-manager'), { recursive: true })
  await writeFile(join(root2, '.agent-team-manager', 'workspace.json'), JSON.stringify({ schemaVersion: 1, enabledAt: new Date().toISOString(), requestId: 'seed' }))
  const routes2 = new Map(), map2 = new Map([['ws-ok', { id: 'ws-ok', path: root2, title: 'ok' }]])
  const ctx2 = {
    connection: { fetch: { register: r => routes2.set(r.path, r) } },
    workspaceRegistry: { get: key => map2.get(key), list: () => [...map2.values()] },
    sessions: { get: () => undefined }, sessionPersistence: { stat: async () => null },
    subagents: { listDescendants: async () => [], prompt: async () => ({ messageId: 'm' }) }, // no sessionController.prompt => session target unsupported
    sessionController: { inspect: async key => ({ meta: { id: key } }), prompt: async () => ({ messageId: 'm' }) },
    logger: { warn: () => {} }, on: () => () => {},
  }
  apply(ctx2, { workspaceRoot: control2, python: PYTHON, features: { multiWorkspaceLedger: true, unifiedDispatch: true } })
  const route2 = routes2.get('/api/agent-team')
  const response = await route2.fetch(new Request('http://t/api/agent-team', { method: 'POST', body: JSON.stringify({
    action: 'task-dispatch', workspaceId: 'ws-ok', operationId: 'op-multiline-2',
    target: { kind: 'session', sessionId: 'session-x' }, text: multiline, confirmed: true, clientTimeZone: 'Asia/Shanghai',
  }) }))
  const body = await response.json()
  console.log('status', response.status, JSON.stringify({ ok: body.ok, status: body.command?.status, delivery: body.command?.delivery?.status, error: body.error, textRoundTrip: body.command?.text === multiline, chars: body.command?.text?.length }))

  console.log('\n== C. validator accepts newlines ==')
  validateDispatchInput('task-dispatch', { workspaceId: 'w', operationId: 'o', target: { kind: 'session', sessionId: 's' }, text: multiline, confirmed: true })
  console.log('validator OK, normalized? no trim applied to text')

  await rm(root2, { recursive: true, force: true }); await rm(control2, { recursive: true, force: true })
} finally {
  await rm(control, { recursive: true, force: true }); await rm(root, { recursive: true, force: true })
}
