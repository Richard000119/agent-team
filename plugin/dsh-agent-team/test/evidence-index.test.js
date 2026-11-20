import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, realpath, rm, stat, symlink, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { registerHooks } from 'node:module'
import { buildEvidenceIndex, readEvidenceIndex, MAX_SHA_BYTES } from '../src/evidence-index.js'

// Load the real plugin entry with the test-only Schema stub (same approach as
// test/p0-host.test.js) so the POST /api/agent-team evidence branch is exercised.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@deepseek-ai/schemastery') {
      return { url: new URL('./p0-support/schema-stub.js', import.meta.url).href, shortCircuit: true }
    }
    return next(specifier, context)
  },
})
const { apply } = await import('../src/index.js')

function sha256(value) {
  return createHash('sha256').update(value).digest('hex')
}

async function tempWorkspace(t) {
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-evidence-'))
  t.after(() => rm(workspace, { recursive: true, force: true }))
  const project = join(workspace, 'projects', 'demo')
  await mkdir(join(project, 'artifacts'), { recursive: true })
  return { workspace, project }
}

async function index(projectDir, tasks) {
  return buildEvidenceIndex({ projectDir, tasks, observedAt: '2026-01-02T03:04:05.000Z' })
}

test('正常产物：size、sha256、mtime 与手动实算一致，且不修改产物', async (t) => {
  const { project } = await tempWorkspace(t)
  const alpha = Buffer.from('产物证据 alpha\n', 'utf8')
  const beta = Buffer.from([0x00, 0x01, 0x02, 0xfe, 0xff])
  const alphaPath = join(project, 'artifacts', 'alpha.md')
  await writeFile(alphaPath, alpha)
  await writeFile(join(project, 'artifacts', 'beta.bin'), beta)
  const before = await stat(alphaPath)

  const result = await index(project, [
    { id: 'T-1', title: '正常', status: 'review', assignee: 'worker-1', artifacts: ['artifacts/alpha.md', 'artifacts/beta.bin'] },
  ])

  assert.equal(result.ok, true)
  assert.equal(result.observedAt, '2026-01-02T03:04:05.000Z')
  assert.equal(result.summary.total, 2)
  assert.equal(result.summary.ok, 2)
  assert.equal(result.summary.missing, 0)
  assert.equal(result.summary.coverage, 1)
  assert.equal(result.summary.artifactCoverage, 1)

  const task = result.tasks[0]
  assert.equal(task.evidenceStatus, 'ok')
  assert.equal(task.declared, 2)
  const [a, b] = task.artifacts
  assert.equal(a.path, 'artifacts/alpha.md')
  assert.equal(a.status, 'ok')
  assert.equal(a.size, alpha.length)
  assert.equal(a.sha256, sha256(alpha))
  assert.equal(a.mtime, before.mtime.toISOString())
  assert.equal(a.code, null)
  assert.equal(b.path, 'artifacts/beta.bin')
  assert.equal(b.status, 'ok')
  assert.equal(b.size, beta.length)
  assert.equal(b.sha256, sha256(beta))

  // 只读校验：索引过程不改变产物 mtime，也不改写字节。
  const after = await stat(alphaPath)
  assert.equal(after.mtimeMs, before.mtimeMs)
  assert.deepEqual(await readFile(alphaPath), alpha)
})

test('缺失声明标 missing，且不影响同任务其他产物', async (t) => {
  const { project } = await tempWorkspace(t)
  await writeFile(join(project, 'artifacts', 'present.md'), 'present\n')

  const result = await index(project, [
    { id: 'T-2', artifacts: ['artifacts/present.md', 'artifacts/absent.md'] },
  ])

  const task = result.tasks[0]
  assert.equal(task.evidenceStatus, 'partial')
  assert.deepEqual(task.counts, { ok: 1, missing: 1, invalidPath: 0, unreadable: 0, tooLarge: 0 })
  const [present, absent] = task.artifacts
  assert.equal(present.status, 'ok')
  assert.equal(absent.status, 'missing')
  assert.equal(absent.reason, 'not-found')
  assert.equal(absent.size, null)
  assert.equal(absent.mtime, null)
  assert.equal(absent.sha256, null)
  assert.equal(result.summary.total, 2)
  assert.equal(result.summary.ok, 1)
  assert.equal(result.summary.missing, 1)
  // 一个已验证产物即算该任务有证据。
  assert.equal(result.summary.coverage, 1)
})

