import { fail } from './core.js'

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
export const HISTORY_LIMIT = 500
// Receipts written by this format carry an explicit `receiptVersion`. A receipt
// from an older format (a v1 file, or a file whose receipts predate versioning)
// is NEVER replayed: it is refused with 409, so a caller can never receive a
// stale response shape after the v1 -> v2 migration.
export const RECEIPT_VERSION = 2

const HISTORY_ACTIONS = ['bind', 'rebind', 'unbind', 'profile', 'migrate']
const HISTORY_KINDS = ['overall-commander', 'commander', 'role', 'profile']

function now() { return new Date().toISOString() }
function charLength(value) { return [...value].length }
export function cloneRoles(roles) { return roles.map(role => ({ key: role.key, label: role.label, order: role.order })) }

// Read-only catalog for the UI layer: the built-in templates with their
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

export function defaultProfile() {
  const template = ORG_TEMPLATES.dev
  return { id: template.id, label: template.label, roles: cloneRoles(template.roles), source: 'default' }
}

export function templateProfile(id) {
  const template = ORG_TEMPLATES[id]
  return { id: template.id, label: template.label, roles: cloneRoles(template.roles), source: 'template' }
}

export function roleSlots(profile) {
  const slots = {}
  for (const role of profile.roles) slots[role.key] = null
  return slots
}

export function emptyProject() {
  const profile = defaultProfile()
  return { profile, commander: null, roles: roleSlots(profile), rolePrompts: {}, rolePromptHistory: [], history: [] }
}

export function emptyModel() {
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

function promptObject(value, keys) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !keys.includes(key))) {
    throw fail('角色提示词字段不合法。', 400, 'ROLE_PROMPT_INVALID')
  }
}

export function validateRolePrompt(value, key) {
  promptObject(value, ['roleKey', 'responsibilities', 'inputs', 'artifacts', 'reporting', 'constraints', 'provenance'])
  const validString = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max
  if (value.roleKey !== key) throw fail('角色提示词 key 不匹配。', 400, 'ROLE_PROMPT_INVALID')
  for (const field of ['responsibilities', 'inputs', 'artifacts', 'constraints']) {
    if (!Array.isArray(value[field]) || value[field].length > 20 || value[field].some(v => typeof v !== 'string' || v.length > 30000)) {
      throw fail('角色提示词列表超限或不合法。', 400, 'ROLE_PROMPT_INVALID')
    }
  }
  promptObject(value.reporting, ['to', 'cadence'])
  if (!validString(value.reporting.to, 200) || !validString(value.reporting.cadence, 200)) {
    throw fail('角色汇报对象和周期必须明确。', 400, 'ROLE_PROMPT_INVALID')
  }
  if (value.provenance !== undefined) {
    const p = value.provenance
    promptObject(p, ['draftRequestId', 'kind', 'modelRoute', 'generatedAt', 'adoptedAt', 'targetOperationId'])
    const stamp = v => typeof v === 'string' && v.length <= 50 && /^\d{4}-\d\d-\d\dT/.test(v) && Number.isFinite(Date.parse(v))
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(p.draftRequestId) || p.kind !== 'role-prompt' || !validString(p.modelRoute, 200) || !stamp(p.generatedAt) || !stamp(p.adoptedAt) || Date.parse(p.adoptedAt) < Date.parse(p.generatedAt) || (p.targetOperationId !== undefined && !validString(p.targetOperationId, 200))) {
      throw fail('角色草稿来源不合法。', 400, 'ROLE_PROMPT_INVALID')
    }
  }
  if (Buffer.byteLength(JSON.stringify(value)) > 60000) throw fail('角色提示词过大。', 413, 'ROLE_PROMPT_TOO_LARGE')
  return structuredClone(value)
}

export function rolePromptMap(value, profile) {
  promptObject(value, profile.roles.map(role => role.key))
  const result = Object.fromEntries(Object.entries(value).map(([key, prompt]) => [key, validateRolePrompt(prompt, key)]))
  if (Buffer.byteLength(JSON.stringify(result)) > 300000) throw fail('角色提示词映射过大。', 413, 'ROLE_PROMPT_TOO_LARGE')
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
  if (typeof value.requestId === 'string' && value.requestId.length <= 200) entry.requestId = value.requestId
  return entry
}

function normalizeProject(value, migrated) {
  const project = { profile: normalizeProfile(value?.profile, migrated), commander: null, roles: {}, rolePrompts: {}, rolePromptHistory: [], history: [] }
  project.roles = roleSlots(project.profile)
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    project.commander = normalizeBinding(value.commander)
    const roles = value.roles && typeof value.roles === 'object' && !Array.isArray(value.roles) ? value.roles : {}
    for (const role of project.profile.roles) project.roles[role.key] = normalizeBinding(roles[role.key])
    if (value.rolePrompts !== undefined) project.rolePrompts = rolePromptMap(value.rolePrompts, project.profile)
    if (Array.isArray(value.rolePromptHistory)) {
      project.rolePromptHistory = value.rolePromptHistory.slice(-50).map(entry => {
        if (!entry || !ROLE_KEY_PATTERN.test(entry.roleKey) || typeof entry.retiredAt !== 'string') {
          throw fail('角色提示词历史不可读取。', 409, 'ROLE_PROMPT_INVALID')
        }
        return { roleKey: entry.roleKey, prompt: validateRolePrompt(entry.prompt, entry.roleKey), retiredAt: entry.retiredAt, reason: 'profile-role-removed', authority: 'history' }
      })
    }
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
export function normalizeModel(raw) {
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
