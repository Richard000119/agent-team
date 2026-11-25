// Read-only artifact evidence index for the team tracker.
//
// Given an absolute project directory and the ledger's task array, resolve every
// declared artifact (project-relative path) into a verifiable evidence record:
// existence, size, mtime and sha256, plus explicit reasons for missing or unsafe
// declarations. This module never writes: it only calls realpath/lstat/stat/readFile
// and never opens a file for writing, so artifact bytes and mtimes are untouched.
import { createHash } from 'node:crypto'
import { lstat, readFile, readlink, realpath, stat } from 'node:fs/promises'
import { dirname, isAbsolute, relative, resolve, sep, win32 } from 'node:path'

// Artifacts above this size are reported as too-large without hashing so a huge
// binary cannot stall the request; the real byte size is still reported.
export const MAX_SHA_BYTES = 8 * 1024 * 1024

export const ARTIFACT_STATUS = Object.freeze({
  OK: 'ok',
  MISSING: 'missing',
  INVALID_PATH: 'invalid-path',
  UNREADABLE: 'unreadable',
  TOO_LARGE: 'too-large',
})

export const TASK_EVIDENCE_STATUS = Object.freeze({
  OK: 'ok',
  PARTIAL: 'partial',
  FAILED: 'failed',
  NO_DECLARED_ARTIFACTS: 'no-declared-artifacts',
  INVALID_DECLARATION: 'invalid-declaration',
})

const SLUG_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$/

function evidenceFailure(code, status, message) {
  return Object.assign(new Error(message), { code, status })
}

function samePath(a, b) {
  const left = resolve(a)
  const right = resolve(b)
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right
}

// True when target is root itself or a descendant of root (lexical, both already resolved).
export function isContainedPath(root, target) {
  if (samePath(root, target)) return true
  const rel = relative(resolve(root), resolve(target))
  if (!rel || isAbsolute(rel)) return false
  if (rel === '..') return false
  return !(rel.startsWith(`..${sep}`) || rel.startsWith('../') || rel.startsWith('..\\'))
}

// Reject unsafe declaration syntax before touching the filesystem. Returns a stable
// reason code, or null when the declaration may be resolved.
function pathSyntaxProblem(declaration) {
  if (typeof declaration !== 'string') return 'not-a-string'
  if (!declaration.trim()) return 'empty-path'
  if (declaration.includes('\x00')) return 'nul-byte'
  // isAbsolute covers POSIX and native Windows forms; win32.root also catches
  // drive-relative ('C:foo'), UNC and device paths even when running on POSIX.
  if (isAbsolute(declaration) || win32.isAbsolute(declaration) || win32.parse(declaration).root) return 'absolute-path'
  const segments = declaration.replace(/\\/g, '/').split('/')
  if (segments.includes('..')) return 'parent-traversal'
  return null
}

function artifactCandidate(projectRoot, declaration) {
  const segments = declaration.replace(/\\/g, '/').split('/').filter(segment => segment.length > 0 && segment !== '.')
  return resolve(projectRoot, ...segments)
}

async function nearestRealAncestor(target) {
  let current = dirname(target)
  for (;;) {
    try {
      return { real: await realpath(current) }
    } catch (error) {
      if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') return { error }
      const parent = dirname(current)
      if (parent === current) return { error }
      current = parent
    }
  }
}

// A dangling symlink does not resolve, but it can still point outside the project.
// Inspect the link itself (readlink only, never following the target) so an escape
// is reported as invalid-path instead of a harmless-looking missing artifact.
async function inspectDanglingLink(projectRoot, projectReal, candidate) {
  let info
  try {
    info = await lstat(candidate)
  } catch {
    return null
  }
  if (!info.isSymbolicLink()) return null
  let target
  try {
    target = await readlink(candidate)
  } catch (error) {
    return { error }
  }
  const absoluteTarget = resolve(dirname(candidate), target)
  if (!isContainedPath(projectRoot, absoluteTarget)) return { escape: true }
  const ancestor = await nearestRealAncestor(absoluteTarget)
  if (ancestor.error) return { error: ancestor.error }
  if (!isContainedPath(projectReal, ancestor.real)) return { escape: true }
  return { escape: false }
}