test('绝对路径、父级越界与符号链接逃逸判 invalid-path', async (t) => {
  const { workspace, project } = await tempWorkspace(t)
  const outside = join(workspace, 'outside.txt')
  await writeFile(outside, 'outside secret\n')

  const declarations = ['C:\\Windows\\win.ini', '..\\..\\x', '../outside.txt', outside]
  const result = await index(project, [{ id: 'T-3', artifacts: declarations }])
  const entries = result.tasks[0].artifacts

  assert.equal(entries.length, 4)
  for (const item of entries) {
    assert.equal(item.status, 'invalid-path')
    assert.ok(item.reason, '越界声明必须写明原因')
    assert.equal(item.size, null)
    assert.equal(item.mtime, null)
    assert.equal(item.sha256, null)
  }
  assert.equal(entries[0].reason, 'absolute-path')
  assert.equal(entries[1].reason, 'parent-traversal')
  assert.equal(entries[2].reason, 'parent-traversal')
  assert.equal(entries[3].reason, 'absolute-path')
  assert.equal(result.summary.invalidPath, 4)

  // 越界符号链接：Windows 无符号链接权限时仅跳过该子用例，测试整体仍 PASS。
  const link = join(project, 'artifacts', 'escape.txt')
  let linked = false
  try {
    await symlink(outside, link, 'file')
    linked = true
  } catch (error) {
    t.diagnostic(`跳过越界符号链接子用例：当前环境无法创建符号链接（${error.code || error.message}）`)
  }
  if (linked) {
    const linkedResult = await index(project, [{ id: 'T-3-link', artifacts: ['artifacts/escape.txt'] }])
    const item = linkedResult.tasks[0].artifacts[0]
    assert.equal(item.status, 'invalid-path')
    assert.equal(item.reason, 'symlink-escape')
    assert.equal(item.sha256, null, '越界链接不得被读取或哈希')
  }
})

test('超过 8 MiB 标 too-large 且 sha256=null，边界值仍计算', async (t) => {
  const { project } = await tempWorkspace(t)
  const big = join(project, 'artifacts', 'big.bin')
  await writeFile(big, Buffer.alloc(0))
  await truncate(big, MAX_SHA_BYTES + 1)
  const atLimit = join(project, 'artifacts', 'edge.bin')
  await writeFile(atLimit, Buffer.alloc(0))
  await truncate(atLimit, MAX_SHA_BYTES)

  const result = await index(project, [
    { id: 'T-4', artifacts: ['artifacts/big.bin', 'artifacts/edge.bin'] },
  ])

  const [large, limit] = result.tasks[0].artifacts
  assert.equal(large.status, 'too-large')
  assert.equal(large.size, MAX_SHA_BYTES + 1)
  assert.equal(large.sha256, null)
  assert.ok(large.mtime, 'too-large 仍应给出 mtime')
  assert.equal(limit.status, 'ok')
  assert.equal(limit.size, MAX_SHA_BYTES)
  assert.equal(limit.sha256, sha256(Buffer.alloc(MAX_SHA_BYTES)))
  assert.equal(result.summary.tooLarge, 1)
  assert.equal(result.summary.ok, 1)
})

test('artifacts 为空数组标 no-declared-artifacts，不计入缺失', async (t) => {
  const { project } = await tempWorkspace(t)

  const result = await index(project, [{ id: 'T-5', title: '无声明', artifacts: [] }])

  const task = result.tasks[0]
  assert.equal(task.evidenceStatus, 'no-declared-artifacts')
  assert.equal(task.declared, 0)
  assert.deepEqual(task.artifacts, [])
  assert.equal(result.summary.total, 0)
  assert.equal(result.summary.missing, 0)
  assert.equal(result.summary.tasks.noDeclared, 1)
  assert.equal(result.summary.coverage, null)
})

