// Project / Mission stable identity registry for the workbench phase 2.
//
// Contract anchors (V09-02 §1.1 / §1.3 / §5, V09-05 D-2, plan §五.2):
//   C1  projectId is the only project identity; slug degrades to Mission.legacySlug;
//       workspaceId only describes the execution environment. The three never replace
//       each other (V09-02 §5.2 C1).
//   C4  Ledgers stay physically at projects/<slug>/ (no storage refactor this phase);
//       logical identity is linked to the physical location only through the mapping
//       table projectId <-> (workspaceId, legacySlug) <-> missionId (V09-02 §5.2 C4).
//   §1.1 projectId is unrelated to directory path, slug and workspaceId;
//   §1.3 missionId is newly generated and never changes, legacySlug keeps the
//        original slug text for compatible reads.
//   §1   Missing values carry `unknownReason`; an empty string never stands in for
//        "none". This module applies that rule to workspaceId, createdAt and name.
//   §4.6 / V09-03 authority table: the p0 `identities` table already holds
//        "stable id + generation" for mission/task, and is the only pre-existing
//        stable-identity mechanism. missionId is therefore *derived* from that
//        authority (uuidv5 over the immutable (workspaceKey, entity_id) pair)
//        instead of inventing a fourth identity system. A random per-run value would
//        stop being stable the moment a second store (dispatch.sqlite3 in P2-003)
//        is joined to the same identities.
//
// Hard boundaries enforced by this module:
//   * It never writes a legacy ledger file (project.json / tasks.json / goal.md /
//     events.jsonl); `assertMappingPath` refuses such a target outright (T2-01).
//   * The p0 store is read through an injected read-only SQL executor; this module
//     never calls the p0 mutation path (p0-bind / new-generation), because creating a
//     new generation is an identity change, not a backfill.
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Mapping document schema version (bumped only on breaking field changes). */
export const MAPPING_SCHEMA_VERSION = 1

/** The mapping document itself (V09-02 §5.2 C4). It is a new file, never a ledger. */
export const DEFAULT_MAPPING_PATH = 'projects/workbench-v10/mappings.json'

/** Local progress checkpoint: lets a `preview` be committed verbatim by `apply`. */
export const DEFAULT_CHECKPOINT_PATH = 'projects/workbench-v10/reports/p2-002-checkpoint.json'

/** Namespace for deterministic identity derivation (uuidv5). Never change it. */
export const ID_NAMESPACE = 'd7f4f0ad-6c1d-4c6f-9d33-2c5f0f8c6a10'

/** Legacy ledger files; read-only inputs here (T2-01). */
export const LEDGER_FILES = Object.freeze(['project.json', 'tasks.json', 'goal.md', 'events.jsonl'])

/** Project status vocabulary frozen in V09-02 §6 (project.json historically has 2). */
export const PROJECT_STATUS = Object.freeze(['active', 'completed', 'archived'])

/** Reason codes for missing data (V09-02 §1: never an empty string). */
export const REASON = Object.freeze({
  WORKSPACE_ID_NOT_HOST_PROVIDED: 'WORKSPACE_ID_NOT_HOST_PROVIDED',
  WORKSPACE_ID_REQUIRES_HOST_ARITY: 'WORKSPACE_ID_REQUIRES_HOST_ARITY',
  PROJECT_NAME_NOT_IN_LEDGER: 'PROJECT_NAME_NOT_IN_LEDGER',
  CREATED_AT_NOT_ISO: 'CREATED_AT_NOT_ISO',
  P0_STORE_ABSENT: 'P0_STORE_ABSENT',
  P0_STORE_UNREADABLE: 'P0_STORE_UNREADABLE',
  P0_STORE_MISSING_BINDING: 'P0_STORE_MISSING_BINDING',
  IDENTITY_AMBIGUOUS: 'IDENTITY_AMBIGUOUS',
  P0_IDENTITY_CONFLICT: 'P0_IDENTITY_CONFLICT',
})

/** Import status for one observed project directory. */
export const IMPORT_STATUS = Object.freeze({
  /** New mapping row written this run. */
  IMPORTED: 'imported',
  /** Mapping row already existed; nothing changed (idempotent re-run). */
  EXISTING: 'existing',
  /** Identity existed in p0 but not in the mapping; adopted, not regenerated. */
  ADOPTED: 'adopted',
  /** Must not be imported automatically; needs a human decision. */
  NEEDS_ATTENTION: 'needs-attention',
})

/** Planned actions (what `apply` would do for a row). */
export const ACTION = Object.freeze({
  NEW: 'new',
  EXISTING: 'existing',
  ADOPT: 'adopt',
  STOP: 'stop',
})

export function identityFault(code, status, message, extra = {}) {
  return Object.assign(new Error(message), { code, status }, extra)
}

// ---------------------------------------------------------------------------
// Deterministic UUIDv5 (RFC 4122 §4.3) on node:crypto sha1
// ---------------------------------------------------------------------------

const textEncoder = new TextEncoder()

function uuidToBytes(uuid) {
  const hex = String(uuid).replace(/-/g, '')
  if (!/^[0-9a-fA-F]{32}$/.test(hex)) throw identityFault('IDENTITY_INPUT_INVALID', 400, `不是合法 UUID: ${uuid}`)
  const out = new Uint8Array(16)
  for (let i = 0; i < 16; i += 1) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  return out
}

