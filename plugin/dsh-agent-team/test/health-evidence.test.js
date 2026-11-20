import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { projectHealth } from '../src/management.js'
import { managementOverview } from '../src/overview.js'
import { MAX_SHA_BYTES, readEvidenceIndex } from '../src/evidence-index.js'

const deliveryOf = health => health.dimensions.find(dimension => dimension.key === 'delivery')

async function workspaceFixture(t, slugs = ['demo']) {
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-health-'))
  t.after(() => rm(workspace, { recursive: true, force: true }))
  const projects = {}
  for (const slug of slugs) {
    const project = join(workspace, 'projects', slug)
    await mkdir(join(project, 'artifacts'), { recursive: true })
    projects[slug] = project
  }
  return { workspace, projects }
}

async function writeLedger(project, tasks) {
  await writeFile(join(project, 'tasks.json'), JSON.stringify({ tasks }, null, 1))
}

// tasks.json and the ledger object handed to projectHealth describe the same
// tasks; only tasks.json is read by readEvidenceIndex.
function ledgerFor(slug, tasks) {
  return { projects: [{ slug, tasks }] }
}

async function indexFor(workspace, slug) {
  return readEvidenceIndex({ workspacePath: workspace, slug })
}

// Windows cannot make a file reliably unreadable without admin rights, so the
// unreadable branch is driven by an index that is isomorphic to the real
// evidence-index output (same field names, same counts/summary shape).
function syntheticIndex(counts, { declared = 1, taskTotal = 1, ok = true } = {}) {
  const total = counts.ok + counts.missing + counts.invalidPath + counts.unreadable + counts.tooLarge
  return {
    ok, slug: 'demo', observedAt: '2026-11-20T00:00:00.000Z', tasks: [],
    summary: {
      total, ok: counts.ok, missing: counts.missing, invalidPath: counts.invalidPath,
      unreadable: counts.unreadable, tooLarge: counts.tooLarge,
      tasks: {
        total: taskTotal, declared, covered: counts.ok ? declared : 0, complete: 0,
        noDeclared: taskTotal - declared, invalidDeclaration: 0,
      },
      coverage: declared ? 1 : null,
      artifactCoverage: total ? Math.round((counts.ok / total) * 10000) / 10000 : null,
    },
  }
}

test('v0.5 回归锁：evidence 缺席（undefined/null）时 delivery 与旧实现完全一致', () => {
  const approved = ledgerFor('demo', [{ id: 'T1', status: 'completed', review: { approved: true, reviewer: 'qa', at: '2026-11-19T00:00:00Z' } }])
  const rejected = ledgerFor('demo', [{ id: 'T2', status: 'blocked', review: { approved: false, reviewer: 'qa', at: '2026-11-19T00:00:00Z' } }])
  const noReview = ledgerFor('demo', [{ id: 'T3', status: 'completed' }])

  for (const ledger of [approved, rejected, noReview]) {
    const health = projectHealth({}, ledger)
    assert.equal(health.dimensions.length, 5)
    const baseline = deliveryOf(health)
    assert.deepEqual(deliveryOf(projectHealth({}, ledger, undefined)), baseline)
    assert.deepEqual(deliveryOf(projectHealth({}, ledger, null)), baseline)
  }

  // 旧实现的字面量断言：既有多维健康语义与 reason 文本都不变。
  assert.equal(deliveryOf(projectHealth({}, approved)).reason, '账本中 1 条带审核人和时间的审核记录，0 条退回；不推断测试结果')
  assert.equal(deliveryOf(projectHealth({}, approved)).source, 'ledger:task.review')
  assert.equal(deliveryOf(projectHealth({}, approved)).status, 'observed')
  assert.equal(deliveryOf(projectHealth({}, rejected)).status, 'attention')
  assert.equal(deliveryOf(projectHealth({}, noReview)).status, 'unknown')
})

test('全部产物 ok 且有声明 → observed，reason 回溯 evidence-index 与计数', async (t) => {
  const { workspace, projects } = await workspaceFixture(t)
  await writeFile(join(projects.demo, 'artifacts', 'alpha.md'), '产物证据 alpha\n')
  const tasks = [{ id: 'T1', title: 'A', status: 'completed', artifacts: ['artifacts/alpha.md'] }]
  await writeLedger(projects.demo, tasks)

  const evidence = await indexFor(workspace, 'demo')
  assert.equal(evidence.summary.declared ?? evidence.summary.tasks.declared, 1)
  const delivery = deliveryOf(projectHealth({}, ledgerFor('demo', tasks), evidence))

  assert.equal(delivery.status, 'observed')
  assert.equal(delivery.source, 'evidence-index')
  assert.match(delivery.reason, /evidence-index/)
  assert.match(delivery.reason, /声明产物 1 个：ok 1、missing 0、invalid-path 0、unreadable 0、too-large 0/)
  assert.match(delivery.reason, /1 个任务中 1 个声明了产物/)
})