function entry(declaration, status, { reason = null, code = null, size = null, mtime = null, sha256 = null } = {}) {
  return {
    path: typeof declaration === 'string' ? declaration : null,
    status,
    reason,
    code,
    size,
    mtime,
    sha256,
  }
}

function invalidEntry(declaration, reason) {
  return entry(declaration, ARTIFACT_STATUS.INVALID_PATH, { reason })
}

function unreadableEntry(declaration, error) {
  return entry(declaration, ARTIFACT_STATUS.UNREADABLE, { reason: 'read-failed', code: error?.code ?? null })
}

async function inspectArtifact({ projectRoot, projectReal, declaration }) {
  const problem = pathSyntaxProblem(declaration)
  if (problem) return invalidEntry(declaration, problem)

  const candidate = artifactCandidate(projectRoot, declaration)
  if (!isContainedPath(projectRoot, candidate)) return invalidEntry(declaration, 'outside-project')

  let real
  try {
    real = await realpath(candidate)
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
      const link = await inspectDanglingLink(projectRoot, projectReal, candidate)
      if (link?.error) return unreadableEntry(declaration, link.error)
      if (link?.escape) return invalidEntry(declaration, 'symlink-escape')
      const ancestor = await nearestRealAncestor(candidate)
      if (ancestor.error) return unreadableEntry(declaration, ancestor.error)
      if (!isContainedPath(projectReal, ancestor.real)) return invalidEntry(declaration, 'symlink-escape')
      return entry(declaration, ARTIFACT_STATUS.MISSING, { reason: 'not-found' })
    }
    if (error.code === 'ELOOP') return invalidEntry(declaration, 'symlink-loop')
    return unreadableEntry(declaration, error)
  }

  // realpath followed every link; the final target must stay inside the project.
  if (!isContainedPath(projectReal, real)) return invalidEntry(declaration, 'symlink-escape')

  let info
  try {
    info = await stat(real)
  } catch (error) {
    return unreadableEntry(declaration, error)
  }
  if (!info.isFile()) return invalidEntry(declaration, 'not-a-regular-file')

  const base = { size: info.size, mtime: info.mtime.toISOString() }
  if (info.size > MAX_SHA_BYTES) {
    return entry(declaration, ARTIFACT_STATUS.TOO_LARGE, { ...base, reason: 'size-over-limit' })
  }

  let bytes
  try {
    bytes = await readFile(real)
  } catch (error) {
    return unreadableEntry(declaration, error)
  }
  // Guard against a file growing between stat and read.
  if (bytes.length > MAX_SHA_BYTES) {
    return entry(declaration, ARTIFACT_STATUS.TOO_LARGE, { size: bytes.length, mtime: base.mtime, reason: 'size-over-limit' })
  }
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  return entry(declaration, ARTIFACT_STATUS.OK, { ...base, sha256 })
}

function emptyCounts() {
  return { ok: 0, missing: 0, invalidPath: 0, unreadable: 0, tooLarge: 0 }
}

function countEntry(counts, status) {
  if (status === ARTIFACT_STATUS.OK) counts.ok++
  else if (status === ARTIFACT_STATUS.MISSING) counts.missing++
  else if (status === ARTIFACT_STATUS.INVALID_PATH) counts.invalidPath++
  else if (status === ARTIFACT_STATUS.UNREADABLE) counts.unreadable++
  else if (status === ARTIFACT_STATUS.TOO_LARGE) counts.tooLarge++
}

function ratio(numerator, denominator) {
  return Math.round((numerator / denominator) * 10000) / 10000
}

function taskEvidenceStatus(counts, declared) {
  if (declared === 0) return TASK_EVIDENCE_STATUS.NO_DECLARED_ARTIFACTS
  if (counts.ok === declared) return TASK_EVIDENCE_STATUS.OK
  if (counts.ok > 0) return TASK_EVIDENCE_STATUS.PARTIAL
  return TASK_EVIDENCE_STATUS.FAILED
}

