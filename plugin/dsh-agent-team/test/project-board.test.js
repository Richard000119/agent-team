import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildProjectBoard, buildProgressCommandArgv } from '../src/project-board.js'
import { registerSessionLinkTools } from '../src/session-link-tools.js'
import { createSessionLinkRuntime } from '../src/session-link-runtime.js'
import { apply } from '../src/index.js'
import { describePythonResolution } from '../src/python-resolver.js'
import { harness } from './helpers/batch-delivery-fixture.js'

const PLUGIN_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const TEMPLATE_TRACKER = join(PLUGIN_ROOT, 'templates', 'tracker', 'agent_team.py')

test('buildProjectBoard projects task stages, progress history, dependencies, roles, and live sessions', () => {
  const board = buildProjectBoard({
    workspaceId: 'ws-1',
    workspaceTitle: '研发工作区',
    snapshot: {
      tracker: true,
      projects: [{
        slug: 'alpha',
        metadata: { slug: 'alpha', goal: '打通共享任务板', status: 'active', created_at: '2026-12-01T10:00:00+08:00' },
        tasks: [
          {
            id: 'T-1', title: '后端接口', team: 'engineering', role: 'dev', assignee: 'sess-dev',
            status: 'in_progress', stage: '实现', progress_note: '已完成路由与权限校验',
            progress_percent: 70, progress_updated_at: '2026-12-01T10:30:00+08:00', progress_by: 'role:dev',
            progress_history: [
              { at: '2026-12-01T10:10:00+08:00', by: 'role:dev', stage: '设计', note: '确定接口字段', percent: 25, artifacts: [] },
              { at: '2026-12-01T10:30:00+08:00', by: 'role:dev', stage: '实现', note: '已完成路由与权限校验', percent: 70, artifacts: ['artifacts/api.md'] },
            ],
            depends_on: [], artifacts: ['artifacts/api.md'], summary: '',
          },
          {
            id: 'T-2', title: '测试验收', team: 'qa', role: 'qa', assignee: null,
            status: 'pending', depends_on: ['T-1'], artifacts: [], summary: '',
          },
        ],
      }],
    },
    bindings: [
      { workspaceId: 'ws-1', slot: 'project-commander', sessionId: 'sess-cmd', bindingId: 'b-cmd' },
      { workspaceId: 'ws-1', slot: 'role:dev', sessionId: 'sess-dev', bindingId: 'b-dev' },
      { workspaceId: 'ws-1', slot: 'role:qa', sessionId: 'sess-qa', bindingId: 'b-qa' },
    ],
    observation: {
      sessions: [
        { id: 'sess-dev', title: '后端开发', activity: 'running', execution: { phase: 'tool', latestTool: 'edit_file', turnStartedAt: '2026-12-01T10:29:00Z' } },
        { id: 'sess-qa', title: '测试工程师', activity: 'idle', execution: { phase: 'idle', latestTool: null } },
      ],
    },
  })

  assert.equal(board.workspaceId, 'ws-1')
  assert.equal(board.roles.length, 3)
  assert.equal(board.roles[0].slot, 'project-commander')
  assert.equal(board.projects.length, 1)
  const proj = board.projects[0]
  assert.equal(proj.counts.in_progress, 1)
  assert.equal(proj.counts.pending, 1)
  assert.deepEqual(proj.readyTaskIds, [])

  const t1 = proj.tasks.find(t => t.id === 'T-1')
  assert.equal(t1.stage, '实现')
  assert.equal(t1.progressPercent, 70)
  assert.equal(t1.progressNote, '已完成路由与权限校验')
  assert.equal(t1.progressHistory.length, 2)
  assert.equal(t1.liveSession.matchBasis, 'assignee-session')
  assert.equal(t1.liveSession.latestTool, 'edit_file')

  const t2 = proj.tasks.find(t => t.id === 'T-2')
  assert.deepEqual(t2.blockedBy, ['T-1'])
  assert.equal(t2.ready, false)
  assert.equal(t2.liveSession.matchBasis, 'role-slot')
  assert.equal(t2.liveSession.slot, 'role:qa')
})