test('一个缺失 + 一个 ok → attention，reason 写明 missing 计数', async (t) => {
  const { workspace, projects } = await workspaceFixture(t)
  await writeFile(join(projects.demo, 'artifacts', 'alpha.md'), 'alpha')
  const tasks = [{ id: 'T1', title: 'A', status: 'review', artifacts: ['artifacts/alpha.md', 'artifacts/gone.md'] }]
  await writeLedger(projects.demo, tasks)

  const evidence = await indexFor(workspace, 'demo')
  assert.equal(evidence.summary.ok, 1)
  assert.equal(evidence.summary.missing, 1)
  const delivery = deliveryOf(projectHealth({}, ledgerFor('demo', tasks), evidence))

  assert.equal(delivery.status, 'attention')
  assert.equal(delivery.source, 'evidence-index')
  assert.match(delivery.reason, /1 个缺失/)
  assert.match(delivery.reason, /missing 1/)
  assert.match(delivery.reason, /evidence-index/)
})

test('全部任务未声明产物 → unknown；未声明不等同缺失', async (t) => {
  const { workspace, projects } = await workspaceFixture(t)
  const tasks = [{ id: 'T1', title: 'A', status: 'completed' }, { id: 'T2', title: 'B', status: 'completed', artifacts: [] }]
  await writeLedger(projects.demo, tasks)

  const evidence = await indexFor(workspace, 'demo')
  assert.equal(evidence.summary.total, 0)
  assert.equal(evidence.summary.tasks.declared, 0)
  const delivery = deliveryOf(projectHealth({}, ledgerFor('demo', tasks), evidence))

  assert.equal(delivery.status, 'unknown')
  assert.notEqual(delivery.status, 'attention')
  assert.equal(delivery.source, 'evidence-index')
  assert.match(delivery.reason, /未声明产物不等于产物缺失/)
  assert.match(delivery.reason, /2 个任务中 0 个声明了产物/)
})

test('产物声明格式无效（artifacts 非数组）不计缺失，reason 明确披露', async (t) => {
  const { workspace, projects } = await workspaceFixture(t)
  const tasks = [{ id: 'T1', title: 'A', status: 'completed', artifacts: 'artifacts/gone.md' }]
  await writeLedger(projects.demo, tasks)

  const evidence = await indexFor(workspace, 'demo')
  assert.equal(evidence.summary.tasks.invalidDeclaration, 1)
  assert.equal(evidence.summary.total, 0)
  assert.equal(evidence.summary.missing, 0)
  const delivery = deliveryOf(projectHealth({}, ledgerFor('demo', tasks), evidence))

  assert.equal(delivery.status, 'unknown')
  assert.match(delivery.reason, /1 个任务的产物声明格式无效，未计入缺失/)
  assert.doesNotMatch(delivery.reason, /个缺失/)
})

test('too-large 按 ok-but-unverified 计入 observed，并在 reason 披露未做哈希校验', async (t) => {
  const { workspace, projects } = await workspaceFixture(t)
  const big = join(projects.demo, 'artifacts', 'big.bin')
  await writeFile(big, '')
  await truncate(big, MAX_SHA_BYTES + 1)
  const tasks = [{ id: 'T1', title: 'A', status: 'completed', artifacts: ['artifacts/big.bin'] }]
  await writeLedger(projects.demo, tasks)

  const evidence = await indexFor(workspace, 'demo')
  assert.equal(evidence.tasks[0].artifacts[0].status, 'too-large')
  const delivery = deliveryOf(projectHealth({}, ledgerFor('demo', tasks), evidence))

  assert.equal(delivery.status, 'observed')
  assert.match(delivery.reason, /too-large 1/)
  assert.match(delivery.reason, /1 个产物超过 8 MiB，仅按存在性计入、未做哈希校验/)
  assert.match(delivery.reason, /missing 0/)
})

test('unreadable → attention，且不被当成 missing', () => {
  const evidence = syntheticIndex({ ok: 0, missing: 0, invalidPath: 0, unreadable: 2, tooLarge: 0 })
  const delivery = deliveryOf(projectHealth({}, ledgerFor('demo', [{ id: 'T1', status: 'completed' }]), evidence))

  assert.equal(delivery.status, 'attention')
  assert.match(delivery.reason, /0 个缺失、0 个路径越界、2 个不可读/)
  assert.match(delivery.reason, /unreadable 2/)
  assert.match(delivery.reason, /missing 0/)
})

test('越界（invalid-path）→ attention', async (t) => {
  const { workspace, projects } = await workspaceFixture(t)
  const tasks = [{ id: 'T1', title: 'A', status: 'completed', artifacts: ['../escape.md', '/etc/passwd'] }]
  await writeLedger(projects.demo, tasks)

  const evidence = await indexFor(workspace, 'demo')
  assert.equal(evidence.summary.invalidPath, 2)
  assert.equal(evidence.summary.missing, 0)
  const delivery = deliveryOf(projectHealth({}, ledgerFor('demo', tasks), evidence))

  assert.equal(delivery.status, 'attention')
  assert.match(delivery.reason, /2 个路径越界/)
  assert.match(delivery.reason, /invalid-path 2/)
})

