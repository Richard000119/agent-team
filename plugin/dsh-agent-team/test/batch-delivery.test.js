import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { tmpdir } from 'node:os'

import { createBatchStore } from '../src/batch-store.js'
import { createBatchService } from '../src/batch-service.js'
import { createBatchApi } from '../src/batch-api.js'

// P0-4 交付、独审、回报与过渡身份来源（契约 §7.1）。
// 判据打在真实链路上：api.handle -> service.request -> store，外加服务注入的端口。
// 接单关联由 store 直接铺好，本文件只覆盖交付面，不复测 P0-3。

const OWNER = { kind: 'owner' }
const ALICE = { kind: 'session', sessionId: 'sess-alice', workspaceId: 'ws-a', principalKey: 'user:alice', principalSource: 'owner-registration' }
const ALICE_OTHER_SESSION = { ...ALICE, sessionId: 'sess-alice-2' }
const BOB = { kind: 'session', sessionId: 'sess-bob', workspaceId: 'ws-a', principalKey: 'user:bob', principalSource: 'owner-registration' }
const CAROL = { kind: 'session', sessionId: 'sess-carol', workspaceId: 'ws-b', principalKey: 'user:carol', principalSource: 'owner-registration' }

const taskRefFor = workspaceId => ({
  workspaceId, workspaceKey: `wk-${workspaceId}`, missionId: `M-${workspaceId}`, missionGeneration: '1',
  taskEntityId: `E-${workspaceId}`, taskGeneration: '1', taskId: `T-${workspaceId}`,
  projectId: 'demo', legacySlug: 'demo',
})

const hashOf = bytes => createHash('sha256').update(bytes).digest('hex')

function canonicalManifest(manifest) {
  return JSON.stringify(manifest.map(row => [row.path, row.role, row.sha256, row.size]))
}

function harness(options = {}) {
  const root = mkdtempSync(join(tmpdir(), 'batch-delivery-'))
  const project = join(root, 'projects', 'demo')
  mkdirSync(join(project, 'artifacts'), { recursive: true })
  writeFileSync(join(project, 'out.txt'), 'v1 交付正文\n')
  writeFileSync(join(project, 'evidence.log'), 'v1 证据\n')
  writeFileSync(join(project, 'report.md'), '# 回报 v1\n')
  writeFileSync(join(project, 'report-v2.md'), '# 回报 v2 更正说明\n')

  const ledger = { submissions: [], reviews: [], failures: { recordSubmission: 0 } }
  const targets = new Map(['ws-a', 'ws-b', 'ws-c'].map(workspaceId => [workspaceId, {
    workspaceId, displayName: `工作区 ${workspaceId.slice(-1).toUpperCase()}`,
    commander: { bindingId: `bind-${workspaceId}`, revision: 1, sessionId: `sess-${workspaceId}` },
    bindingState: 'bound',
  }]))
  const store = createBatchStore({ controlRoot: root })

  const service = createBatchService({
    store,
    resolveTarget: async workspaceId => targets.get(workspaceId) ?? null,
    resolveCaller: async () => null,
    dispatch: async () => ({ status: 'accepted', accepted: true, commandId: 'cmd-1' }),
    readCommand: async () => null,
    resolveAcceptanceTask: async ({ selection }) => selection,
    freezeArtifacts: async ({ taskRef, submissionId, files }) => {
      if (options.freezeFails) throw Object.assign(Error('冻结不可用'), { code: 'FREEZE_UNAVAILABLE' })
      const manifest = files.map(file => {
        const bytes = readFileSync(join(project, file.path))
        return { path: file.path, role: file.role, sha256: hashOf(bytes), size: bytes.length }
      })
      const location = join(project, 'artifacts', taskRef.taskId, 'submissions', submissionId, 'deliverables')
      mkdirSync(location, { recursive: true })
      for (const row of manifest) writeFileSync(join(location, basename(row.path)), readFileSync(join(project, row.path)))
      return { manifest, manifestHash: hashOf(canonicalManifest(manifest)), location }
    },
    recordSubmission: async ({ entry }) => {
      if (ledger.failures.recordSubmission > 0) {
        ledger.failures.recordSubmission -= 1
        throw Object.assign(Error('tracker 写入失败'), { code: 'TRACKER_WRITE_FAILED' })
      }
      ledger.submissions.push(entry)
      return { recorded: true }
    },
    recordReview: async ({ entry }) => { ledger.reviews.push(entry); return { recorded: true } },
    readEvidenceFile: async ({ path }) => {
      const bytes = readFileSync(join(project, path))
      return { sha256: hashOf(bytes), size: bytes.length }
    },
    writeSummary: async ({ batchId, markdown }) => {
      const dir = join(root, '.agent-team-manager', 'batch-traceability', 'reports', batchId)
      mkdirSync(dir, { recursive: true })
      const file = join(dir, 'summary.md')
      writeFileSync(file, markdown)
      return { path: file, sha256: hashOf(markdown) }
    },
  })
  const api = createBatchApi({ service, resolveAuth: async (_body, call) => call?.caller })
  const ask = (body, caller = OWNER) => api.handle(body, { caller })
  const close = () => { store.close(); rmSync(root, { recursive: true, force: true }) }
  return { root, project, store, service, api, ask, ledger, targets, close }
}