test('buildProgressCommandArgv validates fields and builds CLI arguments', () => {
  const argv = buildProgressCommandArgv({
    slug: 'alpha', taskId: 'T-1', stage: '自测', note: '单测全部通过', percent: 90, artifactPaths: ['artifacts/test.log'],
  }, 'role:dev')
  assert.deepEqual(argv, [
    'progress-task', 'alpha', 'T-1', '--note', '单测全部通过',
    '--stage', '自测', '--percent', '90', '--by', 'role:dev', '--artifact', 'artifacts/test.log',
  ])
  assert.throws(() => buildProgressCommandArgv({ slug: 'alpha', taskId: 'T-1', note: ' ' }), /note/)
  assert.throws(() => buildProgressCommandArgv({ slug: 'alpha', taskId: 'T-1', note: 'ok', percent: 120 }), /percent/)
})

test('session-link-tools registers project_board_read, task_progress_update, batch_list_read, and batch_board_read', () => {
  const registered = []
  const handle = registerSessionLinkTools({
    tools: { register: def => { registered.push(def); return () => {} } },
    defineTool: def => def,
    lookup: () => null,
    registry: { list: () => [] },
    run: async () => ({ ok: true }),
  })
  try {
    const byName = new Map(registered.map(t => [t.name, t]))
    assert.ok(byName.has('project_board_read'))
    assert.equal(byName.get('project_board_read').parameters.includeHistory?.type, 'boolean')

    assert.ok(byName.has('task_progress_update'))
    assert.equal(byName.get('task_progress_update').parameters.percent?.type, 'number')
    assert.equal(byName.get('task_progress_update').parameters.artifactPaths?.type, 'array')
    assert.equal(byName.get('task_progress_update').parameters.artifactPaths?.items?.type, 'string')

    assert.ok(byName.has('batch_list_read'))
    assert.ok(byName.has('batch_board_read'))
  } finally {
    handle.close()
  }
})

test('batch-service grants bound workspace roles read-only visibility on their own workspace only', async () => {
  const h = harness()
  try {
    const created = await h.ask({
      action: 'batch-create', requestId: 'b-role-vis', sourceWorkspaceId: 'ws-src', title: '角色可见批次',
      targets: [
        { targetId: 'ws-a', workspaceId: 'ws-a' },
        { targetId: 'ws-b', workspaceId: 'ws-b' },
      ],
    })
    assert.equal(created.status, 200)
    const batchId = created.body.batch.batchId

    const devRole = {
      kind: 'session', sessionId: 'sess-dev-a', workspaceId: 'ws-a',
      slot: 'role:dev', bindingId: 'bind-dev-a', revision: 1,
    }
    const listed = await h.ask({ action: 'batch-list' }, devRole)
    assert.equal(listed.status, 200)
    assert.equal(listed.body.scope, 'workspace-role')
    assert.equal(listed.body.batches.length, 1)
    assert.equal(listed.body.batches[0].visibleTargetCount, 1)

    const board = await h.ask({ action: 'batch-board', batchId }, devRole)
    assert.equal(board.status, 200)
    assert.equal(board.body.targets.length, 1)
    assert.equal(board.body.targets[0].workspaceId, 'ws-a')

    // Cannot read another workspace's artifacts or execute management writes.
    const crossArt = await h.ask({ action: 'batch-artifacts', batchId, targetId: 'ws-b' }, devRole)
    assert.equal(crossArt.status, 403)
    assert.equal(crossArt.body.error.code, 'WORKSPACE_FORBIDDEN')

    const closeAttempt = await h.ask({
      action: 'batch-close', requestId: 'role-close-1', batchId, expectedRevision: created.body.batch.revision,
    }, devRole)
    assert.equal(closeAttempt.status, 403)
    assert.equal(closeAttempt.body.error.code, 'MANAGE_ALL_REQUIRED')
  } finally {
    h.close()
  }
})

