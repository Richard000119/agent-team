import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { tmpdir } from 'node:os'

import { createBatchStore } from '../../src/batch-store.js'
import { createBatchService } from '../../src/batch-service.js'
import { createBatchApi } from '../../src/batch-api.js'

// P0-4 交付面夹具：真实 store + service + api，端口用真实文件读写。
// 接单关联由 store 直接铺好，交付用例不复测 P0-3。

export const OWNER = { kind: 'owner' }
export const ALICE = { kind: 'session', sessionId: 'sess-alice', workspaceId: 'ws-a', principalKey: 'user:alice', principalSource: 'owner-registration' }
export const ALICE_OTHER_SESSION = { ...ALICE, sessionId: 'sess-alice-2' }
export const BOB = { kind: 'session', sessionId: 'sess-bob', workspaceId: 'ws-a', principalKey: 'user:bob', principalSource: 'owner-registration' }
export const CAROL = { kind: 'session', sessionId: 'sess-carol', workspaceId: 'ws-b', principalKey: 'user:carol', principalSource: 'owner-registration' }

export const taskRefFor = workspaceId => ({
  workspaceId, workspaceKey: `wk-${workspaceId}`, missionId: `M-${workspaceId}`, missionGeneration: '1',
  taskEntityId: `E-${workspaceId}`, taskGeneration: '1', taskId: `T-${workspaceId}`,
  projectId: 'demo', legacySlug: 'demo',
})

export const hashOf = bytes => createHash('sha256').update(bytes).digest('hex')

function canonicalManifest(manifest) {
  return JSON.stringify(manifest.map(row => [row.path, row.role, row.sha256, row.size]))
}

export function harness(options = {}) {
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

export async function bootstrap(h, targetIds = ['ws-a'], associated = targetIds) {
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

export async function register(h, principalKey, roles, workspaceId = 'ws-a', extra = {}) {
  const response = await h.ask({
    action: 'principal-register', requestId: `reg-${principalKey}`, principalKey,
    label: principalKey, workspaceId, roles, ...extra,
  })
  assert.equal(response.status, 200, JSON.stringify(response.body))
  return response.body.principal
}

export async function submit(h, { batchId, revision, summary = '完成交付', caller = ALICE, requestId = 'sub-1', artifacts } = {}) {
  return h.ask({
    action: 'task-submit', requestId, batchId, targetId: 'ws-a', expectedRevision: revision, summary,
    artifacts: artifacts ?? [{ path: 'out.txt' }, { path: 'evidence.log', role: 'evidence' }],
  }, caller)
}