/**
 * Build the artifact evidence index for one project.
 *
 * @param {object} input
 * @param {string} input.projectDir absolute path to the project directory
 * @param {Array<object>} input.tasks ledger task array (each may declare `artifacts`)
 * @param {string} [input.observedAt] ISO timestamp recorded in the result
 * @returns {Promise<{ok:true,observedAt:string,tasks:Array<object>,summary:object}>}
 */
export async function buildEvidenceIndex({ projectDir, tasks, observedAt = new Date().toISOString() } = {}) {
  if (typeof projectDir !== 'string' || !isAbsolute(projectDir)) {
    throw evidenceFailure('EVIDENCE_PROJECT_INVALID', 500, '项目目录必须是绝对路径')
  }
  let projectReal
  try {
    projectReal = await realpath(projectDir)
  } catch (error) {
    throw evidenceFailure(
      'EVIDENCE_PROJECT_UNAVAILABLE',
      error.code === 'ENOENT' ? 404 : 500,
      `项目目录不可用：${error.code || error.message}`,
    )
  }
  let projectInfo
  try {
    projectInfo = await stat(projectReal)
  } catch (error) {
    throw evidenceFailure('EVIDENCE_PROJECT_UNAVAILABLE', 500, `项目目录不可用：${error.code || error.message}`)
  }
  if (!projectInfo.isDirectory()) {
    throw evidenceFailure('EVIDENCE_PROJECT_INVALID', 500, '项目路径不是目录')
  }
  if (!Array.isArray(tasks)) {
    throw evidenceFailure('EVIDENCE_LEDGER_INVALID', 500, '任务账本必须是任务数组')
  }

  const projectRoot = resolve(projectDir)
  const totals = { ...emptyCounts(), total: 0, declaredTasks: 0, coveredTasks: 0, completeTasks: 0, noDeclaredTasks: 0, invalidDeclarationTasks: 0 }
  const taskEntries = []

  for (const task of tasks) {
    const safeTask = task && typeof task === 'object' && !Array.isArray(task) ? task : {}
    const declared = safeTask.artifacts
    const declarations = Array.isArray(declared) ? declared : null
    const entries = []
    let evidenceStatus
    let reason = null

    if (!declarations) {
      evidenceStatus = TASK_EVIDENCE_STATUS.INVALID_DECLARATION
      reason = 'artifacts-must-be-an-array'
      totals.invalidDeclarationTasks++
    } else if (declarations.length === 0) {
      evidenceStatus = TASK_EVIDENCE_STATUS.NO_DECLARED_ARTIFACTS
      reason = 'no-artifacts-declared'
      totals.noDeclaredTasks++
    } else {
      totals.declaredTasks++
      for (const declaration of declarations) {
        entries.push(await inspectArtifact({ projectRoot, projectReal, declaration }))
      }
      const counts = emptyCounts()
      for (const item of entries) {
        totals.total++
        countEntry(totals, item.status)
        countEntry(counts, item.status)
      }
      evidenceStatus = taskEvidenceStatus(counts, entries.length)
      if (evidenceStatus === TASK_EVIDENCE_STATUS.OK) totals.completeTasks++
      if (counts.ok > 0) totals.coveredTasks++
    }

    const counts = emptyCounts()
    for (const item of entries) countEntry(counts, item.status)
    taskEntries.push({
      id: typeof safeTask.id === 'string' ? safeTask.id : null,
      title: typeof safeTask.title === 'string' ? safeTask.title : '',
      assignee: typeof safeTask.assignee === 'string' ? safeTask.assignee : null,
      ledgerStatus: typeof safeTask.status === 'string' ? safeTask.status : null,
      declared: entries.length,
      evidenceStatus,
      reason,
      counts,
      artifacts: entries,
    })
  }

  const summary = {
    total: totals.total,
    ok: totals.ok,
    missing: totals.missing,
    invalidPath: totals.invalidPath,
    unreadable: totals.unreadable,
    tooLarge: totals.tooLarge,
    tasks: {
      total: taskEntries.length,
      declared: totals.declaredTasks,
      covered: totals.coveredTasks,
      complete: totals.completeTasks,
      noDeclared: totals.noDeclaredTasks,
      invalidDeclaration: totals.invalidDeclarationTasks,
    },
    // Declared tasks that produced at least one verified artifact / declared tasks.
    coverage: totals.declaredTasks ? ratio(totals.coveredTasks, totals.declaredTasks) : null,
    // Verified artifacts / declared artifacts.
    artifactCoverage: totals.total ? ratio(totals.ok, totals.total) : null,
  }

  return { ok: true, observedAt, tasks: taskEntries, summary }
}

