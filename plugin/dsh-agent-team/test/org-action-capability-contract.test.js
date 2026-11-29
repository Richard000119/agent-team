// Contract: every organization action routed by index.js through
// `contexts.resolveContext(body.workspaceId, body.action)` under multiWorkspaceLedger
// must be registered in OPERATION_CAPABILITY, otherwise the multi-workspace mode
// rejects it with INVALID_ACTION while the single-root mode accepts it.
// Regression for 0.7.3: org-reconcile / org-abandon were routed but not registered.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createWorkspaceContextFactory, OPERATION_CAPABILITY } from '../src/workspace-context.js'

const INDEX = fileURLToPath(new URL('../src/index.js', import.meta.url))

function routedOrgActions() {
  const source = readFileSync(INDEX, 'utf8')
  const match = source.match(/if\s*\(\s*\[([^\]]*'org'[^\]]*)\]\.includes\(body\.action\)\)/)
  assert.ok(match, 'index.js must keep a single org action routing list')
  return [...match[1].matchAll(/'([^']+)'/g)].map(m => m[1])
}

test('every routed org action is registered in OPERATION_CAPABILITY', () => {
  const actions = routedOrgActions()
  assert.ok(actions.includes('org-reconcile') && actions.includes('org-abandon'))
  const missing = actions.filter(action => !Object.hasOwn(OPERATION_CAPABILITY, action))
  assert.deepEqual(missing, [], `missing OPERATION_CAPABILITY entries: ${missing.join(', ')}`)
})

test('org recovery actions are gated like other binding settlements', () => {
  assert.equal(OPERATION_CAPABILITY['org-reconcile'], 'roleBind')
  assert.equal(OPERATION_CAPABILITY['org-abandon'], 'roleBind')
})

test('multi-workspace resolveContext accepts org-reconcile / org-abandon', async t => {
  const root = mkdtempSync(join(tmpdir(), 'org-cap-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const projectPath = join(root, 'project')
  mkdirSync(join(projectPath, '.agent-team-manager'), { recursive: true })
  writeFileSync(join(projectPath, '.agent-team-manager', 'workspace.json'), '{}')
  writeFileSync(join(projectPath, 'agent_team.py'), '# fixture')
  const workspaces = new Map([['project', { id: 'project', path: projectPath, sessionIds: [] }]])
  const registry = { get: id => workspaces.get(id), list: () => [...workspaces.values()], archivedSessionIds: [] }
  const contexts = createWorkspaceContextFactory({ registry, controlRoot: root, python: 'fixture-python', lookup: () => undefined })
  t.after(() => contexts.dispose?.())
  for (const action of routedOrgActions()) {
    try {
      await contexts.resolveContext('project', action)
    } catch (error) {
      // Capability/availability verdicts are allowed here; only the action whitelist is under test.
      assert.notEqual(error?.code, 'INVALID_ACTION', `${action} rejected as INVALID_ACTION`)
    }
  }
})
