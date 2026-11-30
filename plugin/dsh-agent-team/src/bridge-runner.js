import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fail, runBridge } from './core.js'

const SNAPSHOT_FILES = ['project.json', 'tasks.json', 'goal.md', 'events.jsonl']
const SYMLINK_CHECK_FILES = ['.agent-team.lock', '.agent-team.lock.excl', 'project.json', 'tasks.json', 'goal.md', 'events.jsonl', 'decisions.json', 'reports/final.md']
const MAX_CACHED_ROOTS = 32
const RACY_WINDOW_MS = 10

function statNoFollow(path) {
  try {
    return lstatSync(path)
  } catch (error) {
    if (error?.code === 'ENOENT') return null
    throw error
  }
}

/**
 * Pure read-only fingerprint of a workspace's ledger files.
 * Never creates directories or files, never follows symlinks.
 * Returns null if any symlink or unreadable entry is encountered so the caller
 * falls through to bridge.py's authoritative security & error reporting.
 */
export function snapshotFingerprint(workspacePath) {
  try {
    const tracker = statNoFollow(join(workspacePath, 'agent_team.py'))
    if (!tracker || tracker.isSymbolicLink() || !tracker.isFile()) return null

    const hash = createHash('sha256')
    hash.update(`tracker:${tracker.ino}:${tracker.size}:${tracker.mtimeMs}:${tracker.ctimeMs}\n`)

    const projectsDir = join(workspacePath, 'projects')
    const projectsStat = statNoFollow(projectsDir)
    if (!projectsStat) {
      return { digest: hash.update('projects:absent\n').digest('hex'), maxMtimeMs: tracker.mtimeMs }
    }
    if (projectsStat.isSymbolicLink() || !projectsStat.isDirectory()) return null

    let maxMtimeMs = Math.max(tracker.mtimeMs, projectsStat.mtimeMs)
    const entries = readdirSync(projectsDir, { withFileTypes: true })
      .map(entry => entry.name)
      .sort()
    hash.update(`projects:${entries.length}:${projectsStat.mtimeMs}\n`)

    for (const name of entries) {
      const projDir = join(projectsDir, name)
      const dirStat = statNoFollow(projDir)
      if (!dirStat || dirStat.isSymbolicLink()) return null
      if (!dirStat.isDirectory()) continue

      // Any symlink among internal ledger files must bypass cache so bridge.py rejects it.
      for (const rel of SYMLINK_CHECK_FILES) {
        const st = statNoFollow(join(projDir, rel))
        if (st && st.isSymbolicLink()) return null
      }

      const manifest = statNoFollow(join(projDir, 'project.json'))
      if (!manifest || !manifest.isFile()) {
        hash.update(`skip:${name}\n`)
        continue
      }

      hash.update(`proj:${name}:${dirStat.mtimeMs}\n`)
      maxMtimeMs = Math.max(maxMtimeMs, dirStat.mtimeMs)
      for (const rel of SNAPSHOT_FILES) {
        const st = statNoFollow(join(projDir, rel))
        if (!st || !st.isFile()) return null
        hash.update(`f:${rel}:${st.ino}:${st.size}:${st.mtimeMs}:${st.ctimeMs}\n`)
        maxMtimeMs = Math.max(maxMtimeMs, st.mtimeMs)
      }
    }
    return { digest: hash.digest('hex'), maxMtimeMs }
  } catch {
    return null
  }
}

/**
 * Shared bridge executor with unified concurrency limit and racy-safe snapshot caching.
 * - Limits concurrent Python bridge invocations across ALL callers (snapshot, command,
 *   artifact, task-acceptance).
 * - Serves unchanged clean snapshots from a bounded LRU cache without spawning Python.
 * - Immediately invalidates the workspace's cache entry on any mutating `command`.
 */
export function createBridgeRunner({
  python,
  bridge,
  maxConcurrent = 4,
  execBridge = runBridge,
  now = () => Date.now(),
} = {}) {
  let active = 0
  const cache = new Map() // workspacePath -> { digest, result, cachedAt }

  function setCache(key, entry) {
    if (cache.has(key)) cache.delete(key)
    cache.set(key, entry)
    while (cache.size > MAX_CACHED_ROOTS) {
      const oldest = cache.keys().next().value
      cache.delete(oldest)
    }
  }

  function invalidate(workspacePath) {
    if (workspacePath) cache.delete(workspacePath)
    else cache.clear()
  }

  async function run(workspacePath, payload) {
    const action = payload?.action
    const mutating = action !== 'snapshot' && action !== 'artifact'
    if (mutating) cache.delete(workspacePath)

    let beforeFp = null
    if (action === 'snapshot' && existsSync(workspacePath)) {
      beforeFp = snapshotFingerprint(workspacePath)
      if (beforeFp) {
        const hit = cache.get(workspacePath)
        if (hit && hit.digest === beforeFp.digest) {
          // Refresh LRU position and return an isolated clone so callers can enrich tasks safely.
          setCache(workspacePath, hit)
          return structuredClone(hit.result)
        }
      }
    }

    if (active >= maxConcurrent) throw fail('工作区请求较多，请稍后再试', 429)
    active += 1
    try {
      const result = await execBridge(python, bridge, workspacePath, payload)
      if (action === 'snapshot' && result?.ok === true && (!result.errors || result.errors.length === 0)) {
        const afterFp = snapshotFingerprint(workspacePath)
        const capturedAt = now()
        // Racy-file guard: only cache if the ledger didn't change mid-read and wasn't
        // modified within the filesystem timestamp granularity window.
        if (beforeFp && afterFp && beforeFp.digest === afterFp.digest && capturedAt - afterFp.maxMtimeMs > RACY_WINDOW_MS) {
          setCache(workspacePath, { digest: afterFp.digest, result: structuredClone(result), cachedAt: capturedAt })
        }
      } else if (mutating) {
        cache.delete(workspacePath)
      }
      return result
    } finally {
      active -= 1
    }
  }

  return {
    run,
    invalidate,
    stats: () => ({ active, cachedRoots: cache.size }),
  }
}
