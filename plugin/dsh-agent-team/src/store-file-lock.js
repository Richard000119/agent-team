import {randomUUID} from 'node:crypto'
import {open as fsOpen, readFile as fsReadFile, rename as fsRename, rm as fsRm, stat as fsStat, writeFile as fsWriteFile} from 'node:fs/promises'
import {dirname, join} from 'node:path'

// Cross-process serialization; never steal a live writer's lock based on age.
//
// Hardening (0.7.3 P1 / Phase 2):
// - Windows reports a create/delete sharing race as EPERM/EBUSY/EACCES instead of EEXIST;
//   that is transient and retried until the deadline (shared by command-outcome & manager-store).
// - The holder record carries a unique token. A failed record write removes the file it
//   just created, so a half-created lock is never left behind by a live process.
// - A 0-byte/corrupt lock file older than ORPHAN_GRACE_MS is an orphan (its creator died
//   between create and write); it is broken instead of blocking every writer forever.
// - Breaking a dead/orphaned lock re-checks the file identity (ino + mtime + size + content)
//   right before removing it, so two waiters cannot delete a lock a third one just took.
// - Release removes the lock only while it still carries this holder's token.
// - Unreadable lock paths back off and respect deadline instead of busy-looping.
const DEAD_HOLDER_GRACE_MS = 2000
const ORPHAN_GRACE_MS = 10000
const TRANSIENT_CREATE = new Set(['EPERM', 'EBUSY', 'EACCES'])

const defaultSleep = ms => new Promise(resolve => setTimeout(resolve, ms))

async function observe(path, {stat, readFile}) {
  try {
    const info = await stat(path)
    const raw = await readFile(path, 'utf8')
    return {ino: info.ino, mtimeMs: info.mtimeMs, size: info.size, raw}
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

function sameFile(a, b) {
  return !!a && !!b && a.ino === b.ino && a.mtimeMs === b.mtimeMs && a.size === b.size && a.raw === b.raw
}

function holderOf(raw) {
  try {
    const holder = JSON.parse(raw)
    return holder && typeof holder === 'object' ? holder : null
  } catch { return null }
}

/** Decide whether an existing lock may be broken. Never true for a live or unknown holder. */
function breakable(seen, now) {
  const holder = holderOf(seen.raw)
  if (!holder) {
    // Unparsable or empty: only an orphan once it outlived any create->write window.
    return now() - seen.mtimeMs > ORPHAN_GRACE_MS
  }
  if (!Number.isInteger(holder.pid) || holder.pid <= 0) return false
  if (now() - (Number(holder.at) || 0) <= DEAD_HOLDER_GRACE_MS) return false
  try { process.kill(holder.pid, 0); return false } catch (probe) { return probe.code === 'ESRCH' }
}

async function tryBreak(path, seen, deps) {
  if (!breakable(seen, deps.now)) return false
  const again = await observe(path, deps)
  if (!again) return true
  if (!sameFile(seen, again)) return false
  await deps.rm(path, {force: true})
  return true
}

export async function withStoreFileLock(path, action, options = {}) {
  const {
    timeoutMs = 20000,
    busyMessage = '持久存储写入被占用',
    fs: fsOverride = null,
    now = () => Date.now(),
    sleep = defaultSleep,
  } = options
  const deps = {
    open: fsOverride?.open ?? fsOpen,
    readFile: fsOverride?.readFile ?? fsReadFile,
    rm: fsOverride?.rm ?? fsRm,
    stat: fsOverride?.stat ?? fsStat,
    now,
  }
  const deadline = now() + timeoutMs
  const token = randomUUID()
  const busy = () => Object.assign(Error(busyMessage), {code: 'STORAGE_UNAVAILABLE', status: 503})
  while (true) {
    let handle = null
    try {
      handle = await deps.open(path, 'wx')
    } catch (error) {
      if (process.platform === 'win32' && TRANSIENT_CREATE.has(error.code)) {
        if (now() >= deadline) throw error
        await sleep(10 + Math.floor(Math.random() * 20))
        continue
      }
      if (error.code !== 'EEXIST') throw error
      let seen = null
      let observeFailed = false
      try { seen = await observe(path, deps) } catch { observeFailed = true }
      if (!observeFailed && !seen) {
        if (now() > deadline) throw busy()
        continue
      }
      if (seen) {
        try { if (await tryBreak(path, seen, deps)) continue } catch { /* an unreadable lock is not evidence of a dead writer */ }
      }
      if (now() > deadline) throw busy()
      await sleep(10 + Math.floor(Math.random() * 20))
      continue
    }
    try {
      await handle.writeFile(JSON.stringify({pid: process.pid, at: now(), token}))
      await handle.close()
      handle = null
      break
    } catch (error) {
      try { await handle?.close() } catch { /* already closed */ }
      await deps.rm(path, {force: true}).catch(() => {})
      throw error
    }
  }
  try {
    return await action()
  } finally {
    try {
      const current = await observe(path, deps)
      if (current && holderOf(current.raw)?.token === token) await deps.rm(path, {force: true})
    } catch { /* release is best effort; a stale lock is broken by the next waiter */ }
  }
}

/**
 * Durable atomic file write: temp file -> fsync -> rename with Windows transient
 * EPERM/EBUSY/EACCES retry. Orphan temp files are always cleaned up on failure.
 */
export async function writeAtomicFile(targetPath, content, options = {}) {
  const {
    tempPrefix = 'store',
    fs: fsOverride = null,
    sleep = defaultSleep,
  } = options
  const open = fsOverride?.open ?? fsOpen
  const writeFile = fsOverride?.writeFile ?? fsWriteFile
  const rename = fsOverride?.rename ?? fsRename
  const rm = fsOverride?.rm ?? fsRm
  const temp = join(dirname(targetPath), `${tempPrefix}-${randomUUID()}.tmp`)
  try {
    await writeFile(temp, content, 'utf8')
    const durable = await open(temp, 'r+')
    try { await durable.sync() } finally { await durable.close() }
    let lastError
    for (let attempt = 0; attempt < 12; attempt++) {
      try { await rename(temp, targetPath); return } catch (error) {
        lastError = error
        if (!TRANSIENT_CREATE.has(error.code)) throw error
        await sleep(25 * (attempt + 1))
      }
    }
    throw lastError
  } catch (error) {
    try { await rm(temp, {force: true}) } catch { /* cleanup best effort */ }
    throw error
  }
}
