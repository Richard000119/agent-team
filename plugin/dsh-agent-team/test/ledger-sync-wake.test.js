import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, rm, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createLedgerSyncWake } from '../src/ledger-sync-wake.js'
import { withStoreFileLock } from '../src/store-file-lock.js'

test('sync projection, baseline, durable delivery, restart and unknown protection', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ledger-wake-'))
  try {
    await mkdir(join(root, '.Codex/tasks'), { recursive: true })
    await mkdir(join(root, 'projects/demo'), { recursive: true })
    const boardPath = join(root, '.Codex/tasks/board.json')
    const ledgerPath = join(root, 'projects/demo/tasks.json')
    const board = { tasks: [{ id: 'A', state: 'Reviewing', execution_status: 'review', execution_ledger: 'projects/demo/tasks.json' }] }
    await writeFile(boardPath, JSON.stringify(board))
    const put = (status, time) => writeFile(ledgerPath, JSON.stringify({tasks:[{id:'A', status, updated_at:time,review:{approved:true}}]}))
    await put('completed', '1')
    const calls = []
    let status = 'accepted'
    const options = { enabled: true, wake: true, scopes: async () => [{root,workspaceId:'w'}],
      binding: async () => ({sessionId:'commander',revision:1}),
      delivery: {available: () => true, deliver: async input => { calls.push(input); return {status} }} }
    let service = createLedgerSyncWake(options)
    await service.sweep()
    const projected = JSON.parse(await readFile(boardPath, 'utf8')).tasks[0]
    assert.equal(projected.execution_status, 'completed')
    assert.equal(projected.state, 'Reviewing')
    assert.equal(calls.length, 0)
    await put('review', '2')
    await service.sweep()
    assert.equal(calls.length, 1)
    assert.equal(JSON.parse(await readFile(boardPath,'utf8')).tasks[0].execution_review_passed, false)
    assert.equal(calls[0].sessionId, 'commander')
    service = createLedgerSyncWake(options)
    await service.sweep()
    assert.equal(calls.length, 1)
    status = 'unknown'
    await put('blocked', '3')
    await service.sweep()
    service = createLedgerSyncWake(options)
    await service.sweep()
    assert.equal(calls.length, 2)
    const state = JSON.parse(await readFile(join(root,'.agent-team-manager/ledger-sync-wake.json'),'utf8'))
    assert.deepEqual(state.outbox.map(row => row.status), ['accepted','unknown'])
    // A stale crash marker must never cause a duplicate host call.
    state.outbox[0].status = 'dispatching'
    await writeFile(join(root,'.agent-team-manager/ledger-sync-wake.json'), JSON.stringify(state))
    await service.sweep()
    assert.equal(calls.length, 2)
    assert.equal(JSON.parse(await readFile(join(root,'.agent-team-manager/ledger-sync-wake.json'),'utf8')).outbox[0].status, 'unknown')
    await put('review', '4')
    await Promise.all([service.sweep(), createLedgerSyncWake(options).sweep()])
    assert.equal(calls.length, 3)
    // Escaping mappings are ignored, and malformed ledger states preserve the board.
    board.tasks[0].execution_ledger = '../outside/tasks.json'
    await writeFile(boardPath, JSON.stringify(board))
    const snapshot = await readFile(boardPath, 'utf8')
    await service.sweep()
    assert.equal(await readFile(boardPath,'utf8'), snapshot)
  } finally { await rm(root, {recursive:true,force:true}) }
})

test('workspace without board stays untouched; new post-baseline task wakes; board lock is not held during delivery', async () => {
  const noBoardRoot = await mkdtemp(join(tmpdir(), 'ledger-no-board-'))
  const root = await mkdtemp(join(tmpdir(), 'ledger-wake-opt-'))
  try {
    await mkdir(join(root, '.Codex/tasks'), { recursive: true })
    await mkdir(join(root, 'projects/demo'), { recursive: true })
    const boardPath = join(root, '.Codex/tasks/board.json')
    const ledgerPath = join(root, 'projects/demo/tasks.json')
    await writeFile(boardPath, JSON.stringify({ tasks: [{ id: 'A', state: 'Backlog', execution_ledger: 'projects/demo/tasks.json' }] }))
    await writeFile(ledgerPath, JSON.stringify({ tasks: [{ id: 'A', status: 'pending', updated_at: '1' }] }))

    let releaseDelivery
    const deliveryStarted = Promise.withResolvers()
    const calls = []
    const service = createLedgerSyncWake({
      enabled: true,
      wake: true,
      scopes: async () => [
        { root: noBoardRoot, workspaceId: 'ws-empty' },
        { root, workspaceId: 'ws-main' },
      ],
      binding: async () => ({ sessionId: 'cmd-1', revision: 1 }),
      delivery: {
        available: () => true,
        deliver: async input => {
          calls.push(input)
          deliveryStarted.resolve()
          await new Promise(resolve => { releaseDelivery = resolve })
          return { status: 'accepted' }
        },
      },
    })

    // First sweep: baseline + clean skip for workspace without board.json
    await service.sweep()
    assert.deepEqual(await readdir(noBoardRoot), [], 'workspace without board must remain untouched')
    assert.equal(service.capabilities().workspaces.find(w => w.workspaceId === 'ws-empty').reason, 'BOARD_NOT_FOUND')
    assert.equal(calls.length, 0)

    // Add a brand-new task B directly in review after baseline: must wake commander!
    await writeFile(boardPath, JSON.stringify({
      tasks: [
        { id: 'A', state: 'Backlog', execution_ledger: 'projects/demo/tasks.json' },
        { id: 'B', state: 'Backlog', execution_ledger: 'projects/demo/tasks.json' },
      ],
    }))
    await writeFile(ledgerPath, JSON.stringify({
      tasks: [
        { id: 'A', status: 'pending', updated_at: '1' },
        { id: 'B', status: 'review', updated_at: '2', summary: 'implemented', artifacts: ['artifacts/b.md'] },
      ],
    }))

    const sweeping = service.sweep()
    await deliveryStarted.promise
    // While delivery is in flight, board.json.lock must NOT be held!
    let boardLockAcquiredDuringDelivery = false
    await withStoreFileLock(`${boardPath}.lock`, async () => {
      boardLockAcquiredDuringDelivery = true
    }, { timeoutMs: 500 })
    assert.equal(boardLockAcquiredDuringDelivery, true, 'board.json.lock must be released before host delivery RPC')
    releaseDelivery()
    await sweeping
    assert.equal(calls.length, 1)
    assert.match(calls[0].text, /\[demo\] B → review/)
    assert.match(calls[0].text, /artifacts\/b\.md/)
    assert.match(calls[0].text, /安排独立审核/)
  } finally {
    await rm(noBoardRoot, { recursive: true, force: true })
    await rm(root, { recursive: true, force: true })
  }
})
