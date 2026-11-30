import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  evaluateTaskPreflight,
  parseAuditVerdict,
  createAutoDecisionEngine,
} from '../src/auto-decision.js'
import { recentAssistantText } from '../src/core.js'

function makeTempWorkspace() {
  const dir = mkdtempSync(join(tmpdir(), 'auto-decision-test-'))
  mkdirSync(join(dir, 'projects', 'demo', 'artifacts'), { recursive: true })
  mkdirSync(join(dir, 'projects', 'demo', 'reports'), { recursive: true })
  return dir
}

test('evaluateTaskPreflight classifies missing artifact, REJECT report, HOLD live-verify, APPROVE report, and needs_audit accurately', async () => {
  const ws = makeTempWorkspace()
  try {
    // 1. Missing artifact
    const missing = await evaluateTaskPreflight({
      workspacePath: ws,
      slug: 'demo',
      task: { id: 'T-MISS', title: 'Missing log', status: 'review', artifacts: ['artifacts/absent.log'] },
    })
    assert.equal(missing.verdict, 'artifact_missing')
    assert.equal(missing.canAutoApprove, false)
    assert.equal(missing.canAutoReject, true)
    assert.deepEqual(missing.missingArtifacts, ['artifacts/absent.log'])

    // 2. Existing independent REJECT report
    writeFileSync(join(ws, 'projects', 'demo', 'artifacts', 'deliverable.md'), '# ok\n', 'utf8')
    mkdirSync(join(ws, 'projects', 'demo', 'artifacts', 'T-REJ'), { recursive: true })
    writeFileSync(join(ws, 'projects', 'demo', 'artifacts', 'T-REJ', 'backend-review.md'), '# Review\nVerdict: REJECT\nTwo hard blockers remain.\n', 'utf8')
    const rej = await evaluateTaskPreflight({
      workspacePath: ws,
      slug: 'demo',
      task: { id: 'T-REJ', title: 'Rejected plan', status: 'review', artifacts: ['artifacts/deliverable.md'] },
      slugTaskCount: 5,
    })
    assert.equal(rej.verdict, 'needs_reject')
    assert.equal(rej.canAutoReject, true)
    assert.equal(rej.canAutoApprove, false)

    // 3. HOLD / requires live verification (never auto-approve)
    mkdirSync(join(ws, 'projects', 'demo', 'artifacts', 'T-HOLD'), { recursive: true })
    writeFileSync(join(ws, 'projects', 'demo', 'artifacts', 'T-HOLD', 'review.md'), '# Review\nUnit tests pass, but live DSH host wake is unverified. Remain in `review`.\n', 'utf8')
    const hold = await evaluateTaskPreflight({
      workspacePath: ws,
      slug: 'demo',
      task: { id: 'T-HOLD', title: 'Needs live check', status: 'review', artifacts: ['artifacts/deliverable.md'] },
      slugTaskCount: 5,
    })
    assert.equal(hold.verdict, 'needs_live_verify')
    assert.equal(hold.canAutoApprove, false)
    assert.equal(hold.escalatedToHuman, true)

    // 4. Independent APPROVE report + verified artifacts
    mkdirSync(join(ws, 'projects', 'demo', 'artifacts', 'T-OK'), { recursive: true })
    writeFileSync(join(ws, 'projects', 'demo', 'artifacts', 'T-OK', 'audit-review.md'), '# Audit\nVerdict: APPROVE\nAll acceptance criteria verified.\n', 'utf8')
    const ok = await evaluateTaskPreflight({
      workspacePath: ws,
      slug: 'demo',
      task: { id: 'T-OK', title: 'Approved impl', status: 'review', artifacts: ['artifacts/deliverable.md'] },
      slugTaskCount: 5,
    })
    assert.equal(ok.verdict, 'ready_approve')
    assert.equal(ok.canAutoApprove, true)

    // 5. Verified artifacts without existing review report -> needs_audit
    const audit = await evaluateTaskPreflight({
      workspacePath: ws,
      slug: 'demo',
      task: { id: 'T-NEW', title: 'Fresh submission', status: 'review', artifacts: ['artifacts/deliverable.md'] },
      slugTaskCount: 5,
    })
    assert.equal(audit.verdict, 'needs_audit')
    assert.equal(audit.canAutoApprove, false)
  } finally {
    rmSync(ws, { recursive: true, force: true })
  }
})

