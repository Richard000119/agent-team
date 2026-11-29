import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync, utimesSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { withStoreFileLock } from '../src/store-file-lock.js'

function dir(t) {
  const root = mkdtempSync(join(tmpdir(), 'store-lock-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

function deadPid() {
  // A pid that existed and has exited: the child's own pid after it finished.
  return spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' }).stdout.trim() | 0
}

test('concurrent holders are serialized and the lock is released', async t => {
  const lock = join(dir(t), 'a.lock')
  let active = 0, peak = 0
  const run = () => withStoreFileLock(lock, async () => {
    active++; peak = Math.max(peak, active)
    await new Promise(r => setTimeout(r, 15))
    active--
  })
  await Promise.all([run(), run(), run(), run()])
  assert.equal(peak, 1)
  assert.equal(existsSync(lock), false)
})

test('an old 0-byte orphan lock is broken instead of blocking forever', async t => {
  const lock = join(dir(t), 'b.lock')
  writeFileSync(lock, '')
  const old = (Date.now() - 60000) / 1000
  utimesSync(lock, old, old)
  assert.equal(await withStoreFileLock(lock, async () => 'ran', { timeoutMs: 2000 }), 'ran')
})

test('a fresh 0-byte lock is not treated as dead', async t => {
  const lock = join(dir(t), 'c.lock')
  writeFileSync(lock, '')
  await assert.rejects(withStoreFileLock(lock, async () => 'ran', { timeoutMs: 200 }), { code: 'STORAGE_UNAVAILABLE' })
  assert.equal(existsSync(lock), true)
})

test('a dead holder past the grace period is broken; a live holder is never broken', async t => {
  const root = dir(t)
  const dead = join(root, 'dead.lock')
  writeFileSync(dead, JSON.stringify({ pid: deadPid(), at: Date.now() - 10000 }))
  assert.equal(await withStoreFileLock(dead, async () => 'ran', { timeoutMs: 2000 }), 'ran')

  const live = join(root, 'live.lock')
  writeFileSync(live, JSON.stringify({ pid: process.pid, at: Date.now() - 600000 }))
  await assert.rejects(withStoreFileLock(live, async () => 'ran', { timeoutMs: 200 }), { code: 'STORAGE_UNAVAILABLE' })
  assert.equal(existsSync(live), true)
})

test('release never removes a lock that no longer carries this holder token', async t => {
  const lock = join(dir(t), 'd.lock')
  const foreign = JSON.stringify({ pid: process.pid, at: Date.now(), token: 'someone-else' })
  await withStoreFileLock(lock, async () => { writeFileSync(lock, foreign) })
  assert.equal(readFileSync(lock, 'utf8'), foreign)
})

test('unreadable lock path times out cleanly instead of busy-looping forever', async t => {
  const lock = join(dir(t), 'e.lock')
  // A directory at the lock path causes open(wx) -> EEXIST and readFile -> EISDIR.
  mkdirSync(lock)
  const started = Date.now()
  await assert.rejects(withStoreFileLock(lock, async () => 'ran', { timeoutMs: 120 }), { code: 'STORAGE_UNAVAILABLE' })
  assert.ok(Date.now() - started >= 100, 'must wait/back off until deadline rather than spin')
})
