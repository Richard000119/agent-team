import test from 'node:test'
import assert from 'node:assert/strict'
import { createRecoveryCenterPanel } from '../src/recovery-center-panel.js'

function makeHarness() {
  const React = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState: init => [typeof init === 'function' ? init() : init, () => {}],
    useEffect: () => {},
    useRef: v => ({ current: v }),
  }
  return createRecoveryCenterPanel(React, {
    collaborationApi: async () => ({}),
    array: v => Array.isArray(v) ? v : [],
    date: v => String(v || ''),
    requestId: () => 'req-1',
    slotName: slot => slot === 'project-commander' ? '项目指挥' : String(slot || ''),
    sessionName: row => row.title || row.id,
    activityLabel: a => ({ running: '运行中', idle: '空闲', inactive: '非运行' }[a] || '未知'),
    uiFailure: e => e?.message || String(e),
    decisionDigest: text => ({ summary: text || '', blocker: '' }),
  })
}

test('extractRecoveryItems classifies blocked, stalled in_progress, review, ready pending, and quota/model faults accurately', () => {
  const { extractRecoveryItems } = makeHarness()
  const now = Date.parse('2026-11-30T11:30:00Z')
  const projects = [
    {
      id: 'ws-a',
      title: 'Workspace A',
      path: 'D:/ws-a',
      sessions: [
        { id: 'sess-stalled', title: 'Coder', activity: 'inactive', lastEventTime: '2026-11-30T10:00:00Z', recent: [] },
        { id: 'sess-quota', title: 'Commander', activity: 'idle', lastEventTime: '2026-11-30T11:25:00Z', lastText: 'Error 429: Plan quota exceeded, rate limit reached', recent: [] },
      ],
      ledger: {
        projects: [
          {
            slug: 'mission-1',
            tasks: [
              { id: 'T-DONE', title: 'Completed dep', status: 'completed', depends_on: [] },
              { id: 'T-BLK', title: 'Rework task', status: 'blocked', block_reason: 'Missing tests', review: { approved: false, feedback: 'Add unit tests' }, depends_on: [] },
              { id: 'T-STALL', title: 'Stalled task', status: 'in_progress', assignee: 'sess-stalled', depends_on: [] },
              { id: 'T-REV', title: 'Ready for review', status: 'review', assignee: 'sess-stalled', summary: 'Implemented feature', artifacts: ['artifacts/out.md'], depends_on: [] },
              { id: 'T-READY', title: 'Ready pending', status: 'pending', depends_on: ['T-DONE'] },
              { id: 'T-WAIT', title: 'Blocked by dep', status: 'pending', depends_on: ['T-BLK'] },
            ],
          },
        ],
      },
    },
  ]

  const items = extractRecoveryItems({
    projects,
    workspaces: [{ id: 'ws-a', title: 'Workspace A', path: 'D:/ws-a' }],
    bindings: [{ workspaceId: 'ws-a', sessionId: 'sess-quota', slot: 'project-commander', modelState: 'ready' }],
    nowMs: now,
  })

  const byKey = new Map(items.map(i => [i.key, i]))
  assert.equal(byKey.get('task:ws-a:mission-1:T-BLK')?.category, 'attention')
  assert.equal(byKey.get('task:ws-a:mission-1:T-BLK')?.badge, '退回返工')
  assert.equal(byKey.get('task:ws-a:mission-1:T-STALL')?.category, 'attention')
  assert.equal(byKey.get('task:ws-a:mission-1:T-STALL')?.badge, '停滞进行中')
  assert.equal(byKey.get('task:ws-a:mission-1:T-REV')?.category, 'review')
  assert.equal(byKey.get('task:ws-a:mission-1:T-READY')?.category, 'ready')
  assert.equal(byKey.has('task:ws-a:mission-1:T-WAIT'), false, 'pending task with unfinished deps must not appear as ready')
  assert.equal(byKey.get('session:ws-a:sess-quota')?.category, 'attention')
  assert.equal(byKey.get('session:ws-a:sess-quota')?.badge, '疑似额度/限流')
})

test('buildResumeInstruction stays role-neutral and includes actionable context for blocked/in_progress/review tasks', () => {
  const { buildResumeInstruction } = makeHarness()
  const ws = { id: 'ws-a', title: 'Alpha', path: 'D:/alpha' }
  const blockedPrompt = buildResumeInstruction({
    id: 'T-9',
    title: 'Fix lock',
    status: 'blocked',
    team: 'eng',
    role: 'coder',
    _projectSlug: 'p1',
    block_reason: 'WSL lock EINVAL',
    review: { approved: false, feedback: 'Add fallback lock test' },
    artifacts: ['artifacts/fix.md'],
  }, ws, 'blocked')

  assert.match(blockedPrompt, /此正文不授予或更改任何指挥角色/)
  assert.match(blockedPrompt, /WSL lock EINVAL/)
  assert.match(blockedPrompt, /Add fallback lock test/)
  assert.match(blockedPrompt, /artifacts\/fix\.md/)
  assert.match(blockedPrompt, /start-task/)

  const stalledPrompt = buildResumeInstruction({
    id: 'T-10',
    title: 'Stalled work',
    status: 'in_progress',
    assignee: 'sess-1',
    _projectSlug: 'p1',
  }, ws, 'in_progress')
  assert.match(stalledPrompt, /block-task/)
  assert.match(stalledPrompt, /sess-1/)
})
