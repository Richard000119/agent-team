import { readFile, writeFile, mkdir, rename, copyFile, realpath, constants as fsConstants } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID, createHash } from 'node:crypto'
import { fail, text, sessionView } from './core.js'
import {createRootAuthority} from './root-authority.js'

// Role vocabulary is NOT a global constant: the six development roles are only
// the `dev` template (and the default for a project that never selected one).
// A project always carries an explicit profile; custom profiles are provided by
// the binder and validated against the fixed key/label/count rules below.
export const ORG_TEMPLATES = {
  dev: {
    id: 'dev',
    label: '开发项目',
    roles: [
      { key: 'analyst', label: '项目分析', order: 1 },
      { key: 'architect', label: '项目架构', order: 2 },
      { key: 'frontend', label: '前端开发', order: 3 },
      { key: 'backend', label: '后端开发', order: 4 },
      { key: 'test', label: '测试', order: 5 },
      { key: 'audit', label: '审计', order: 6 },
    ],
  },
  // 市场类项目按常见漏斗组织：调研 → 受众 → 内容 → 渠道 → 数据 → 转化。
  marketing: {
    id: 'marketing',
    label: '市场营销项目',
    roles: [
      { key: 'market-research', label: '市场调研', order: 1 },
      { key: 'audience', label: '受众分析', order: 2 },
      { key: 'content', label: '内容策划', order: 3 },
      { key: 'channel', label: '渠道投放', order: 4 },
      { key: 'analytics', label: '数据分析', order: 5 },
      { key: 'conversion', label: '转化优化', order: 6 },
    ],
  },
  // 业务分析类项目：需求 → 流程 → 数据 → 干系人 → 报告。
  'business-analysis': {
    id: 'business-analysis',
    label: '业务分析项目',
    roles: [
      { key: 'requirements', label: '需求分析', order: 1 },
      { key: 'process', label: '流程分析', order: 2 },
      { key: 'data', label: '数据核对', order: 3 },
      { key: 'stakeholders', label: '干系人', order: 4 },
      { key: 'report', label: '报告输出', order: 5 },
    ],
  },
}
export const ORG_PROFILE_IDS = [...Object.keys(ORG_TEMPLATES), 'custom']
// Backward-compatible alias: the dev template's role keys (the historical six).
export const ORG_ROLES = ORG_TEMPLATES.dev.roles.map(role => role.key)
export const ORG_ROLE_LABELS = Object.fromEntries(ORG_TEMPLATES.dev.roles.map(role => [role.key, role.label]))
export const ORG_KINDS = ['overall-commander', 'commander', 'role']
const ROLE_KEY_PATTERN = /^[a-z][a-z0-9-]{1,23}$/
const ROLE_LABEL_LIMIT = 24
const CUSTOM_ROLE_MIN = 1
const CUSTOM_ROLE_MAX = 12
const REQUEST_LIMIT = 200
const HISTORY_LIMIT = 500
const VIEW_HISTORY = 50
// Receipts written by this format carry an explicit `receiptVersion`. A receipt
// from an older format (a v1 file, or a file whose receipts predate versioning)
// is NEVER replayed: it is refused with 409, so a caller can never receive a
// stale response shape after the v1 -> v2 migration.
const RECEIPT_VERSION = 2
// A damaged file is copied aside before any write. `copyFile` never overwrites an
// existing backup, so a same-millisecond name collision walks these suffixes.
const CORRUPT_BACKUP_ATTEMPTS = 20

function now() { return new Date().toISOString() }
function charLength(value) { return [...value].length }
function cloneRoles(roles) { return roles.map(role => ({ key: role.key, label: role.label, order: role.order })) }

// Read-only catalog for the (next) UI layer: the built-in templates with their
// role sets. `custom` is not listed because its roles come from the caller. Every
// call returns fresh clones, so a consumer that mutates the response can never
// alter the module-level templates, and nothing here is ever persisted.
export function templateCatalog() {
  return Object.values(ORG_TEMPLATES).map(template => ({
    id: template.id,
    label: template.label,
    roles: cloneRoles(template.roles),
  }))
}

function defaultProfile() {
  const template = ORG_TEMPLATES.dev
  return { id: template.id, label: template.label, roles: cloneRoles(template.roles), source: 'default' }
}
function templateProfile(id) {
  const template = ORG_TEMPLATES[id]
  return { id: template.id, label: template.label, roles: cloneRoles(template.roles), source: 'template' }
}
function roleSlots(profile) {
  const slots = {}
  for (const role of profile.roles) slots[role.key] = null
  return slots
}
function emptyProject() {
  const profile = defaultProfile()
  return { profile, commander: null, roles: roleSlots(profile), rolePrompts:{},rolePromptHistory:[],history: [] }
}
function emptyModel() {
  // `dispatches` is the durable idempotency ledger of command delivery, keyed by
  // requestId. It is deliberately separate from `requests` (the binding/profile
  // receipts): a dispatch receipt answers a delivery call, never a binding call,
  // so the two vocabularies must not overwrite each other.
  return { version: 2, overallCommander: null, projects: {}, history: [], requests: {}, dispatches: {} }
}

function buildCustomProfile(rolesValue) {
  if (!Array.isArray(rolesValue)) throw fail('自定义模板必须提供 roles 数组。')
  if (rolesValue.length < CUSTOM_ROLE_MIN || rolesValue.length > CUSTOM_ROLE_MAX) {
    throw fail(`自定义模板的角色数量必须为 ${CUSTOM_ROLE_MIN}–${CUSTOM_ROLE_MAX} 个。`)
  }
  const roles = []
  const seen = new Set()
  rolesValue.forEach((item, index) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      throw fail(`第 ${index + 1} 个角色必须为 {key,label} 对象。`)
    }
    const key = typeof item.key === 'string' ? item.key.trim() : ''
    if (!ROLE_KEY_PATTERN.test(key)) {
      throw fail(`角色 key「${key || '(空)'}」不合法：必须以小写字母开头，仅含小写字母、数字或连字符，长度 2–24。`)
    }
    if (seen.has(key)) throw fail(`角色 key「${key}」重复。`)
    const label = typeof item.label === 'string' ? item.label.trim() : ''
    if (!label || charLength(label) > ROLE_LABEL_LIMIT) {
      throw fail(`角色「${key}」的名称必须为 1–${ROLE_LABEL_LIMIT} 个字符。`)
    }
    seen.add(key)
    roles.push({ key, label, order: index + 1 })
  })
  return { id: 'custom', label: '自定义项目', roles, source: 'custom' }
}

// Explicit profile selection. `roles` is only meaningful for `custom`; built-in
// templates are authoritative and ignore a stray roles value.
export function buildProfile(profileId, rolesValue) {
  const id = typeof profileId === 'string' ? profileId.trim() : ''
  if (!id) throw fail('profileId 不能为空。')
  if (Object.hasOwn(ORG_TEMPLATES, id)) return templateProfile(id)
  if (id === 'custom') return buildCustomProfile(rolesValue)
  throw fail(`未知的项目模板「${id}」；可用内置模板：${Object.keys(ORG_TEMPLATES).join('、')}，或 custom。`)
}

