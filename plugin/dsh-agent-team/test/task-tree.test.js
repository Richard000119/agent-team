import assert from 'node:assert/strict'
import test from 'node:test'
import { buildTaskDependencyTree } from '../src/task-tree.js'

test('builds dependency tree with ready, waiting, and upstream-blocked flags', () => {
  const tasks = [
    { id: 'PLAN-001', title: '需求拆解', status: 'completed', team: 'product', role: 'lead', depends_on: [] },
    { id: 'ENG-001', title: '核心接口', status: 'pending', team: 'engineering', role: 'backend', depends_on: ['PLAN-001'] },
    { id: 'ENG-002', title: '阻塞中的迁移', status: 'blocked', team: 'engineering', role: 'backend', depends_on: ['PLAN-001'] },
    { id: 'QA-001', title: '回归验证', status: 'pending', team: 'qa', role: 'tester', depends_on: ['ENG-002'] },
  ]
  const tree = buildTaskDependencyTree(tasks)
  assert.equal(tree.roots.length, 1)
  assert.equal(tree.roots[0].id, 'PLAN-001')
  assert.equal(tree.roots[0].children.length, 2)

  const eng1 = tree.roots[0].children.find(n => n.id === 'ENG-001')
  const eng2 = tree.roots[0].children.find(n => n.id === 'ENG-002')
  const qa1 = eng2.children[0]

  assert.equal(eng1.ready, true, 'pending task with all completed deps is ready')
  assert.equal(eng2.ready, false)
  assert.equal(qa1.id, 'QA-001')
  assert.equal(qa1.ready, false)
  assert.equal(qa1.blockedByFailed, true)
  assert.equal(tree.summary.total, 4)
  assert.equal(tree.summary.ready, 1)
  assert.equal(tree.summary.completed, 1)
  assert.equal(tree.summary.blocked, 2)
  assert.equal(tree.summary.maxDepth, 3)
  assert.equal(tree.summary.cycleCount, 0)
})

test('diamond DAG expands shared child once and marks secondary parent edge as ref', () => {
  const tasks = [
    { id: 'A', title: '后端', status: 'completed', team: 'eng', role: 'be', depends_on: [] },
    { id: 'B', title: '前端', status: 'completed', team: 'eng', role: 'fe', depends_on: [] },
    { id: 'C', title: '联调', status: 'pending', team: 'eng', role: 'qa', depends_on: ['A', 'B'] },
    { id: 'D', title: '发布', status: 'pending', team: 'ops', role: 'rel', depends_on: ['C'] },
  ]
  const tree = buildTaskDependencyTree(tasks)
  assert.equal(tree.roots.length, 2)
  const underA = tree.roots[0].children[0]
  const underB = tree.roots[1].children[0]
  assert.equal(underA.id, 'C')
  assert.equal(underA.ref, false)
  assert.equal(underA.children.length, 1)
  assert.equal(underA.children[0].id, 'D')
  assert.equal(underB.id, 'C')
  assert.equal(underB.ref, true)
  assert.equal(underB.primaryParentId, 'A')
  assert.equal(underB.children.length, 0)
})

test('missing dependencies and cycles are surfaced honestly without infinite recursion', () => {
  const tasks = [
    { id: 'ORPHAN', title: '缺依赖任务', status: 'pending', team: 'eng', role: 'dev', depends_on: ['GHOST-999'] },
    { id: 'CYC-A', title: '循环 A', status: 'pending', team: 'eng', role: 'dev', depends_on: ['CYC-B'] },
    { id: 'CYC-B', title: '循环 B', status: 'pending', team: 'eng', role: 'dev', depends_on: ['CYC-A'] },
  ]
  const tree = buildTaskDependencyTree(tasks)
  assert.equal(tree.roots.length, 1)
  assert.equal(tree.roots[0].id, 'ORPHAN')
  assert.deepEqual(tree.roots[0].missingDeps, ['GHOST-999'])
  assert.equal(tree.roots[0].ready, false)

  assert.equal(tree.cycles.length, 1)
  assert.equal(tree.summary.cycleCount, 1)
  assert.deepEqual(tree.summary.cycleIds, ['CYC-A'])
  const cycB = tree.cycles[0].children[0]
  assert.equal(cycB.id, 'CYC-B')
  assert.equal(cycB.children[0].ref, true)
  assert.equal(cycB.children[0].cycleRef, true)
})

test('match predicate propagates subtreeMatched upward so ancestor path stays visible', () => {
  const tasks = [
    { id: 'R1', title: '主线根', status: 'completed', team: 'product', role: 'pm', depends_on: [] },
    { id: 'C1', title: '前端子任务', status: 'in_progress', team: 'frontend', role: 'dev', depends_on: ['R1'] },
    { id: 'R2', title: '无关分支', status: 'pending', team: 'ops', role: 'sre', depends_on: [] },
  ]
  const tree = buildTaskDependencyTree(tasks, { match: task => task.team === 'frontend' })
  const r1 = tree.roots.find(n => n.id === 'R1')
  const r2 = tree.roots.find(n => n.id === 'R2')
  assert.equal(r1.matched, false)
  assert.equal(r1.subtreeMatched, true)
  assert.equal(r1.children[0].matched, true)
  assert.equal(r2.subtreeMatched, false)
})