async function bootstrap(h, targetIds = ['ws-a'], associated = targetIds) {
  const created = await h.ask({
    action: 'batch-create', requestId: 'create-1', sourceWorkspaceId: 'ws-src', title: '交付批次',
    targets: targetIds.map(targetId => ({ targetId, workspaceId: targetId })),
  })
  assert.equal(created.status, 200, JSON.stringify(created.body))
  const batchId = created.body.batch.batchId
  h.store.tx(() => {
    for (const targetId of associated) {
      h.store.insertAssociationIntent(batchId, targetId, { requestId: `accept-${targetId}`, selection: { targetId } })
      h.store.finishAssociation(batchId, targetId, {
        taskRef: taskRefFor(targetId), requestId: `accept-${targetId}`, mode: 'created',
        subject: 'owner', acceptedAt: new Date().toISOString(),
      })
    }
  })
  return { batchId, revision: created.body.batch.revision }
}

async function register(h, principalKey, roles, workspaceId = 'ws-a') {
  const response = await h.ask({
    action: 'principal-register', requestId: `reg-${principalKey}`, principalKey,
    label: principalKey, workspaceId, roles,
  })
  assert.equal(response.status, 200, JSON.stringify(response.body))
  return response.body.principal
}

async function submit(h, { batchId, revision, summary = '完成交付', caller = ALICE, requestId = 'sub-1', artifacts } = {}) {
  return h.ask({
    action: 'task-submit', requestId, batchId, targetId: 'ws-a', expectedRevision: revision, summary,
    artifacts: artifacts ?? [{ path: 'out.txt' }, { path: 'evidence.log', role: 'evidence' }],
  }, caller)
}

test('principal-register 登记受信主体，重复登记递增修订号且来源标为登记', async () => {
  const h = harness()
  try {
    const first = await register(h, 'user:alice', ['executor'])
    assert.equal(first.revision, 1)
    assert.equal(first.identitySource, 'owner-registration')
    assert.deepEqual(first.roles, ['executor'])
    const second = await h.ask({
      action: 'principal-register', requestId: 'reg-alice-2', principalKey: 'user:alice',
      label: 'Alice', workspaceId: 'ws-a', roles: ['executor', 'reviewer'],
    })
    assert.equal(second.status, 200, JSON.stringify(second.body))
    assert.equal(second.body.principal.revision, 2)
    assert.deepEqual(second.body.principal.roles, ['executor', 'reviewer'])
  } finally { h.close() }
})

test('task-submit 冻结证据清单、登记提交版本并写入任务账本', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    const { batchId, revision } = await bootstrap(h)
    const response = await submit(h, { batchId, revision })
    assert.equal(response.status, 200, JSON.stringify(response.body))
    const { submission } = response.body
    assert.equal(submission.seq, 1)
    assert.equal(submission.manifest.length, 2)
    assert.equal(submission.identitySource, 'owner-registration')
    assert.equal(submission.independenceVerified, false)
    assert.equal(h.ledger.submissions.length, 1)
    assert.equal(h.ledger.submissions[0].manifestHash, submission.manifestHash)

    const got = await h.ask({ action: 'batch-get', batchId })
    const target = got.body.targets.find(row => row.targetId === 'ws-a')
    assert.equal(target.delivery.state, 'review_pending')
    assert.equal(target.delivery.submission.manifestHash, submission.manifestHash)
  } finally { h.close() }
})