export function sameProfile(a, b) {
  if (a.id !== b.id || a.source !== b.source) return false
  if (a.roles.length !== b.roles.length) return false
  return a.roles.every((role, index) => role.key === b.roles[index].key && role.label === b.roles[index].label)
}

function promptObject(value,keys) {
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!keys.includes(key)))
    throw fail('角色提示词字段不合法。',400,'ROLE_PROMPT_INVALID')
}
function validateRolePrompt(value,key) {
  promptObject(value,['roleKey','responsibilities','inputs','artifacts','reporting','constraints','provenance'])
  const validString=(v,max)=>typeof v==='string'&&v.trim().length>0&&v.length<=max
  if(value.roleKey!==key)throw fail('角色提示词 key 不匹配。',400,'ROLE_PROMPT_INVALID')
  for(const field of ['responsibilities','inputs','artifacts','constraints'])
    if(!Array.isArray(value[field])||value[field].length>20||value[field].some(v=>typeof v!=='string'||v.length>30000))throw fail('角色提示词列表超限或不合法。',400,'ROLE_PROMPT_INVALID')
  promptObject(value.reporting,['to','cadence'])
  if(!validString(value.reporting.to,200)||!validString(value.reporting.cadence,200))throw fail('角色汇报对象和周期必须明确。',400,'ROLE_PROMPT_INVALID')
  if(value.provenance!==undefined){
    const p=value.provenance
    promptObject(p,['draftRequestId','kind','modelRoute','generatedAt','adoptedAt','targetOperationId'])
    const stamp=v=>typeof v==='string'&&v.length<=50&&/^\d{4}-\d\d-\d\dT/.test(v)&&Number.isFinite(Date.parse(v))
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(p.draftRequestId)||p.kind!=='role-prompt'||!validString(p.modelRoute,200)||!stamp(p.generatedAt)||!stamp(p.adoptedAt)||Date.parse(p.adoptedAt)<Date.parse(p.generatedAt)||(p.targetOperationId!==undefined&&!validString(p.targetOperationId,200)))throw fail('角色草稿来源不合法。',400,'ROLE_PROMPT_INVALID')
  }
  if(Buffer.byteLength(JSON.stringify(value))>60000)throw fail('角色提示词过大。',413,'ROLE_PROMPT_TOO_LARGE')
  return structuredClone(value)
}
function rolePromptMap(value,profile) {
  promptObject(value,profile.roles.map(role=>role.key))
  const result=Object.fromEntries(Object.entries(value).map(([key,prompt])=>[key,validateRolePrompt(prompt,key)]))
  if(Buffer.byteLength(JSON.stringify(result))>300000)throw fail('角色提示词映射过大。',413,'ROLE_PROMPT_TOO_LARGE')
  return result
}

function normalizeProfile(value, migrated) {
  if (migrated) return defaultProfile()
  if (!value || typeof value !== 'object' || Array.isArray(value)) return defaultProfile()
  const id = typeof value.id === 'string' ? value.id.trim() : ''
  let profile = null
  try {
    if (id === 'custom') profile = buildCustomProfile(value.roles)
    else if (Object.hasOwn(ORG_TEMPLATES, id)) profile = templateProfile(id)
  } catch { profile = null }
  if (!profile) return defaultProfile()
  const source = ['template', 'custom', 'default'].includes(value.source) ? value.source : profile.source
  return { ...profile, source }
}

// A binding is only ever a sessionId plus explicit provenance. Missing or
// malformed values degrade to null instead of being guessed.
function normalizeBinding(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const sessionId = typeof value.sessionId === 'string' ? value.sessionId.trim() : ''
  if (!sessionId) return null
  return {
    sessionId,
    declaredAt: typeof value.declaredAt === 'string' ? value.declaredAt : null,
    declaredBy: typeof value.declaredBy === 'string' ? value.declaredBy : null,
    source: typeof value.source === 'string' ? value.source : 'manual',
  }
}

const HISTORY_ACTIONS = ['bind', 'rebind', 'unbind', 'profile', 'migrate']
const HISTORY_KINDS = ['overall-commander', 'commander', 'role', 'profile']

function normalizeHistoryEntry(value, fallbackKind) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const action = HISTORY_ACTIONS.includes(value.action) ? value.action : null
  if (!action) return null
  const kind = HISTORY_KINDS.includes(value.kind) ? value.kind : fallbackKind
  if (!kind) return null
  let role = null
  if (kind === 'role') {
    if (typeof value.role !== 'string' || !value.role) return null
    role = value.role
  }
  const entry = {
    at: typeof value.at === 'string' ? value.at : null,
    action,
    kind,
    role,
    sessionId: typeof value.sessionId === 'string' && value.sessionId ? value.sessionId : null,
    declaredBy: typeof value.declaredBy === 'string' ? value.declaredBy : null,
  }
  if (typeof value.reason === 'string') entry.reason = value.reason
  if (typeof value.profileId === 'string') entry.profileId = value.profileId
  if (typeof value.fromProfileId === 'string') entry.fromProfileId = value.fromProfileId
  if (typeof value.requestId === 'string'&&value.requestId.length<=200) entry.requestId = value.requestId
  return entry
}

function normalizeProject(value, migrated) {
  const project = { profile: normalizeProfile(value?.profile, migrated), commander: null, roles: {}, rolePrompts:{},rolePromptHistory:[],history: [] }
  project.roles = roleSlots(project.profile)
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    project.commander = normalizeBinding(value.commander)
    const roles = value.roles && typeof value.roles === 'object' && !Array.isArray(value.roles) ? value.roles : {}
    for (const role of project.profile.roles) project.roles[role.key] = normalizeBinding(roles[role.key])
    if(value.rolePrompts!==undefined)project.rolePrompts=rolePromptMap(value.rolePrompts,project.profile)
    if(Array.isArray(value.rolePromptHistory))project.rolePromptHistory=value.rolePromptHistory.slice(-50).map(entry=>{
      if(!entry||!ROLE_KEY_PATTERN.test(entry.roleKey)||typeof entry.retiredAt!=='string')throw fail('角色提示词历史不可读取。',409,'ROLE_PROMPT_INVALID')
      return {roleKey:entry.roleKey,prompt:validateRolePrompt(entry.prompt,entry.roleKey),retiredAt:entry.retiredAt,reason:'profile-role-removed',authority:'history'}
    })
    if (Array.isArray(value.history)) {
      project.history = value.history
        .map(row => normalizeHistoryEntry(row))
        .filter(Boolean)
        .slice(-HISTORY_LIMIT)
    }
  }
  if (migrated) {
    // v1 -> v2 is recorded exactly once: the entry lives in the normalized
    // in-memory model and is persisted by the next write. Reads never write.
    project.history.push({
      at: now(), action: 'migrate', kind: 'profile', role: null, sessionId: null,
      declaredBy: 'system:migration', profileId: 'dev', reason: 'v1-to-v2',
    })
  }
  return project
}

