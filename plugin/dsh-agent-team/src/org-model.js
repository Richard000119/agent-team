import { readFile, writeFile, mkdir, rename, copyFile, realpath, constants as fsConstants } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID, createHash } from 'node:crypto'
import { fail, text, sessionView } from './core.js'
import { createRootAuthority } from './root-authority.js'
import {
  ORG_ROLES,
  ORG_KINDS,
  HISTORY_LIMIT,
  RECEIPT_VERSION,
  cloneRoles,
  templateCatalog,
  emptyProject,
  emptyModel,
  buildProfile,
  sameProfile,
  rolePromptMap,
  normalizeModel,
} from './org-profiles.js'

export {
  ORG_TEMPLATES,
  ORG_PROFILE_IDS,
  ORG_ROLES,
  ORG_ROLE_LABELS,
  ORG_KINDS,
  templateCatalog,
  buildProfile,
  sameProfile,
} from './org-profiles.js'

const REQUEST_LIMIT = 200
const VIEW_HISTORY = 50
// A damaged file is copied aside before any write. `copyFile` never overwrites an
// existing backup, so a same-millisecond name collision walks these suffixes.
const CORRUPT_BACKUP_ATTEMPTS = 20

function now() { return new Date().toISOString() }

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
