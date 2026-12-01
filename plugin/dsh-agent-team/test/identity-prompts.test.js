import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { IDENTITY_MARK, hasIdentity, identitySlotOf, identityText, withIdentity } from '../src/identity-prompts.js'

test('slot mapping keeps auto/commander on the project commander descriptor', () => {
  assert.equal(identitySlotOf('auto'), 'project-commander')
  assert.equal(identitySlotOf('commander'), 'project-commander')
  assert.equal(identitySlotOf('project-commander'), 'project-commander')
  assert.equal(identitySlotOf('overall-commander'), 'overall-commander')
  assert.equal(identitySlotOf('member'), 'role')
  assert.equal(identitySlotOf('session'), 'role')
})

test('unknown variables render as an explicit placeholder, never invented', () => {
  const text = identityText('project-commander', { workspaceId: 'ws-1' })
  assert.match(text, /ws-1/)
  assert.match(text, /未提供/)
  assert.doesNotMatch(text, /\{\{/)
})

test('injection is idempotent and preserves the original instruction', () => {
  const once = withIdentity('do the task', { slot: 'project-commander', vars: { workspaceId: 'ws-1' } })
  assert.ok(once.startsWith(IDENTITY_MARK))
  assert.ok(once.endsWith('do the task'))
  const twice = withIdentity(once, { slot: 'role:qa', vars: { workspaceId: 'ws-1' } })
  assert.equal(twice, once)
  assert.equal(twice.split(IDENTITY_MARK).length - 1, 1)
})

test('role descriptors carry the execution contract', () => {
  const text = identityText('role:reviewer', { roleName: 'reviewer', slug: 'demo', taskId: 'T-1' })
  assert.match(text, /REPORT:/)
  assert.match(text, /start-task demo T-1/)
  assert.match(text, /role:reviewer/)
  assert.match(text, /parallel\.allowed=true/)
  assert.match(text, /不得创建孙会话/)
  assert.match(text, /不审核或批准自己的交付/)
  assert.doesNotMatch(text, /工具调用合计/)
})

test('commander descriptors coordinate and report limits without promising a wake-up service', () => {
  const text = identityText('project-commander', { workspaceTitle: 'demo', workspacePath: 'D:/demo', workspaceId: 'ws-1' })
  assert.match(text, /不得亲自实现、测试、研究或撰写/)
  assert.match(text, /独立审核/)
  assert.match(text, /parallel\.allowed=true/)
  assert.match(text, /结束当前回合/)
  assert.match(text, /未接通批次事件\/通知时/)
  assert.match(text, /6 行或 600 字/)
  assert.doesNotMatch(text, /随后立即执行/)
})

test('workspace identity template preserves submission, parallel, and unavailable-runtime boundaries', async () => {
  const path = fileURLToPath(new URL('../templates/prompts/identity-descriptors.md', import.meta.url))
  const text = await readFile(path, 'utf8')
  assert.match(text, /`submissionKey`/)
  assert.match(text, /parallel\.allowed=true/)
  assert.match(text, /当前运行时未提供持久批次事件及通知集成/)
  assert.match(text, /审核记录是交付的证据，不是额外 `requiredTaskId`/)
})

test('commander descriptors enforce top-level role sessions and describe automatic result relay', () => {
  const project = identityText('project-commander', { workspaceTitle: 'demo', workspacePath: 'D:/demo', workspaceId: 'ws-1' })
  assert.match(project, /session_root_inspect/)
  assert.match(project, /session_root_ensure/)
  assert.match(project, /session_root_bind/)
  assert.match(project, /task_dispatch/)
  assert.match(project, /不得用匿名子会话/)
  assert.match(project, /\[\[DSH-AGENT-TEAM-RESULT\]\]/)
  assert.match(project, /严禁 sleep\/Start-Sleep/)
  assert.match(project, /next-turn/)
  const overall = identityText('overall-commander')
  assert.match(overall, /顶级角色会话/)
  assert.match(overall, /\[\[DSH-AGENT-TEAM-RESULT\]\]/)
  assert.match(overall, /严禁 sleep\/Start-Sleep/)
  assert.match(overall, /硬撑回合/)
  const role = identityText('role:analyst', { roleName: 'analyst', slug: 'demo', taskId: 'T-1' })
  assert.ok(overall.length <= 450, `overall prompt too long: ${overall.length}`)
  assert.ok(project.length <= 550, `project prompt too long: ${project.length}`)
  assert.ok(role.length <= 400, `role prompt too long: ${role.length}`)
})

test('empty instructions still receive a descriptor', () => {
  const text = withIdentity('', { slot: 'overall-commander' })
  assert.ok(hasIdentity(text))
  assert.ok(text.includes('总指挥'))
})
