import test from 'node:test'
import assert from 'node:assert/strict'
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
})

test('empty instructions still receive a descriptor', () => {
  const text = withIdentity('', { slot: 'overall-commander' })
  assert.ok(hasIdentity(text))
  assert.ok(text.includes('总指挥'))
})
