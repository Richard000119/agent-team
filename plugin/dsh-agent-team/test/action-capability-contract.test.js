// Full contract guard: every action routed through index.js / p0-api.js /
// session-link-tools.js / workspace-lifecycle.js must either be registered in
// OPERATION_CAPABILITY or be explicitly accounted for as a remapped / multi-workspace
// aggregate action. Prevents regressions like 0.7.3's missing org-reconcile/org-abandon.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { OPERATION_CAPABILITY } from '../src/workspace-context.js'
import { SESSION_LINK_ACTIONS } from '../src/session-link-tools.js'
import { WORKSPACE_ACTIONS } from '../src/workspace-lifecycle.js'

const SRC = path => fileURLToPath(new URL(`../src/${path}`, import.meta.url))

// Actions that do not pass their own action string directly into
// `contexts.resolveContext(workspaceId, action)` because they either aggregate across
// multiple workspaces or remap to a canonical operation before calling resolveContext.
const INDEX_EXEMPT_ACTIONS = new Set([
  'collab-status',             // portfolio read iterating workspaces via lifecycle.request('workspace-status')
  'project-commanders-ensure', // batch commander provisioning via RootAuthority + per-workspace inspect/ensure/bind
  'workspaces-ensure',         // batch workspace enable via lifecycle.request('workspace-status'/'workspace-enable')
  'workspaces-disable',        // batch workspace disable via lifecycle.request('workspace-status'/'workspace-disable')
  'ledger-wake-recover',       // explicit wake recovery authorized via contexts.resolveContext(row.id, 'workspace-status')
])

const SESSION_LINK_REMAPPED = new Set([
  'session-root-unbind', // remapped to 'session-root-bind' in session-link-runtime.js
])

const WORKSPACE_LIFECYCLE_REMAPPED = new Set([
  'workspace-disable',            // calls contexts.resolveContext(workspaceId, 'workspace-status')
  'workspace-reset-plugin-state', // calls contexts.resolveContext(workspaceId, 'workspace-status')
])

test('every literal action routed in src/index.js is registered in OPERATION_CAPABILITY or explicitly exempted', () => {
  const source = readFileSync(SRC('index.js'), 'utf8')
  const actions = new Set()
  for (const m of source.matchAll(/(?<!typeof\s+)body\.action\s*===\s*'([^']+)'/g)) actions.add(m[1])
  for (const m of source.matchAll(/\[([^\]]+)\]\.includes\(body\.action\)/g)) {
    for (const s of m[1].matchAll(/'([^']+)'/g)) actions.add(s[1])
  }
  assert.ok(actions.size >= 20, `expected >= 20 literal actions in index.js, saw ${actions.size}`)
  const missing = [...actions].filter(
    action => !Object.hasOwn(OPERATION_CAPABILITY, action) && !INDEX_EXEMPT_ACTIONS.has(action),
  )
  assert.deepEqual(missing, [], `index.js actions missing from OPERATION_CAPABILITY: ${missing.join(', ')}`)
})

test('every p0-* action handled in src/p0-api.js is registered in OPERATION_CAPABILITY', () => {
  const source = readFileSync(SRC('p0-api.js'), 'utf8')
  const actions = new Set([...source.matchAll(/'(p0-[a-z0-9-]+)'/g)].map(m => m[1]))
  assert.ok(actions.size >= 10)
  const missing = [...actions].filter(action => !Object.hasOwn(OPERATION_CAPABILITY, action))
  assert.deepEqual(missing, [], `p0 actions missing from OPERATION_CAPABILITY: ${missing.join(', ')}`)
})

test('every session-link action is registered in OPERATION_CAPABILITY or explicitly remapped', () => {
  const actions = Object.entries(SESSION_LINK_ACTIONS)
    .filter(([, spec]) => spec.service !== 'batch')
    .map(([name]) => name)
  assert.ok(actions.length >= 10)
  const missing = actions.filter(
    action => !Object.hasOwn(OPERATION_CAPABILITY, action) && !SESSION_LINK_REMAPPED.has(action),
  )
  assert.deepEqual(missing, [], `session-link actions missing from OPERATION_CAPABILITY: ${missing.join(', ')}`)
})

test('every workspace-lifecycle action is registered in OPERATION_CAPABILITY or explicitly remapped', () => {
  const missing = WORKSPACE_ACTIONS.filter(
    action => !Object.hasOwn(OPERATION_CAPABILITY, action) && !WORKSPACE_LIFECYCLE_REMAPPED.has(action),
  )
  assert.deepEqual(missing, [], `workspace-lifecycle actions missing from OPERATION_CAPABILITY: ${missing.join(', ')}`)
})