test('parseAuditVerdict parses structured verdicts and rejects wrong task or malformed blocks', () => {
  const ok = parseAuditVerdict([
    'Checked all artifacts.',
    '[AUTO-DECISION-VERDICT]',
    'TASK: demo/T-1',
    'VERDICT: APPROVE',
    'RISK: LOW',
    'REASON: All tests passed and artifacts verified.',
    '[/AUTO-DECISION-VERDICT]',
  ].join('\n'), { slug: 'demo', taskId: 'T-1' })
  assert.deepEqual(ok, {
    verdict: 'APPROVE',
    risk: 'LOW',
    reason: 'All tests passed and artifacts verified.',
    task: 'demo/t-1',
  })

  const mismatch = parseAuditVerdict([
    '[AUTO-DECISION-VERDICT]',
    'TASK: demo/T-OTHER',
    'VERDICT: APPROVE',
    'RISK: LOW',
    'REASON: Wrong task.',
    '[/AUTO-DECISION-VERDICT]',
  ].join('\n'), { slug: 'demo', taskId: 'T-1' })
  assert.equal(mismatch, null)
})

test('createAutoDecisionEngine executes full autonomous approve, reject+rework, bounded escalation, and decision-role dispatch loop', async () => {
  const ws = makeTempWorkspace()
  try {
    writeFileSync(join(ws, 'projects', 'demo', 'artifacts', 'a.md'), '# Artifact A\n', 'utf8')
    writeFileSync(join(ws, 'projects', 'demo', 'artifacts', 'b.md'), '# Artifact B\n', 'utf8')
    mkdirSync(join(ws, 'projects', 'demo', 'artifacts', 'T-READY'), { recursive: true })
    writeFileSync(join(ws, 'projects', 'demo', 'artifacts', 'T-READY', 'review.md'), 'Verdict: APPROVE\nAll checks passed.\n', 'utf8')
    mkdirSync(join(ws, 'projects', 'demo', 'artifacts', 'T-HOLD'), { recursive: true })
    writeFileSync(join(ws, 'projects', 'demo', 'artifacts', 'T-HOLD', 'review.md'), '尚未实测真实宿主，暂不直接通过。\n', 'utf8')

    const commands = []
    const deliveries = []
    let auditSessionReply = 'Still inspecting artifacts...'
    const tasks = [
      { id: 'T-READY', title: 'Ready pass', status: 'review', assignee: 'coder-1', artifacts: ['artifacts/a.md'], updated_at: '2026-11-30T01:00:00Z', depends_on: [] },
      { id: 'T-NEXT', title: 'Downstream task', status: 'pending', team: 'engineering', role: 'developer', depends_on: ['T-READY'] },
      { id: 'T-MISS', title: 'Missing log', status: 'review', assignee: 'coder-2', artifacts: ['artifacts/missing.log'], updated_at: '2026-11-30T01:00:00Z', depends_on: [] },
      { id: 'T-HOLD', title: 'Needs live', status: 'review', assignee: 'coder-3', artifacts: ['artifacts/a.md'], updated_at: '2026-11-30T01:00:00Z', depends_on: [] },
      { id: 'T-AUDIT', title: 'Needs decision role', status: 'review', assignee: 'coder-4', artifacts: ['artifacts/b.md'], updated_at: '2026-11-30T01:00:00Z', depends_on: [] },
    ]

    const engine = createAutoDecisionEngine({
      scopes: async () => [{ workspaceId: 'ws-1', root: ws }],
      resolveScope: async workspaceId => ({ workspaceId, root: ws }),
      readLedger: async () => ({ ok: true, projects: [{ slug: 'demo', tasks }] }),
      readEvidence: async () => ({ tasks: [] }),
      runCommand: async (_root, argv) => {
        commands.push(argv)
        const taskId = argv[2]
        const task = tasks.find(t => t.id === taskId)
        if (task) task.status = argv.includes('--approve') ? 'completed' : 'blocked'
        return { ok: true }
      },
      resolveDecisionTarget: async () => ({ sessionId: 'sess-audit', source: 'org:audit', label: '组织角色 audit' }),
      resolveCommanderTarget: async () => ({ sessionId: 'sess-cmd', source: 'project-commander', label: '项目指挥' }),
      inspectSession: async () => auditSessionReply,
      deliver: {
        available: () => true,
        deliver: async payload => { deliveries.push(payload); return { status: 'accepted' } },
      },
    })

    // Enable full autonomous mode with maxAutoRework = 1
    await engine.configure('ws-1', { enabled: true, maxAutoRework: 1 })

    // Cycle 1: T-READY auto-approves + wakes T-NEXT; T-MISS auto-rejects + dispatches rework; T-HOLD escalates; T-AUDIT dispatches to audit role
    const cycle1 = await engine.sweepAll()
    assert.equal(cycle1.length, 1)
    assert.equal(cycle1[0].summary.approved, 1)
    assert.equal(cycle1[0].summary.rejected, 1)
    assert.equal(cycle1[0].summary.reworked, 1)
    assert.equal(cycle1[0].summary.woken, 1)
    assert.equal(cycle1[0].summary.dispatched, 1)
    assert.equal(cycle1[0].summary.escalated, 1)
    assert.equal(tasks.find(t => t.id === 'T-READY').status, 'completed')
    assert.equal(tasks.find(t => t.id === 'T-MISS').status, 'blocked')
    assert.equal(tasks.find(t => t.id === 'T-HOLD').status, 'review')
    assert.ok(deliveries.some(d => d.sessionId === 'sess-cmd' && d.text.includes('T-NEXT')), 'must wake commander for unlocked downstream task')
    assert.ok(deliveries.some(d => d.sessionId === 'sess-cmd' && d.text.includes('T-MISS')), 'must send rework instruction to commander')
    assert.ok(deliveries.some(d => d.sessionId === 'sess-audit' && d.text.includes('T-AUDIT')), 'must dispatch audit prompt to decision role')

    // Re-submit T-MISS still broken -> hits maxAutoRework (1) -> escalates to human instead of infinite rework loop
    tasks.find(t => t.id === 'T-MISS').status = 'review'
    tasks.find(t => t.id === 'T-MISS').updated_at = '2026-11-30T02:00:00Z'

    // Decision role finishes T-AUDIT with structured APPROVE + LOW risk
    auditSessionReply = [
      'Inspected b.md and tests.',
      '[AUTO-DECISION-VERDICT]',
      'TASK: demo/T-AUDIT',
      'VERDICT: APPROVE',
      'RISK: LOW',
      'REASON: 产物 b.md 完整满足全部验收标准。',
      '[/AUTO-DECISION-VERDICT]',
    ].join('\n')

    const cycle2 = await engine.sweepAll()
    assert.equal(cycle2[0].summary.approved, 1)
    assert.equal(tasks.find(t => t.id === 'T-AUDIT').status, 'completed')
    assert.equal(tasks.find(t => t.id === 'T-MISS').status, 'review', 'must stop auto-rejecting once maxAutoRework reached and escalate to human')
    assert.equal(commands.filter(c => c[2] === 'T-MISS').length, 1)

    const st = await engine.status('ws-1')
    assert.equal(st.policy.enabled, true)
    assert.ok(st.history.length >= 4)
  } finally {
    rmSync(ws, { recursive: true, force: true })
  }
})