/**
 * Read projects/<slug>/tasks.json from an authorized tracker workspace and build
 * the evidence index. All path resolution is confined to <workspace>/projects/<slug>;
 * a slug that escapes, aliases another project or points at a non-directory is
 * rejected with an explicit error instead of returning an empty result.
 */
export async function readEvidenceIndex({ workspacePath, slug, observedAt } = {}) {
  if (typeof workspacePath !== 'string' || !isAbsolute(workspacePath)) {
    throw evidenceFailure('EVIDENCE_WORKSPACE_INVALID', 500, '工作区路径必须是绝对路径')
  }
  if (typeof slug !== 'string' || !SLUG_PATTERN.test(slug)) {
    throw evidenceFailure('EVIDENCE_SLUG_INVALID', 400, 'slug 仅允许字母、数字、下划线和连字符，长度不超过 48')
  }

  let workspaceReal
  try {
    workspaceReal = await realpath(workspacePath)
  } catch (error) {
    throw evidenceFailure(
      'EVIDENCE_WORKSPACE_UNAVAILABLE',
      error.code === 'ENOENT' ? 404 : 500,
      `工作区不可用：${error.code || error.message}`,
    )
  }

  let projectsReal
  try {
    projectsReal = await realpath(resolve(workspaceReal, 'projects'))
  } catch (error) {
    throw evidenceFailure(
      'EVIDENCE_PROJECTS_UNAVAILABLE',
      error.code === 'ENOENT' ? 404 : 500,
      `项目根目录不可用：${error.code || error.message}`,
    )
  }

  let projectReal
  try {
    projectReal = await realpath(resolve(projectsReal, slug))
  } catch (error) {
    if (error.code === 'ENOENT') throw evidenceFailure('EVIDENCE_PROJECT_NOT_FOUND', 404, `项目不存在：${slug}`)
    throw evidenceFailure('EVIDENCE_PROJECT_UNAVAILABLE', 500, `项目目录不可用：${error.code || error.message}`)
  }
  if (!isContainedPath(projectsReal, projectReal) || !samePath(dirname(projectReal), projectsReal)) {
    throw evidenceFailure('EVIDENCE_PROJECT_OUTSIDE_WORKSPACE', 403, '项目目录不在工作区 projects 目录内')
  }

  const ledgerPath = resolve(projectReal, 'tasks.json')
  let ledgerReal
  try {
    ledgerReal = await realpath(ledgerPath)
  } catch (error) {
    if (error.code === 'ENOENT') throw evidenceFailure('EVIDENCE_LEDGER_MISSING', 404, '项目缺少 tasks.json')
    throw evidenceFailure('EVIDENCE_LEDGER_UNREADABLE', 500, `任务账本不可读：${error.code || error.message}`)
  }
  if (!isContainedPath(projectReal, ledgerReal)) {
    throw evidenceFailure('EVIDENCE_LEDGER_OUTSIDE_PROJECT', 403, '任务账本解析到项目目录之外')
  }

  let text
  try {
    text = await readFile(ledgerReal, 'utf8')
  } catch (error) {
    throw evidenceFailure('EVIDENCE_LEDGER_UNREADABLE', 500, `任务账本不可读：${error.code || error.message}`)
  }
  let ledger
  try {
    ledger = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch {
    throw evidenceFailure('EVIDENCE_LEDGER_INVALID', 500, '任务账本不是有效 JSON')
  }
  if (!ledger || typeof ledger !== 'object' || Array.isArray(ledger) || !Array.isArray(ledger.tasks)) {
    throw evidenceFailure('EVIDENCE_LEDGER_INVALID', 500, '任务账本格式错误：需要 tasks 数组')
  }

  const result = await buildEvidenceIndex({ projectDir: projectReal, tasks: ledger.tasks, observedAt })
  return { ok: true, slug, observedAt: result.observedAt, tasks: result.tasks, summary: result.summary }
}