test('readEvidenceIndex 读取项目账本，并拒绝越界 slug 与未知项目', async (t) => {
  const { workspace, project } = await tempWorkspace(t)
  const doc = Buffer.from('ledger artifact\n')
  await writeFile(join(project, 'artifacts', 'doc.md'), doc)
  await writeFile(join(project, 'project.json'), JSON.stringify({ slug: 'demo' }))
  await writeFile(
    join(project, 'tasks.json'),
    JSON.stringify({ tasks: [{ id: 'T-7', artifacts: ['artifacts/doc.md', 'artifacts/none.md'] }] }),
  )

  const result = await readEvidenceIndex({ workspacePath: workspace, slug: 'demo', observedAt: '2026-02-03T04:05:06.000Z' })
  assert.equal(result.ok, true)
  assert.equal(result.slug, 'demo')
  assert.equal(result.observedAt, '2026-02-03T04:05:06.000Z')
  assert.equal(result.tasks[0].artifacts[0].sha256, sha256(doc))
  assert.equal(result.tasks[0].artifacts[1].status, 'missing')

  await assert.rejects(readEvidenceIndex({ workspacePath: workspace, slug: '../escape' }), error => {
    assert.equal(error.status, 400)
    assert.equal(error.code, 'EVIDENCE_SLUG_INVALID')
    return true
  })
  await assert.rejects(readEvidenceIndex({ workspacePath: workspace, slug: 'nope' }), error => {
    assert.equal(error.status, 404)
    assert.equal(error.code, 'EVIDENCE_PROJECT_NOT_FOUND')
    return true
  })
})

test('POST evidence 路由：tracker 工作区返回证据，非 tracker 明确拒绝', async (t) => {
  const { workspace, project } = await tempWorkspace(t)
  const doc = Buffer.from('route artifact\n')
  await writeFile(join(project, 'artifacts', 'route.md'), doc)
  await writeFile(
    join(project, 'tasks.json'),
    JSON.stringify({ tasks: [{ id: 'T-8', artifacts: ['artifacts/route.md', 'artifacts/none.md'] }] }),
  )
  const outsideWorkspace = await mkdtemp(join(tmpdir(), 'dsh-evidence-other-'))
  t.after(() => rm(outsideWorkspace, { recursive: true, force: true }))
  // Use the canonical path: os.tmpdir() can be a short (8.3) path on Windows and the
  // route compares the registered path with realpath(workspaceRoot).
  const workspaceReal = await realpath(workspace)

  let handler
  const ctx = {
    connection: {
      fetch: {
        register(route) {
          if (route.path === '/api/agent-team') handler = route.fetch
        },
      },
    },
    workspaceRegistry: {
      get: id =>
        id === 'ws-demo'
          ? { id, title: '演示', path: workspaceReal }
          : id === 'ws-other'
            ? { id, title: '外部', path: outsideWorkspace }
            : null,
      list: () => [],
    },
    sessions: { get: () => null },
    sessionPersistence: { stat: async () => null },
    subagents: { listDescendants: async () => [], prompt: async () => ({}) },
    logger: { warn: () => {} },
  }
  apply(ctx, { workspaceRoot: workspaceReal, python: 'unused-python' })

  const post = async body => {
    const response = await handler(new Request('http://local/api/agent-team', { method: 'POST', body: JSON.stringify(body) }))
    return { status: response.status, body: await response.json() }
  }

  const tracker = await post({ action: 'evidence', workspaceId: 'ws-demo', slug: 'demo' })
  assert.equal(tracker.status, 200, JSON.stringify(tracker.body))
  assert.equal(tracker.body.ok, true)
  assert.equal(tracker.body.workspaceId, 'ws-demo')
  assert.equal(tracker.body.slug, 'demo')
  assert.equal(tracker.body.tasks[0].artifacts[0].sha256, sha256(doc))
  assert.equal(tracker.body.tasks[0].artifacts[1].status, 'missing')
  assert.equal(tracker.body.summary.ok, 1)
  assert.equal(tracker.body.summary.missing, 1)

  const foreign = await post({ action: 'evidence', workspaceId: 'ws-other', slug: 'demo' })
  assert.equal(foreign.status, 403)
  assert.equal(foreign.body.ok, false)
  assert.match(foreign.body.error, /团队工作区/)

  const unknown = await post({ action: 'evidence', workspaceId: 'ws-demo', slug: 'nope' })
  assert.equal(unknown.status, 404)
  assert.equal(unknown.body.ok, false)
})