test('session-link runtime dispatches board actions to projectBoard handler without requiring workspaceId', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-board-rt-'))
  try {
    const calls = []
    const rt = createSessionLinkRuntime({
      lookup: () => undefined,
      registry: { get: () => null, list: () => [] },
      root,
      projectBoard: async (action, auth, input) => {
        calls.push({ action, auth, input })
        return { workspaceId: auth.workspaceId || 'ws-1', projects: [] }
      },
    })
    const res = await rt.run('project-board', { kind: 'session', sessionId: 'sess-1', workspaceId: 'ws-1' }, {})
    assert.equal(res.ok, true)
    assert.equal(calls.length, 1)
    assert.equal(calls[0].action, 'project-board')
    assert.equal(calls[0].auth.workspaceId, 'ws-1')
    await rt.close()
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('end-to-end HTTP and role session tools: project_board_read & task_progress_update enforce workspace isolation', async () => {
  const { python: py } = describePythonResolution()
  assert.ok(py, 'expected bundled/system Python 3.10+ for e2e test')
  const base = mkdtempSync(join(tmpdir(), 'dsh-board-e2e-'))
  const wsA = join(base, 'ws-a')
  const wsB = join(base, 'ws-b')
  mkdirSync(join(wsA, '.agent-team-manager'), { recursive: true })
  mkdirSync(join(wsA, 'projects', 'demo', 'artifacts'), { recursive: true })
  mkdirSync(join(wsA, 'projects', 'demo', 'reports'), { recursive: true })
  mkdirSync(wsB, { recursive: true })
  copyFileSync(TEMPLATE_TRACKER, join(wsA, 'agent_team.py'))
  writeFileSync(join(wsA, '.agent-team-manager', 'workspace.json'), JSON.stringify({ initialized: true }), 'utf8')
  writeFileSync(join(wsA, 'projects', 'demo', 'goal.md'), '# 项目目标\n\n共享任务板联调\n', 'utf8')
  writeFileSync(join(wsA, 'projects', 'demo', 'project.json'), JSON.stringify({ slug: 'demo', goal: '共享任务板联调', status: 'active', created_at: '2026-12-01T10:00:00+08:00' }), 'utf8')
  writeFileSync(join(wsA, 'projects', 'demo', 'events.jsonl'), '', 'utf8')
  writeFileSync(join(wsA, 'projects', 'demo', 'tasks.json'), JSON.stringify({
    updated_at: '2026-12-01T10:00:00+08:00',
    tasks: [{
      id: 'ENG-1', title: '实现任务板', team: 'engineering', role: 'dev', assignee: 'sess-dev',
      status: 'in_progress', depends_on: [], description: '实现共享看板',
      acceptance_criteria: ['角色可读', '进展可写'], artifacts: [], summary: '',
      review: null, review_history: [], created_at: '2026-12-01T10:00:00+08:00', updated_at: '2026-12-01T10:00:00+08:00',
    }],
  }, null, 2), 'utf8')

  const routes = new Map()
  const registeredTools = new Map()
  const cleanups = []
  const devAgent = { id: 'sess-dev', session: { header: { id: 'sess-dev', cwd: wsA, title: '后端开发' } } }
  const liveSessions = new Map([
    ['sess-dev', {
      id: 'sess-dev',
      header: { id: 'sess-dev', cwd: wsA, title: '后端开发' },
      snapshotEvents: () => [{ seq: 1, type: 'turn/start', time: '2026-12-01T10:01:00Z' }, { seq: 2, type: 'tool/call', data: { name: 'read_file', callId: 'c1' }, time: '2026-12-01T10:01:05Z' }],
    }],
  ])
  const workspaces = [
    { id: 'ws-a', title: '项目A', path: wsA, sessionIds: ['sess-dev'] },
    { id: 'ws-b', title: '项目B', path: wsB, sessionIds: [] },
  ]
  const ctx = {
    connection: { fetch: { register: spec => { routes.set(spec.path, spec.fetch); return () => routes.delete(spec.path) } } },
    workspaceRegistry: { list: () => workspaces, get: id => workspaces.find(w => w.id === id) || null, archivedSessionIds: [] },
    sessions: { get: id => liveSessions.get(id) || null, status: id => (id === 'sess-dev' ? 'running' : 'idle') },
    sessionPersistence: { stat: async () => null },
    subagents: {},
    agents: { get: id => (id === 'sess-dev' ? devAgent : null) },
    workingDirectory: { get: async session => session.header.cwd },
    tools: { register: def => { registeredTools.set(def.name, def); return () => registeredTools.delete(def.name) } },
    effect: fn => { const d = fn(); if (typeof d === 'function') cleanups.push(d) },
    logger: { warn: () => {}, info: () => {}, error: () => {} },
  }

  try {
    apply(ctx, { workspaceRoot: wsA, python: py, features: { multiWorkspaceLedger: true } })
    const post = async body => {
      const handler = routes.get('/api/agent-team')
      const res = await handler(new Request('http://local/api/agent-team', {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
      }))
      return { status: res.status, body: await res.json() }
    }

    // 1. Owner HTTP read returns the project task board with live tool call info.
    const initial = await post({ action: 'project-board', workspaceId: 'ws-a' })
    assert.equal(initial.status, 200, JSON.stringify(initial.body))
    assert.equal(initial.body.projects[0].tasks[0].id, 'ENG-1')
    assert.equal(initial.body.projects[0].tasks[0].liveSession.latestTool, 'read_file')

    // 2. Owner HTTP task-progress writes stage & progress note.
    const updated = await post({
      action: 'task-progress', workspaceId: 'ws-a', slug: 'demo', taskId: 'ENG-1',
      stage: '实现', percent: 65, note: '已完成共享看板与进度接口',
    })
    assert.equal(updated.status, 200, JSON.stringify(updated.body))

    const after = await post({ action: 'project-board', workspaceId: 'ws-a', slug: 'demo', taskId: 'ENG-1' })
    assert.equal(after.status, 200)
    assert.equal(after.body.projects[0].tasks[0].stage, '实现')
    assert.equal(after.body.projects[0].tasks[0].progressPercent, 65)
    assert.equal(after.body.projects[0].tasks[0].progressNote, '已完成共享看板与进度接口')

    // 3. Verify role session tool invocation via registerSessionLinkTools + session-link runtime seam.
    const toolMap = new Map()
    const toolHandle = registerSessionLinkTools({
      tools: { register: def => { toolMap.set(def.name, def); return () => toolMap.delete(def.name) } },
      defineTool: def => def,
      lookup: key => (key === 'agents' ? ctx.agents : key === 'workingDirectory' ? ctx.workingDirectory : undefined),
      registry: ctx.workspaceRegistry,
      run: async (action, auth, input) => {
        if (action === 'project-board') {
          if (input.workspaceId && input.workspaceId !== auth.workspaceId) {
            return { ok: false, error: { code: 'WORKSPACE_FORBIDDEN', message: 'cross workspace denied' }, status: 403 }
          }
          const res = await post({ action: 'project-board', workspaceId: auth.workspaceId, ...input })
          return res.status === 200 ? { ok: true, data: res.body } : { ok: false, error: res.body.error, status: res.status }
        }
        if (action === 'task-progress') {
          const res = await post({ action: 'task-progress', workspaceId: auth.workspaceId, ...input })
          return res.status === 200 ? { ok: true, data: res.body } : { ok: false, error: res.body.error, status: res.status }
        }
        return { ok: true }
      },
    })
    try {
      const exec = { agent: devAgent, signal: new AbortController().signal }
      const roleBoard = JSON.parse(await toolMap.get('project_board_read').execute({}, exec))
      assert.equal(roleBoard.ok, true)
      assert.equal(roleBoard.data.workspaceId, 'ws-a')
      assert.equal(roleBoard.data.projects[0].tasks[0].stage, '实现')

      const crossDenied = JSON.parse(await toolMap.get('project_board_read').execute({ workspaceId: 'ws-b' }, exec))
      assert.equal(crossDenied.ok, false)
      assert.equal(crossDenied.error.code, 'WORKSPACE_FORBIDDEN')

      const roleProg = JSON.parse(await toolMap.get('task_progress_update').execute({
        slug: 'demo', taskId: 'ENG-1', stage: '自测', percent: 85, note: '角色会话直接上报阶段进展',
      }, exec))
      assert.equal(roleProg.ok, true)

      const verified = await post({ action: 'project-board', workspaceId: 'ws-a', slug: 'demo', taskId: 'ENG-1' })
      assert.equal(verified.body.projects[0].tasks[0].stage, '自测')
      assert.equal(verified.body.projects[0].tasks[0].progressPercent, 85)
      assert.equal(verified.body.projects[0].tasks[0].progressNote, '角色会话直接上报阶段进展')
    } finally {
      toolHandle.close()
    }
  } finally {
    for (const stop of cleanups.reverse()) { try { await stop() } catch { /* ignore */ } }
    rmSync(base, { recursive: true, force: true })
  }
})