test('task-submit 目标未关联任务时拒绝，且不冻结证据', async () => {
  const h = harness()
  try {
    await register(h, 'user:carol', ['executor'], 'ws-b')
    const { batchId } = await bootstrap(h, ['ws-a', 'ws-b'], ['ws-a'])
    const response = await h.ask({
      action: 'task-submit', requestId: 'sub-1', batchId, targetId: 'ws-b', expectedRevision: 1,
      summary: '越界提交', artifacts: [],
    }, CAROL)
    assert.equal(response.status, 409)
    assert.equal(response.body.error.code, 'ASSOCIATION_REQUIRED')
  } finally { h.close() }
})

test('task-review 同一主体换会话仍判自审', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor', 'reviewer'])
    const { batchId, revision } = await bootstrap(h)
    const submitted = await submit(h, { batchId, revision })
    const submissionId = submitted.body.submission.submissionId
    const review = await h.ask({
      action: 'task-review', requestId: 'rev-1', batchId, targetId: 'ws-a',
      expectedRevision: submitted.body.revision, submissionId, decision: 'approved',
    }, ALICE_OTHER_SESSION)
    assert.equal(review.status, 409)
    assert.equal(review.body.error.code, 'SELF_REVIEW_FORBIDDEN')
    assert.equal(h.ledger.reviews.length, 0)
  } finally { h.close() }
})

test('task-review 审核旧提交版本被拒，并给出当前版本', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    await register(h, 'user:bob', ['reviewer'])
    const { batchId, revision } = await bootstrap(h)
    const first = await submit(h, { batchId, revision, summary: '第一版', requestId: 'sub-1' })
    const second = await submit(h, { batchId, revision: first.body.revision, summary: '第二版', requestId: 'sub-2' })
    const review = await h.ask({
      action: 'task-review', requestId: 'rev-1', batchId, targetId: 'ws-a',
      expectedRevision: second.body.revision, submissionId: first.body.submission.submissionId, decision: 'approved',
    }, BOB)
    assert.equal(review.status, 409)
    assert.equal(review.body.error.code, 'SUBMISSION_STALE')
    assert.equal(review.body.error.currentSubmissionId, second.body.submission.submissionId)
  } finally { h.close() }
})

test('退回后重提可复审，通过时标注独立性依据为登记未核验', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    await register(h, 'user:bob', ['reviewer'])
    const { batchId, revision } = await bootstrap(h)
    const first = await submit(h, { batchId, revision })
    const rejected = await h.ask({
      action: 'task-review', requestId: 'rev-1', batchId, targetId: 'ws-a',
      expectedRevision: first.body.revision, submissionId: first.body.submission.submissionId,
      decision: 'changes_requested', feedback: '补一条证据',
    }, BOB)
    assert.equal(rejected.status, 200, JSON.stringify(rejected.body))
    assert.equal(rejected.body.independence.distinct, true)
    assert.equal(rejected.body.independence.verified, false)

    const mid = await h.ask({ action: 'batch-get', batchId })
    assert.equal(mid.body.targets[0].delivery.state, 'changes_requested')

    writeFileSync(join(h.project, 'out.txt'), 'v2 修订后的交付正文\n')
    const second = await submit(h, { batchId, revision: rejected.body.revision, summary: '按反馈修订', requestId: 'sub-2' })
    assert.equal(second.status, 200, JSON.stringify(second.body))
    assert.notEqual(second.body.submission.manifestHash, first.body.submission.manifestHash)

    const approved = await h.ask({
      action: 'task-review', requestId: 'rev-2', batchId, targetId: 'ws-a',
      expectedRevision: second.body.revision, submissionId: second.body.submission.submissionId,
      decision: 'approved', feedback: '证据齐全',
    }, BOB)
    assert.equal(approved.status, 200, JSON.stringify(approved.body))
    const got = await h.ask({ action: 'batch-get', batchId })
    const delivery = got.body.targets[0].delivery
    assert.equal(delivery.state, 'approved')
    assert.deepEqual(delivery.independenceBasis, { identitySource: 'owner-registration', verified: false })
    assert.equal(h.ledger.reviews.length, 2)
  } finally { h.close() }
})