// A receipt is only replayable when it was written by the current response
// format. A legacy receipt keeps its fingerprint as evidence (so the requestId is
// still refused instead of being executed a second time) but loses its stored
// response: that payload was produced by an older shape and must never be
// returned again.
function normalizeReceipt(receipt) {
  if (!receipt || typeof receipt !== 'object' || Array.isArray(receipt)) return null
  if (typeof receipt.fingerprint !== 'string') return null
  const version = Number.isInteger(receipt.receiptVersion) ? receipt.receiptVersion : 1
  const entry = {
    fingerprint: receipt.fingerprint,
    at: typeof receipt.at === 'string' ? receipt.at : null,
    receiptVersion: version,
  }
  if (version === RECEIPT_VERSION && receipt.response && typeof receipt.response === 'object' && !Array.isArray(receipt.response)) {
    entry.response = receipt.response
  }
  return entry
}

function declaresProfile(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Object.hasOwn(value, 'profile')
}

// A dispatch receipt is replayable only while it still carries both halves of
// the idempotency contract: the payload fingerprint it was accepted under and
// the response that fingerprint produced. A malformed entry is dropped (the
// requestId is then simply unused again) instead of being guessed at.
function normalizeDispatchReceipt(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  if (typeof value.fingerprint !== 'string' || !value.fingerprint) return null
  if (!value.response || typeof value.response !== 'object' || Array.isArray(value.response)) return null
  return {
    fingerprint: value.fingerprint,
    at: typeof value.at === 'string' ? value.at : null,
    response: value.response,
  }
}

// Returns null when the stored document cannot be understood as an org model;
// the caller then answers with an empty model plus an explicit error string
// instead of throwing at the user.
function normalizeModel(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const projects = raw.projects
  if (!projects || typeof projects !== 'object' || Array.isArray(projects)) return null
  const storedVersion = Number.isInteger(raw.version) ? raw.version : null
  // v2 is recognised by shape FIRST: a project that carries an explicit `profile`
  // field is v2 even when `version` was lost, because treating it as v1 would
  // reset a custom profile to the dev default and silently drop its bindings on
  // the next write. `version >= 2` is only the fallback.
  const explicitV2 = Object.keys(projects).some(id => declaresProfile(projects[id]))
  const migrated = !(explicitV2 || (storedVersion !== null && storedVersion >= 2))
  const model = emptyModel()
  model.overallCommander = normalizeBinding(raw.overallCommander)
  for (const id of Object.keys(projects)) {
    Object.defineProperty(model.projects, id, {
      value: normalizeProject(projects[id], migrated), enumerable: true, writable: true, configurable: true,
    })
  }
  if (Array.isArray(raw.history)) {
    model.history = raw.history
      .map(row => normalizeHistoryEntry(row, 'overall-commander'))
      .filter(Boolean)
      .slice(-HISTORY_LIMIT)
  }
  const requests = raw.requests
  if (requests && typeof requests === 'object' && !Array.isArray(requests)) {
    for (const key of Object.keys(requests)) {
      const receipt = normalizeReceipt(requests[key])
      if (!receipt) continue
      Object.defineProperty(model.requests, key, {
        value: receipt, enumerable: true, writable: true, configurable: true,
      })
    }
  }
  const dispatches = raw.dispatches
  if (dispatches && typeof dispatches === 'object' && !Array.isArray(dispatches)) {
    for (const key of Object.keys(dispatches)) {
      const receipt = normalizeDispatchReceipt(dispatches[key])
      if (!receipt) continue
      Object.defineProperty(model.dispatches, key, {
        value: receipt, enumerable: true, writable: true, configurable: true,
      })
    }
  }
  return { model, migrated }
}

// Persistence: config.workspaceRoot/.agent-team-manager/org.json, same directory
// and atomic temp-file+rename style as manager-store. A damaged document is
// reported as a degraded empty model (with an error string), never thrown.
// A write that read a damaged document first copies the original beside it as
// `org.json.corrupt-<UTC timestamp>` and then continues from the empty model; if
// that backup cannot be created the write is refused (409) and the original file
// is left exactly as it was, so damage is never silently overwritten.
export function orgStore(root) {
  const dir = join(root, '.agent-team-manager')
  const path = join(dir, 'org.json')
  let chain = Promise.resolve()
  async function read() {
    let raw
    try {
      raw = JSON.parse(await readFile(path, 'utf8'))
    } catch (error) {
      if (error.code === 'ENOENT') return { data: emptyModel(), error: null, migrated: false, corrupt: false }
      return {
        data: emptyModel(),
        error: `组织数据文件无法读取，已按空组织模型降级：${error.message}`,
        migrated: false,
        corrupt: true,
      }
    }
    const normalized = normalizeModel(raw)
    if (!normalized) {
      return {
        data: emptyModel(),
        error: '组织数据文件缺少 projects 对象，已按空组织模型降级。',
        migrated: false,
        corrupt: true,
      }
    }
    return { data: normalized.model, error: null, migrated: normalized.migrated, corrupt: false }
  }
  // Backup name is a filesystem-safe UTC timestamp (colons/dots -> '-'); the copy
  // never replaces an existing backup, so repeated damage keeps every generation.
  async function backupCorrupt() {
    const stamp = now().replace(/[:.]/g, '-')
    const base = join(dir, `org.json.corrupt-${stamp}`)
    for (let attempt = 0; attempt < CORRUPT_BACKUP_ATTEMPTS; attempt++) {
      const target = attempt === 0 ? base : `${base}-${attempt}`
      try {
        await copyFile(path, target, fsConstants.COPYFILE_EXCL)
        return target
      } catch (error) {
        if (error.code === 'EEXIST') continue
        throw fail(`组织数据文件已损坏，且无法备份原文件（${error.code ?? error.message}）；为避免覆盖原内容，本次写入已拒绝。请先人工修复或备份该文件后重试。`, 409)
      }
    }
    throw fail(`组织数据文件已损坏，且无法创建备份文件名（已尝试 ${CORRUPT_BACKUP_ATTEMPTS} 个候选）；为避免覆盖原内容，本次写入已拒绝。`, 409)
  }
  function mutate(fn) {
    const result = chain.then(async () => {
      const { data, error, migrated, corrupt } = await read()
      let readError = error
      let backupPath = null
      if (corrupt) {
        backupPath = await backupCorrupt()
        readError = `${error}；写入前已备份损坏文件为 ${backupPath}，并以空组织模型继续本次写入。`
      }
      const value = await fn(data, readError, migrated, { corrupt, backupPath })
      await mkdir(dir, { recursive: true })
      const temp = join(dir, `org-${randomUUID()}.tmp`)
      await writeFile(temp, JSON.stringify(data, null, 2), 'utf8')
      await rename(temp, path)
      return value
    })
    chain = result.then(() => {}, () => {})
    return result
  }
  return { dir, path, read, mutate }
}