function bytesToUuid(bytes) {
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/**
 * RFC 4122 name-based UUID (version 5 layout, sha1 backing).
 * @param {string} namespaceUuid
 * @param {string} name
 * @returns {string}
 */
export function uuidv5(namespaceUuid, name) {
  const ns = uuidToBytes(namespaceUuid)
  const nameBytes = textEncoder.encode(String(name))
  const buf = new Uint8Array(ns.length + nameBytes.length)
  buf.set(ns, 0)
  buf.set(nameBytes, ns.length)
  const digest = createHash('sha1').update(buf).digest()
  const bytes = new Uint8Array(digest.subarray(0, 16))
  bytes[6] = (bytes[6] & 0x0f) | 0x50 // version 5
  bytes[8] = (bytes[8] & 0x3f) | 0x80 // RFC 4122 variant
  return bytesToUuid(bytes)
}

/** Opaque random UUID, same shape as the platform generator. */
export function opaqueId() {
  return randomUUID()
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

/**
 * True when `value` is an opaque identifier (UUID form) free of path/slug fragments
 * (V09-02 §1 naming rule; plan §五.2).
 * @param {unknown} value
 */
export function isOpaqueId(value) {
  return typeof value === 'string' && UUID_PATTERN.test(value)
}

export function sha256Hex(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

// ---------------------------------------------------------------------------
// Workspace facts
// ---------------------------------------------------------------------------

/** Absolute workspace root. */
export function normaliseRoot(root) {
  if (typeof root !== 'string' || root.trim() === '') {
    throw identityFault('IDENTITY_INPUT_INVALID', 400, 'root 必须是非空字符串')
  }
  return resolve(root)
}

/**
 * Normalised execution environment. `workspaceId` is **only** a value the host
 * supplied (V09-02 §1.2: the host is the sole authority for workspaceId). It is
 * never derived from a directory name or a path (plan §五.2). When absent it becomes
 * `null` + a reason code, never an empty string or a guessed value.
 *
 * @param {{workspaceId?: string|null, unknownReason?: string, source?: string}} [envOverride]
 * @returns {{workspaceId: string|null, unknownReason: string|null, source: string}}
 */
export function normaliseWorkspaceEnvironment(envOverride) {
  const raw = envOverride?.workspaceId
  if (typeof raw === 'string' && raw.trim() !== '') {
    return { workspaceId: raw.trim(), unknownReason: null, source: envOverride?.source ?? 'host:cli-argument' }
  }
  return {
    workspaceId: null,
    unknownReason: envOverride?.unknownReason ?? REASON.WORKSPACE_ID_NOT_HOST_PROVIDED,
    source: envOverride?.source ?? 'host:not-supplied',
  }
}

// ---------------------------------------------------------------------------
// Identity derivation
// ---------------------------------------------------------------------------

/**
 * missionId for a mission the p0 store already registered.
 *
 * V09-02 §4.6: p0 `identities.entity_id` (+ generation) is the only existing
 * "stable id + generation" mechanism, so it is the authority. Deriving the missionId
 * from the immutable (workspaceKey, entity_id) pair keeps this table and any later
 * store pointing at the same missionId, while producing an opaque UUID that carries
 * no path or slug information.
 *
 * @param {{workspaceKey: string, entityId: string}} input
 */
export function deriveMissionIdFromEntity({ workspaceKey, entityId }) {
  if (!workspaceKey || !entityId) {
    throw identityFault('IDENTITY_INPUT_INVALID', 400, 'deriveMissionIdFromEntity 需要 workspaceKey 与 entityId')
  }
  return uuidv5(ID_NAMESPACE, `mission:${workspaceKey}/${entityId}`)
}

/**
 * projectId for an execution environment: phase 1/2 keeps one project per primary
 * workspace (V09-02 §5.2 C3 "界面默认一对一", V09-05 D-2 step 1).
 *
 * Deterministic on purpose — a stable identity must be derivable from the
 * authoritative inputs, otherwise re-running the migration (or running it on another
 * machine holding the same host registration) could mint a *different* projectId for
 * the same project and silently split history.
 *
 * @param {{workspaceId: string, migrationKey: string}} input
 */
export function deriveProjectIdForWorkspace({ workspaceId, migrationKey }) {
  if (!workspaceId) throw identityFault('IDENTITY_INPUT_INVALID', 400, 'workspaceId 缺失时不得派生 projectId')
  if (!migrationKey) throw identityFault('IDENTITY_INPUT_INVALID', 400, 'migrationKey 缺失（宿主 workspaceId 未提供）')
  return uuidv5(ID_NAMESPACE, `project:${workspaceId}/${migrationKey}`)
}

/**
 * missionId for a mission the p0 store has **not** registered
 * (V09-02 §1.3: missionId is newly generated, then never changes).
 *
 * @param {{projectId: string, legacySlug: string}} input
 */
export function deriveMissionIdForUnregisteredMission({ projectId, legacySlug }) {
  if (!isOpaqueId(projectId)) throw identityFault('IDENTITY_INPUT_INVALID', 400, 'projectId 不合法')
  if (!legacySlug) throw identityFault('IDENTITY_INPUT_INVALID', 400, 'legacySlug 缺失')
  return uuidv5(ID_NAMESPACE, `mission-unregistered:${projectId}/${legacySlug}`)
}

/**
 * The literal text that a slug-derived projectId was minted from, recorded in the
 * mapping so a later switch to a host-verified projectId is an auditable migration
 * rather than a silent re-keying.
 * @param {string} legacySlug
 */
export function mintMigrationKey(legacySlug) {
  if (typeof legacySlug !== 'string' || legacySlug.trim() === '') {
    throw identityFault('IDENTITY_INPUT_INVALID', 400, 'mintMigrationKey 需要 legacySlug')
  }
  return `unverified-slug/${legacySlug}`
}

// ---------------------------------------------------------------------------
// Workspace observation (read-only)
// ---------------------------------------------------------------------------

function statSafe(abs) {
  try {
    return statSync(abs)
  } catch {
    return null
  }
}

function isFile(abs) {
  const st = statSafe(abs)
  return Boolean(st && st.isFile())
}

function isDirectory(abs) {
  const st = statSafe(abs)
  return Boolean(st && st.isDirectory())
}

const sortNames = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

/**
 * Directory that holds this module's own data (the mapping document and the
 * checkpoint). Phase 2 deliberately reuses the existing `workbench-v10` tracker
 * project instead of inventing a new physical location (no storage refactor), so that
 * one directory is both a project ledger directory *and* the storage directory. This
 * helper is the single place that knows it, so the distinction is explicit rather
 * than accidental.
 */
export const STORAGE_PROJECT_SLUG = 'workbench-v10'

/** True when `slug` is the directory that also holds the mapping data. */
export function isStorageDir(slug) {
  return slug === STORAGE_PROJECT_SLUG
}

/**
 * Enumerate projects by listing `projects/` — never from a hard-coded list
 * (P2-001 §2.1: the slug list quoted inside the task text was incomplete).
 * @param {string} root
 * @returns {string[]} directory names, byte-sorted for stable output
 */
export function listProjectDirs(root) {
  const projectsDir = join(normaliseRoot(root), 'projects')
  let entries
  try {
    entries = readdirSync(projectsDir, { withFileTypes: true })
  } catch (err) {
    if (err.code === 'ENOENT') return [] // A fresh root is a valid read-only empty preview.
    throw identityFault('PROJECTS_DIR_UNREADABLE', 500, `无法读取 projects/: ${err.message}`)
  }
  return entries
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort(sortNames)
}

/**
 * Observe one legacy project directory as a Mission source. Read-only.
 *
 * `hasLedger` distinguishes a project directory from a bare directory that merely
 * lives under projects/ (e.g. a staging area). Both are still enumerated — the
 * preview must have one row per directory — but a bare directory never receives an
 * identity.
 *
 * @param {string} root
 * @param {string} dirName directory name under projects/ (= legacySlug)
 */
export function observeProjectDir(root, dirName) {
  const projectDir = join(normaliseRoot(root), 'projects', dirName)
  const presentLedgerFiles = LEDGER_FILES.filter((name) => isFile(join(projectDir, name)))
  const hasLedger = presentLedgerFiles.length > 0
  const missingLedgerFiles = LEDGER_FILES.filter((name) => !presentLedgerFiles.includes(name))
  const issues = []
  let metadata = null

  if (!hasLedger) {
    return {
      legacySlug: dirName,
      isStorageDir: isStorageDir(dirName),
      projectDir,
      metadata: null,
      hasMetadata: false,
      hasLedger: false,
      goal: null,
      trackerStatus: null,
      mappedStatus: null,
      createdAt: null,
      createdAtUnknownReason: REASON.CREATED_AT_NOT_ISO,
      presentLedgerFiles,
      missingLedgerFiles,
      issues,
    }
  }

  if (missingLedgerFiles.includes('project.json')) {
    issues.push('project.json 缺失：该目录不是可识别的项目（V09-02 §1.1 的来源物缺失）')
  } else {
    let raw = null
    try {
      raw = readFileSync(join(projectDir, 'project.json'), 'utf8')
    } catch (err) {
      issues.push(`project.json 不可读：${err.message}`)
    }
    if (raw !== null) {
      try {
        const parsed = JSON.parse(raw)
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) issues.push('project.json 不是对象')
        else metadata = parsed
      } catch (err) {
        issues.push(`project.json 不是合法 JSON：${err.message}`)
      }
    }
  }

  if (metadata && typeof metadata.slug === 'string' && metadata.slug !== dirName) {
    // Not fatal: legacySlug must stay the on-disk name because that is the physical
    // locator (V09-02 §1.3 "legacySlug = 目录名"). The drift is reported instead.
    issues.push(`project.json.slug="${metadata.slug}" 与目录名 "${dirName}" 不一致：legacySlug 取目录名，差异需人工确认`)
  }

  const rawCreatedAt = metadata && typeof metadata.created_at === 'string' ? metadata.created_at : null
  const createdAt = rawCreatedAt !== null && !Number.isNaN(Date.parse(rawCreatedAt)) ? rawCreatedAt : null
  const createdAtUnknownReason = createdAt === null ? REASON.CREATED_AT_NOT_ISO : null

  const trackerStatus = metadata && typeof metadata.status === 'string' ? metadata.status : null
  if (trackerStatus !== null && !PROJECT_STATUS.includes(trackerStatus)) {
    issues.push(`status="${trackerStatus}" 不在 V09-02 §6 词表 (${PROJECT_STATUS.join('/')}) 内`)
  }

  return {
    legacySlug: dirName,
    isStorageDir: isStorageDir(dirName),
    projectDir,
    metadata,
    hasMetadata: metadata !== null,
    hasLedger: true,
    // `goal` is snapshotted into the mapping; the ledger stays its authority.
    goal: metadata && typeof metadata.goal === 'string' ? metadata.goal : null,
    trackerStatus,
    mappedStatus: trackerStatus !== null && PROJECT_STATUS.includes(trackerStatus) ? trackerStatus : null,
    createdAt,
    createdAtUnknownReason,
    presentLedgerFiles,
    missingLedgerFiles,
    issues,
  }
}

/** Byte-stable fingerprint of an observation (used for preview/apply consistency). */
export function observationFingerprint(observations) {
  const rows = observations.map((o) => ({
    legacySlug: o.legacySlug,
    metadataPresent: o.metadata,
    hasLedger: o.hasLedger,
    missingLedgerFiles: o.missingLedgerFiles,
    issues: o.issues,
    ledgerHashes: o.presentLedgerFiles.map(name => [name, createHash('sha256').update(readFileSync(join(o.projectDir, name))).digest('hex')]),
  }))
  return sha256Hex(JSON.stringify(rows))
}

// ---------------------------------------------------------------------------
// p0 identity source (read-only)
// ---------------------------------------------------------------------------

function quoteSql(value) {
  return `'${String(value).replace(/'/g, "''")}'`
}

function safeJson(raw) {
  if (typeof raw !== 'string') return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

/**
 * Read mission identities registered in the p0 compatibility store.
 *
 * Read-only by construction: the caller injects a `readSql` executor that opens the
 * database with `query_only=ON` and issues SELECT statements only (V09-03 S10 lists
 * `p0-store.py` as the sole writer; phase 2 must not become a second writer).
 *
 * @param {string|null} p0DbPath
 * @param {((sql: string, params?: unknown[]) => Promise<Array<Record<string, unknown>>>)|null} readSql
 * @param {{workspaceKey?: string|null}} [opts]
 */
export async function readP0MissionIdentities(p0DbPath, readSql, { workspaceKey = null } = {}) {
  if (!p0DbPath || !isFile(p0DbPath)) {
    // A missing store is a provably empty authority: nothing was ever minted here, so
    // it must not block a first backfill (see `empty` below).
    return { available: false, unknownReason: REASON.P0_STORE_ABSENT, path: p0DbPath ?? null, detail: null, bindings: [], missions: [], empty: true }
  }
  if (typeof readSql !== 'function') {
    return {
      available: false,
      unknownReason: REASON.P0_STORE_UNREADABLE,
      path: p0DbPath,
      detail: '未注入 readSql（无法以只读方式打开 p0 库）',
      bindings: [],
      missions: [],
      empty: false,
    }
  }
  let bindings
  let rows
  try {
    bindings = await readSql('SELECT workspace_key, project_id, registry_id, canonical_path, revision FROM bindings')
    const where = workspaceKey ? ` AND workspace_key=${quoteSql(workspaceKey)}` : ''
    rows = await readSql(
      `SELECT workspace_key, locator, entity_id, generation, active, parent_mission_id, source_origin_json FROM identities WHERE kind='mission'${where}`,
    )
  } catch (err) {
    return { available: false, unknownReason: REASON.P0_STORE_UNREADABLE, path: p0DbPath, detail: err.message, bindings: [], missions: [], empty: false }
  }
  if (!Array.isArray(bindings) || bindings.length === 0) {
    // No binding is ambiguous ONLY if the store already holds identity rows: then a
    // binding may have been lost while its identities survived. A readable store with
    // zero bindings AND zero identities authorizes nothing, so treating it as
    // "unavailable" would deadlock every enable on a freshly reset workspace
    // (reset-plugin-state leaves exactly this empty store behind).
    let identityRowCount = null
    try {
      const counted = await readSql('SELECT count(*) AS n FROM identities')
      identityRowCount = Array.isArray(counted) && counted.length === 1 ? Number(counted[0]?.n) : null
    } catch { identityRowCount = null }
    const empty = identityRowCount === 0
    return {
      available: false,
      unknownReason: REASON.P0_STORE_MISSING_BINDING,
      path: p0DbPath,
      detail: empty ? 'p0 库存在但 bindings 与 identities 均为空：本工作区从未登记身份' : 'p0 bindings 为空：库存在但未登记任何工作区',
      bindings: [],
      missions: [],
      empty,
      identityRowCount,
    }
  }
  const missions = (rows ?? []).map((r) => ({
    workspaceKey: r.workspace_key,
    locator: r.locator,
    entityId: r.entity_id,
    generation: r.generation,
    active: Number(r.active) === 1,
    parentMissionId: r.parent_mission_id ?? null,
    sourceOrigin: safeJson(r.source_origin_json),
  }))
  return { available: true, unknownReason: null, path: p0DbPath, detail: null, bindings, missions, empty: false }
}

/**
 * True when the P0 authority is provably empty rather than merely unreadable: either
 * the store does not exist, or it exists with no bindings and no identity rows. Such a
 * store cannot be holding an identity for any directory, so it must not be mistaken for
 * the "unreadable, may already hold the identity" case that forbids minting.
 */
export function isEmptyP0Authority(p0) {
  return Boolean(p0 && p0.available === false && p0.empty === true &&
    (p0.unknownReason === REASON.P0_STORE_ABSENT || p0.unknownReason === REASON.P0_STORE_MISSING_BINDING))
}

// ---------------------------------------------------------------------------
// Analysis: observed dirs + existing mapping + p0 -> plan
// ---------------------------------------------------------------------------

/**
 * p0-store.py `bind()` writes the locator as `'projects/' + slug`. Comparison is
 * case-insensitive because the host platform is Windows (case-insensitive directory
 * names); the original text is still preserved in `legacySlug` and `p0.locator`.
 */
function locatorKey(slug) {
  return `projects/${slug}`.toLowerCase()
}

/**
 * Pure analysis: decide, for every observed directory, whether an identity is minted,
 * adopted from p0, reused, or refused.
 *
 * Refusal rules exist to honour V09-02 §7-10 ("旧数据没有 Attempt 的，显示历史记录，
 * 不补造") and the "禁止编造" boundary: when the module cannot tell "brand-new
 * project" from "identity lost", it stops instead of inventing one.
 *
 * @param {{observed: object[], mapping: object, p0: object, workspace: object, now: () => string, rng?: () => string}} input
 */
export function analyseProjects({ observed, mapping, p0, workspace, now, rng = opaqueId, newProjectSlugs = [] }) {
  const missionBySlug = new Map(mapping.missions.map((m) => [m.legacySlug, m]))
  const usedMissionIds = new Set(mapping.missions.map((m) => m.missionId))
  const workspaceId = workspace.workspaceId
  // A "first backfill" is a run of the untouched mapping document: no identity has
  // been minted yet. From the second run on, an unmapped directory can no longer be
  // told apart from a lost identity, so it is refused instead of guessed.
  const isFirstBackfill = mapping.missions.length === 0 && mapping.projects.length === 0
  // A reset-plugin-state leaves an empty-but-readable P0 store behind. That is not the
  // "unreadable store, identity may already exist" hazard: it provably registers
  // nothing, so unmapped directories may be minted (first backfill) or offered as
  // explicit candidates instead of stopping every enable with IMPORT_INCOMPLETE.
  const p0EmptyAuthority = isEmptyP0Authority(p0)
  // Projects minted earlier in *this* run. Without this, every directory would derive
  // its own projectId from its own slug and one workspace would end up with N
  // projects, contradicting V09-02 §5.2 C3 ("一个工作区 = 一个项目").
  const mintedWorkspace = new Map()
  void rng

  const rows = []
  for (const project of observed) {
    const existing = missionBySlug.get(project.legacySlug) ?? null
    const p0Matches = (p0.missions ?? []).filter(m => locatorKey(String(m.locator).replace(/^projects\//i, '')) === locatorKey(project.legacySlug))
    const p0Mission = p0Matches.length === 1 ? p0Matches[0] : null
    const authorityIssues = []
    if (p0Matches.length > 1) authorityIssues.push('p0 同目录存在多个身份：停止采用，不得显式登记绕过冲突')
    if (p0Mission && !p0Mission.active) authorityIssues.push('p0 中该 mission 身份已失活（生成代际更替）')
    if (p0Mission && (!p0Mission.workspaceKey || !p0Mission.entityId || !p0Mission.generation ||
        !(p0.bindings ?? []).some(binding => binding.workspace_key === p0Mission.workspaceKey) ||
        (p0.missions ?? []).filter(m => m.workspaceKey === p0Mission.workspaceKey && m.entityId === p0Mission.entityId).length !== 1)) {
      authorityIssues.push('p0 身份引用缺失、未绑定工作区或 entity 引用不唯一')
    }
    if (existing && p0Mission?.sourceOrigin?.originCreatedAt && project.createdAt &&
        p0Mission.sourceOrigin.originCreatedAt !== project.createdAt) {
      authorityIssues.push('已有映射的 p0 originCreatedAt 与账本冲突（GENERATION_CONFLICT）')
    }
    if (existing?.p0) {
      const ref = existing.p0
      const entityMatches = (p0.missions ?? []).filter(m => m.workspaceKey === ref.workspaceKey && m.entityId === ref.entityId)
      if (!p0.available || !p0Mission || entityMatches.length !== 1 ||
          !ref.workspaceKey || !ref.entityId || !ref.generation || !ref.locator ||
          p0Mission.workspaceKey !== ref.workspaceKey || p0Mission.entityId !== ref.entityId ||
          p0Mission.generation !== ref.generation || p0Mission.locator !== ref.locator ||
          locatorKey(String(ref.locator).replace(/^projects\//i, '')) !== locatorKey(project.legacySlug) ||
          existing.missionId !== deriveMissionIdFromEntity({ workspaceKey: ref.workspaceKey, entityId: ref.entityId })) {
        authorityIssues.push('已有映射的 p0 身份引用/代际/locator 与权威不一致：保留原映射，拒绝重键')
      }
    } else if (existing && p0Mission) {
      authorityIssues.push('无 p0 引用的已有映射现出现 p0 身份：不得静默关联或重键')
    } else if (existing?.missionIdSource === 'p0-identity-derived') {
      authorityIssues.push('p0 派生映射缺少 p0 身份引用')
    }
    if (authorityIssues.length) {
      rows.push({ legacySlug: project.legacySlug, observed: project, action: ACTION.STOP,
        reasonCode: REASON.P0_IDENTITY_CONFLICT, status: IMPORT_STATUS.NEEDS_ATTENTION,
        issues: [...project.issues, ...authorityIssues], mission: existing, p0Mission,
        projectId: existing?.projectId ?? null, missionId: existing?.missionId ?? null,
        missionIdSource: existing?.missionIdSource ?? null })
      continue
    }
    if (existing) {
      const issues = [...project.issues]
      if (project.createdAt && existing.createdAt && project.createdAt !== existing.createdAt) {
        issues.push(
          `created_at 漂移：映射=${existing.createdAt} 账本=${project.createdAt}（V09-02 §7-10：不改写已有身份，需人工核对）`,
        )
      }
      if (existing.legacySlug !== project.legacySlug) {
        issues.push(`legacySlug 与磁盘目录名不一致：映射=${existing.legacySlug} 目录=${project.legacySlug}`)
      }
      const status = existing.status !== null && project.mappedStatus !== null && existing.status !== project.mappedStatus
        ? project.mappedStatus
        : existing.status
      rows.push({
        legacySlug: project.legacySlug,
        observed: project,
        action: ACTION.EXISTING,
        status: issues.length ? IMPORT_STATUS.NEEDS_ATTENTION : IMPORT_STATUS.EXISTING,
        issues,
        mission: { ...existing, status, trackerStatus: project.trackerStatus },
        projectId: existing.projectId,
        missionId: existing.missionId,
        missionIdSource: existing.missionIdSource,
      })
      continue
    }

    const issues = [...project.issues]
    let reasonCode = null
    let action = ACTION.NEW
    let missionId = null
    let missionIdSource = null

    if (!project.hasMetadata) {
      issues.push(
        project.hasLedger
          ? '无可用来源物，拒绝生成身份（禁止编造）'
          : '目录下没有任何旧账本文件，不是项目目录（无来源物）：不生成身份',
      )
      action = ACTION.STOP
    } else if (p0Mission && p0Mission.active) {
      missionId = deriveMissionIdFromEntity({ workspaceKey: p0Mission.workspaceKey, entityId: p0Mission.entityId })
      missionIdSource = 'p0-identity-derived'
      action = ACTION.ADOPT
      const originCreatedAt = p0Mission.sourceOrigin && p0Mission.sourceOrigin.originCreatedAt
      if (project.createdAt && originCreatedAt && project.createdAt !== originCreatedAt) {
        // p0-store.py bind() raises GENERATION_CONFLICT in exactly this situation.
        issues.push(
          `p0 身份 originCreatedAt=${originCreatedAt} 与账本 created_at=${project.createdAt} 不一致（p0 GENERATION_CONFLICT 语义）：停止采用`,
        )
        action = ACTION.STOP
        missionId = null
        missionIdSource = null
      }
    } else if (p0Mission && !p0Mission.active) {
      issues.push('p0 中该 mission 身份已失活（生成代际更替）：V09-02 §7-10 不补造，需人工登记')
      action = ACTION.STOP
    } else if (!p0.available && !p0EmptyAuthority) {
      // The p0 store may already hold the identity (unreadable store) — minting a
      // second one would split history, so nothing is generated.
      issues.push(`p0 不可用（${p0.unknownReason}${p0.detail ? `: ${p0.detail}` : ''}）：无法确认身份是否已登记，拒绝生成`)
      action = ACTION.STOP
    } else if (!isFirstBackfill) {
      if (newProjectSlugs.includes(project.legacySlug) && project.issues.length === 0 && project.createdAt && project.mappedStatus && workspaceId) {
        missionIdSource = 'explicit-new-project'
      } else {
        reasonCode = REASON.IDENTITY_AMBIGUOUS
        issues.push('映射中已有其它 mission 但 p0 未登记本目录：无法区分“新建项目”与“身份丢失”，不自动生成（V09-02 §7-10）')
        action = ACTION.STOP
      }
    } else {
      missionIdSource = 'mint-unregistered'
    }

    let projectId = null
    if (action !== ACTION.STOP) {
      projectId = resolveProjectIdForMint({ mapping, workspaceId, legacySlug: project.legacySlug, isFirstBackfill, mintedWorkspace })
      if (projectId === null) {
        issues.push('宿主未提供 workspaceId 且映射中已有项目：无法判断是否同一项目，拒绝猜测（V09-02 §1.2）')
        action = ACTION.STOP
      }
    }
    if (action !== ACTION.STOP && missionId === null) {
      missionId = deriveMissionIdForUnregisteredMission({ projectId, legacySlug: project.legacySlug })
    }
    if (missionId !== null && usedMissionIds.has(missionId)) {
      issues.push('派生 missionId 与已存在记录冲突：拒绝写入（不静默改号）')
      action = ACTION.STOP
    }
    if (missionId !== null) usedMissionIds.add(missionId)

    rows.push({
      legacySlug: project.legacySlug,
      observed: project,
      action,
      reasonCode,
      status:
        action === ACTION.STOP
          ? IMPORT_STATUS.NEEDS_ATTENTION
          : action === ACTION.ADOPT
            ? IMPORT_STATUS.ADOPTED
            : issues.length
              ? IMPORT_STATUS.NEEDS_ATTENTION
              : IMPORT_STATUS.IMPORTED,
      issues,
      projectId,
      missionId,
      missionIdSource,
      mission:
        role(missionId) && projectId
          ? {
              missionId,
              missionIdSource,
              projectId,
              legacySlug: project.legacySlug,
              status: project.mappedStatus,
              trackerStatus: project.trackerStatus,
              createdAt: project.createdAt,
              createdAtUnknownReason: project.createdAtUnknownReason,
              source: {
                system: 'legacy-ledger',
                locator: `projects/${project.legacySlug}/project.json`,
                derivation: missionIdSource,
                p0EntityId: p0Mission ? p0Mission.entityId : null,
              },
              p0: p0IdentityRef(p0Mission),
            }
          : null,
      p0Mission,
    })
  }
  return rows
}

function role(value) {
  return typeof value === 'string' && value.length > 0
}

function p0IdentityRef(p0Mission) {
  return p0Mission
    ? {
        workspaceKey: p0Mission.workspaceKey,
        entityId: p0Mission.entityId,
        generation: p0Mission.generation,
        locator: p0Mission.locator,
      }
    : null
}

function resolveProjectIdForMint({ mapping, workspaceId, legacySlug, isFirstBackfill, mintedWorkspace }) {
  if (workspaceId !== null) {
    const existing = mapping.projects.find((p) => p.primaryWorkspaceId === workspaceId)
    if (existing) return existing.projectId
    const minted = mintedWorkspace.get(`host:${workspaceId}`)
    if (minted) return minted
    const projectId = deriveProjectIdForWorkspace({ workspaceId, migrationKey: mintMigrationKey(legacySlug) })
    mintedWorkspace.set(`host:${workspaceId}`, projectId)
    return projectId
  }
  if (isFirstBackfill) {
    // Minted exactly once per run, from the slug migration key, and recorded verbatim
    // in `identityMint.inputValue` so the later rebind to a host workspaceId is
    // auditable. One project = one row, never one row per directory.
    const key = 'unverified-slug'
    const minted = mintedWorkspace.get(key)
    if (minted) return minted
    const projectId = deriveProjectIdForWorkspace({
      workspaceId: `unverified-slug:${legacySlug}`,
      migrationKey: mintMigrationKey(legacySlug),
    })
    mintedWorkspace.set(key, projectId)
    return projectId
  }
  return null
}

// ---------------------------------------------------------------------------
// Mapping document: schema, strict load, guarded save
// ---------------------------------------------------------------------------

export function createEmptyMapping({ root, workspace, now, source }) {
  return {
    mappingId: opaqueId(),
    schemaVersion: MAPPING_SCHEMA_VERSION,
    createdAt: now(),
    updatedAt: now(),
    generator: { module: 'plugin/dsh-agent-team/src/project-identity.js', schemaVersion: MAPPING_SCHEMA_VERSION },
    scope: {
      root,
      authority:
        'V09-02 §5.2 C4 / V09-05 D-2：projectId ↔ (workspaceId, legacySlug) ↔ missionId 是唯一逻辑身份映射；账本仍按 projects/<slug>/ 物理存放，本文件不是账本。',
      ledgerFilesReadOnly: [...LEDGER_FILES],
    },
    workspaceEnvironment: {
      workspaceId: workspace.workspaceId,
      workspaceIdSource: workspace.source,
      workspaceIdUnknownReason: workspace.unknownReason,
      note:
        '宿主未提供 workspaceId 时不猜测：不得用目录名/路径冒充（V09-02 §1.2、方案 §五.2）。宿主提供真实 workspaceId 后需执行显式 project-id rebind 迁移，不得就地改写既有 projectId。',
      observedAt: now(),
    },
    statusVocabulary: [...PROJECT_STATUS],
    derivation: {
      namespace: ID_NAMESPACE,
      projectId: 'uuidv5(NAMESPACE, "project:<workspaceId>/<migrationKey>")',
      missionIdFromP0: 'uuidv5(NAMESPACE, "mission:<workspaceKey>/<entityId>")',
      missionIdUnregistered: 'uuidv5(NAMESPACE, "mission-unregistered:<projectId>/<legacySlug>")',
      note: '确定性派生：同一权威输入永远得到同一标识；重复执行不会生成新身份（幂等）。',
    },
    projects: [],
    missions: [],
    source,
  }
}

function assertMappingShape(mapping, label, { allowEmptyWorkspaceReason = true } = {}) {
  if (!mapping || typeof mapping !== 'object' || Array.isArray(mapping)) {
    throw identityFault('MAPPING_CORRUPT', 500, `${label} 不是对象`)
  }
  if (mapping.schemaVersion !== MAPPING_SCHEMA_VERSION) {
    throw identityFault('MAPPING_SCHEMA_UNSUPPORTED', 500, `${label} schemaVersion=${mapping.schemaVersion} 不受支持`)
  }
  for (const key of ['projects', 'missions']) {
    if (!Array.isArray(mapping[key])) throw identityFault('MAPPING_CORRUPT', 500, `${label}.${key} 不是数组`)
  }
  if (allowEmptyWorkspaceReason && (!mapping.workspaceEnvironment || typeof mapping.workspaceEnvironment !== 'object')) {
    throw identityFault('MAPPING_CORRUPT', 500, `${label} 缺少 workspaceEnvironment（V09-02 §1.2 的 workspaceId 权威声明）`)
  }
  const projectIds = new Set()
  for (const p of mapping.projects) {
    if (!isOpaqueId(p.projectId)) throw identityFault('MAPPING_CORRUPT', 500, `${label} 非不透明 projectId: ${p.projectId}`)
    if (projectIds.has(p.projectId)) throw identityFault('MAPPING_DUPLICATE_PROJECT', 409, `${label} projectId 重复: ${p.projectId}`)
    projectIds.add(p.projectId)
    if (p.primaryWorkspaceId !== null && (typeof p.primaryWorkspaceId !== 'string' || p.primaryWorkspaceId === '')) {
      throw identityFault('MAPPING_CORRUPT', 500, `${label} project ${p.projectId} primaryWorkspaceId 非法`)
    }
    // The unknownReason requirement (V09-02 §1) is enforced by validateMapping so it is
    // reported as MISSING_UNKNOWN_REASON rather than as generic structural damage.
  }
  const missionIds = new Set()
  const slugKeys = new Set()
  const entityKeys = new Set()
  for (const m of mapping.missions) {
    if (!isOpaqueId(m.missionId)) throw identityFault('MAPPING_CORRUPT', 500, `${label} 非不透明 missionId: ${m.missionId}`)
    if (missionIds.has(m.missionId)) throw identityFault('MAPPING_DUPLICATE_MISSION', 409, `${label} missionId 重复: ${m.missionId}`)
    missionIds.add(m.missionId)
    if (!projectIds.has(m.projectId)) {
      throw identityFault('MAPPING_ORPHAN_MISSION', 409, `${label} mission ${m.missionId} 指向不存在的 projectId`)
    }
    if (typeof m.legacySlug !== 'string' || m.legacySlug === '') {
      throw identityFault('MAPPING_CORRUPT', 500, `${label} mission ${m.missionId} 缺少 legacySlug`)
    }
    const slugKey = `${m.projectId}/${m.legacySlug}`
    if (slugKeys.has(slugKey)) throw identityFault('MAPPING_DUPLICATE_SLUG', 409, `${label} (projectId, legacySlug) 重复: ${slugKey}`)
    slugKeys.add(slugKey)
    if (m.p0 && m.p0.entityId) {
      const entityKey = `${m.p0.workspaceKey}/${m.p0.entityId}`
      if (entityKeys.has(entityKey)) {
        throw identityFault('MAPPING_DUPLICATE_ENTITY', 409, `${label} (workspaceKey, entityId) 重复: ${entityKey}`)
      }
      entityKeys.add(entityKey)
    }
  }
  return mapping
}

/**
 * Load the mapping document. Strict: a corrupted file is reported and never repaired
 * in place, never replaced by an empty document (T2-13 "损坏文件不被静默覆盖",
 * reused by P2-003).
 *
 * @param {string} absPath
 */
export function loadMappingDocument(absPath) {
  let stat
  try {
    stat = statSync(absPath)
  } catch (err) {
    if (err.code === 'ENOENT') return { exists: false, mapping: null, bytes: null, sha256: null, corrupt: null }
    throw identityFault('MAPPING_UNREADABLE', 500, `无法 stat 映射文件: ${err.message}`)
  }
  const raw = readFileSync(absPath, 'utf8')
  const sha256 = sha256Hex(raw)
  if (raw.trim() === '') return { exists: true, mapping: null, bytes: stat.size, sha256, corrupt: { message: '文件为空' } }
  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch (err) {
    return { exists: true, mapping: null, bytes: stat.size, sha256, corrupt: { message: `JSON 解析失败: ${err.message}` } }
  }
  try {
    assertMappingShape(parsed, 'mappings.json')
  } catch (err) {
    return { exists: true, mapping: null, bytes: stat.size, sha256, corrupt: { message: err.message } }
  }
  return { exists: true, mapping: parsed, bytes: stat.size, sha256, corrupt: null }
}

/**
 * Guard keeping this module away from legacy ledgers and outside the v10 project dir.
 * @param {string} absPath
 * @param {string} allowedRoot absolute workspace root
 */
export function assertMappingPath(absPath, allowedRoot) {
  const target = resolve(absPath)
  const root = resolve(allowedRoot)
  const base = (target.split(/[\\/]/).pop() ?? '').toLowerCase()
  const ledgerHit = LEDGER_FILES.find((n) => base === n || base.startsWith(`${n}.`))
  if (ledgerHit) {
    throw identityFault('LEDGER_WRITE_REFUSED', 409, `拒绝写入旧账本文件: ${ledgerHit}（T2-01 旧账本零变化）`, { target })
  }
  const rel = target.slice(root.length).replace(/^[\\/]+/, '').split(/[\\/]+/)
  const inside = target === root || (target.startsWith(root + '\\') || target.startsWith(root + '/'))
  if (!inside || rel[0] !== 'projects' || rel[1] !== 'workbench-v10' || rel.length < 3) {
    throw identityFault('MAPPING_PATH_FORBIDDEN', 403, `映射文件必须位于 projects/workbench-v10/<file> 之下: ${target}`)
  }
  return target
}

/**
 * The only write path in this module. Guarded three ways:
 *   1. the target must be inside projects/workbench-v10/ (assertMappingPath);
 *   2. a legacy ledger file name may never be the target (T2-01);
 *   3. an existing corrupted document is copied to `*.corrupt-<stamp>` first; if the
 *      backup fails the write is refused (T2-13 semantics).
 *
 * @param {string} absPath
 * @param {object} document
 * @param {{allowedRoot: string, corrupt?: null|{message:string}, now?: () => string}} opts
 */
export function saveMappingDocument(absPath, document, { allowedRoot, corrupt = null, now = () => new Date().toISOString() }) {
  assertMappingPath(absPath, allowedRoot)
  mkdirSync(dirname(absPath), { recursive: true })
  let backupPath = null
  if (corrupt) {
    const stamp = now().replace(/[:.]/g, '-')
    backupPath = `${absPath}.corrupt-${stamp}`
    try {
      writeFileSync(backupPath, readFileSync(absPath))
    } catch (err) {
      throw identityFault('MAPPING_CORRUPT_BACKUP_FAILED', 409, `损坏的映射无法备份（${backupPath}），拒绝写入: ${err.message}`, {
        backupPath,
      })
    }
  }
  const text = `${JSON.stringify(document, null, 2)}\n`
  const tmp = `${absPath}.tmp-${process.pid}-${Date.now()}`
  writeFileSync(tmp, text, 'utf8')
  renameSync(tmp, absPath)
  return { path: absPath, bytes: Buffer.byteLength(text), sha256: sha256Hex(text), backupPath }
}

// ---------------------------------------------------------------------------
// Merge + validation
// ---------------------------------------------------------------------------

export function computeStats(mapping) {
  const projectIds = new Set(mapping.projects.map((p) => p.projectId))
  const missionIds = new Set(mapping.missions.map((m) => m.missionId))
  const slugs = new Set(mapping.missions.map((m) => `${m.projectId}/${m.legacySlug}`))
  const entityKeys = new Set(
    mapping.missions.filter((m) => m.p0 && m.p0.entityId).map((m) => `${m.p0.workspaceKey}/${m.p0.entityId}`),
  )
  return {
    projects: mapping.projects.length,
    missions: mapping.missions.length,
    uniqueProjectIds: projectIds.size,
    uniqueMissionIds: missionIds.size,
    uniqueProjectIdLegacySlug: slugs.size,
    uniqueWorkspaceKeyEntityId: entityKeys.size,
  }
}

/**
 * Fold plan rows into a new document. Only `new`/`adopt` rows add data; `existing`
 * rows are returned untouched so a re-run cannot rewrite an identity (idempotency).
 */
export function mergePlanIntoMapping(base, rows, { workspace, now }) {
  const next = structuredClone(base)
  const previousUpdatedAt = base.updatedAt ?? next.updatedAt
  const previousObservedAt = next.workspaceEnvironment?.observedAt ?? null
  const previousEnv = next.workspaceEnvironment ?? {}
  // `observedAt` records when the environment fact was (re)established, not when the
  // tool happened to run; it only moves when the fact itself changes.
  const envChanged =
    (previousEnv.workspaceId ?? null) !== workspace.workspaceId || (previousEnv.workspaceIdUnknownReason ?? null) !== workspace.unknownReason
  let changed = false
  next.workspaceEnvironment = {
    ...next.workspaceEnvironment,
    workspaceId: workspace.workspaceId,
    workspaceIdSource: workspace.source,
    workspaceIdUnknownReason: workspace.unknownReason,
    observedAt: envChanged ? now() : previousObservedAt,
  }
  for (const row of rows) {
    if (row.action !== ACTION.NEW && row.action !== ACTION.ADOPT) continue
    changed = true
    const m = row.mission
    if (!m) continue
    const existingProject = next.projects.find((p) => p.projectId === m.projectId) ?? null
    if (!existingProject) {
      next.projects.push({
        projectId: m.projectId,
        // project.json never carries a display name; `name` is a V09-02 §1.1 field
        // that today's ledger cannot supply, so it is unknown *with a reason*.
        name: null,
        nameUnknownReason: REASON.PROJECT_NAME_NOT_IN_LEDGER,
        goal: row.observed.goal ?? null,
        primaryWorkspaceId: workspace.workspaceId,
        primaryWorkspaceIdSource: workspace.source,
        primaryWorkspaceIdUnknownReason: workspace.unknownReason,
        workspaceIds: workspace.workspaceId ? [workspace.workspaceId] : [],
        workspaceIdsUnknownReason: REASON.WORKSPACE_ID_REQUIRES_HOST_ARITY,
        status: m.status ?? 'active',
        createdAt: m.createdAt,
        createdAtUnknownReason: m.createdAtUnknownReason,
        identityMint: {
          strategy: 'deterministic-uuidv5',
          inputKind: workspace.workspaceId ? 'workspaceId+legacySlug' : 'unverified-slug',
          inputValue: `${workspace.workspaceId ?? `unverified-slug:${m.legacySlug}`}/${mintMigrationKey(m.legacySlug)}`,
          note:
            '首轮反填时宿主未提供 workspaceId，projectId 由「未验证的 slug 迁移键」确定性派生并登记明文输入；' +
            '宿主提供真实 workspaceId 后必须走显式 project-id rebind 迁移（新代际），不得就地改写既有 projectId。',
          mintedAt: now(),
        },
        source: { system: 'legacy-ledger', locator: `projects/${m.legacySlug}/project.json` },
      })
    } else if (workspace.workspaceId && !existingProject.workspaceIds.includes(workspace.workspaceId)) {
      existingProject.workspaceIds.push(workspace.workspaceId)
    }
    next.missions.push({
      missionId: m.missionId,
      missionIdSource: m.missionIdSource,
      projectId: m.projectId,
      legacySlug: m.legacySlug,
      status: m.status,
      trackerStatus: m.trackerStatus,
      createdAt: m.createdAt,
      createdAtUnknownReason: m.createdAtUnknownReason,
      source: m.source,
      p0: m.p0,
    })
  }
  // A no-op run must not rewrite the document: keeping updatedAt stable makes the
  // whole file byte-identical, which is the strongest form of "重复执行不新增行".
  next.updatedAt = changed ? now() : previousUpdatedAt
  next.stats = computeStats(next)
  return next
}

/**
 * Invariant check used by the CLI and the tests (V09-02 §7 anchor list).
 * @param {object} mapping
 */
export function validateMapping(mapping) {
  const violations = []
  let workspaceReasonViolation = false
  try {
    assertMappingShape(mapping, 'mappings.json')
    const ws0 = mapping.workspaceEnvironment ?? {}
    if ((ws0.workspaceId ?? null) === null && !ws0.workspaceIdUnknownReason) {
      // Recorded explicitly so the violation surfaces as MISSING_UNKNOWN_REASON below.
      workspaceReasonViolation = true
    }
  } catch (err) {
    violations.push({ code: err.code ?? 'MAPPING_INVALID', detail: err.message })
    return { ok: false, violations }
  }
  const stats = computeStats(mapping)
  const slugs = mapping.missions.map((m) => m.legacySlug).filter(Boolean)
  const externalIds = [
    ...mapping.projects.map((p) => ['projectId', p.projectId]),
    ...mapping.missions.map((m) => ['missionId', m.missionId]),
  ]
  for (const [field, id] of externalIds) {
    if (/[:\\/]/.test(id)) violations.push({ code: 'IDENTITY_LEAKS_PATH', detail: `${field}=${id} 含路径分隔符` })
    for (const slug of slugs) {
      if (id.toLowerCase().includes(slug.toLowerCase())) {
        violations.push({ code: 'IDENTITY_LEAKS_SLUG', detail: `${field}=${id} 含 legacySlug "${slug}"` })
      }
    }
    for (const p of mapping.projects) {
      const ws = p.primaryWorkspaceId
      if (typeof ws === 'string' && ws.length >= 8 && id.includes(ws)) {
        violations.push({ code: 'IDENTITY_LEAKS_WORKSPACE', detail: `${field}=${id} 含 workspaceId` })
      }
    }
  }
  if (stats.projects !== stats.uniqueProjectIds) {
    violations.push({ code: 'DUPLICATE_PROJECT_ID', detail: `projects=${stats.projects} unique=${stats.uniqueProjectIds}` })
  }
  if (stats.missions !== stats.uniqueMissionIds) {
    violations.push({ code: 'DUPLICATE_MISSION_ID', detail: `missions=${stats.missions} unique=${stats.uniqueMissionIds}` })
  }
  if (stats.missions !== stats.uniqueProjectIdLegacySlug) {
    violations.push({
      code: 'DUPLICATE_PROJECT_LEGACY_SLUG',
      detail: `${stats.missions} 行 / 唯一 (projectId, legacySlug)=${stats.uniqueProjectIdLegacySlug}`,
    })
  }
  const p0Rows = mapping.missions.filter((m) => m.p0 && m.p0.entityId).length
  if (p0Rows !== stats.uniqueWorkspaceKeyEntityId) {
    violations.push({
      code: 'DUPLICATE_WORKSPACE_KEY_ENTITY_ID',
      detail: `p0 身份行=${p0Rows} 唯一=${stats.uniqueWorkspaceKeyEntityId}`,
    })
  }
  for (const m of mapping.missions) {
    if (m.status !== null && !PROJECT_STATUS.includes(m.status)) {
      violations.push({ code: 'STATUS_OUT_OF_VOCABULARY', detail: `mission ${m.missionId} status=${m.status}` })
    }
    if (m.createdAt === null && !m.createdAtUnknownReason) {
      violations.push({ code: 'MISSING_UNKNOWN_REASON', detail: `mission ${m.missionId} createdAt 缺失但无 unknownReason` })
    }
  }
  for (const p of mapping.projects) {
    if (p.primaryWorkspaceId === null && !p.primaryWorkspaceIdUnknownReason) {
      violations.push({ code: 'MISSING_UNKNOWN_REASON', detail: `project ${p.projectId} primaryWorkspaceId 缺失但无 unknownReason` })
    }
    if (!PROJECT_STATUS.includes(p.status)) {
      violations.push({ code: 'STATUS_OUT_OF_VOCABULARY', detail: `project ${p.projectId} status=${p.status}` })
    }
    if (!Array.isArray(p.workspaceIds)) violations.push({ code: 'MAPPING_CORRUPT', detail: `project ${p.projectId} workspaceIds 不是数组` })
  }
  const ws = mapping.workspaceEnvironment ?? {}
  if (workspaceReasonViolation || ((ws.workspaceId ?? null) === null && !ws.workspaceIdUnknownReason)) {
    violations.push({ code: 'MISSING_UNKNOWN_REASON', detail: 'workspaceEnvironment.workspaceId 缺失但无 unknownReason' })
  }
  return { ok: violations.length === 0, violations }
}

// ---------------------------------------------------------------------------
// Preview rendering
// ---------------------------------------------------------------------------

function pad(value, width) {
  const text = String(value ?? '')
  return text.length >= width ? text : text + ' '.repeat(width - text.length)
}

const ACTION_LABEL = Object.freeze({
  [ACTION.NEW]: '新增映射',
  [ACTION.ADOPT]: '采用p0身份',
  [ACTION.EXISTING]: '已存在(不改)',
  [ACTION.STOP]: '停止(需人工)',
})

/**
 * Render the preview. One row per observed directory by construction, so
 * `preview rows === measured project count`; uniqueness counters are computed from
 * the **merged document**, never from the plan array (so a duplicate id would show up
 * as a mismatch instead of being hidden by the plan).
 */
export function renderPreview({ root, mappingPath, mappingBefore, rows, merged, p0, workspace, now, fingerprint }) {
  const out = []
  const stats = computeStats(merged)
  const validation = validateMapping(merged)
  const added = rows.filter((r) => r.action === ACTION.NEW)
  const adopted = rows.filter((r) => r.action === ACTION.ADOPT)
  const existing = rows.filter((r) => r.action === ACTION.EXISTING)
  const stopped = rows.filter((r) => r.action === ACTION.STOP)
  const newMissionIds = new Set([...added, ...adopted].map((r) => r.missionId).filter(Boolean))

  out.push('# P2-002 反填预览 projectId <-> (workspaceId, legacySlug) <-> missionId')
  out.push('# 契约: V09-02 §1.1/§1.3/§5.2、V09-05 D-2、方案 §五.2')
  out.push(`# 生成时间: ${now}`)
  out.push(`# 映射文件: ${mappingPath}${mappingBefore.exists ? `（已存在，sha256=${mappingBefore.sha256}）` : '（尚不存在）'}`)
  out.push(`# 工作区根: ${root}`)
  out.push(`# 观测指纹: ${fingerprint}`)
  out.push(
    `# workspaceId: ${workspace.workspaceId ?? `unknown（${workspace.unknownReason}）`} / 来源: ${workspace.source}` +
      ' → 宿主未提供时不用目录名冒充（V09-02 §1.2、方案 §五.2）',
  )
  out.push(
    `# p0 兼容库: ${p0.available ? `${p0.path}（binding ${p0.bindings.length} 条 / mission 身份 ${p0.missions.length} 条，只读）` : `不可用（${p0.unknownReason}${p0.detail ? `: ${p0.detail}` : ''}）`}`,
  )
  out.push('')
  out.push('== 逐项映射清单 ==')
  out.push([pad('#', 3), pad('legacySlug', 23), pad('对象', 8), pad('projectId', 38), pad('missionId', 38), pad('missionId来源', 20), pad('账本status', 10), '结果'].join(' | '))
  rows.forEach((row, index) => {
    out.push(
      [
        pad(index + 1, 3),
        pad(row.legacySlug, 23),
        pad('Mission', 8),
        pad(row.projectId ?? 'unknown', 38),
        pad(row.missionId ?? 'unknown', 38),
        pad(row.missionIdSource ?? 'unknown', 20),
        pad(row.observed.trackerStatus ?? 'unknown', 10),
        ACTION_LABEL[row.action] ?? row.action,
      ].join(' | '),
    )
  })
  out.push('')
  out.push('== 汇总（计数来自合并后的映射文档，不是计划数组）==')
  out.push(`预览行数 = 已观测项目目录数 = ${rows.length}`)
  out.push(`本轮 新增=${added.length} 采用p0身份=${adopted.length} 已存在=${existing.length} 停止=${stopped.length}`)
  out.push(`合并后 project 行数 = ${stats.projects}（去重 projectId=${stats.uniqueProjectIds}）`)
  out.push(`合并后 mission 行数 = ${stats.missions}（去重 missionId=${stats.uniqueMissionIds}；唯一 (projectId,legacySlug)=${stats.uniqueProjectIdLegacySlug}）`)
  out.push(`映射内 p0 身份行 = ${stats.uniqueWorkspaceKeyEntityId}（唯一 (workspaceKey,entityId)）`)
  out.push(`本轮新生成身份 missionId 去重后 = ${newMissionIds.size}`)
  out.push('')
  out.push(`== 需要人工处理的目录（${rows.filter((r) => r.status === IMPORT_STATUS.NEEDS_ATTENTION).length}）==`)
  const attention = rows.filter((r) => r.status === IMPORT_STATUS.NEEDS_ATTENTION)
  if (attention.length === 0) out.push('(无)')
  for (const row of attention) out.push(`- ${row.legacySlug}: ${row.issues.join('；')}`)
  out.push('')
  out.push(`== 不变量自检 validateMapping == ${validation.ok ? 'PASS' : 'FAIL'}`)
  for (const v of validation.violations) out.push(`  ! ${v.code}: ${v.detail}`)
  out.push('')
  out.push('== 幂等判定 ==')
  out.push(
    added.length + adopted.length === 0
      ? '本轮未生成任何新身份：重复执行不新增行（幂等）。'
      : `本轮将新增 ${added.length + adopted.length} 条 mission 映射；已存在的 ${existing.length} 条逐字保持不变。`,
  )
  return { text: `${out.join('\n')}\n`, stats, validation, counts: { rows: rows.length, added: added.length, adopted: adopted.length, existing: existing.length, stopped: stopped.length } }
}

// ---------------------------------------------------------------------------
// Orchestration
// ---------------------------------------------------------------------------

// Private plan provenance: callers cannot replace the authority reader or proof by
// changing public preview fields. This is not a security boundary against same-process code.
const authorityPlans = new WeakMap()
const validatedAuthority = Symbol('validated-p0-authority')

/** Includes WAL/journal state, not SHM (reader locks can change SHM without data changes).
 * These byte witnesses detect drift, not an atomic cross-store transaction. */
function p0FilesFingerprint(path) {
  if (!path) return null
  return sha256Hex(JSON.stringify(['', '-wal', '-journal'].map(suffix => {
    try { return [suffix, sha256Hex(readFileSync(path + suffix))] }
    catch (err) { if (err.code === 'ENOENT') return [suffix, null]; throw err }
  })))
}

/** Order-independent logical witness, including bindings and every mission row. */
function p0LogicalFingerprint(p0) {
  const stable = value => {
    if (Array.isArray(value)) return value.map(stable).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
    if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]))
    return value
  }
  return sha256Hex(JSON.stringify(stable(p0)))
}

/**
 * Build the plan for the current disk state without writing anything.
 *
 * @param {{root: string, readSql?: Function|null, p0DbPath?: string|null, mappingPath?: string,
 *          env?: object, now?: () => string}} opts
 */
export async function buildImportPlan({
  root,
  readSql = null,
  p0DbPath = null,
  mappingPath,
  env,
  now = () => new Date().toISOString(),
  identityDecision = null,
} = {}) {
  const wsRoot = normaliseRoot(root)
  const workspace = normaliseWorkspaceEnvironment(env)
  const mPath = resolve(wsRoot, mappingPath ?? DEFAULT_MAPPING_PATH)
  const loaded = loadMappingDocument(mPath)
  if (loaded.corrupt) {
    throw identityFault('MAPPING_CORRUPT', 409, `映射文件损坏且不会被静默覆盖: ${loaded.corrupt.message}（sha256=${loaded.sha256}）`, {
      corrupt: loaded,
      path: mPath,
    })
  }
  const base =
    loaded.mapping ??
    createEmptyMapping({
      root: wsRoot,
      workspace,
      now,
      source: { system: 'legacy-ledger', locator: 'projects/<legacySlug>/project.json', mode: 'backfill' },
    })
  // The document's creation time is part of its durable identity: it must survive
  // re-runs, otherwise "已经存在的行逐字不变" would be true for every row while the
  // file as a whole still churns.
  const baseCreatedAt = base.createdAt

  const observed = listProjectDirs(wsRoot).map((dir) => observeProjectDir(wsRoot, dir))
  const fingerprint = observationFingerprint(observed)
  const p0FileFingerprint = p0FilesFingerprint(p0DbPath)
  const p0 = await readP0MissionIdentities(p0DbPath, readSql, {})
  if (p0FilesFingerprint(p0DbPath) !== p0FileFingerprint) {
    throw identityFault('OBSERVATION_CHANGED', 409, '读取 p0 快照期间 DB/WAL/journal 已变化；请重新预检')
  }
  const initialRows = analyseProjects({ observed, mapping: base, p0, workspace, now })
  const registrationFingerprint = sha256Hex(JSON.stringify({ root: wsRoot, workspaceId: workspace.workspaceId, fingerprint, mapping: loaded.sha256, p0 }))
  // An empty P0 authority proves nothing is registered, so an unmapped directory is
  // genuinely ambiguous (new project vs lost identity) and must be answered by the same
  // explicit user decision that is required when P0 holds other rows.
  const p0EmptyAuthority = isEmptyP0Authority(p0)
  const candidates = initialRows.filter(row => row.reasonCode === REASON.IDENTITY_AMBIGUOUS && row.observed.hasMetadata &&
    row.observed.issues.length === 0 && row.observed.createdAt && row.observed.mappedStatus && workspace.workspaceId &&
    (p0.available || p0EmptyAuthority) && !row.p0Mission && (base.projects.length > 0 || base.missions.length > 0))
    .map(row => ({ legacySlug: row.legacySlug, action: 'register-new-project', createdAt: row.observed.createdAt,
      issues: [...row.issues], reason: '目录有有效项目元数据，但未在现有身份映射及 p0 中登记；需确认是新项目，不能自动推断。' }))
  let newProjectSlugs = []
  if (identityDecision !== null) {
    if (!identityDecision || typeof identityDecision !== 'object' || Array.isArray(identityDecision) ||
      Object.keys(identityDecision).some(key => !['fingerprint', 'newProjectSlugs'].includes(key)) ||
      !Array.isArray(identityDecision.newProjectSlugs) || (candidates.length > 0 && identityDecision.newProjectSlugs.length === 0) ||
      identityDecision.newProjectSlugs.some(slug => typeof slug !== 'string') ||
      new Set(identityDecision.newProjectSlugs).size !== identityDecision.newProjectSlugs.length) {
      throw identityFault('IDENTITY_DECISION_INVALID', 400, 'decision 必须包含明确、不重复的 newProjectSlugs')
    }
    if (identityDecision.fingerprint !== registrationFingerprint) {
      throw identityFault('OBSERVATION_CHANGED', 409, '身份预检指纹不匹配；请重新预检')
    }
    const allowed = new Set(candidates.map(row => row.legacySlug))
    if (identityDecision.newProjectSlugs.some(slug => !allowed.has(slug))) {
      throw identityFault('IDENTITY_DECISION_INVALID', 400, 'decision 包含未知或不适用的项目')
    }
    newProjectSlugs = identityDecision.newProjectSlugs
  }
  const rows = newProjectSlugs.length ? analyseProjects({ observed, mapping: base, p0, workspace, now, newProjectSlugs }) : initialRows
  const identityRegistration = { fingerprint: registrationFingerprint, candidates }
  const merged = mergePlanIntoMapping(base, rows, { workspace, now })
  merged.createdAt = baseCreatedAt
  merged.derivation = merged.derivation ?? base.derivation
  const preview = renderPreview({
    root: wsRoot,
    mappingPath: mPath,
    mappingBefore: loaded,
    rows,
    merged,
    p0,
    workspace,
    now: now(),
    fingerprint,
  })
  const plan = { root: wsRoot, mappingPath: mPath, loaded, base, rows, mapping: merged, preview, p0, workspace, fingerprint, identityRegistration,
    p0FileFingerprint, p0DbPath }
  authorityPlans.set(plan, { readSql, p0DbPath, files: p0FileFingerprint, logical: p0LogicalFingerprint(p0) })
  return plan
}

/**
 * Commit a previously previewed plan. Refuses when the disk changed since the preview
 * (the preview must describe the data that is actually written) and refuses when the
 * observation is incomplete (any `stop` row) unless `allowPartial` is set explicitly —
 * a partial backfill would leave "identity lost" directories silently unmapped.
 *
 * @param {object} plan result of buildImportPlan
 * @param {{now?: () => string, allowPartial?: boolean, expectedFingerprint?: string}} [opts]
 */
export function commitImportPlan(plan, { now = () => new Date().toISOString(), allowPartial = false, expectedFingerprint,
  readP0SnapshotSync = null, [validatedAuthority]: authorityValidated = false } = {}) {
  const authority = authorityPlans.get(plan)
  if (!authority) throw identityFault('P0_AUTHORITY_REVALIDATION_REQUIRED', 409, '计划缺少本进程权威快照；请重新预检')
  if (expectedFingerprint && expectedFingerprint !== plan.fingerprint) {
    throw identityFault('OBSERVATION_CHANGED', 409, `预览后磁盘已变化：expected=${expectedFingerprint} current=${plan.fingerprint}，请重新 preview`)
  }
  const currentP0 = p0FilesFingerprint(authority.p0DbPath)
  if (currentP0 !== authority.files) {
    throw identityFault('OBSERVATION_CHANGED', 409, '提交前 p0 DB/WAL/journal 已漂移；请重新预检')
  }
  if (!authorityValidated && authority.readSql) {
    if (typeof readP0SnapshotSync !== 'function') {
      throw identityFault('P0_AUTHORITY_REVALIDATION_REQUIRED', 409, '同步提交无法重读异步 p0 权威；请使用 commitImportPlanSafe 或提供 readP0SnapshotSync')
    }
    const snapshot = readP0SnapshotSync()
    if (snapshot?.then || p0LogicalFingerprint(snapshot) !== authority.logical) {
      throw identityFault('OBSERVATION_CHANGED', 409, '提交前 p0 逻辑权威已漂移；请重新预检')
    }
  }
  const current = listProjectDirs(plan.root).map(dir => observeProjectDir(plan.root, dir))
  if (observationFingerprint(current) !== plan.fingerprint || loadMappingDocument(plan.mappingPath).sha256 !== plan.loaded.sha256) {
    throw identityFault('OBSERVATION_CHANGED', 409, '提交前账本或映射已漂移；请重新预检')
  }
  const stopped = plan.rows.filter((r) => r.action === ACTION.STOP)
  if (stopped.some(row => row.reasonCode === REASON.P0_IDENTITY_CONFLICT) || (stopped.length > 0 && !allowPartial)) {
    throw identityFault(
      'IMPORT_INCOMPLETE',
      409,
      `有 ${stopped.length} 个目录无法自动生成身份（${stopped.map((r) => r.legacySlug).join(', ')}）：拒绝半覆盖反填`,
      { stopped: stopped.map((r) => ({ legacySlug: r.legacySlug, issues: r.issues })) },
    )
  }
  if (!plan.preview.validation.ok) {
    throw identityFault('MAPPING_INVALID', 409, `不变量自检失败，拒绝写入: ${JSON.stringify(plan.preview.validation.violations)}`)
  }
  if (p0FilesFingerprint(authority.p0DbPath) !== authority.files) {
    throw identityFault('OBSERVATION_CHANGED', 409, '写入前 p0 DB/WAL/journal 已漂移；请重新预检')
  }
  const saved = saveMappingDocument(plan.mappingPath, plan.mapping, {
    allowedRoot: plan.root,
    corrupt: plan.loaded.corrupt,
    now,
  })
  return { saved, mapping: plan.mapping, stats: computeStats(plan.mapping) }
}

/**
 * Async fail-closed commit path for the lifecycle adapter. The supplied lock MUST
 * serialize with every p0 writer; absent that integration this only checks for
 * detectable drift and cannot promise race-free cross-database CAS.
 */
export async function commitImportPlanSafe(plan, { now, allowPartial = false, expectedFingerprint,
  readSql = null, withP0AuthorityLock = null } = {}) {
  const authority = authorityPlans.get(plan)
  if (!authority) throw identityFault('P0_AUTHORITY_REVALIDATION_REQUIRED', 409, '计划缺少本进程权威快照；请重新预检')
  const commit = async ({readSql: lockedReadSql} = {}) => {
    const current = await readP0MissionIdentities(authority.p0DbPath, lockedReadSql ?? readSql ?? authority.readSql, {})
    if (p0LogicalFingerprint(current) !== authority.logical || p0FilesFingerprint(authority.p0DbPath) !== authority.files) {
      throw identityFault('OBSERVATION_CHANGED', 409, '提交前 p0 权威（含 DB/WAL/journal）已漂移；请重新预检')
    }
    return commitImportPlan(plan, { now, allowPartial, expectedFingerprint, [validatedAuthority]: true })
  }
  return typeof withP0AuthorityLock === 'function' ? withP0AuthorityLock(commit) : commit()
}

/** Lookup helpers for downstream stores (P2-004 adapters). */
export function findProjectBySlug(mapping, legacySlug) {
  const mission = mapping.missions.find((m) => m.legacySlug === legacySlug) ?? null
  if (!mission) return { mission: null, project: null }
  return { mission, project: mapping.projects.find((p) => p.projectId === mission.projectId) ?? null }
}

export function findProjectByWorkspaceId(mapping, workspaceId) {
  return mapping.projects.find((p) => p.primaryWorkspaceId === workspaceId) ?? null
}

// One-time, explicit recovery of the four historical mapping/P0 disagreements.
// The IDs are pinned so this cannot be reused as a general-purpose rekey path.
export const HISTORICAL_P0_MISSION_IDS = Object.freeze({
  'workbench-acceptance': { from: 'a6aea467-83e5-57c0-946d-963b7b0fa54b', to: 'f347b586-c2d8-5407-9822-c6b3c86d6693' },
  'workbench-v08': { from: 'ebdfd022-de7d-58ea-8c9a-14db5549c757', to: '961a8a31-b1a6-5b9d-a580-3371c420fefa' },
  'workbench-v09': { from: '863dd511-bedf-5782-b54f-9d75798694e3', to: '439dd028-d8b1-59ac-ab82-f5b999ccdc75' },
  'workbench-v10': { from: 'd9c462ee-90f3-5c4f-8770-f25e2c59f771', to: 'cd736b9d-d384-5b35-8f38-b36a81047978' },
})

/** Return a new mapping only when every pinned P0/ledger authority agrees. */
export function canonicalizeHistoricalMissions({ mapping, p0, projectEvidence, decision, receiptId }) {
  const slugs = Object.keys(HISTORICAL_P0_MISSION_IDS)
  if (decision?.canonical !== 'p0' || decision?.workspaceId !== mapping?.workspaceEnvironment?.workspaceId ||
      !Array.isArray(decision.approvedMissionSlugs) ||
      JSON.stringify([...decision.approvedMissionSlugs].sort()) !== JSON.stringify([...slugs].sort()) ||
      typeof receiptId !== 'string' || !receiptId) {
    throw identityFault('MIGRATION_DECISION_REQUIRED', 409, '需要四个项目的明确 P0 身份授权与收据号')
  }
  if (!validateMapping(mapping).ok || !p0?.available || !Array.isArray(p0.bindings) || !Array.isArray(p0.missions)) {
    throw identityFault('MIGRATION_AUTHORITY_INVALID', 409, '备份 mapping/P0 身份权威无效')
  }
  const evidence = new Map((projectEvidence ?? []).map(row => [row.legacySlug, row]))
  const next = structuredClone(mapping)
  const audit = []
  for (const slug of slugs) {
    const expected = HISTORICAL_P0_MISSION_IDS[slug]
    const rows = next.missions.filter(row => row.legacySlug === slug)
    const matches = p0.missions.filter(row => row.locator === `projects/${slug}` && row.active)
    if (rows.length !== 1 || matches.length !== 1) throw identityFault('MIGRATION_IDENTITY_AMBIGUOUS', 409, `${slug} mapping/P0 身份不唯一`)
    const mission = rows[0], source = matches[0], origin = source.sourceOrigin, observed = evidence.get(slug)
    const binding = p0.bindings.filter(row => row.workspace_key === source.workspaceKey)
    const derived = deriveMissionIdFromEntity({ workspaceKey: source.workspaceKey, entityId: source.entityId })
    if (mission.missionId !== expected.from || mission.missionIdSource !== 'mint-unregistered' || mission.p0 !== null ||
        mission.source?.p0EntityId !== null || derived !== expected.to || !source.generation ||
        binding.length !== 1 || binding[0].project_id !== mission.projectId ||
        !observed?.projectSha256 || observed.projectSha256 !== origin?.originProjectHashAtBinding ||
        observed.createdAt !== mission.createdAt || observed.createdAt !== origin?.originCreatedAt) {
      throw identityFault('MIGRATION_AUTHORITY_DRIFT', 409, `${slug} 映射、P0 或原账本证据不一致`)
    }
    mission.missionId = derived
    mission.missionIdSource = 'p0-identity-derived'
    mission.source = { ...mission.source, derivation: 'p0-identity-derived', p0EntityId: source.entityId }
    mission.p0 = { workspaceKey: source.workspaceKey, entityId: source.entityId, generation: source.generation, locator: source.locator }
    mission.missionIdMigration = { from: expected.from, to: derived, reason: 'USER_APPROVED_P0_CANONICAL', receipt: receiptId }
    audit.push({ legacySlug: slug, from: expected.from, to: derived, projectId: mission.projectId, p0EntityId: source.entityId, projectSha256: observed.projectSha256 })
  }
  const validation = validateMapping(next)
  if (!validation.ok) throw identityFault('MIGRATION_MAPPING_INVALID', 409, '迁移后映射校验失败', { violations: validation.violations })
  return { mapping: next, audit }
}