test('task-review 对已通过的提交版本再次通过被拒', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    await register(h, 'user:bob', ['reviewer'])
    const { batchId, revision } = await bootstrap(h)
    const submitted = await submit(h, { batchId, revision })
    const first = await h.ask({
      action: 'task-review', requestId: 'rev-1', batchId, targetId: 'ws-a',
      expectedRevision: submitted.body.revision, submissionId: submitted.body.submission.submissionId, decision: 'approved',
    }, BOB)
    assert.equal(first.status, 200, JSON.stringify(first.body))
    const second = await h.ask({
      action: 'task-review', requestId: 'rev-2', batchId, targetId: 'ws-a',
      expectedRevision: first.body.revision, submissionId: submitted.body.submission.submissionId, decision: 'approved',
    }, BOB)
    assert.equal(second.status, 409)
    assert.equal(second.body.error.code, 'REVIEW_CONFLICT')
  } finally { h.close() }
})

test('principal-revoke 撤销后执行人不能再提交', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    const { batchId, revision } = await bootstrap(h)
    const revoked = await h.ask({ action: 'principal-revoke', requestId: 'revoke-1', principalKey: 'user:alice', reason: '轮换' })
    assert.equal(revoked.status, 200, JSON.stringify(revoked.body))
    assert.ok(revoked.body.principal.revokedAt)
    const denied = await submit(h, { batchId, revision })
    assert.equal(denied.status, 403)
    assert.ok(['PRINCIPAL_REQUIRED', 'PRINCIPAL_ROLE_MISSING'].includes(denied.body.error.code))
  } finally { h.close() }
})

test('登记范围外的工作区拒绝执行', async () => {
  const h = harness()
  try {
    await register(h, 'user:carol', ['executor'], 'ws-b')
    const { batchId, revision } = await bootstrap(h)
    const denied = await submit(h, { batchId, revision, caller: CAROL })
    assert.equal(denied.status, 403)
    assert.ok(['PRINCIPAL_REQUIRED', 'PRINCIPAL_ROLE_MISSING'].includes(denied.body.error.code))
  } finally { h.close() }
})

test('batch-report-target 未通过审核不能回报', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    const { batchId, revision } = await bootstrap(h)
    const submitted = await submit(h, { batchId, revision })
    const report = await h.ask({
      action: 'batch-report-target', requestId: 'report-1', batchId, targetId: 'ws-a',
      expectedRevision: submitted.body.revision, submissionId: submitted.body.submission.submissionId,
      reviewId: 'no-review', reportPath: 'report.md',
    })
    assert.equal(report.status, 404)
    assert.equal(report.body.error.code, 'REVIEW_NOT_FOUND')
  } finally { h.close() }
})

test('batch-report-target 幂等重放、同版本异内容冲突、更正生成新修订', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    await register(h, 'user:bob', ['reviewer'])
    const { batchId, revision } = await bootstrap(h)
    const submitted = await submit(h, { batchId, revision })
    const approved = await h.ask({
      action: 'task-review', requestId: 'rev-1', batchId, targetId: 'ws-a',
      expectedRevision: submitted.body.revision, submissionId: submitted.body.submission.submissionId, decision: 'approved',
    }, BOB)
    const base = {
      action: 'batch-report-target', batchId, targetId: 'ws-a', requestId: 'report-1',
      expectedRevision: approved.body.revision, submissionId: submitted.body.submission.submissionId,
      reviewId: approved.body.review.reviewId, reportPath: 'report.md',
    }
    const first = await h.ask(base)
    assert.equal(first.status, 200, JSON.stringify(first.body))
    assert.equal(first.body.report.reportRevision, 1)
    const replay = await h.ask(base)
    assert.equal(replay.status, 200)
    assert.equal(replay.body.replayed, true)
    assert.equal(replay.body.report.reportId, first.body.report.reportId)

    // 同版本、不同内容：必须换修订号，不允许静默覆盖
    const conflict = await h.ask({
      ...base, requestId: 'report-conflict', expectedRevision: first.body.revision,
      reportPath: 'report-v2.md', reportRevision: 1,
    })
    assert.equal(conflict.status, 409)
    assert.equal(conflict.body.error.code, 'REPORT_CONFLICT')

    const corrected = await h.ask({
      ...base, requestId: 'report-2', expectedRevision: first.body.revision,
      reportPath: 'report-v2.md', reportRevision: 2,
    })
    assert.equal(corrected.status, 200, JSON.stringify(corrected.body))
    assert.equal(corrected.body.report.reportRevision, 2)
    assert.equal(corrected.body.report.parentReportId, first.body.report.reportId)
  } finally { h.close() }
})

