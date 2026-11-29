import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createWorkspaceContextFactory } from '../src/workspace-context.js'
import { createWorkspaceLifecycle } from '../src/workspace-lifecycle.js'

test('workspace-disable turns off collaboration reversibly while preserving projects/* ledgers', async () => {
  const root = mkdtempSync(join(tmpdir(), 'dsh-ws-disable-'))
  const controlRoot = mkdtempSync(join(tmpdir(), 'dsh-ws-disable-ctrl-'))
  try {
    mkdirSync(join(root, 'projects', 'demo'), { recursive: true })
    const tasksPath = join(root, 'projects', 'demo', 'tasks.json')
    writeFileSync(join(root, 'projects', 'demo', 'project.json'), JSON.stringify({ slug: 'demo', goal: 'test' }), 'utf8')
    writeFileSync(tasksPath, JSON.stringify({ tasks: [{ id: 'T-1', title: 'demo', status: 'in_progress' }] }), 'utf8')
    const tasksBefore = readFileSync(tasksPath, 'utf8')

    const registry = {
      list: () => [{ id: 'ws-1', title: 'Demo WS', path: root }],
      get: id => (id === 'ws-1' ? { id: 'ws-1', title: 'Demo WS', path: root } : null),
    }
    const contexts = createWorkspaceContextFactory({
      registry,
      controlRoot,
      python: process.execPath,
      bridge: join(controlRoot, 'noop.py'),
      flags: { multiWorkspaceLedger: true, unifiedCommandEntry: true },
    })
    const lifecycle = createWorkspaceLifecycle({
      registry,
      contexts,
      controlRoot,
      version: '0.7.5',
      flags: { multiWorkspaceLedger: true, unifiedCommandEntry: true },
    })

    // Enable first
    const preview = await lifecycle.request({ action: 'workspace-migration-preview', workspaceId: 'ws-1' })
    const enabled = await lifecycle.request({
      action: 'workspace-enable',
      workspaceId: 'ws-1',
      requestId: 'req-enable-1',
      confirmed: true,
      identityDecision: {
        fingerprint: preview.identityRegistration.fingerprint,
        newProjectSlugs: preview.identityRegistration.candidates.map(c => c.legacySlug),
      },
    })
    assert.equal(enabled.ok, true)
    assert.equal(enabled.workspace.initialized, true)
    assert.equal(existsSync(join(root, '.agent-team-manager', 'workspace.json')), true)

    // Must require confirmed: true
    await assert.rejects(
      () => lifecycle.request({ action: 'workspace-disable', workspaceId: 'ws-1' }),
      err => err.code === 'CONFIRM_REQUIRED',
    )

    // Disable collaboration
    const disabled = await lifecycle.request({ action: 'workspace-disable', workspaceId: 'ws-1', confirmed: true })
    assert.equal(disabled.ok, true)
    assert.equal(disabled.replayed, false)
    assert.equal(disabled.workspace.initialized, false)
    assert.equal(existsSync(join(root, '.agent-team-manager', 'workspace.json')), false)

    // Status reflects initialized: false
    const statusAfter = await lifecycle.request({ action: 'workspace-status', workspaceId: 'ws-1' })
    assert.equal(statusAfter.workspace.initialized, false)

    // Business files remain byte-identical
    assert.equal(readFileSync(tasksPath, 'utf8'), tasksBefore)

    // Idempotent second disable
    const disabledAgain = await lifecycle.request({ action: 'workspace-disable', workspaceId: 'ws-1', confirmed: true })
    assert.equal(disabledAgain.ok, true)
    assert.equal(disabledAgain.replayed, true)
    assert.equal(disabledAgain.workspace.initialized, false)

    // Can re-enable cleanly
    const reenabled = await lifecycle.request({
      action: 'workspace-enable',
      workspaceId: 'ws-1',
      requestId: 'req-enable-2',
      confirmed: true,
    })
    assert.equal(reenabled.ok, true)
    assert.equal(reenabled.workspace.initialized, true)
    assert.equal(readFileSync(tasksPath, 'utf8'), tasksBefore)

    await contexts.close()
  } finally {
    rmSync(root, { recursive: true, force: true })
    rmSync(controlRoot, { recursive: true, force: true })
  }
})
