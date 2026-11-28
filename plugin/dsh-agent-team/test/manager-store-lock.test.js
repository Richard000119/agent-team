import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { mkdtemp, rm, mkdir, writeFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

// ---------------------------------------------------------------------------
// The cross-process lock (M-2) has THREE obligations, and only one of them
// was covered: that concurrent writers do not lose records.
//
// This file covers the other two, and it exists because a live-lock defect
// was found by a crash-recovery probe:
//
//   1. a LIVE holder must be respected. The first implementation broke any
//      lock older than 15 s, on the assumption that an old lock meant a dead
//      holder. Measured: a live holder writing for longer than that had its
//      lock stolen, and the holder's own rename then overwrote the waiter's
//      record — the exact loss the lock was added to prevent.
//      "The lock is old" is NOT the same as "the holder is dead".
//
//   2. a DEAD holder's lock must be broken, or the store stays locked
//      forever after any crash.
//
//   3. the lock must be released after a successful write.
//
// The third is covered here too, because a leaked lock is a permanent
// outage and the cheapest place to catch it is here.
// ---------------------------------------------------------------------------

const exec = promisify(execFile)
const STORE = resolve('src/manager-store.js')
const STORE_URL = pathToFileURL(STORE).href

async function resolveNodeExe() {
  const { execFile } = await import('node:child_process')
  const { promisify } = await import('node:util')
  const exec = promisify(execFile)
  const candidates = [
    process.env.TEAM_TEST_NODE,
    process.execPath,
    'C:\\nvm4w\\nodejs\\node.exe',
    join(process.env.LOCALAPPDATA || process.env.LocalAppData || '', 'Programs', 'nodejs', 'node.exe'),
  ].filter(Boolean)
  for (const candidate of candidates) {
    try {
      const { stdout } = await exec(candidate, ['-e', 'process.stdout.write(process.version)'], { encoding: 'utf8' })
      if (typeof stdout === 'string' && stdout.startsWith('v')) return candidate
    } catch { /* next */ }
  }
  throw new Error('no working node executable found')
}

const nodeExe = await resolveNodeExe()

const workerBody = `
import { managerStore } from '${STORE_URL}'
const store = managerStore(process.argv[2])
try {
  await store.recordTaskAcceptance({
    workspaceId: 'ws-1', slug: 'p', taskId: 'T-1', submissionKey: 'k',
    decision: 'accepted', confirmed: true, requestId: 'R1',
  })
  console.log('WROTE')
} catch (e) {
  console.log('BLOCKED: ' + e.message)
}
`

async function prepare(dir) {
  const managerDir = join(dir, '.agent-team-manager')
  await mkdir(managerDir, { recursive: true })
  await writeFile(join(managerDir, 'management.json'),
    JSON.stringify({ contexts: {}, commands: [], taskAcceptances: [] }), 'utf8')
  const worker = join(dir, 'w.mjs')
  await writeFile(worker, workerBody, 'utf8')
  return { managerDir, worker }
}

test('a live lock holder is respected: the waiter refuses rather than barging in', async () => {
  const root = await mkdtemp(join(tmpdir(), 'team-lock-live-'))
  try {
    const { managerDir, worker } = await prepare(root)
    // A lock held by THIS process, which is demonstrably alive.
    await writeFile(join(managerDir, 'management.lock'),
      JSON.stringify({ pid: process.pid, at: Date.now() }), 'utf8')

    const { stdout } = await exec(nodeExe, [worker, root], { encoding: 'utf8', timeout: 120000 })

    assert.match(stdout, /BLOCKED/,
      'a waiter must refuse to write while a live holder owns the lock')
    assert.doesNotMatch(stdout, /WROTE/,
      'a waiter must NOT barge into a live holder\'s lock — that is how records were lost')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('a dead holder\'s lock is broken: the store does not stay locked forever', async () => {
  const root = await mkdtemp(join(tmpdir(), 'team-lock-dead-'))
  try {
    const { managerDir, worker } = await prepare(root)
    // A pid that is not running, with a lock old enough to be broken.
    await writeFile(join(managerDir, 'management.lock'),
      JSON.stringify({ pid: 999999, at: Date.now() - 120000 }), 'utf8')

    const { stdout } = await exec(nodeExe, [worker, root], { encoding: 'utf8', timeout: 120000 })

    assert.match(stdout, /WROTE/,
      'a lock left behind by a dead holder must be broken — otherwise the store is permanently locked')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('the lock is released after a successful write', async () => {
  const root = await mkdtemp(join(tmpdir(), 'team-lock-release-'))
  try {
    const { managerDir, worker } = await prepare(root)
    await writeFile(join(managerDir, 'management.lock'),
      JSON.stringify({ pid: 999999, at: Date.now() - 120000 }), 'utf8')

    await exec(nodeExe, [worker, root], { encoding: 'utf8', timeout: 120000 })

    // The lock file must be gone; a leaked lock is a permanent outage.
    let leftover = null
    try { leftover = await readFile(join(managerDir, 'management.lock'), 'utf8') }
    catch (error) { if (error.code !== 'ENOENT') throw error }
    assert.equal(leftover, null, 'the lock file must be removed after the write completes')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