test('batch-summary 固定采纳版本并逐目标列出未回报原因', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    await register(h, 'user:bob', ['reviewer'])
    await register(h, 'user:carol', ['executor'], 'ws-b')
    const { batchId, revision } = await bootstrap(h, ['ws-a', 'ws-b'])
    const submitted = await submit(h, { batchId, revision })
    const approved = await h.ask({
      action: 'task-review', requestId: 'rev-1', batchId, targetId: 'ws-a',
      expectedRevision: submitted.body.revision, submissionId: submitted.body.submission.submissionId, decision: 'approved',
    }, BOB)
    await h.ask({
      action: 'batch-report-target', requestId: 'report-1', batchId, targetId: 'ws-a',
      expectedRevision: approved.body.revision, submissionId: submitted.body.submission.submissionId,
      reviewId: approved.body.review.reviewId, reportPath: 'report.md',
    })
    const pending = await h.ask({
      action: 'task-submit', requestId: 'sub-b', batchId, targetId: 'ws-b',
      expectedRevision: approved.body.revision + 1, summary: 'B 交付待审',
      artifacts: [{ path: 'out.txt' }],
    }, CAROL)
    assert.equal(pending.status, 200, JSON.stringify(pending.body))

    const summary = await h.ask({ action: 'batch-summary', batchId, requestId: 'sum-1' })
    assert.equal(summary.status, 200, JSON.stringify(summary.body))
    assert.deepEqual(summary.body.summary.unreported, [{ targetId: 'ws-b', reason: 'REVIEW_PENDING' }])
    const markdown = readFileSync(summary.body.summary.path, 'utf8')
    assert.match(markdown, /未回报目标/)
    assert.match(markdown, /REVIEW_PENDING/)
    assert.match(markdown, /owner-registration（未核验）/)
    assert.match(markdown, /T-ws-a/)
  } finally { h.close() }
})

test('tracker 写入失败时提交保留批次侧记录并标为待恢复', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    const { batchId, revision } = await bootstrap(h)
    h.ledger.failures.recordSubmission = 1
    const failed = await submit(h, { batchId, revision })
    assert.equal(failed.status, 503)
    const got = await h.ask({ action: 'batch-get', batchId })
    assert.equal(got.body.targets[0].delivery.state, 'review_pending')
    // 原 requestId 重放：同一提交版本，不再新增提交
    const replay = await submit(h, { batchId, revision })
    assert.equal(replay.status, 200, JSON.stringify(replay.body))
    assert.equal(replay.body.replayed, true)
    assert.equal(h.store.listSubmissions(batchId, 'ws-a').length, 1)
  } finally { h.close() }
})

test('未注入交付端口时不外露交付动作', async () => {
  const h = harness()
  try {
    const bare = createBatchService({
      store: h.store,
      resolveTarget: async () => null,
      dispatch: async () => ({ status: 'accepted' }),
    })
    assert.ok(!bare.actions.includes('task-submit'))
    assert.ok(!bare.actions.includes('batch-report-target'))
    assert.ok(bare.actions.includes('batch-get'))
    await assert.rejects(bare.request('task-submit', OWNER, {}), error => error.code === 'TRACKER_UNAVAILABLE')
  } finally { h.close() }
})