test('overview 为 tracker 项目按 slug 读取证据并接入 delivery', async (t) => {
  const { workspace, projects } = await workspaceFixture(t)
  await writeFile(join(projects.demo, 'artifacts', 'alpha.md'), 'alpha')
  const tasks = [{ id: 'T1', title: 'A', status: 'completed', artifacts: ['artifacts/alpha.md'] }]
  await writeLedger(projects.demo, tasks)

  const result = await managementOverview({
    version: 'test', items: [],
    workspaces: [{ id: 'w', tracker: true, path: workspace }],
    observe: async () => ({ summary: { sessions: 1 }, sessions: [{ id: 's', loaded: true, recent: [] }] }),
    readLedger: async () => ledgerFor('demo', tasks),
  })

  assert.equal(result.ok, true)
  assert.equal(result.projects.length, 1)
  const delivery = deliveryOf(result.projects[0].health)
  assert.equal(delivery.status, 'observed')
  assert.match(delivery.reason, /evidence-index/)
  assert.match(delivery.reason, /ok 1/)
})

test('证据不可得（项目不存在 / 账本不完整）→ overview 不失败，delivery 明确为不可得且不伪造 0', async (t) => {
  const { workspace } = await workspaceFixture(t)
  const empty = await mkdtemp(join(tmpdir(), 'dsh-health-empty-'))
  t.after(() => rm(empty, { recursive: true, force: true }))
  const tasks = [{ id: 'T1', title: 'A', status: 'completed', artifacts: ['artifacts/alpha.md'] }]

  const missingProject = await managementOverview({
    version: 'test', items: [],
    workspaces: [{ id: 'w', tracker: true, path: empty }],
    observe: async () => ({ summary: {}, sessions: [{ id: 's', loaded: true, recent: [] }] }),
    readLedger: async () => ledgerFor('demo', tasks),
  })
  assert.equal(missingProject.ok, true)
  const missingDelivery = deliveryOf(missingProject.projects[0].health)
  assert.equal(missingDelivery.status, 'unknown')
  assert.match(missingDelivery.reason, /证据不可得/)
  assert.equal(missingDelivery.source, 'evidence-index:partial')

  const brokenLedger = await managementOverview({
    version: 'test', items: [],
    workspaces: [{ id: 'w', tracker: true, path: workspace }],
    observe: async () => ({ summary: {}, sessions: [{ id: 's', loaded: true, recent: [] }] }),
    readLedger: async () => { throw new Error('bench snapshot failed') },
  })
  assert.equal(brokenLedger.ok, true)
  const brokenDelivery = deliveryOf(brokenLedger.projects[0].health)
  assert.equal(brokenDelivery.status, 'unknown')
  assert.match(brokenDelivery.reason, /证据不可得/)
  assert.doesNotMatch(brokenDelivery.reason, /产物证据已核验/)
})

test('非 tracker 工作区不读证据索引（无额外 IO）；部分项目失败仍报具体缺陷', async (t) => {
  const { workspace, projects } = await workspaceFixture(t, ['good'])
  const tasks = [{ id: 'T1', title: 'A', status: 'completed', artifacts: ['artifacts/gone.md'] }]
  await writeLedger(projects.good, tasks)

  let calls = 0
  const nonTracker = await managementOverview({
    version: 'test', items: [],
    workspaces: [{ id: 'n' }, { id: 'n2', tracker: false }],
    observe: async () => ({ summary: {}, sessions: [{ id: 's', loaded: true, recent: [] }] }),
    readLedger: async () => { throw new Error('非 tracker 工作区不应读取账本') },
    readEvidence: async () => { calls++; throw new Error('非 tracker 工作区不应读取证据') },
  })
  assert.equal(calls, 0)
  assert.equal(nonTracker.ok, true)
  assert.equal(nonTracker.projects.length, 2)
  assert.ok(nonTracker.projects.every(project => deliveryOf(project.health).status === 'unknown'))

  const partial = await managementOverview({
    version: 'test', items: [],
    workspaces: [{ id: 'w', tracker: true, path: workspace }],
    observe: async () => ({ summary: {}, sessions: [{ id: 's', loaded: true, recent: [] }] }),
    readLedger: async () => ({ projects: [{ slug: 'good', tasks }, { slug: 'gone', tasks }] }),
  })
  const delivery = deliveryOf(partial.projects[0].health)
  assert.equal(partial.ok, true)
  assert.equal(delivery.status, 'attention')
  assert.match(delivery.reason, /1 个缺失/)
  assert.match(delivery.reason, /1 个项目证据不可得（gone）/)
})