function fingerprintOf(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

export function createOrgModel({ root, controlRoot=root, service, outcomes, dispatchTask, authorizeWorkspace }) {
  const store = orgStore(root)
  const lookup = name => {
    try {
      const value = typeof service === 'function' ? service(name) : undefined
      return value ?? undefined
    } catch { return undefined }
  }
  const registry = () => lookup('workspaceRegistry')
  const agents = () => lookup('agents')
  const sessions = () => lookup('sessions')
  const persistence = () => lookup('sessionPersistence')
  const authority=createRootAuthority({controlRoot,registry:{get:id=>registry()?.get(id),list:()=>registry()?.list(),get archivedSessionIds(){return registry()?.archivedSessionIds??[]}},lookup,authorizeWorkspace})
  // Two host channels exist and they are not interchangeable (see
  // artifacts/V08-ORG-003-dispatch.md §0):
  //   - `sessionController.prompt({sessionId,...})` resumes and prompts ANY
  //     ordinary session, including a root/main session that has no parent;
  //   - `subagents.prompt({parentSessionId,childSessionId,...})` only accepts a
  //     direct continuation child of a live parent Agent.
  // `sessionController` is not in this plugin's `inject` list, so it is reached
  // through the service getter; a host without the controller degrades to
  // `delivery.available:false` instead of throwing at the caller.
  const mainPrompt = () => {
    const value = lookup('sessionController')
    return typeof value?.prompt === 'function' ? value : undefined
  }
  const childPrompt = () => {
    const value = lookup('subagents')
    return typeof value?.prompt === 'function' ? value : undefined
  }

  async function workspaceOf(value) {
    const workspaceId = text(value, 'workspaceId', 200)
    let workspace
    try { workspace = registry()?.get?.(workspaceId) } catch { workspace = undefined }
    if (!workspace || typeof workspace !== 'object') throw fail('未知工作区；请先在 DSH 中打开该工作区。', 403)
    return {...workspace,id:workspaceId}
  }

  function labelOf(workspace) {
    const title = typeof workspace.title === 'string' && workspace.title.trim() ? workspace.title.trim() : workspace.id
    return title
  }

  async function requireMember(workspace, sessionId) {
    const sessionIds = Array.isArray(workspace.sessionIds) ? workspace.sessionIds : []
    if (!sessionIds.includes(sessionId)) {
      throw fail(`会话 ${sessionId} 不属于工作区「${labelOf(workspace)}」；只能绑定该工作区内的真实会话。`, 403)
    }
  }

  // Live agent first, then the live sessions service, then persisted headers.
  // A missing header leaves the caller to decide whether that is fatal; it is
  // never replaced by a guess.
  async function headerOf(sessionId) {
    let live
    try { live = agents()?.get?.(sessionId) } catch { live = undefined }
    const liveHeader = live?.header ?? live?.session?.header
    if (liveHeader) return { header: liveHeader, live }
    try {
      const session = sessions()?.get?.(sessionId)
      if (session?.header) return { header: session.header, live: live ?? null }
    } catch { /* ignore unavailable service */ }
    try {
      const stat = await persistence()?.stat?.(sessionId)
      if (stat?.header) return { header: stat.header, live: live ?? null }
    } catch { /* ignore unavailable service */ }
    return { header: null, live: live ?? null }
  }

  function requireMain(header, label) {
    if (!header) throw fail(`无法确认${label}会话的归属信息（宿主中查不到该会话的 header）；请选择当前可见的主会话。`, 403)
    if (header.parentSession) throw fail(`${label}必须是主会话，不能是成员子会话。`, 403)
    if (header.origin === 'subagent') throw fail(`${label}必须是主会话，不能是子代理会话。`, 403)
  }

  // Deliverability is derived from the SAME rule the write path enforces, and it
  // is reported truthfully instead of being assumed:
  //   main   -> no parentSession and origin !== 'subagent'; delivered through
  //             sessionController.prompt, which also resumes a cold session;
  //   child  -> a direct child of the bound project commander; delivered through
  //             subagents.prompt, which itself requires the parent Agent live.
  // Both shapes are still bindable (org-bind keeps the pre-existing main-session
  // rule for the project commander); only deliverability differs, and a caller
  // that wants a subagent-shaped commander must follow 方案 B and rebind.
  function mainDelivery(sessionId, header) {
    if (!header) {
      return {
        available: false, mechanism: null, parentSessionId: null, childSessionId: sessionId,
        reason: '无法确认该会话的归属信息（宿主中查不到 header），不能判定是否可投递。',
      }
    }
    if (header.parentSession || header.origin === 'subagent') {
      return {
        available: false, mechanism: null,
        parentSessionId: header.parentSession ?? null, childSessionId: sessionId,
        reason: '该会话不是可投递的主会话（存在父会话或来源为子代理）；宿主只允许向主会话直接投递，请按方案 B 重新绑定可投递的项目指挥官。',
      }
    }
    if (!mainPrompt()) {
      return {
        available: false, mechanism: null, parentSessionId: null, childSessionId: sessionId,
        reason: '宿主未提供 sessionController.prompt，无法向主会话投递指令。',
      }
    }
    return {
      available: true, mechanism: 'session-controller-prompt',
      parentSessionId: null, childSessionId: sessionId, reason: null,
    }
  }

  function roleDelivery(sessionId, header, commanderId) {
    if (!commanderId) {
      return {
        available: false, mechanism: null, parentSessionId: null, childSessionId: sessionId,
        reason: '该项目尚未绑定项目指挥官，无法判定角色成员的投递父会话。',
      }
    }
    if (!header) {
      return {
        available: false, mechanism: null, parentSessionId: commanderId, childSessionId: sessionId,
        reason: '无法确认该角色会话的归属信息（宿主中查不到 header），不能判定是否可投递。',
      }
    }
    if (header.parentSession !== commanderId) {
      return {
        available: false, mechanism: null, parentSessionId: commanderId, childSessionId: sessionId,
        reason: '该角色会话不是项目指挥官的直接子会话；宿主的 subagent 通道只能父→子投递，请重新绑定角色成员。',
      }
    }
    if (!childPrompt()) {
      return {
        available: false, mechanism: null, parentSessionId: commanderId, childSessionId: sessionId,
        reason: '宿主未提供 subagents.prompt，无法向角色成员投递指令。',
      }
    }
    return {
      available: true, mechanism: 'subagent-prompt',
      parentSessionId: commanderId, childSessionId: sessionId, reason: null,
    }
  }

  // `kind` selects the deliverability rule; `commanderId` is the bound project
  // commander that a role member must be a direct child of.
  async function describe(binding, kind = 'main', commanderId = null) {
    if (!binding) return null
    const { header, live } = await headerOf(binding.sessionId)
    const view = sessionView(live?.session ?? live)
    return {
      sessionId: binding.sessionId,
      declaredAt: binding.declaredAt??null,
      declaredBy: binding.declaredBy??null,
      source: binding.source??null,
      live: !!live,
      activity: live ? view.activity : 'inactive',
      header: {
        title: header?.title ?? null,
        cwd: header?.cwd ?? null,
        parentId: header?.parentSession ?? null,
      },
      delivery: kind === 'role' ? roleDelivery(binding.sessionId, header, commanderId) : mainDelivery(binding.sessionId, header),
    }
  }

  function projectOf(data, id) {
    return Object.hasOwn(data.projects, id) ? data.projects[id] : emptyProject()
  }

  function ensureProject(data, id) {
    if (!Object.hasOwn(data.projects, id)) {
      Object.defineProperty(data.projects, id, {
        value: emptyProject(), enumerable: true, writable: true, configurable: true,
      })
    }
    return data.projects[id]
  }

  function requireProfileRole(project, key) {
    const role = project.profile.roles.find(row => row.key === key)
    if (!role) {
      const available = project.profile.roles.map(row => `${row.key}（${row.label}）`).join('、')
      throw fail(`角色「${key}」不属于当前项目模板「${project.profile.label}」；当前可用角色：${available}。`, 409)
    }
    return role
  }

  function appendHistory(project, entry) {
    project.history.push(entry)
    if (project.history.length > HISTORY_LIMIT) project.history.splice(0, project.history.length - HISTORY_LIMIT)
    return entry
  }

  function makeBinding(sessionId, declaredBy) {
    return { sessionId, declaredAt: now(), declaredBy: declaredBy ?? null, source: 'manual' }
  }

  function remember(data, requestId, fingerprint, response) {
    Object.defineProperty(data.requests, requestId, {
      value: { fingerprint, at: now(), receiptVersion: RECEIPT_VERSION, response },
      enumerable: true, writable: true, configurable: true,
    })
    const keys = Object.keys(data.requests)
    for (const key of keys.slice(0, Math.max(0, keys.length - REQUEST_LIMIT))) delete data.requests[key]
  }

  // Same requestId with the same payload returns the stored response verbatim;
  // a different payload under an already used requestId is a conflict. A receipt
  // from an older format is refused instead of replayed: its stored response was
  // produced by an older shape (v1 has no `profile`), which must never reach a
  // caller after the migration.
  function replay(data, requestId, fingerprint) {
    if (!Object.hasOwn(data.requests, requestId)) return null
    const receipt = data.requests[requestId]
    if (receipt.receiptVersion !== RECEIPT_VERSION) {
      throw fail(`requestId「${requestId}」的回执来自旧版组织模型（迁移后旧回执已失效）；请更换新的 requestId 后重试。`, 409)
    }
    if (!receipt.response || typeof receipt.response !== 'object' || Array.isArray(receipt.response)) {
      throw fail(`requestId「${requestId}」的回执不完整（迁移后旧回执已失效）；请更换新的 requestId 后重试。`, 409)
    }
    if (receipt.fingerprint !== fingerprint) {
      throw fail('同一 requestId 已用于不同的组织请求；请更换 requestId 后重试。', 409,'IDEMPOTENCY_CONFLICT')
    }
    return receipt.response
  }

  function profileView(profile) {
    return {
      id: profile.id,
      label: profile.label,
      source: profile.source,
      roles: cloneRoles(profile.roles),
    }
  }

  // Dispatch idempotency ledger. Kept separate from `requests` on purpose: an
  // org-bind receipt and a dispatch receipt answer different calls, so a shared
  // namespace would let one shape be replayed for the other action.
  function rememberDispatch(data, requestId, fingerprint, response) {
    Object.defineProperty(data.dispatches, requestId, {
      value: { fingerprint, at: now(), response },
      enumerable: true, writable: true, configurable: true,
    })
    const keys = Object.keys(data.dispatches)
    for (const key of keys.slice(0, Math.max(0, keys.length - REQUEST_LIMIT))) delete data.dispatches[key]
  }

  function replayDispatch(data, requestId, fingerprint) {
    if (!Object.hasOwn(data.dispatches, requestId)) return null
    const receipt = data.dispatches[requestId]
    if (receipt.fingerprint !== fingerprint) {
      throw fail('同一 requestId 已用于不同的组织指令（目标/内容/声明人不同）；请更换 requestId 后重试。', 409)
    }
    return receipt.response
  }

  async function viewFor(data, workspace, readError, migrated, backupPath = null) {
    const project = projectOf(data, workspace.id)
    const roots=await authority.inspect(workspace.id)
    const commander=roots.bindings.find(b=>b.slot==='project-commander'&&b.scope===workspace.id)??null
    const overall=roots.bindings.find(b=>b.slot==='overall-commander'&&b.scope==='*')??null
    const rootView=async binding=>{
      if(!binding)return null
      const row={...await describe(binding,'main'),...binding,authority:'roots',legacy:false}
      try{await authority.bound({workspaceId:binding.workspaceId,sessionId:binding.sessionId,revision:binding.revision})}
      catch(error){row.delivery={...row.delivery,available:false,reason:error.message,code:error.code};row.unavailableReason=error.code}
      return row
    }
    const commanderView=await rootView(commander),overallView=await rootView(overall)
    // A role is deliverable only through its bound project commander, so the
    // commander id is resolved once and handed to every role description.
    const commanderId = commander?.sessionId ?? null
    const roles = {}
    for (const role of project.profile.roles) {
      const row=await describe(project.roles[role.key], 'role', commanderId)
      roles[role.key]=row?{...row,authority:'organization',legacy:false}:null
      if(row && !commander)roles[role.key].delivery={...row.delivery,available:false,reason:'ROLE_NOT_BOUND',code:'ROLE_NOT_BOUND'}
      else if(row && commanderView?.delivery?.available===false)roles[role.key].delivery={...row.delivery,available:false,
        reason:commanderView.delivery.reason,code:commanderView.delivery.code??'HOST_UNAVAILABLE'}
    }
    const result = {
      ok: true,
      workspaceId: workspace.id,
      org: {
        version: data.version,
        migratedFromV1: migrated === true,
        overallCommander: overallView,
        slotRevisions:roots.slotRevisions,
        legacyBindings:{overallCommander:data.overallCommander?{...await describe(data.overallCommander,'main'),authority:'legacy',legacy:true}:null,
          commander:project.commander?{...await describe(project.commander,'main'),authority:'legacy',legacy:true}:null},
        project: {
          workspaceId: workspace.id,
          profile: profileView(project.profile),
          rolePrompts:structuredClone(project.rolePrompts),
          rolePromptHistory:structuredClone(project.rolePromptHistory),
          commander: commanderView,
          roles,
          history: project.history.slice(-VIEW_HISTORY),
          historyCount: project.history.length,
        },
        history: data.history.slice(-VIEW_HISTORY),
      },
      errors: [],
    }
    if (readError) {
      result.error = readError
      const entry = { error: readError }
      if (backupPath) entry.backupPath = backupPath
      result.errors = [entry]
    }
    return result
  }

  async function view(workspaceId) {
    const workspace = await workspaceOf(workspaceId)
    const { data, error, migrated } = await store.read()
    const result = await viewFor(data, workspace, error, migrated)
    // Static, read-only catalog of the built-in templates for the UI layer. Only
    // the read action carries it: write responses stay lean, and an idempotency
    // receipt never embeds static metadata. Fresh clones every call, so mutating
    // the response can never alter the model that is written back.
    result.templates = templateCatalog()
    // Organization writes reserve an operation in the roots ledger. Unsettled ones are the
    // reason a panel can look frozen, so the read view lists them with the slot they tried to
    // write; the caller can reconcile (查证) or abandon (作废) each one.
    result.orgOperations = await orgOperations()
    return result
  }

  const unsettledStates = new Set(['reserved','dispatching','unknown'])
  async function orgOperations() {
    let rows = []
    try { rows = await authority.orgOperations() } catch { rows = [] }
    return (Array.isArray(rows) ? rows : []).map(operation => ({
      operationId: operation.operationId,
      action: operation.action,
      state: operation.state,
      slot: operation.input?.slot ?? null,
      workspaceId: operation.input?.workspaceId ?? null,
      sessionId: operation.sessionId ?? operation.input?.sessionId ?? null,
      expectedRevision: operation.input?.expectedRevision ?? null,
      createdAt: operation.createdAt ?? null,
      updatedAt: operation.updatedAt ?? null,
      error: operation.error ?? null,
      unsettled: unsettledStates.has(operation.state) && !operation.binding && !operation.revoked,
    }))
  }

  function requireWrite(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw fail('请求必须为 JSON 对象')
    if (body.confirmed !== true) throw fail('组织绑定是写操作，请明确确认（confirmed:true）后重试。')
    const requestId = text(body.requestId, 'requestId', 200)
    const kind = body.kind
    if (!ORG_KINDS.includes(kind)) throw fail(`绑定类型必须是 ${ORG_KINDS.join('、')} 之一。`)
    let role = null
    if (kind === 'role') {
      role = typeof body.role === 'string' ? body.role.trim() : ''
      if (!role) throw fail('角色 key 不能为空。')
    }
    const sessionId = text(body.sessionId, 'sessionId', 200)
    const workspaceId = text(body.workspaceId, 'workspaceId', 200)
    const declaredBy = typeof body.declaredBy === 'string' && body.declaredBy.trim()
      ? body.declaredBy.trim().slice(0, 200)
      : null
    return { requestId, kind, role, sessionId, workspaceId, declaredBy,
      ...(body.deliverIdentity===true?{deliverIdentity:true}:{}),
      ...(body.expectedRevision===undefined?{}:{expectedRevision:body.expectedRevision}),
      ...(body.bindingId===undefined?{}:{bindingId:body.bindingId}),
      ...(body.legacyOnly===undefined?{}:{legacyOnly:body.legacyOnly}) }
  }

  async function writeRoot(body,action) {
    const normalized=requireWrite(body),tell=normalized.deliverIdentity===true
    // The identity request is a delivery preference, not part of the authority write, so it
    // is kept out of the fingerprint: the same requestId replays the same binding.
    const {deliverIdentity:_ignored,...input}=normalized
    const slot=input.kind==='commander'?'project-commander':'overall-commander'
    if(!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0)throw fail('请刷新绑定并提供 expectedRevision',400,'INVALID_REVISION')
    const fingerprint=fingerprintOf({action,...input})
    const before=await store.read()
    const old=replay(before.data,input.requestId,fingerprint)
    if(old)return {...old,replayed:true}
    const beforeRoots=await authority.inspect(input.workspaceId)
    const priorBinding=beforeRoots.bindings.find(b=>b.slot===slot&&(slot==='overall-commander'||b.scope===input.workspaceId))
    const operationId=`org:${fingerprintOf({root:await realpath(root),workspaceId:input.workspaceId,requestId:input.requestId})}`
    const rootInput={operationId,workspaceId:input.workspaceId,slot,sessionId:input.sessionId,expectedRevision:input.expectedRevision,...(tell?{deliverIdentity:true}:{})}
    if(action==='org-unbind')rootInput.bindingId=text(input.bindingId,'bindingId',200)
    const result=await authority.orgWrite(action,input,rootInput)
    try {
      return await store.mutate(async(data,readError,migrated,context)=>{
        const previous=replay(data,input.requestId,fingerprint)
        if(previous)return {...previous,replayed:true}
        const workspace=await workspaceOf(input.workspaceId),project=ensureProject(data,workspace.id)
        const entry={at:now(),action:action==='org-bind'?(priorBinding?'rebind':'bind'):'unbind',kind:input.kind,sessionId:input.sessionId,declaredBy:input.declaredBy,
          authority:'roots',operationId,bindingId:(result.binding??result.revoked).bindingId,revision:(result.binding??result.revoked).revision}
        if(input.kind==='overall-commander')data.history.push(entry)
        else appendHistory(project,entry)
        // Old org commander pointers remain historical hints; only role addressing
        // is invalidated after an explicit change of commander authority.
        let cleared=0
        if(input.kind==='commander' && (action==='org-unbind'||priorBinding&&priorBinding.sessionId!==input.sessionId))for(const role of project.profile.roles){
          if(project.roles[role.key]){cleared++;project.roles[role.key]=null;appendHistory(project,{...entry,action:'unbind',kind:'role',role:role.key,reason:'commander-changed'})}
        }
        const response={...await viewFor(data,workspace,readError,migrated,context?.backupPath),changed:!result.replayed,replayed:result.replayed,entry,notice:cleared?'项目指挥官变更，已解绑旧指挥官下的角色。':null,
          rootOperationId:operationId,...result}
        remember(data,input.requestId,fingerprint,response)
        return response
      })
    }catch(error){
      throw Object.assign(fail('角色权限已变更，组织历史未写入；请按原 operationId 查证并以原 requestId 补记。',503,'ORG_HISTORY_UNAVAILABLE'),{operationId,rootResult:result,cause:error})
    }
  }

  async function bind(body) {
    const input = requireWrite(body)
    if(input.kind!=='role')return writeRoot(body,'org-bind')
    const fingerprint = fingerprintOf({
      action: 'org-bind',
      workspaceId: input.workspaceId,
      kind: input.kind,
      role: input.role,
      sessionId: input.sessionId,
      declaredBy: input.declaredBy,
    })
    return store.mutate(async (data, readError, migrated, context) => {
      const replayed = replay(data, input.requestId, fingerprint)
      if (replayed) return replayed
      const workspace = await workspaceOf(input.workspaceId)
      await requireMember(workspace, input.sessionId)
      const { header } = await headerOf(input.sessionId)
      let entry = null
      let changed = false
      let notice = null
      if (input.kind === 'overall-commander') {
        requireMain(header, '总指挥')
        const current = data.overallCommander
        if (current?.sessionId === input.sessionId) {
          notice = '该会话已经担任总指挥；未重复写入。'
        } else {
          data.overallCommander = makeBinding(input.sessionId, input.declaredBy)
          entry = {
            at: now(), action: current ? 'rebind' : 'bind', kind: 'overall-commander',
            role: null, sessionId: input.sessionId, declaredBy: input.declaredBy,
          }
          data.history.push(entry)
          if (data.history.length > HISTORY_LIMIT) data.history.splice(0, data.history.length - HISTORY_LIMIT)
          changed = true
        }
      } else if (input.kind === 'commander') {
        requireMain(header, '项目指挥官')
        const project = ensureProject(data, workspace.id)
        const current = project.commander
        if (current?.sessionId === input.sessionId) {
          notice = '该会话已经担任本项目指挥官；未重复写入。'
        } else {
          project.commander = makeBinding(input.sessionId, input.declaredBy)
          entry = appendHistory(project, {
            at: now(), action: current ? 'rebind' : 'bind', kind: 'commander',
            role: null, sessionId: input.sessionId, declaredBy: input.declaredBy,
          })
          changed = true
          const cleared = []
          for (const role of project.profile.roles) {
            if (!project.roles[role.key]) continue
            cleared.push(role)
            project.roles[role.key] = null
            appendHistory(project, {
              at: now(), action: 'unbind', kind: 'role', role: role.key,
              sessionId: null, declaredBy: input.declaredBy, reason: 'commander-changed',
            })
          }
          if (cleared.length) {
            notice = `项目指挥官变更，已解绑旧指挥官下的角色：${cleared.map(role => role.label).join('、')}。`
          }
        }
      } else {
        const project = ensureProject(data, workspace.id)
        const profileRole = requireProfileRole(project, input.role)
        const roots=await authority.inspect(workspace.id)
        const commander=roots.bindings.find(b=>b.slot==='project-commander'&&b.scope===workspace.id)
        if (!commander) {
          throw fail('该项目尚未绑定项目指挥官；请先绑定项目指挥官，再绑定角色成员。', 409)
        }
        if (!header) {
          throw fail('无法确认角色会话的归属信息（宿主中查不到该会话的 header）；请选择当前可见的会话。', 403)
        }
        await authority.bound({workspaceId:workspace.id,sessionId:commander.sessionId,revision:commander.revision},{requireModel:false})
        const descendants=await lookup('subagents')?.listDescendants?.(commander.sessionId)
        if (header.parentSession !== commander.sessionId || !descendants?.some(row=>row.kind==='child'&&row.id===input.sessionId&&row.parentId===commander.sessionId)) {
          throw fail('角色成员必须是项目指挥官的直接子会话；该会话的父会话与已绑定指挥官不一致。', 403)
        }
        const conflicts = project.profile.roles.filter(role =>
          role.key !== input.role && project.roles[role.key]?.sessionId === input.sessionId)
        if (conflicts.length) {
          throw fail(`同一会话不能同时担任同一项目的两个角色；该会话已担任${conflicts.map(role => role.label).join('、')}。`, 409)
        }
        const current = project.roles[input.role]
        if (current?.sessionId === input.sessionId) {
          notice = `该会话已经担任${profileRole.label}；未重复写入。`
        } else {
          project.roles[input.role] = makeBinding(input.sessionId, input.declaredBy)
          entry = appendHistory(project, {
            at: now(), action: current ? 'rebind' : 'bind', kind: 'role',
            role: input.role, sessionId: input.sessionId, declaredBy: input.declaredBy,
          })
          changed = true
        }
      }
      const viewResult = await viewFor(data, workspace, readError, migrated, context?.backupPath ?? null)
      const response = { ...viewResult, changed, entry, notice }
      remember(data, input.requestId, fingerprint, response)
      return response
    })
  }

  async function unbind(body) {
    const input = requireWrite(body)
    if(input.kind!=='role' && input.legacyOnly!==true)return writeRoot(body,'org-unbind')
    const fingerprint = fingerprintOf({
      action: 'org-unbind',
      workspaceId: input.workspaceId,
      kind: input.kind,
      role: input.role,
      sessionId: input.sessionId,
      declaredBy: input.declaredBy,
      legacyOnly:input.legacyOnly===true,
    })
    return store.mutate(async (data, readError, migrated, context) => {
      const replayed = replay(data, input.requestId, fingerprint)
      if (replayed) return replayed
      const workspace = await workspaceOf(input.workspaceId)
      let entry = null
      let changed = false
      let notice = null
      if (input.kind === 'overall-commander') {
        const current = data.overallCommander
        if (!current) {
          notice = '当前没有总指挥绑定，无需解绑。'
        } else if (current.sessionId !== input.sessionId) {
          throw fail('提供的 sessionId 不是当前绑定的总指挥；请核对后再解绑。', 409)
        } else {
          data.overallCommander = null
          entry = {
            at: now(), action: 'unbind', kind: 'overall-commander',
            role: null, sessionId: input.sessionId, declaredBy: input.declaredBy,
          }
          data.history.push(entry)
          if (data.history.length > HISTORY_LIMIT) data.history.splice(0, data.history.length - HISTORY_LIMIT)
          changed = true
        }
      } else if (input.kind === 'commander') {
        const project = projectOf(data, workspace.id)
        const current = project.commander
        if (!current) {
          notice = '当前没有项目指挥官绑定，无需解绑。'
        } else if (current.sessionId !== input.sessionId) {
          throw fail('提供的 sessionId 不是当前绑定的项目指挥官；请核对后再解绑。', 409)
        } else {
          project.commander = null
          entry = appendHistory(project, {
            at: now(), action: 'unbind', kind: 'commander',
            role: null, sessionId: input.sessionId, declaredBy: input.declaredBy,
          })
          changed = true
          const cleared = []
          for (const role of project.profile.roles) {
            if (!project.roles[role.key]) continue
            cleared.push(role)
            project.roles[role.key] = null
            appendHistory(project, {
              at: now(), action: 'unbind', kind: 'role', role: role.key,
              sessionId: null, declaredBy: input.declaredBy, reason: 'commander-changed',
            })
          }
          if (cleared.length) {
            notice = `项目指挥官已解绑，同时解绑其角色：${cleared.map(role => role.label).join('、')}。`
          }
        }
      } else {
        // Symmetric with org-bind: a project that was never persisted cannot
        // prove the role belongs to its profile, and a role outside the current
        // profile is refused. Only "this slot is legitimately empty" is an
        // idempotent no-op.
        if (!Object.hasOwn(data.projects, workspace.id)) {
          throw fail(`项目「${workspace.id}」尚未落盘（还没有已建立的组织模型），无法校验角色「${input.role}」是否属于当前模板；请先绑定项目指挥官并完成一次写入后再解绑。`, 409)
        }
        const project = data.projects[workspace.id]
        const profileRole = requireProfileRole(project, input.role)
        const current = project.roles[input.role]
        if (!current) {
          notice = `当前没有绑定${profileRole.label}，无需解绑。`
        } else if (current.sessionId !== input.sessionId) {
          throw fail(`提供的 sessionId 不是当前绑定的${profileRole.label}；请核对后再解绑。`, 409)
        } else {
          project.roles[input.role] = null
          entry = appendHistory(project, {
            at: now(), action: 'unbind', kind: 'role', role: input.role,
            sessionId: input.sessionId, declaredBy: input.declaredBy,
          })
          changed = true
        }
      }
      const viewResult = await viewFor(data, workspace, readError, migrated, context?.backupPath ?? null)
      const response = { ...viewResult, changed, entry, notice,
        ...(input.legacyOnly===true?{legacyOnly:true,rootsUnchanged:true}:{}) }
      remember(data, input.requestId, fingerprint, response)
      return response
    })
  }

  // Explicit project profile selection. Switching templates keeps bindings whose
  // key still exists, unbinds the disappeared slots with reason 'profile-changed',
  // and records one profile history entry.
  async function setProfile(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw fail('请求必须为 JSON 对象')
    if (body.confirmed !== true) throw fail('切换项目模板是写操作，请明确确认（confirmed:true）后重试。')
    const requestId = text(body.requestId, 'requestId', 200)
    const workspaceId = text(body.workspaceId, 'workspaceId', 200)
    const profileId = typeof body.profileId === 'string' ? body.profileId.trim() : ''
    if (!profileId) throw fail('profileId 不能为空。')
    const declaredBy = typeof body.declaredBy === 'string' && body.declaredBy.trim()
      ? body.declaredBy.trim().slice(0, 200)
      : null
    const next = buildProfile(profileId, body.roles)
    const supplied=Object.hasOwn(body,'rolePrompts')?rolePromptMap(body.rolePrompts,next):null
    const fingerprint = fingerprintOf({
      action: 'org-profile',
      workspaceId,
      profileId: next.id,
      roles: next.roles.map(role => ({ key: role.key, label: role.label, order: role.order })),
      declaredBy,
      ...(supplied!==null?{rolePrompts:supplied}:{}),
    })
    return store.mutate(async (data, readError, migrated, context) => {
      const replayed = replay(data, requestId, fingerprint)
      if (replayed) return supplied!==null?{...replayed,replayed:true}:replayed
      const workspace = await workspaceOf(workspaceId)
      const project = ensureProject(data, workspace.id)
      const previous = project.profile
      const nextPrompts=Object.fromEntries(Object.entries(project.rolePrompts).filter(([key])=>next.roles.some(role=>role.key===key)))
      if(supplied!==null)for(const [key,prompt] of Object.entries(supplied)){
        if(prompt.provenance?.targetOperationId!==undefined&&prompt.provenance.targetOperationId!==requestId&&fingerprintOf(prompt)!==fingerprintOf(project.rolePrompts[key]??null))throw fail('采用来源必须关联本次实际保存的 requestId。',409,'TARGET_OPERATION_MISMATCH')
        nextPrompts[key]=prompt
      }
      rolePromptMap(nextPrompts,next)
      let entry = null
      let changed = false
      let notice = null
      const unbound = []
      if (sameProfile(previous, next)&&fingerprintOf(project.rolePrompts)===fingerprintOf(nextPrompts)) {
        notice = '当前项目已使用该模板；未重复写入。'
      } else {
        const slots = {}
        for (const role of next.roles) slots[role.key] = project.roles[role.key] ?? null
        for (const role of previous.roles) {
          if (next.roles.some(row => row.key === role.key)) continue
          if(project.rolePrompts[role.key])project.rolePromptHistory.push({roleKey:role.key,prompt:structuredClone(project.rolePrompts[role.key]),retiredAt:now(),reason:'profile-role-removed',authority:'history'})
          const previousBinding = project.roles[role.key]
          if (!previousBinding) continue
          unbound.push({ key: role.key, label: role.label, sessionId: previousBinding.sessionId })
          appendHistory(project, {
            at: now(), action: 'unbind', kind: 'role', role: role.key,
            sessionId: previousBinding.sessionId, declaredBy, reason: 'profile-changed',
          })
        }
        project.profile = next
        project.roles = slots
        project.rolePrompts = nextPrompts
        project.rolePromptHistory=project.rolePromptHistory.slice(-50)
        entry = appendHistory(project, {
          at: now(), action: 'profile', kind: 'profile', role: null, sessionId: null,
          declaredBy, profileId: next.id, fromProfileId: previous.id, reason: 'profile-selected',
          requestId,
        })
        changed = true
        if (unbound.length) {
          notice = `已切换为「${next.label}」；以下角色不在新模板中，已解绑：${unbound.map(row => row.label).join('、')}。`
        } else {
          notice = `已切换为「${next.label}」。`
        }
      }
      const viewResult = await viewFor(data, workspace, readError, migrated, context?.backupPath ?? null)
      const response = { ...viewResult, changed, entry, unbound, notice,requestId,...(supplied!==null?{replayed:false}:{}) }
      remember(data, requestId, fingerprint, response)
      return response
    })
  }

  // Organization supplies profile/role addressing only. Every actual HTTP
  // delivery delegates to the shared durable dispatcher. Historical dispatches
  // stay untouched in org.json and are never used to authorize a new command.
  async function dispatch(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw fail('请求必须为 JSON 对象')
    if (body.confirmed !== true) throw fail('下发组织指令是写操作，请明确确认（confirmed:true）后重试。',400,'CONFIRM_REQUIRED')
    text(body.requestId,'requestId',200);text(body.text,'指令内容',30000)
    const workspace=await workspaceOf(body.workspaceId)
    const {data,error}=await store.read()
    if(error && body.target && body.target!=='commander')throw fail(`组织数据不可用，已拒绝角色寻址：${error}`,409,'ORG_ROLE_NOT_BOUND')
    if(typeof dispatchTask!=='function')throw fail('统一下发服务不可用，已拒绝直接宿主投递',503,'DELIVERY_UNAVAILABLE')
    return dispatchTask({...body,workspaceId:workspace.id},projectOf(data,workspace.id))
  }

  // Recovery entries for organization writes. They never create a session and never change a
  // binding: reconcile only reads the slot the write targeted and records the verdict,
  // abandon only retires a local attempt that can never settle.
  async function reconcileOperation(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw fail('请求必须为 JSON 对象')
    if (body.confirmed !== true) throw fail('查证会把结论写回操作记录，请明确确认（confirmed:true）后重试。',400,'CONFIRM_REQUIRED')
    const operationId = text(body.operationId,'operationId',200)
    const inspected = await authority.orgReconcile(operationId)
    const operation = inspected?.operation ?? null
    if (!operation) fail('OPERATION_NOT_FOUND',404)
    return {ok:true,operationId,operation,reconciled:true}
  }

  async function abandonOperation(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw fail('请求必须为 JSON 对象')
    if (body.confirmed !== true) throw fail('作废是写操作，请明确确认（confirmed:true）后重试。',400,'CONFIRM_REQUIRED')
    const operationId = text(body.operationId,'operationId',200)
    const reason = typeof body.reason === 'string' && body.reason.trim() ? body.reason.trim().slice(0,500) : null
    const result = await authority.orgAbandon(operationId)
    return {ok:true,operationId,reason,...result}
  }

  async function request(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw fail('请求必须为 JSON 对象')
    if (body.action === 'org') return view(body.workspaceId)
    if (body.action === 'org-bind') return bind(body)
    if (body.action === 'org-unbind') return unbind(body)
    if (body.action === 'org-profile') return setProfile(body)
    if (body.action === 'org-dispatch') return dispatch(body)
    if (body.action === 'org-reconcile') return reconcileOperation(body)
    if (body.action === 'org-abandon') return abandonOperation(body)
    throw fail('不支持的组织操作。')
  }

  return { request, view, bind, unbind, setProfile, dispatch, store, roles: ORG_ROLES }
}