test('auto-decision enforces per-session concurrency cap, blocks self-review, and escalates timed-out audits', async () => {
  const ws = makeTempWorkspace()
  try {
    writeFileSync(join(ws, 'projects', 'demo', 'artifacts', 'a.md'), '# A\n', 'utf8')
    const deliveries = []
    const tasks = [
      { id: 'T-SELF', title: 'Self-review attempt', status: 'review', assignee: 'sess-same', artifacts: ['artifacts/a.md'], updated_at: '2026-11-30T01:00:00Z', depends_on: [] },
      { id: 'T-Q1', title: 'Queued 1', status: 'review', assignee: 'sess-dev-1', artifacts: ['artifacts/a.md'], updated_at: '2026-11-30T01:00:00Z', depends_on: [] },
      { id: 'T-Q2', title: 'Queued 2', status: 'review', assignee: 'sess-dev-2', artifacts: ['artifacts/a.md'], updated_at: '2026-11-30T01:00:00Z', depends_on: [] },
    ]
    const engine = createAutoDecisionEngine({
      scopes: async () => [{ workspaceId: 'ws-1', root: ws }],
      resolveScope: async workspaceId => ({ workspaceId, root: ws }),
      readLedger: async () => ({ ok: true, projects: [{ slug: 'demo', tasks }] }),
      readEvidence: async () => ({ tasks: [] }),
      runCommand: async () => ({ ok: true }),
      resolveDecisionTarget: async (_wsId, _root, _roleKey, opts = {}) => {
        if (opts.excludeSessionId === 'sess-same') return { sessionId: 'sess-same', source: 'fallback', label: '同一会话' }
        return { sessionId: 'sess-audit', source: 'role:custom-reviewer', label: '角色 custom-reviewer' }
      },
      resolveCommanderTarget: async () => ({ sessionId: 'sess-cmd', source: 'project-commander', label: '项目指挥' }),
      inspectSession: async () => 'still thinking without verdict',
      deliver: {
        available: () => true,
        deliver: async payload => { deliveries.push(payload); return { status: 'accepted' } },
      },
    })

    await engine.configure('ws-1', { enabled: true, maxConcurrentAuditsPerSession: 1, auditTimeoutMinutes: 1 })
    const c1 = await engine.sweepAll()
    // T-SELF blocked from self-review (escalated); T-Q1 dispatched; T-Q2 deferred due to concurrency cap=1
    assert.equal(c1[0].summary.escalated, 1)
    assert.equal(c1[0].summary.dispatched, 1)
    assert.equal(c1[0].summary.skipped, 1)
    assert.ok(c1[0].actions.some(a => a.taskId === 'T-SELF' && a.action === 'no-decision-session'))
    assert.ok(c1[0].actions.some(a => a.taskId === 'T-Q1' && a.action === 'dispatch-audit'))
    assert.ok(c1[0].actions.some(a => a.taskId === 'T-Q2' && a.action === 'audit-session-busy'))
    assert.equal(deliveries.filter(d => d.sessionId === 'sess-audit').length, 1)

    // Backdate T-Q1's dispatchedAt to trigger timeout escalation, which should free the slot for T-Q2
    const stateFile = join(ws, '.agent-team-manager', 'auto-decision.json')
    const { readFileSync } = await import('node:fs')
    const raw = JSON.parse(readFileSync(stateFile, 'utf8'))
    for (const rec of Object.values(raw.dispatched)) {
      if (rec.status === 'dispatched') rec.dispatchedAt = new Date(Date.now() - 5 * 60 * 1000).toISOString()
    }
    writeFileSync(stateFile, JSON.stringify(raw, null, 2), 'utf8')

    const c2 = await engine.sweepAll()
    assert.ok(c2[0].actions.some(a => a.taskId === 'T-Q1' && a.action === 'audit-timeout-escalate'))
    assert.ok(c2[0].actions.some(a => a.taskId === 'T-Q2' && a.action === 'dispatch-audit'))
    assert.ok(deliveries.some(d => d.sessionId === 'sess-cmd' && d.text.includes('审核超时告警')))
  } finally {
    rmSync(ws, { recursive: true, force: true })
  }
})

test('recentAssistantText preserves verdicts across interleaved assistant messages', () => {
  const events = [
    { type: 'assistant/message', data: { content: '[AUTO-DECISION-VERDICT]\nTASK: demo/T-1\nVERDICT: APPROVE\nRISK: LOW\nREASON: First ok\n[/AUTO-DECISION-VERDICT]' } },
    { type: 'assistant/message', data: { content: 'Acknowledged next task T-2, inspecting now...' } },
  ]
  const combined = recentAssistantText(events, 18000, 8)
  const parsed = parseAuditVerdict(combined, { slug: 'demo', taskId: 'T-1' })
  assert.equal(parsed?.verdict, 'APPROVE')
  assert.equal(parsed?.risk, 'LOW')
})
