import { createDraftWorkbench, recordDraftOperation } from './draft-editor.js'
import { createDraftEditor, reduceDraftEditor } from './draft-editor-state.js'
import { buildMemberTopology, buildIdentifiedOrgTree } from './member-topology.js'
import { createTopologyPanel } from './topology-panel.js'
import { buildTaskDependencyTree } from './task-tree.js'
import { roleBindingPreview, rootOperationUncertain, roleCandidatePending, bindingReceiptMatches, renderRoleBindingForm, missingOperationRecord } from './role-binding-form.js'
import { sessionPickerReason, sessionPickerErrorText, renderSessionPicker } from './session-picker.js'
import { createDispatchWorkbench } from './dispatch-form.js'
import { createOrgBindingWorkbench, workbenchApiError } from './org-binding-form.js'
import { applyBatchDraftResult, batchDraftKey, batchDraftParse, batchDraftState, batchDraftTemplate, nextBatchDraft } from './batch-draft.js'
import { createBatchBoardPanel } from './batch-board-panel.js'
import { createP0WorkbenchPanel } from './p0-workbench-panel.js'
import { createModelDispatchPanel } from './model-dispatch-panel.js'
import { createRecoveryCenterPanel } from './recovery-center-panel.js'
/* Dependency-free desktop workbench client. React is supplied by the host. */
const API = '/api/agent-team'
// The model dispatch contract has its own exact route. It is never reached through
// the legacy command / agent-message / context-save surface.
const MODEL_API = '/api/agent-team/model-dispatch'
const AI_DRAFT_API = '/api/agent-team/ai-draft'
async function draftApi(body) {
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),75000)
  try {
    const response=await fetch(AI_DRAFT_API,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({contractVersion:1,...body}),signal:controller.signal})
    const payload=await response.json()
    if(!response.ok||payload.ok===false)throw workbenchApiError(payload,response.status)
    return payload.data??payload
  } finally {clearTimeout(timer)}
}
const SESSION_LINK_API = '/api/agent-team/session-link'
const MODEL_ERROR_CODES = ['CHOICE_REQUIRED', 'INVALID_ACTION', 'UNKNOWN_FIELD', 'MISSING_FIELD', 'REQUEST_ID_REQUIRED', 'CONFIRM_REQUIRED', 'OWNER_REQUIRED', 'ROUTE_NOT_ALLOWED', 'PREVIEW_NOT_FOUND', 'DISPATCH_NOT_FOUND', 'SOURCE_OR_TEMPLATE_CHANGED', 'PREVIEW_HASH_MISMATCH', 'REQUEST_ID_CONFLICT', 'PENDING_DISPATCH_EXISTS', 'DISPATCH_DISABLED', 'BACKEND_UNAVAILABLE', 'DISPATCH_UNAVAILABLE', 'MODEL_SERVICES_UNAVAILABLE', 'TASK_BINDING_UNAVAILABLE']
const MODEL_ERROR_TEXT = {
  BINDING_STALE: '指挥绑定已变化，旧预览已停用；请重新准备并人工确认。',
  ROOT_REQUIRED: '请选择真实普通根会话。',
  WORKSPACE_FORBIDDEN: '当前会话无权操作此工作区。',
  MANAGEMENT_FORBIDDEN: '当前身份无权分派。',
  SESSION_ARCHIVED: '会话已归档，请重新选择。',
  SESSION_NOT_FOUND: '会话不存在，请重新选择。',
  CHOICE_REQUIRED: '必须显式选择一个可用模型；本期不支持继承父/主模型，也不回落默认模型。',
  INVALID_ACTION: '不支持的动作。',
  UNKNOWN_FIELD: '请求包含不被允许的字段。',
  MISSING_FIELD: '请求缺少必填字段。',
  REQUEST_ID_REQUIRED: '缺少请求标识。',
  CONFIRM_REQUIRED: '必须明确确认后才会下发。',
  OWNER_REQUIRED: '当前会话不是该工作区的授权所有者，服务端拒绝了该请求。',
  ROLE_NOT_BOUND: '当前根会话不是该工作区已绑定的项目指挥/总指挥；请先在「创建·绑定指挥」绑定它，或在 Agent 页切到已绑定的指挥会话。',
  ROUTE_NOT_ALLOWED: '所选模型不在允许清单与运行目录的交集内。',
  PREVIEW_NOT_FOUND: '预览不存在或已过期。',
  DISPATCH_NOT_FOUND: '分派记录不存在。',
  SOURCE_OR_TEMPLATE_CHANGED: '任务来源或正文模板已变化，必须重新准备预览。',
  PREVIEW_HASH_MISMATCH: '预览校验值不一致，必须重新准备预览。',
  REQUEST_ID_CONFLICT: '同一请求标识已用于不同的载荷。',
  PENDING_DISPATCH_EXISTS: '该任务已存在未完成的分派，不会再次创建。',
  DISPATCH_DISABLED: '模型分派未启用。',
  BACKEND_UNAVAILABLE: '宿主分派后端不可用。',
  DISPATCH_UNAVAILABLE: '模型分派服务不可用。',
  MODEL_SERVICES_UNAVAILABLE: '宿主模型服务不可用。',
  TASK_BINDING_UNAVAILABLE: '任务绑定不可用，无法构造任务引用。',
  UNREAD_RELAYS_PENDING: '指挥会话有刚到达的下游回执尚未消化，已拦截过时派发并返回最新回执与任务板快照。',
  BOARD_SNAPSHOT_STALE: '任务板快照已过期（其他角色已推进或修复），请刷新核对最新状态后再决定是否派发。',
  TASK_ALREADY_COMPLETED: '该任务已完成（completed），已拦截重复派发。',
  TASK_CANCELLED: '该任务已取消（cancelled），已拦截重复派发。',
}
MODEL_ERROR_CODES.push('BINDING_STALE','ROLE_NOT_BOUND','ROOT_REQUIRED','WORKSPACE_FORBIDDEN','MANAGEMENT_FORBIDDEN','SESSION_ARCHIVED','SESSION_NOT_FOUND',
  'MODEL_REQUIRED','MODEL_SELECTION_UNKNOWN','MODEL_STATE_UNKNOWN','PARENT_NOT_LIVE','DEPTH_UNAVAILABLE','TASK_NOT_FOUND','HOST_UNAVAILABLE')
Object.assign(MODEL_ERROR_TEXT,{
  MODEL_REQUIRED:'该指挥会话还没有确认模型，服务端拒绝下发；请在下方选择模型后再下发。',
  MODEL_SELECTION_UNKNOWN:'会话的模型选择无法核实（日志与请求不一致），请重新选择模型。',
  MODEL_STATE_UNKNOWN:'无法判定该会话的模型状态，请重新选择模型。',
  PARENT_NOT_LIVE:'父会话未在运行，无法按子代理通道下发；请用主会话通道或先恢复父会话。',
  DEPTH_UNAVAILABLE:'当前下属层级不可用，请改用直接下属。',
  TASK_NOT_FOUND:'任务不存在或账本不可读。',
  HOST_UNAVAILABLE:'宿主服务不可用。',
})
const STATES = [
  ['pending', '待分派'], ['in_progress', '执行中'], ['blocked', '阻塞'],
  ['review', '待审核'], ['completed', '已完成'], ['cancelled', '已取消'],
]
const EMPTY_LIST = Object.freeze({ byId: {} })
const PREFERENCE_KEY = 'dsh-agent-team.manager.v1'
const preference = () => { try { return JSON.parse(globalThis.localStorage?.getItem(PREFERENCE_KEY) || '{}') || {} } catch { return {} } }
const remember = (mode, workspaceId) => { try { globalThis.localStorage?.setItem(PREFERENCE_KEY, JSON.stringify({ mode, workspaceId })) } catch { /* storage may be unavailable */ } }
const KINDS = [['decision', '待决策'], ['review', '待验收'], ['blocked', '阻塞'], ['data', '数据异常']]
const openAttention = item => item && (!item.status || item.status === 'open')
const attentionKey = item => JSON.stringify([item.workspaceId, item.source, item.id])
function overviewAttention(data) {
  const rows = new Map()
  for (const project of array(data?.projects)) for (const item of array(project.attention)) {
    const row = { ...item, workspaceId: item.workspaceId || project.id }
    if (openAttention(row)) rows.set(attentionKey(row), row)
  }
  for (const item of array(data?.attention)) if (openAttention(item)) rows.set(attentionKey(item), item)
  return [...rows.values()]
}
const asText = value => typeof value === 'string' ? value : value == null ? '' : JSON.stringify(value, null, 2)
const array = value => Array.isArray(value) ? value : []
const normalizePath = value => String(value || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
const timeZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone } catch { return undefined } }
const requestId = () => globalThis.crypto?.randomUUID?.() || `atw-${Date.now()}-${Math.random().toString(36).slice(2)}`
const date = value => { if (!value) return '暂无时间'; const d = new Date(value); return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleString() }
const activityLabel = value => ({ running: '运行中', idle: '空闲', inactive: '非运行（不代表完成）', unknown: '状态未知' }[value] || '状态未知')
const slotName = slot => { const text = String(slot || ''); if (text === 'overall-commander') return '总指挥'; if (text === 'project-commander') return '项目指挥'; if (text.startsWith('role:')) return '角色：' + text.slice(5); return text || '未绑定' }
const sessionTitle = row => [row.title, row.displayTitle].find(title => title && title !== row.id && title !== row.sessionId)
const sessionIdentity = row => row.binding?.slot ? slotName(row.binding.slot) : row.parentId ? '团队成员' : '未绑定会话'
const sessionName = row => [sessionIdentity(row), sessionTitle(row)].filter(Boolean).join(' · ')
const UI_REASONS = {
  HOST_UNAVAILABLE:['宿主服务不可用，无法操作会话','重新检测；保留会话快照'],
  MODEL_SERVICES_UNAVAILABLE:['模型服务不可用，无法选模或生成','查看模型配置；手工编辑仍可继续'],
  CREATE_UNAVAILABLE:['当前无法创建会话','改用核对已有会话'],
  DELIVERY_UNAVAILABLE:['投递通道不可用，暂不能发送','重新检测；草稿保留'],
  STORAGE_UNAVAILABLE:['本地绑定/消息数据不可用','保留原请求，修复存储后重新检测'],
  TRACKER_ABSENT:['此工作区缺少任务账本运行文件','启用团队协作或查看安装说明'],
  PYTHON_UNAVAILABLE:['未找到可用 Python，账本功能不可用','检查环境配置；观察功能不受影响'],
  WORKSPACE_NOT_INITIALIZED:['此工作区尚未启用团队协作','启用团队协作；仍可只读查看'],
  ROOT_NOT_WRITABLE:['工作区目录不可写','检查目录权限后重新检测'],
  OUTCOME_SUBSCRIPTION_UNAVAILABLE:['结局订阅不可用，执行结果只能停在「未核实」','不代表命令没有执行；可查账本口径'],
  AI_DRAFT_DISABLED:['AI 草稿功能未启用','手工编辑完整可用'],
  MODEL_CATALOG_UNAVAILABLE:['模型目录不可用，无法列出可选模型','重新检测，不填写虚构模型'],
  WORKSPACE_FORBIDDEN:['工作区不可访问或未授权','核对注册表和目录权限'],
  PATH_FORBIDDEN:['路径不符合安全策略（链接/越界）','核对具体路径与原因'],
  MAPPING_NOT_FOUND:['项目身份映射不存在，身份未知','查看启用/迁移说明，不猜测身份'],
  MAPPING_UNREADABLE:['项目身份映射损坏，身份未知','查看修复/迁移说明；历史仍可查'],
  IDENTITY_UNKNOWN:['身份未知','展开来源证据核对缺失字段'],
  DISPOSED:['会话已失效','重新选择会话；旧记录保留'],
}
const uiReason = code => UI_REASONS[code] ? code+'：'+UI_REASONS[code].join('；') : String(code || '原因未知，请重新检测')
const uiFailure = error => [error?.code || error?.detail?.code,error?.status?'HTTP '+error.status:null,error?.message || String(error)].filter(Boolean).join(' · ')
const recentSession = (row,now) => { const at=Date.parse(row.lastEventTime); return Number.isFinite(at)&&now-at<=15*60*1000&&now-at>=-60000 }
// Runtime command outcomes (V07-CMD-002). These are WITNESSED verdicts from the
// read-only `action:command-outcome` route (src/command-outcome.js:565-601,
// describe()), never ledger claims: the ledger record keeps
// `outcome.status:'unverified'` forever (src/manager-store.js:17). `unknown` is a
// first-class value and is never rendered as success; `truncated` really was cut
// off and is never folded into success either. `pending` is only a forward-
// compatible label for a host that reports an open turn — it is never inferred.
const OUTCOME_BADGES = Object.freeze({
  succeeded: ['成功', 'atw-outcome-succeeded'],
  interrupted: ['中断', 'atw-outcome-interrupted'],
  failed: ['失败', 'atw-outcome-failed'],
  truncated: ['截断', 'atw-outcome-truncated'],
  unknown: ['未验证', 'atw-outcome-unknown'],
  pending: ['待定', 'atw-outcome-pending'],
})
// Reason codes are the backend's: four non-terminal codes plus
// `subscription-unavailable` from deriveOutcome(), and the turn/end reason kinds.
const OUTCOME_REASON_TEXT = Object.freeze({
  'awaiting-claim': '指令尚未被成员领取，没有可归因的 turn',
  'delivered-not-claimed': '已投递到成员收件箱，但成员尚未领取',
  'claim-timeout': '超过领取时限仍未被领取',
  'claimed-without-terminal-event': '成员已领取，但未观测到该 turn 的结束事件',
  'subscription-unavailable': '宿主未提供事件订阅，结局归因不可用',
  completed: '宿主报告 turn 正常结束（completed）',
  aborted: '宿主报告 turn 被中止（aborted）',
  interrupted: '宿主报告 turn 被中断（interrupted）',
  error: '宿主报告 turn 以错误结束（error）',
  blocked: '宿主报告 turn 被阻塞（blocked）',
  'max-tokens': '宿主报告 token 上限截断，工作被截断（max-tokens）',
  forked: '宿主报告 turn 以 fork 结束，无完成含义（forked）',
})
const outcomeKey = value => typeof value === 'string' && Object.hasOwn(OUTCOME_BADGES, value) ? value : 'unknown'
// Fold one or more read-only `command-outcome` responses into lookups. Ledger
// commands are per workspace (src/index.js:163-189), so the page may read several;
// `requestId` is the durable join key and `commandId` the ledger join key. A
// response row without `resolved` (no runtime record) stays absent so the UI can
// say "未观测到运行时记录" instead of inventing a verdict.
function mergeCommandOutcomes(responses, at) {
  const byCommandId = new Map(), byRequestId = new Map(), errors = []
  let subscription = null, stats = null, observed = 0
  for (const response of array(responses)) {
    if (!response || typeof response !== 'object') continue
    const found = response.subscription && typeof response.subscription === 'object' ? response.subscription : null
    // One shared store backs every workspace; if any read reports the subscription
    // as unavailable the page must say so rather than imply "no outcome = no run".
    if (found && (!subscription || (found.available === false && subscription.available !== false))) subscription = found
    if (!stats && response.stats && typeof response.stats === 'object') stats = response.stats
    for (const error of array(response.errors)) errors.push(error)
    for (const row of array(response.commands)) {
      const resolved = row && typeof row === 'object' && row.resolved && typeof row.resolved === 'object' ? row.resolved : null
      if (!resolved) continue
      const commandId = typeof row.commandId === 'string' && row.commandId ? row.commandId : (typeof resolved.commandId === 'string' && resolved.commandId ? resolved.commandId : null)
      const record = commandId ? { ...resolved, commandId } : resolved
      if (commandId) byCommandId.set(commandId, record)
      if (typeof record.requestId === 'string' && record.requestId) byRequestId.set(record.requestId, record)
      observed++
    }
    // `records` also carries verdicts for commands outside the bounded ledger slice;
    // it must never overwrite a `commands[].resolved` verdict that was already read.
    for (const record of array(response.records)) {
      if (!record || typeof record !== 'object') continue
      if (typeof record.commandId === 'string' && record.commandId && !byCommandId.has(record.commandId)) byCommandId.set(record.commandId, record)
      if (typeof record.requestId === 'string' && record.requestId && !byRequestId.has(record.requestId)) byRequestId.set(record.requestId, record)
    }
  }
  return { at, byCommandId, byRequestId, subscription, stats, observed, errors }
}
async function api(body, signal) {
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal?.addEventListener('abort', abort, { once: true })
  if (signal?.aborted) controller.abort()
  const timer = setTimeout(abort, 30000)
  try {
    const response = await fetch(API, { method: body ? 'POST' : 'GET', headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined, signal: controller.signal })
    let data
    try { data = await response.json() } catch { throw new Error(`服务未返回 JSON（HTTP ${response.status}）`) }
    if (!response.ok || data?.ok === false) throw workbenchApiError(data,response.status)
    return data
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort) }
}
// Model dispatch uses the exact model-dispatch route only. A rejected request keeps
// its own code; it is never rewritten into a success and never retried silently.
async function modelApi(body, signal) {
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal?.addEventListener('abort', abort, { once: true })
  if (signal?.aborted) controller.abort()
  const timer = setTimeout(abort, 30000)
  try {
    const response = await fetch(MODEL_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: controller.signal })
    let data
    try { data = await response.json() } catch { throw Object.assign(new Error(`服务未返回 JSON（HTTP ${response.status}）`), { code: 'DISPATCH_UNAVAILABLE', status: response.status }) }
    if (!response.ok || data?.ok === false) {
      const code = typeof data?.error?.code === 'string' && MODEL_ERROR_CODES.includes(data.error.code) ? data.error.code : 'DISPATCH_UNAVAILABLE'
      const error = new Error(data?.error?.message ? `${code}：${data.error.message}` : code)
      error.code = code
      error.detail = data?.error
      error.status = response.status
      error.dispatchId = data?.error?.dispatchId || null
      throw error
    }
    return data?.data
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort) }
}
async function collaborationApi(body, signal) {
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal?.addEventListener('abort', abort, { once: true })
  if (signal?.aborted) controller.abort()
  const timer = setTimeout(abort, 30000)
  try {
    const response = await fetch(SESSION_LINK_API, { method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify({ contractVersion: 1, ...body }) : undefined, signal: controller.signal })
    const result = await response.json()
    if (!response.ok || result?.ok !== true) throw Object.assign(new Error(result?.error?.message || `HTTP ${response.status}`), { code: result?.error?.code, status: response.status, currentRevision: result?.error?.currentRevision })
    return result.data
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort) }
}
const MANAGER_CSS = `
.atw-mini-badge{font-size:12px;padding:2px 5px;border-radius:4px;background:var(--atw-bg);border:1px solid var(--atw-line);white-space:nowrap}
.atw-manager-pane{background:var(--atw-card);border:1px solid var(--atw-line);border-radius:8px;padding:16px;min-width:0}.atw-manager-pane>h3{margin-bottom:10px}
.atw-link{border:0!important;padding:0!important;background:transparent!important;color:var(--atw-accent-text)!important;text-align:left;text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:3px;white-space:normal;overflow-wrap:anywhere}.atw-link:hover{text-decoration-thickness:2px}
.atw-clip{display:block;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.atw-session-row{padding:12px 0;border-top:1px solid var(--atw-line)}.atw-session-row:first-child{border-top:0}
.atw-banner.atw-warning{--atw-text:#7a5200;--atw-muted:#725214;border-color:#d3a13f;background:#fff8e7;color:var(--atw-text)}
.atw-outcome-badge{display:inline-block;font-size:12px;font-weight:700;line-height:1.6;padding:1px 8px;border-radius:999px;border:1px solid var(--atw-line);background:var(--atw-bg);white-space:nowrap;letter-spacing:.2px}
.atw-outcome-succeeded{color:#0b6b3a;background:#e5f6ec;border-color:#8ec9a6}
.atw-outcome-interrupted{color:#7a4a00;background:#fdf1dc;border-color:#e3b871}
.atw-outcome-failed{color:#9c1c1c;background:#fdeaea;border-color:#ecaaaa}
.atw-outcome-truncated{color:#5d2a8a;background:#f3e9fc;border-color:#c4a4e6}
.atw-outcome-unknown{color:#45525c;background:#eef1f4;border-color:#c0cad1}
.atw-outcome-pending{color:#14506e;background:#e6f1f9;border-color:#a3c6df}
.atw-outcome-evidence{overflow-wrap:anywhere}
.atw-agent-route{display:flex;gap:6px;align-items:baseline;flex-wrap:wrap}
.atw-agent-route code{font-size:12px;background:var(--atw-bg);border:1px solid var(--atw-line);border-radius:5px;padding:1px 6px;overflow-wrap:anywhere}
.atw-recovery-panel{margin:0 0 14px;padding:14px 16px;background:var(--atw-card);border:1px solid var(--atw-line);border-radius:12px;box-shadow:0 2px 8px rgba(0,0,0,.03)}
.atw-recovery-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px}
.atw-recovery-head h2{font-size:14.5px;font-weight:700}
.atw-recovery-tabs{display:flex;gap:4px;flex-wrap:wrap;padding:3px;border-radius:9px;background:color-mix(in srgb,var(--atw-line) 26%,var(--atw-bg));width:max-content;max-width:100%}
.atw-recovery-empty{margin-top:10px;padding:14px;border:1px dashed var(--atw-line);border-radius:9px;color:var(--atw-muted);font-size:12.5px;text-align:center}
.atw-recovery-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:10px;margin-top:10px}
.atw-recovery-card{border:1px solid var(--atw-line);border-left:3px solid var(--atw-accent);border-radius:9px;padding:11px 13px;background:color-mix(in srgb,var(--atw-card) 85%,var(--atw-bg));display:flex;flex-direction:column;gap:8px;min-width:0}
.atw-recovery-card[data-tone=err]{border-left-color:#dc2626}
.atw-recovery-card[data-tone=warn]{border-left-color:#d97706}
.atw-recovery-card[data-tone=info]{border-left-color:#7c3aed}
.atw-recovery-card[data-tone=ok]{border-left-color:#059669}
.atw-recovery-title{font-size:13px;font-weight:650;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:260px}
.atw-recovery-reason{margin:0;font-size:12.5px;color:var(--atw-muted);line-height:1.5;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.atw-recovery-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:auto}
.atw-recovery-actions button{min-height:28px;padding:3px 9px;font-size:12px}
.atw-recovery-inline-form{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.atw-recovery-inline-form input{flex:1;min-width:160px;min-height:28px;font-size:12px}
.atw-batch-model-list{display:grid;gap:6px;max-height:240px;overflow:auto;margin-top:8px;padding:8px;border:1px solid var(--atw-line);border-radius:8px;background:var(--atw-bg)}
.atw-batch-model-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 8px;border-radius:6px;background:var(--atw-card);border:1px solid var(--atw-line);cursor:pointer}
.atw-batch-model-results{margin-top:10px;padding:10px 12px;border:1px solid var(--atw-line);border-radius:8px;background:var(--atw-bg)}
`
  const CSS = `
.atw-form-section{margin-bottom:24px;display:grid;gap:16px;min-width:0}.atw-form-section>h3{font-size:14px}.atw-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}.atw-span-all{grid-column:1/-1}.atw-help{font-size:13px;line-height:1.6;color:var(--atw-muted);margin-top:6px}.atw-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:16px}.atw-summary-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:16px;margin:16px 0}.atw-summary-grid>p{padding:12px;background:var(--atw-bg);border-radius:8px}.atw-technical{font:11.5px/1.65 ui-monospace,SFMono-Regular,Consolas,monospace;overflow-wrap:anywhere;max-height:260px;overflow:auto;background:color-mix(in srgb,var(--atw-text) 4%,var(--atw-bg));border:1px solid color-mix(in srgb,var(--atw-line) 80%,transparent);border-radius:6px;padding:8px 12px}.atw-status-note{padding:12px 16px;background:var(--atw-bg);border:1px solid var(--atw-line);border-radius:8px;margin:12px 0}:is(.atw,.dsh-agt) input:is([type=checkbox],[type=radio]){width:16px;height:16px;min-height:0;padding:0;flex:none;accent-color:var(--atw-accent)}
:is(.atw,.dsh-agt) details{border:1px solid var(--atw-line);border-radius:8px;background:color-mix(in srgb,var(--atw-card) 60%,var(--atw-bg));overflow:hidden;margin:8px 0;transition:border-color 150ms}:is(.atw,.dsh-agt) details:hover{border-color:color-mix(in srgb,var(--atw-accent) 35%,var(--atw-line))}:is(.atw,.dsh-agt) details[open]{background:var(--atw-card)}:is(.atw,.dsh-agt) details>summary{cursor:pointer;min-height:30px;padding:6px 10px;list-style:none;display:flex;align-items:center;user-select:none;transition:background-color 140ms;border-radius:6px;font-weight:600;font-size:12.5px}:is(.atw,.dsh-agt) details>summary::-webkit-details-marker{display:none}:is(.atw,.dsh-agt) details>summary:hover{background:color-mix(in srgb,var(--atw-line) 25%,transparent)}:is(.atw,.dsh-agt) details>summary::before{content:"";display:inline-block;width:5px;height:5px;border-right:2px solid var(--atw-muted);border-bottom:2px solid var(--atw-muted);transform:rotate(-45deg);transition:transform 160ms cubic-bezier(0.4,0,0.2,1),border-color 140ms;flex:none;margin-inline:2px 8px}:is(.atw,.dsh-agt) details[open]>summary::before{transform:rotate(45deg);border-color:var(--atw-accent)}:is(.atw,.dsh-agt) details[open]>summary{border-bottom:1px solid color-mix(in srgb,var(--atw-line) 55%,transparent);background:color-mix(in srgb,var(--atw-accent) 4%,transparent);border-radius:0}:is(.atw,.dsh-agt) details>:not(summary){padding-inline:12px}:is(.atw,.dsh-agt) details>:not(summary):first-of-type{padding-top:10px}:is(.atw,.dsh-agt) details>:not(summary):last-child{padding-bottom:10px}
:is(.atw,.dsh-agt) summary:focus-visible{outline:2px solid var(--atw-accent-text);outline-offset:2px}:is(.atw,.dsh-agt) h4{font-size:14px;margin:16px 0 8px}.atw-manager-pane+.atw-manager-pane{margin-top:16px}.atw-workspace-details{display:grid;gap:12px}.atw-workspace-details>.atw-summary-grid{grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:12px;margin:0}.atw-service-summary{margin:12px 0;padding:12px 16px;border:1px solid var(--atw-line);border-radius:8px;background:var(--atw-card)}.atw-service-summary>.atw-disclosure{padding:0;border:0;background:none;margin:4px 0 0}.atw-service-summary>.atw-row>.atw-help{margin:0}.atw-service-summary>button{margin:8px 8px 0 0}.atw-collaboration>.atw-manager-pane{padding:16px;margin-top:12px}.atw-collaboration>.atw-manager-pane>h3{margin-bottom:8px}.atw-collaboration .atw-form-section{gap:10px;margin-bottom:8px}.atw-collaboration .atw-form-section .atw-field{margin-bottom:4px}.atw-collaboration .atw-actions{margin-top:8px}.atw-collaboration .atw-disclosure{margin:6px 0;padding:6px 10px}.atw-workspace-details>form{padding:20px;border:1px solid var(--atw-line);border-radius:10px}.atw-workspace-details>form>p{margin:8px 0}.atw-workspace-details [role=alert]{--atw-text:#B42318;--atw-muted:#8d2921;color:var(--atw-text);background:#FEF3F2;padding:12px;border-radius:8px}.atw-model-scroll{scrollbar-gutter:stable}
.atw-collaboration{container:collaboration / inline-size}.atw-collab-nav{display:flex;flex-wrap:wrap;gap:6px;padding:4px;margin:12px 0;background:color-mix(in srgb,var(--atw-line) 24%,var(--atw-bg));border:1px solid var(--atw-line);border-radius:10px}.atw-collab-nav button{border-color:transparent;background:transparent}.atw-collab-nav button[aria-current=page]{background:var(--atw-card);border-color:var(--atw-line);font-weight:650}.atw-collab-layout{display:grid;grid-template-columns:minmax(210px,.32fr) minmax(0,1fr);gap:14px;align-items:start;min-width:0}.atw-collab-layout>*{min-width:0}.atw-collab-stepper{display:flex;flex-wrap:wrap;gap:7px;margin-bottom:12px}.atw-collab-step{display:inline-flex;align-items:center;gap:7px}.atw-collab-step[aria-current=step]{border-color:var(--atw-accent);background:color-mix(in srgb,var(--atw-accent) 9%,var(--atw-card))}.atw-collab-step-number{display:grid;place-items:center;border-radius:50%;width:22px;height:22px;background:var(--atw-bg);font-weight:700}.atw-collab-summary-mobile{display:none}@container collaboration (max-width:820px){.atw-collab-layout{grid-template-columns:minmax(0,1fr)}.atw-collab-summary-desktop{display:none}.atw-collab-summary-mobile{display:block}}

@media(max-width:760px){.atw-form-grid{grid-template-columns:1fr}.atw-modal-overlay{padding:12px}.atw-project-dialog{padding:12px}.atw-modal-body{padding:16px}.atw-archive-tools input{flex:1;min-width:0}}

.atw-disclosure{margin:8px 0;border:1px solid var(--atw-line);border-radius:8px;background:color-mix(in srgb,var(--atw-card) 60%,var(--atw-bg));overflow:hidden;overflow-wrap:anywhere;transition:border-color 150ms}.atw-disclosure:hover{border-color:color-mix(in srgb,var(--atw-accent) 35%,var(--atw-line))}.atw-disclosure[open]{background:var(--atw-card);box-shadow:0 1px 3px rgba(0,0,0,.03)}.atw-disclosure>summary{cursor:pointer;font-weight:600;font-size:12.5px;padding:8px 12px;display:flex;align-items:center;min-height:30px;user-select:none;list-style:none}.atw-disclosure>summary::-webkit-details-marker{display:none}.atw-disclosure[open]>summary{margin-bottom:0;border-bottom:1px solid color-mix(in srgb,var(--atw-line) 55%,transparent);background:color-mix(in srgb,var(--atw-accent) 4%,transparent)}.atw-disclosure>:not(summary){padding-inline:12px}.atw-disclosure>:not(summary):first-of-type{padding-top:10px}.atw-disclosure>:not(summary):last-child{padding-bottom:10px}.atw-manager-pane h3{margin:0 0 14px}.atw-manager-pane .atw-primary{margin-top:12px}.atw-manager-pane .atw-error{padding:10px;border-left:3px solid currentColor}

.atw-chain-hero{margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid var(--atw-line)}.atw-chain-title{display:flex;align-items:center;gap:10px;font-size:15px;font-weight:700;margin-bottom:6px;line-height:1.4}.atw-chain-meta{font-size:12px;color:var(--atw-muted);margin:0 0 10px}.atw-chain-why{padding:8px 12px;background:color-mix(in srgb,var(--atw-accent) 5%,var(--atw-bg));border-left:3px solid var(--atw-accent);border-radius:6px;font-size:12.5px;line-height:1.6;margin:8px 0;color:var(--atw-text)}.atw-chain-why strong{color:var(--atw-accent-text);font-weight:650}.atw-chain-action{margin:14px 0;padding:14px;border:1px solid var(--atw-line);border-radius:10px;background:var(--atw-card);box-shadow:0 1px 4px rgba(0,0,0,.03)}.atw-chain-action h4{margin:0 0 10px;font-size:13.5px;font-weight:650}.atw-chain-note{padding:10px 14px;border:1px solid var(--atw-line);border-radius:8px;background:var(--atw-bg);margin:12px 0}.atw-chain-evidence{margin-top:14px;display:grid;gap:8px}

.atw{display:flex;flex-direction:column;flex:1;min-width:0;min-height:0;height:100%;width:100%;overflow:hidden;color:var(--atw-text);background:var(--atw-bg);background:linear-gradient(145deg,color-mix(in srgb,var(--atw-accent) 4%,var(--atw-bg)),var(--atw-bg) 55%);font-family:inherit;font-size:13px;line-height:20px;isolation:isolate;position:relative;container-type:inline-size}
.atw,.dsh-agt{--atw-text:var(--dsw-alias-label-primary,#202124);--atw-muted:var(--dsw-alias-label-secondary,#565b66);--atw-bg:var(--dsw-alias-bg-layer-1,#f3f4f7);--atw-card:var(--dsw-alias-bg-layer-2,#fff);--atw-line:var(--dsw-alias-border-l2,rgba(25,30,40,.13));--atw-accent:var(--dsw-static-blue-600,#2563eb);--atw-accent-foreground:#fff;--atw-accent-text:var(--atw-accent);--atw-material:color-mix(in srgb,var(--atw-card) 82%,transparent);--atw-material-strong:color-mix(in srgb,var(--atw-card) 94%,transparent);--atw-shadow:0 16px 48px rgba(0,0,0,.16),0 2px 8px rgba(0,0,0,.08);--atw-radius-control:7px;--atw-radius-panel:12px;--atw-control-text:var(--atw-text)}
:is(.atw,.dsh-agt) *{box-sizing:border-box}:is(.atw,.dsh-agt) h1,:is(.atw,.dsh-agt) h2,:is(.atw,.dsh-agt) h3,:is(.atw,.dsh-agt) p{margin:0}:is(.atw,.dsh-agt) h1{font-size:19px;letter-spacing:-.4px}:is(.atw,.dsh-agt) h2{font-size:14px}:is(.atw,.dsh-agt) h3{font-size:14px}:is(.atw,.dsh-agt) button,:is(.atw,.dsh-agt) input,:is(.atw,.dsh-agt) textarea,:is(.atw,.dsh-agt) select{font:inherit;color:inherit}:is(.atw,.dsh-agt) button{cursor:pointer;box-shadow:0 1px 2px rgba(0,0,0,.04),inset 0 1px 0 rgba(255,255,255,.18);transition:background-color 140ms,border-color 140ms,box-shadow 140ms}:is(.atw,.dsh-agt) input,:is(.atw,.dsh-agt) select{padding-inline:8px}:is(.atw,.dsh-agt) button:active:not(:disabled){box-shadow:inset 0 1px 2px rgba(0,0,0,.12)}:is(.atw,.dsh-agt) button:disabled{opacity:.48;cursor:not-allowed}:is(.atw,.dsh-agt) button,:is(.atw,.dsh-agt) input,:is(.atw,.dsh-agt) textarea,:is(.atw,.dsh-agt) select{border:1px solid var(--atw-line);border-radius:var(--atw-radius-control);background:var(--atw-card);padding:5px 10px;min-height:32px}:is(.atw,.dsh-agt) textarea{resize:vertical;min-height:95px;width:100%}:is(.atw,.dsh-agt) input,:is(.atw,.dsh-agt) select{min-width:0;max-width:100%;padding-inline:8px}:is(.atw,.dsh-agt) :is(button,input,textarea,select):focus-visible{outline:2px solid var(--atw-accent-text);outline-offset:2px}:is(.atw,.dsh-agt) button:hover:not(:disabled){border-color:var(--atw-accent)}.atw .atw-primary,.dsh-agt .atw-primary{background:var(--atw-accent);color:var(--atw-accent-foreground);border-color:transparent}.atw .atw-danger,.dsh-agt .atw-danger{color:var(--dsw-alias-state-error-primary,#c34141)}
.atw-header{padding:12px 22px;border-bottom:1px solid var(--atw-line);display:flex;align-items:center;gap:14px;flex-wrap:wrap;background:var(--atw-card)}.atw-brand{display:flex;align-items:center;gap:10px}.atw-mark{background:var(--atw-accent);color:white;border-radius:10px;padding:7px 10px;font-weight:800}.atw-muted{color:var(--atw-muted);font-size:13px}.atw-spacer{flex:1}.atw-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.atw-body{display:flex;flex:1;min-height:0;overflow:hidden}.atw-sidebar{width:200px;flex-shrink:0;border-right:1px solid var(--atw-line);padding:14px 12px;overflow:auto;background:var(--atw-card)}.atw-sidebar-head{padding:0 8px 14px;display:flex;flex-wrap:wrap;gap:8px;justify-content:space-between;align-items:center}.atw-sidebar-head>strong{flex:1 1 100%}.atw-project{width:100%;text-align:left;margin-bottom:7px;padding:11px;border-color:transparent;display:block;overflow-wrap:anywhere}.atw-project[aria-current=true]{background:color-mix(in srgb,var(--atw-accent) 10%,var(--atw-card));border-color:color-mix(in srgb,var(--atw-accent) 30%,var(--atw-line))}.atw-project strong{display:block;margin-bottom:3px}.atw-main{padding:24px;flex:1;min-width:0;overflow:auto}.atw-title{display:flex;align-items:flex-start;gap:12px;margin-bottom:18px}.atw-title p{margin-top:5px;white-space:pre-wrap;overflow-wrap:anywhere;max-height:100px;overflow:auto}.atw-stats{display:grid;grid-template-columns:repeat(5,minmax(90px,1fr));gap:8px;margin-bottom:12px;flex:none}.atw-stat{background:var(--atw-card);border:1px solid var(--atw-line);border-radius:8px;padding:8px 12px}.atw-stat b{font-size:20px;display:block;font-variant-numeric:tabular-nums}.atw-stat span{font-size:13px;color:var(--atw-muted)}.atw-tabs{display:flex;flex-wrap:wrap;gap:3px;border:0;border-radius:9px;background:color-mix(in srgb,var(--atw-line) 28%,var(--atw-bg));margin-bottom:12px;padding:3px;width:max-content;max-width:100%}.atw-tab{border-color:transparent;background:transparent;padding:4px 11px;min-height:28px;border-radius:7px;white-space:nowrap}.atw-tab[aria-selected=true]{color:var(--atw-text);font-weight:650;background:var(--atw-card);box-shadow:0 1px 3px rgba(0,0,0,.14)}.atw-filters{display:flex;gap:9px;flex-wrap:wrap;margin-bottom:15px}.atw-filters input{flex:1;min-width:150px}.atw-board{display:grid;grid-template-columns:repeat(6,minmax(220px,1fr));gap:10px;overflow-x:auto;overflow-y:hidden;padding-bottom:8px;flex:1;min-height:0;overscroll-behavior:contain}.atw-column{background:color-mix(in srgb,var(--atw-line) 23%,var(--atw-bg));border-radius:8px;padding:8px;min-width:0;min-height:0;overflow-y:auto;overscroll-behavior:contain}.atw-column-title{display:flex;gap:7px;align-items:center;padding:1px 2px 8px;font-weight:650;position:sticky;top:-8px;background:var(--atw-bg);z-index:1}.atw-dot{height:7px;width:7px;border-radius:50%;background:var(--atw-muted);display:inline-block;flex-shrink:0}.atw-dot.in_progress,.atw-dot.running{background:#2496ca}.atw-dot.blocked{background:#dc7950}.atw-dot.completed{background:#14a184}.atw-dot.review{background:#8b79c3}.atw-card{display:block;text-align:left;width:100%;padding:13px;margin-bottom:10px;border-radius:9px;box-shadow:0 2px 3px #00000004;overflow-wrap:anywhere}.atw-card h3{margin:5px 0 10px;font-weight:600}.atw-pill{display:inline-block;padding:2px 7px;border-radius:5px;font-size:12px;background:color-mix(in srgb,var(--atw-accent) 9%,var(--atw-card));color:var(--atw-accent-text)}.atw-empty{padding:32px 15px;text-align:center;color:var(--atw-muted);border:1px dashed var(--atw-line);border-radius:10px}.atw-banner{padding:10px 15px;border:1px solid var(--atw-line);border-radius:8px;margin-bottom:14px;white-space:pre-wrap;overflow-wrap:anywhere;background:var(--atw-card)}.atw-error{--atw-text:#B42318;--atw-muted:#8d2921;border-color:#FDA29B;color:var(--atw-text);background:#FEF3F2}.atw-error button,.atw-warning button,.atw-workspace-details [role=alert] button{color:var(--atw-control-text)}.atw-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:12px}.atw-member{border:1px solid var(--atw-line);background:var(--atw-card);border-radius:10px;padding:16px;min-width:0}.atw-member p{margin:9px 0}.atw-member pre{max-height:130px}.atw-id{font-family:ui-monospace,monospace;font-size:12px;overflow-wrap:anywhere}:is(.atw,.dsh-agt) pre{font:12px/1.7 ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0;overflow:auto}.atw-events{display:flex;flex-direction:column;gap:9px}.atw-event{border-left:3px solid var(--atw-accent);background:var(--atw-card);border-radius:0 7px 7px 0;padding:12px 15px}.atw-event summary{cursor:pointer}.atw-overlay{position:absolute;inset:0;background:#0005;z-index:60;display:flex;justify-content:flex-end}.atw-drawer{height:100%;width:min(560px,100%);background:var(--atw-card);border-left:1px solid var(--atw-line);box-shadow:-8px 0 40px #0002;display:flex;flex-direction:column}.atw-drawer-head{display:flex;align-items:center;justify-content:space-between;padding:17px 20px;border-bottom:1px solid var(--atw-line)}.atw-drawer-body{padding:20px;overflow:auto;flex:1;min-height:0}.atw-field{display:flex;flex-direction:column;gap:6px;margin-bottom:15px}.atw-field span{font-weight:600;font-size:13px}.atw-section{margin-bottom:21px}.atw-section h3{margin-bottom:7px;color:var(--atw-muted);font-size:13px}.atw-section p{white-space:pre-wrap;overflow-wrap:anywhere}.atw-conversation{height:480px;min-height:250px;display:flex;flex-direction:column;overflow:hidden;border:1px solid var(--atw-line);border-radius:10px;margin-top:16px}.atw-toolbar-note{margin:9px 0 16px}.atw-loading{padding:6px;color:var(--atw-muted)}
.atw-manager{width:100%;max-width:1300px;margin-inline:auto}.atw-manager-section{margin-bottom:22px}.atw-manager-section>h2{margin-bottom:9px}.atw-attention-group{margin-top:12px}.atw-attention-item{margin-top:7px;overflow-wrap:anywhere}.atw-attention-item summary,.atw-create summary{cursor:pointer}.atw-attention-item pre{margin-block:10px}.atw-manager .atw-create{margin-block:10px 16px}.atw-manager .atw-create form{max-width:640px;margin-top:10px}.atw-manager .atw-manager-project{margin:0;border-color:var(--atw-line)}.atw-manager-project .atw-preview{white-space:pre-line;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;margin-top:7px}.atw-mode[aria-pressed=true]{border-color:var(--atw-accent);color:var(--atw-accent)}
.atw-identity-preview{margin:12px 0;padding:14px;border:1px solid var(--atw-line);border-radius:9px;background:var(--atw-bg)}.atw-identity-preview>p{margin-bottom:10px}.atw-identity-list{display:grid;gap:8px;margin:10px 0}.atw-identity-choice{padding:10px 12px;border:1px solid var(--atw-line);border-radius:7px;background:var(--atw-card)}.atw-identity-choice label{display:flex;align-items:flex-start;gap:8px;font-weight:600}.atw-identity-choice label input{flex:none;margin-top:3px}.atw-identity-choice p{margin:5px 0 0 25px;font-size:12px;overflow-wrap:anywhere}.atw-identity-preview details{margin-top:9px}.atw-identity-preview summary{cursor:pointer}.atw-identity-preview details p{margin-top:6px}
@media (max-width:850px){.atw-sidebar{width:165px}.atw-main{padding:15px}.atw-stats{grid-template-columns:repeat(3,1fr)}.atw-header{padding:12px}.atw-brand .atw-muted{display:none}}
@media (max-width:760px){.atw-project-body{flex-direction:column}.atw-project-body>.atw-sidebar{width:100%;height:112px;max-height:112px;display:flex;flex-direction:row;gap:8px;overflow-x:auto;border-right:0;border-bottom:1px solid var(--atw-line);padding:8px}.atw-project-body>.atw-sidebar>.atw-project{flex:0 0 170px;max-width:170px;margin:0;padding:8px}.atw-project-body .atw-sidebar-head{flex:0 0 100px;padding:0;align-content:center}.atw-project-body>.atw-main{width:100%;padding:16px}}

@media (max-width:550px){.atw-body{flex-direction:column}.atw-sidebar{width:100%;max-height:160px;border-right:0;border-bottom:1px solid var(--atw-line);padding:8px;display:flex;gap:6px;overflow:auto;flex-shrink:0}.atw-sidebar-head{min-width:95px;padding:0}.atw-project{min-width:140px;width:140px;margin:0}.atw-stats{grid-template-columns:repeat(2,1fr)}.atw-title{flex-wrap:wrap}}
`
// Persistent shell fragments. The cockpit owns the full-height column layout
// (see COCKPIT_CSS); the host may mount this subtree directly under its own
// frame. Dialog boundaries also support independent mounting.
const SHELL_CSS = `
.atw-modal.dsh-agt{font-family:inherit;font-size:13px;line-height:20px;color:var(--atw-text)}
.atw-project-body{display:flex;min-width:0;overflow:hidden;padding:0;flex:1;min-height:0;height:100%}.atw-project-body>.atw-body{min-height:0;overflow:hidden}.atw-project-body .atw-main{display:flex;flex-direction:column;overflow:hidden;min-height:0;padding:16px}.atw-project-body .atw-project-path{white-space:nowrap;text-overflow:ellipsis;overflow:hidden;max-width:100%;margin-top:3px}.atw-project-body .atw-main>[role=tabpanel]{flex:1;min-height:0;overflow:auto}.atw-project-body .atw-main>[role=tabpanel].atw-task-panel{display:flex;flex-direction:column;overflow:hidden}.atw-task-panel>.atw-banner{flex:none;max-height:28%;overflow:auto;margin-bottom:8px}.atw-task-panel>.atw-filters{flex:none;margin-bottom:8px}.atw-tools-body{overflow:hidden;flex:1;min-height:0;height:100%;padding:0}.atw-tools-body>.atw-body{flex:1;min-height:0}.atw-tools-body .atw-main{padding:24px}.atw-tools-body .atw-main>h2{margin-bottom:16px}
.atw-foot{margin:0;padding:8px 22px 12px;font-size:12px;opacity:.7;flex:0 0 auto}
/* Breakpoints test the VIEWPORT, never this panel: the host controls the slot
   width, and a container query here once collapsed the shell at full window. */
@media (max-width:1100px){.atw-modal{width:100%}.atw-mission{padding:8px 12px}}
`
const MODEL_CSS = `
.atw-model{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;overflow:hidden;background:var(--atw-bg)}
.atw-model-scroll{flex:1;min-height:0;overflow:auto;padding:22px}
.atw-model-inner{width:100%;max-width:1100px;margin-inline:auto}
.atw-model-card{background:var(--atw-card);border:1px solid var(--atw-line);border-radius:10px;padding:20px;margin-bottom:16px;min-width:0}
.atw-model-card>h3{margin-bottom:8px}
.atw-model-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.atw-model-kv{display:flex;gap:8px;flex-wrap:wrap;align-items:baseline;min-width:0}
.atw-model-kv>b{color:var(--atw-muted);font-weight:600;font-size:12px;min-width:104px}
.atw-model-kv>span{overflow-wrap:anywhere;min-width:0}
.atw-model-prompt{white-space:pre-wrap;overflow-wrap:anywhere;max-height:420px;overflow:auto;background:var(--atw-bg);border:1px solid var(--atw-line);border-radius:6px;padding:10px;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px;line-height:1.5}
.atw-model-state{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.atw-model-state>div{border:1px solid var(--atw-line);border-radius:6px;padding:10px;min-width:0}
.atw-model-state b{display:block;font-size:13px;color:var(--atw-muted);margin-bottom:4px}
.atw-model-foot{border-top:1px solid var(--atw-line);margin-top:6px;padding-top:12px}
.atw-model-foot li{margin-bottom:4px}
.atw-model-reasons{color:var(--atw-muted);font-size:13px;margin-top:4px}
@media (max-width:950px){.atw-model-scroll{padding:16px}.atw-model-state{grid-template-columns:1fr}}
@media (max-width:680px){.atw-model-scroll{padding:12px}.atw-model-grid{grid-template-columns:1fr}.atw-model-card{padding:12px}}
`

// v0.6 cockpit shell: one screen (mission bar / decision queue / team board /
// outcome strip) plus wide-modal drill-downs. Semantic hexes mirror the
// approved prototype, which derived them from the .atw-outcome-* palette.
const COCKPIT_CSS = `
.atw-cockpit-root{flex:1;min-height:0;display:flex;flex-direction:column;overflow:hidden}
.atw-mission{flex:0 0 auto;display:flex;align-items:center;gap:10px;padding:8px 16px;border-bottom:1px solid var(--atw-line);background:var(--atw-card);flex-wrap:wrap;box-shadow:0 1px 2px rgba(0,0,0,.02)}
.atw-mission-proj{font-weight:700;font-size:13.5px;padding:4px 10px;border-radius:6px;border:1px solid var(--atw-line);background:color-mix(in srgb,var(--atw-line) 15%,var(--atw-bg));color:var(--atw-text);cursor:pointer;display:inline-flex;align-items:center;gap:6px;transition:border-color 140ms}
.atw-mission-proj:hover{border-color:var(--atw-accent)}
.atw-cockpit-wrap{flex:1;min-height:0;overflow:hidden;padding:12px 16px;display:flex;flex-direction:column;gap:8px;container:cockpit-layout / inline-size}
.atw-cockpit-notices{flex:none;min-height:0;max-height:30%;overflow:auto;overscroll-behavior:contain}.atw-cockpit-notices:empty{display:none}.atw-cockpit-notices>.atw-banner{margin-bottom:8px}
.atw-cockpit{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(280px,.8fr);grid-template-areas:'queue team' 'queue outcomes';grid-template-rows:minmax(0,1fr) minmax(96px,.6fr);gap:12px;flex:1;min-height:0;min-width:0;overflow:hidden}.atw-cockpit.has-empty-team{grid-template-rows:auto minmax(0,1fr)}.atw-cockpit.has-empty-outcomes{grid-template-rows:minmax(0,1fr) auto}.atw-cockpit.has-empty-team.has-empty-outcomes{grid-template-rows:auto minmax(0,1fr);align-content:start}.atw-cockpit.has-empty-team.has-empty-outcomes>.atw-zone-out{align-self:start}
.atw-zone{background:var(--atw-card);border:1px solid var(--atw-line);border-radius:12px;padding:12px;min-width:0;display:flex;flex-direction:column;min-height:0;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,.02)}
.atw-zone-queue{grid-area:queue}
.atw-zone-team{grid-area:team;overflow:auto;overscroll-behavior:contain}.atw-zone-team>.atw-zone-head,.atw-zone-team>.atw-team-more,.atw-zone-team>.atw-team-foot{flex-shrink:0}.atw-zone-team>.atw-teamlist{flex:1 0 auto;min-height:40px;overflow:visible}
.atw-zone-out{grid-area:outcomes;min-height:0;overflow:auto;background:none;border:0;padding:0;overscroll-behavior:contain}.atw-zone-team.is-empty{gap:8px;display:grid;grid-template-columns:minmax(0,1fr) auto;align-content:start}.atw-zone-team.is-empty>.atw-zone-head,.atw-zone-team.is-empty>.atw-team-foot{grid-column:1/-1;margin:0}.atw-zone-team.is-empty>.atw-teamlist{min-height:0;align-self:center;color:var(--atw-muted)}.atw-zone-team.is-empty>.atw-team-more{margin:0;align-self:center}.atw-zone-out.is-empty{display:flex;align-items:center;gap:6px 12px;flex-wrap:wrap}.atw-zone-out.is-empty>.atw-zone-head{margin:0}.atw-zone-out.is-empty .atw-outcomes{display:block}.atw-zone-out>.atw-outcomes{grid-template-columns:1fr;gap:8px}.atw-zone-out .atw-outcome{min-width:0}
.atw-zone-head{display:flex;align-items:center;gap:8px;margin-bottom:10px}
.atw-zone-head h2{font-size:14px;font-weight:650}
.atw-qlist{display:flex;flex-direction:column;gap:8px;flex:1;overflow:auto;min-height:0;overscroll-behavior:contain}
.atw-qcard{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:6px 14px;align-items:start;border:1px solid var(--atw-line);border-radius:10px;padding:12px 14px;background:var(--atw-card);box-shadow:0 1px 2px rgba(0,0,0,.02);transition:border-color 160ms,box-shadow 160ms,transform 120ms}
.atw-qcard:hover{border-color:color-mix(in srgb,var(--atw-accent) 40%,var(--atw-line));box-shadow:0 3px 12px rgba(0,0,0,.05)}
.atw-qcard .atw-prio{grid-row:1/span 4;margin-top:2px}
.atw-qttl{font-size:13.5px;font-weight:700;color:var(--atw-text);line-height:1.45;letter-spacing:-.1px}
.atw-qmeta{grid-column:2;font-size:11.5px;color:var(--atw-muted);margin-top:1px}
.atw-qwhy{grid-column:2;font-size:12.5px;line-height:1.55;margin-top:4px;padding:6px 10px;background:color-mix(in srgb,var(--atw-accent) 4%,var(--atw-bg));border-radius:6px;border-left:3px solid var(--atw-accent);color:var(--atw-text)}
.atw-qwhy strong{color:var(--atw-accent-text);font-weight:650}
.atw-qrel{grid-column:2;font-size:11.5px;color:var(--atw-muted);margin-top:3px}
.atw-qgo{grid-column:3;grid-row:1/span 4;display:flex;flex-direction:column;gap:6px;align-items:stretch;min-width:68px}
.atw-qgo button.atw-primary{padding:5px 12px;font-weight:650;font-size:12px;border-radius:6px;text-align:center;box-shadow:0 1px 3px rgba(37,99,235,.2)}
.atw-qgo button.atw-link{text-decoration:none!important;font-size:11.5px;text-align:center;color:var(--atw-muted)!important;padding:3px 6px;border-radius:5px}
.atw-qgo button.atw-link:hover{color:var(--atw-accent-text)!important;background:color-mix(in srgb,var(--atw-line) 25%,transparent)!important;text-decoration:none!important}
.atw-qcard.suggested{border-style:dashed}
.atw-qcard.suggested .atw-qttl{font-size:13px;font-weight:600;color:var(--atw-muted)}
.atw-qsep{display:flex;align-items:center;gap:8px;font-size:13px;color:var(--atw-muted)}
.atw-qsep::before,.atw-qsep::after{content:"";flex:1;border-top:1px dashed var(--atw-line)}
.atw-prio{display:inline-grid;place-items:center;min-width:26px;height:20px;padding:0 6px;font-size:12px;font-weight:800;border-radius:4px;border:1px solid}
.atw-prio.P0{color:#b4231f;background:#fdecea;border-color:#f0b4af}
.atw-prio.P1{color:#9a5b00;background:#fef3e0;border-color:#e8c489}
.atw-prio.P2{color:#14506e;background:#e6f1f9;border-color:#a3c6df}
.atw-prio.P3{color:#45525c;background:#eef1f4;border-color:#c0cad1}
.atw-prio.PX{color:var(--atw-muted);background:var(--atw-bg);border-color:var(--atw-line)}
.atw-teamlist{display:flex;flex-direction:column;overflow:auto;flex:1;min-height:0;overscroll-behavior:contain}
.atw-topology{margin-block:12px}.atw-topology-list{list-style:none;margin:8px 0;padding-inline-start:12px;border-inline-start:1px solid var(--atw-line)}.atw-topology-list>li{margin-block:8px;min-width:0;overflow-wrap:anywhere}.atw-topology summary{cursor:pointer}.atw-topology-heading{margin-block:8px}.atw-topology .atw-member{margin-top:6px}
.atw-view-switch{display:inline-flex;align-items:center;gap:3px;padding:3px;border-radius:8px;background:color-mix(in srgb,var(--atw-line) 24%,var(--atw-bg));border:1px solid var(--atw-line);flex-wrap:wrap}.atw-view-switch>button{min-height:26px;padding:2px 10px;font-size:12px;border-color:transparent;background:transparent;box-shadow:none;border-radius:6px;white-space:nowrap}.atw-view-switch>button[aria-pressed=true]{background:var(--atw-card);border-color:var(--atw-line);font-weight:650;box-shadow:0 1px 2px rgba(0,0,0,.08)}
.atw-top-mode-switch{display:inline-flex;align-items:center;gap:2px;padding:2px;border-radius:8px;background:color-mix(in srgb,var(--atw-line) 26%,var(--atw-bg));border:1px solid var(--atw-line);flex:none}.atw-top-mode-switch>button{min-height:26px;padding:2px 11px;font-size:12.5px;font-weight:600;border-color:transparent;background:transparent;box-shadow:none;border-radius:6px;white-space:nowrap;color:var(--atw-muted)}.atw-top-mode-switch>button:hover{color:var(--atw-text)}.atw-top-mode-switch>button[aria-selected=true]{background:var(--atw-accent);color:var(--atw-accent-foreground);border-color:transparent;box-shadow:0 1px 3px color-mix(in srgb,var(--atw-accent) 35%,transparent)}
.atw-topology-page{flex:1;min-height:0;min-width:0;padding:12px 16px;display:flex;flex-direction:column;gap:10px;overflow:hidden}
.atw-xmind-bar{flex:none;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:8px 12px;border:1px solid var(--atw-line);border-radius:10px;background:var(--atw-card)}
.atw-xmind-bar-left,.atw-xmind-bar-right,.atw-xmind-stats,.atw-xmind-zoom{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.atw-xmind-zoom>button{min-width:28px;min-height:26px;padding:0 6px;font-weight:700}
.atw-xmind-canvas{--atw-xmind-line:color-mix(in srgb,var(--atw-accent) 38%,var(--atw-line));flex:1;min-height:0;min-width:0;overflow:auto;overscroll-behavior:contain;border:1px solid var(--atw-line);border-radius:12px;padding:32px 36px;background-color:var(--atw-bg);background-image:radial-gradient(color-mix(in srgb,var(--atw-line) 95%,transparent) 1px,transparent 1px);background-size:18px 18px}
.atw-xmind-stage{display:inline-flex;min-width:100%;min-height:100%;align-items:flex-start;justify-content:center}
.atw-xmind-forest{display:flex;flex-direction:row;gap:36px;align-items:flex-start;justify-content:center;padding:8px 12px 20px}
.atw-xmind-node{display:flex;flex-direction:column;align-items:center}
.atw-xmind-card-wrap{position:relative;display:inline-flex;flex-direction:column;align-items:center;flex:none}
.atw-xmind-node.is-expanded>.atw-xmind-card-wrap::after{content:"";display:block;width:2px;height:22px;background:var(--atw-xmind-line);flex:none}
.atw-xmind-children{list-style:none;margin:0;padding:0;display:flex;flex-direction:row;align-items:flex-start;justify-content:center}
.atw-xmind-branch{position:relative;display:flex;flex-direction:column;align-items:center;padding:24px 12px 0}
.atw-xmind-branch:only-child::before{content:"";position:absolute;left:calc(50% - 1px);top:0;width:2px;height:24px;background:var(--atw-xmind-line)}
.atw-xmind-branch:first-child:not(:only-child)::before{content:"";position:absolute;left:calc(50% - 1px);right:0;top:0;height:24px;border-top:2px solid var(--atw-xmind-line);border-left:2px solid var(--atw-xmind-line);border-top-left-radius:12px;box-sizing:border-box}
.atw-xmind-branch:last-child:not(:only-child)::before{content:"";position:absolute;left:0;width:calc(50% + 1px);top:0;height:24px;border-top:2px solid var(--atw-xmind-line);border-right:2px solid var(--atw-xmind-line);border-top-right-radius:12px;box-sizing:border-box}
.atw-xmind-branch:not(:first-child):not(:last-child)::before{content:"";position:absolute;left:0;right:0;top:0;height:0;border-top:2px solid var(--atw-xmind-line)}
.atw-xmind-branch:not(:first-child):not(:last-child)::after{content:"";position:absolute;left:calc(50% - 1px);top:0;width:2px;height:24px;background:var(--atw-xmind-line)}
.atw .atw-xmind-card{--atw-branch-color:#2563eb;display:flex;flex-direction:column;gap:5px;text-align:left;min-width:215px;max-width:270px;min-height:0;padding:12px 14px;border:1px solid var(--atw-line);border-top:4px solid var(--atw-branch-color);border-radius:11px;background:var(--atw-card);box-shadow:0 2px 8px rgba(0,0,0,.05);transition:border-color 140ms,box-shadow 140ms,transform 120ms}
.atw .atw-xmind-card:hover{border-color:var(--atw-branch-color);box-shadow:0 5px 16px rgba(0,0,0,.09);transform:translateY(-1px)}
.atw .atw-xmind-card[data-selected=true]{border-color:var(--atw-branch-color);box-shadow:0 0 0 2px color-mix(in srgb,var(--atw-branch-color) 28%,transparent),0 6px 18px rgba(0,0,0,.1)}
.atw .atw-xmind-card[data-accent=station]{--atw-branch-color:#2563eb;background:color-mix(in srgb,#2563eb 7%,var(--atw-card));border-width:1.5px;border-top-width:5px;border-top-color:#2563eb;min-width:248px;padding:13px 16px}
.atw .atw-xmind-card[data-accent=commander]{--atw-branch-color:#0d9488;background:color-mix(in srgb,#0d9488 4%,var(--atw-card));border-top-color:#0d9488}
.atw .atw-xmind-card[data-accent=role-0]{--atw-branch-color:#7c3aed}
.atw .atw-xmind-card[data-accent=role-1]{--atw-branch-color:#d97706}
.atw .atw-xmind-card[data-accent=role-2]{--atw-branch-color:#059669}
.atw .atw-xmind-card[data-accent=role-3]{--atw-branch-color:#db2777}
.atw .atw-xmind-card[data-accent=role-4]{--atw-branch-color:#0284c7}
.atw .atw-xmind-card[data-accent=role-5]{--atw-branch-color:#ea580c}
.atw-xmind-card-top{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
.atw-xmind-identity{--atw-branch-color:#2563eb;display:inline-flex;align-items:center;padding:1px 8px;border-radius:999px;font-size:11.5px;font-weight:700;color:#fff;background:var(--atw-branch-color);white-space:nowrap}
.atw-xmind-identity[data-accent=station]{--atw-branch-color:#2563eb}
.atw-xmind-identity[data-accent=commander]{--atw-branch-color:#0d9488}
.atw-xmind-identity[data-accent=role-0]{--atw-branch-color:#7c3aed}
.atw-xmind-identity[data-accent=role-1]{--atw-branch-color:#d97706}
.atw-xmind-identity[data-accent=role-2]{--atw-branch-color:#059669}
.atw-xmind-identity[data-accent=role-3]{--atw-branch-color:#db2777}
.atw-xmind-identity[data-accent=role-4]{--atw-branch-color:#0284c7}
.atw-xmind-identity[data-accent=role-5]{--atw-branch-color:#ea580c}
.atw-xmind-activity{display:inline-flex;align-items:center;gap:5px;font-size:11.5px;color:var(--atw-muted);white-space:nowrap}
.atw-xmind-title{font-size:13.5px;font-weight:700;line-height:1.35;overflow-wrap:anywhere;color:var(--atw-text)}
.atw-xmind-sub{font-size:11.5px;color:var(--atw-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:255px}
.atw-xmind-meta{display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin-top:2px}
.atw-xmind-route{max-width:190px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.atw-xmind-task{max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.atw .atw-xmind-toggle{margin-top:-11px;z-index:2;min-width:22px;height:22px;min-height:22px;line-height:1;padding:0 5px!important;border-radius:999px;font-size:11px;font-weight:700;display:inline-flex;align-items:center;justify-content:center;background:var(--atw-card);border:1.5px solid var(--atw-xmind-line);color:var(--atw-text);box-shadow:0 1px 3px rgba(0,0,0,.08)}
.atw .atw-xmind-toggle:hover{border-color:var(--atw-accent);color:var(--atw-accent-text)}
.atw-xmind-empty{margin:auto;max-width:520px;background:var(--atw-card)}
.atw-xmind-inline{min-height:280px;max-height:520px;padding:22px 26px}
.atw-xmind-inspector{flex:none;padding:10px 14px;border:1px solid var(--atw-line);border-radius:10px;background:var(--atw-card);box-shadow:0 2px 8px rgba(0,0,0,.04)}
.atw-project-sidebar{width:272px;flex-shrink:0;border-right:1px solid var(--atw-line);padding:12px;overflow:auto;overscroll-behavior:contain;background:color-mix(in srgb,var(--atw-bg) 70%,var(--atw-card));display:flex;flex-direction:column;gap:12px}
.atw-sb-section{display:flex;flex-direction:column;gap:6px;min-width:0}
.atw-sb-section+.atw-sb-section{padding-top:10px;border-top:1px solid var(--atw-line)}
.atw-sb-head{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:0 2px;min-height:24px}
.atw-sb-head-title{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:700;color:var(--atw-muted);letter-spacing:.2px}
.atw-sb-head>button{min-height:24px;padding:1px 8px;font-size:12px}
.atw-sb-ws-group{border:1px solid var(--atw-line);border-radius:9px;background:var(--atw-card);padding:6px;display:flex;flex-direction:column;gap:4px;min-width:0;transition:border-color 140ms,background-color 140ms}
.atw-sb-ws-group[data-active=true]{border-color:color-mix(in srgb,var(--atw-accent) 55%,var(--atw-line));background:color-mix(in srgb,var(--atw-accent) 4%,var(--atw-card));box-shadow:0 1px 4px color-mix(in srgb,var(--atw-accent) 10%,transparent)}
.atw-sb-ws-btn{width:100%;display:flex;align-items:center;justify-content:space-between;gap:6px;text-align:left;padding:5px 7px;min-height:28px;border:0;border-radius:6px;background:transparent;box-shadow:none}
.atw-sb-ws-btn:hover:not(:disabled){background:color-mix(in srgb,var(--atw-line) 28%,transparent)}
.atw-sb-ws-btn[aria-current=true]{background:color-mix(in srgb,var(--atw-accent) 11%,transparent);color:var(--atw-accent-text)}
.atw-sb-ws-btn>strong{font-size:13px;font-weight:650;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.atw-sb-sessions{display:flex;flex-direction:column;gap:3px;margin:2px 0 2px 10px;padding-left:8px;border-left:2px solid var(--atw-line)}
.atw-sb-sess-row{display:flex;align-items:center;gap:4px;min-width:0}
.atw-sb-sess-btn{flex:1;display:flex;align-items:center;gap:6px;text-align:left;padding:4px 7px;min-height:26px;border:1px solid transparent;border-radius:6px;background:transparent;box-shadow:none;min-width:0}
.atw-sb-sess-btn:hover:not(:disabled){background:color-mix(in srgb,var(--atw-line) 24%,transparent);border-color:var(--atw-line)}
.atw-sb-sess-btn[aria-current=true]{background:color-mix(in srgb,var(--atw-accent) 10%,var(--atw-card));border-color:color-mix(in srgb,var(--atw-accent) 35%,var(--atw-line))}
.atw-sb-jump-btn{flex:none;width:24px;min-width:24px;height:24px;min-height:24px;padding:0!important;display:inline-flex;align-items:center;justify-content:center;font-size:12px;border-radius:5px;border:1px solid transparent;background:transparent;color:var(--atw-muted);box-shadow:none}
.atw-sb-jump-btn:hover:not(:disabled){border-color:var(--atw-accent);color:var(--atw-accent-text);background:color-mix(in srgb,var(--atw-accent) 8%,var(--atw-card))}
.atw-host-sync-bar{flex:none;display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 16px;font-size:12.5px;border-bottom:1px solid var(--atw-line);background:color-mix(in srgb,var(--atw-accent) 6%,var(--atw-card))}
.atw-host-sync-bar>button{min-height:24px;padding:1px 9px;font-size:12px}
.atw-sb-role{flex:none;font-size:11px;font-weight:700;padding:1px 6px;border-radius:4px;background:color-mix(in srgb,var(--atw-accent) 11%,var(--atw-card));color:var(--atw-accent-text);white-space:nowrap}
.atw-sb-sess-title{font-size:12px;color:var(--atw-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.atw-sb-mission-btn{width:100%;display:flex;flex-direction:column;gap:2px;text-align:left;padding:7px 9px;min-height:32px;border:1px solid transparent;border-radius:8px;background:var(--atw-card);box-shadow:none;overflow-wrap:anywhere}
.atw-sb-mission-btn:hover:not(:disabled){border-color:color-mix(in srgb,var(--atw-accent) 40%,var(--atw-line))}
.atw-sb-mission-btn[aria-current=true]{background:color-mix(in srgb,var(--atw-accent) 10%,var(--atw-card));border-color:color-mix(in srgb,var(--atw-accent) 40%,var(--atw-line))}
.atw-sb-mission-btn>strong{font-size:12.5px;font-weight:650}
.atw-sb-mission-meta{font-size:11.5px;color:var(--atw-muted)}
.atw-sb-disclosure{margin:0!important;border-radius:9px!important}
.atw-sb-disclosure>summary{font-size:12px!important;padding:6px 9px!important}
.atw-sb-disclosure-body{display:flex;flex-direction:column;gap:5px}
.atw-project-hero{flex:none;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding-bottom:10px;margin-bottom:10px;border-bottom:1px solid var(--atw-line)}
.atw-project-hero-id{min-width:0;flex:1 1 220px}
.atw-project-hero-id h2{font-size:15px;font-weight:700;line-height:1.3}
.atw-project-hero-id .atw-project-path{font-size:11.5px;margin-top:2px}
.atw-stats.atw-stats-inline{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:0}
.atw-stats.atw-stats-inline .atw-stat{display:inline-flex;align-items:baseline;gap:5px;padding:4px 10px;border-radius:7px;background:var(--atw-bg)}
.atw-stats.atw-stats-inline .atw-stat b{font-size:14px;display:inline}
.atw-stats.atw-stats-inline .atw-stat span{font-size:11.5px}
.atw-decision-strip{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:7px 12px;margin-bottom:8px}
@media(max-width:960px){.atw-project-sidebar{width:232px}}
@media(max-width:760px){.atw-project-body>.atw-project-sidebar{width:100%;height:auto;max-height:165px;border-right:0;border-bottom:1px solid var(--atw-line);flex-direction:column;padding:10px}}.atw-agents-switch-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px}.atw-task-tree-wrap{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:10px;padding-bottom:8px}.atw-tree-summary{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:8px 12px;border:1px solid var(--atw-line);border-radius:9px;background:var(--atw-card)}.atw-tree-summary-badges{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.atw-tree-list{list-style:none;margin:6px 0 0;padding-inline-start:20px;border-inline-start:2px solid var(--atw-line)}.atw-tree-list.atw-tree-roots{margin-top:0;padding-inline-start:0;border-inline-start:0}.atw-tree-item{position:relative;margin-block:8px;min-width:0}.atw-tree-list:not(.atw-tree-roots)>.atw-tree-item::before{content:"";position:absolute;left:-20px;top:18px;width:14px;border-top:2px solid var(--atw-line)}.atw-tree-row{display:flex;align-items:stretch;gap:6px;min-width:0}.atw-tree-toggle{width:24px;min-width:24px;min-height:28px;padding:0!important;flex:none;align-self:center;display:inline-flex;align-items:center;justify-content:center;font-size:11px;border-radius:6px}.atw-tree-card{flex:1;min-width:0;display:flex;flex-direction:column;gap:5px;text-align:left;padding:10px 12px;border:1px solid var(--atw-line);border-radius:9px;background:var(--atw-card);transition:border-color 140ms,box-shadow 140ms}.atw-tree-card:hover{border-color:var(--atw-accent);box-shadow:0 2px 8px rgba(0,0,0,.05)}.atw-tree-card[data-ready=true]{border-color:color-mix(in srgb,#14a184 55%,var(--atw-line));background:color-mix(in srgb,#14a184 5%,var(--atw-card))}.atw-tree-card[data-status=blocked]{border-color:color-mix(in srgb,#dc7950 60%,var(--atw-line))}.atw-tree-card[data-dim=true]{opacity:.58}.atw-tree-card-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}.atw-tree-title{font-weight:650;font-size:13px;overflow-wrap:anywhere;min-width:0}.atw-tree-meta{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;color:var(--atw-muted)}.atw-tree-ref{display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border:1px dashed var(--atw-line);border-radius:7px;background:var(--atw-bg);color:var(--atw-muted);font-size:12px;text-align:left}.atw-tree-ref:hover{border-color:var(--atw-accent);color:var(--atw-text)}
.atw-teamrow{display:grid;grid-template-columns:10px minmax(0,1fr) auto;gap:3px 9px;align-items:center;width:100%;text-align:left;padding:7px 10px;background:none;border:0;border-bottom:1px solid var(--atw-line);border-radius:6px;transition:background-color 140ms}
.atw-teamrow:hover{background:color-mix(in srgb,var(--atw-line) 25%,transparent)}
.atw-teamrow .atw-dot{grid-column:1;grid-row:1/span 2}
.atw-teamnm{grid-column:2;grid-row:1;font-size:13px;font-weight:600;display:flex;gap:6px;align-items:baseline;min-width:0}
.atw-teamrow .atw-cb{grid-column:3;grid-row:1/span 2}
.atw-teamtk{grid-column:2;grid-row:2;font-size:13px;color:var(--atw-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.atw-team-foot{margin-top:auto;padding-top:10px;border-top:1px solid var(--atw-line);font-size:13px;color:var(--atw-muted)}
.atw-cb{display:inline-flex;align-items:center;font-size:12px;font-weight:600;line-height:1.7;padding:1px 8px;border-radius:999px;border:1px solid var(--atw-line);background:var(--atw-bg);color:var(--atw-muted);white-space:nowrap}
.atw-cb.info{color:#14506e;background:#e6f1f9;border-color:#a3c6df}
.atw-cb.ok{color:#0b6b3a;background:#e5f6ec;border-color:#8ec9a6}
.atw-cb.err{color:#9c1c1c;background:#fdeaea;border-color:#ecaaaa}
.atw-cb.neutral{color:#45525c;background:#eef1f4;border-color:#c0cad1}
.atw-cb.unknown{color:#45525c;background:#eef1f4;border-color:#c0cad1;border-style:dashed}
.atw-outcomes{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}
.atw-outcome{display:flex;gap:9px;align-items:flex-start;text-align:left;border:1px solid var(--atw-line);border-radius:8px;background:var(--atw-card);padding:10px 12px;min-width:0}
.atw-oic{font-size:14px;font-weight:800;line-height:1.4;flex:0 0 auto}
.atw-outcome.ok .atw-oic{color:#0b6b3a}
.atw-outcome.err .atw-oic{color:#9c1c1c}
.atw-outcome.unknown .atw-oic{color:var(--atw-muted)}
.atw-progress-panel{border:1px solid var(--atw-line);border-radius:12px;background:var(--atw-card);padding:12px 14px;margin-bottom:12px;display:flex;flex-direction:column;gap:10px;min-width:0}
.atw-progress-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}
.atw-progress-head h2{margin:0;font-size:14px;font-weight:700}
.atw-progress-track{height:7px;border-radius:999px;background:color-mix(in srgb,var(--atw-line) 55%,var(--atw-bg));overflow:hidden;flex:1 1 140px;min-width:100px}
.atw-progress-fill{height:100%;border-radius:999px;background:var(--atw-accent);transition:width 180ms ease}
.atw-progress-projects{display:flex;gap:8px;flex-wrap:wrap}
.atw-progress-proj{display:inline-flex;align-items:center;gap:6px;padding:4px 9px;border:1px solid var(--atw-line);border-radius:8px;background:var(--atw-bg);font-size:12px;min-width:0}
.atw-progress-rows{display:flex;flex-direction:column;gap:6px;max-height:210px;overflow:auto;overscroll-behavior:contain}
.atw-progress-row{display:grid;grid-template-columns:auto minmax(0,1.2fr) minmax(0,.9fr) minmax(0,1.6fr) auto;gap:8px;align-items:center;padding:7px 10px;border:1px solid var(--atw-line);border-radius:8px;background:var(--atw-bg);font-size:12.5px;min-width:0}
.atw-progress-row-title{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;display:inline-flex;align-items:center;gap:6px}
.atw-progress-row-who{display:inline-flex;align-items:center;gap:5px;color:var(--atw-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.atw-progress-row-sum{color:var(--atw-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.atw-stage-pill{display:inline-flex;align-items:center;gap:4px;padding:1px 7px;border-radius:999px;font-size:11px;font-weight:600;color:#14506e;background:#e6f1f9;border:1px solid #b5d2e6;flex:0 0 auto;white-space:nowrap}
.atw-progress-live{font-size:11px;color:var(--atw-accent-text);background:color-mix(in srgb,var(--atw-accent) 10%,transparent);padding:1px 6px;border-radius:6px;flex:0 0 auto}
.atw-card-progress{margin:6px 0 0;font-size:12px;line-height:1.45;color:var(--atw-muted);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.atw-progress-timeline{display:flex;flex-direction:column;gap:8px;margin-top:6px}
.atw-progress-entry{border-left:2px solid var(--atw-accent);padding:4px 0 4px 10px;font-size:12.5px}
.atw-board-progress{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:8px 12px;margin-bottom:8px;border:1px solid var(--atw-line);border-radius:9px;background:var(--atw-card);font-size:12.5px}
.atw-batch-stepper{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:8px 0}
.atw-batch-step{display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:999px;border:1px solid var(--atw-line);font-size:11.5px;color:var(--atw-muted);background:var(--atw-bg)}
.atw-batch-step-dot{width:7px;height:7px;border-radius:50%;background:var(--atw-line);display:inline-block}
.atw-batch-step[data-state=done]{color:#0b6b3a;border-color:#8ec9a6;background:#e5f6ec}.atw-batch-step[data-state=done] .atw-batch-step-dot{background:#12805c}
.atw-batch-step[data-state=active]{color:#14506e;border-color:#a3c6df;background:#e6f1f9;font-weight:600}.atw-batch-step[data-state=active] .atw-batch-step-dot{background:#14506e}
.atw-batch-step[data-state=warn]{color:#9c1c1c;border-color:#ecaaaa;background:#fdeaea;font-weight:600}.atw-batch-step[data-state=warn] .atw-batch-step-dot{background:#9c1c1c}
.atw-decision-digest{border:1px solid var(--atw-line);border-radius:10px;background:var(--atw-bg);padding:10px 12px;margin:10px 0;display:flex;flex-direction:column;gap:6px;min-width:0}
.atw-digest-preview{margin:4px 0 6px;font-size:12.5px;line-height:1.5;color:var(--atw-text);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.atw-digest-full{max-height:240px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;margin-top:6px}
.atw-session-group-head{margin:12px 0 6px;font-size:12.5px;font-weight:700;color:var(--atw-muted);display:flex;align-items:center;gap:6px}
@media(max-width:860px){.atw-progress-row{grid-template-columns:auto minmax(0,1fr) auto}.atw-progress-row-who,.atw-progress-row-sum{display:none}}
.atw-ot{display:block;font-size:12px;font-weight:600;line-height:1.45}
.atw-od{display:block;font-size:13px;color:var(--atw-muted);margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.atw-modal-overlay{position:absolute;inset:0;background:#0f111552;z-index:40;display:flex;align-items:center;justify-content:center;padding:24px}
.atw-project-dialog{position:fixed;inset:0;width:100vw;height:100vh;height:100dvh;max-width:none;max-height:none;margin:0;padding:24px;border:0;box-sizing:border-box;background:transparent;color:inherit;display:flex;align-items:center;justify-content:center;overflow:hidden}.atw-project-dialog::backdrop{background:#0f111552}.atw-project-dialog:not([open]){display:none}
.atw-modal{background:var(--atw-card);border:1px solid var(--atw-line);border-radius:16px;width:880px;max-width:100%;max-height:100%;display:flex;flex-direction:column;box-shadow:var(--atw-shadow)}
.atw-modal.w1080{width:1080px}.atw-modal.w1440{width:1440px}.atw-modal-workspace{height:100%}
.atw-modal.w640{width:640px}
.atw-dispatch-summary{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 20px;margin:12px 0 18px}.atw-dispatch-summary>div{min-width:0;padding:8px 0;border-bottom:1px solid var(--atw-line)}.atw-dispatch-summary dt{font-size:12px;color:var(--atw-muted);margin-bottom:4px}.atw-dispatch-summary dd{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}.atw-dispatch-summary>p{grid-column:1/-1}.atw-dispatch-dimensions{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.atw-dispatch-dimensions>p{padding:10px;margin:0}.atw-dispatch-body{border:1px solid var(--atw-line);background:var(--atw-bg);border-radius:8px;padding:12px;max-height:300px;overflow:auto}@media(max-width:620px){.atw-dispatch-summary,.atw-dispatch-dimensions{grid-template-columns:1fr}}
.atw-modal.w880{width:880px}.atw-modal-heading{flex:1;min-width:0}.atw-modal-heading p{margin:3px 0 0;font-size:12px;color:var(--atw-muted)}.atw-modal-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.atw-modal-tools-tabs{flex:none;padding:8px 16px 0;border-bottom:1px solid var(--atw-line);background:var(--atw-card)}.atw-modal-tools-tabs .atw-tabs{margin:0;border:0;padding:0}.atw-icon-button{width:32px;height:32px;min-width:32px;padding:0!important;display:inline-flex;align-items:center;justify-content:center;flex:none;border-radius:8px}.atw-icon-button svg{width:16px;height:16px;pointer-events:none}.atw-guide{padding-left:22px;display:grid;gap:18px}.atw-guide li p{margin:4px 0 8px;color:var(--atw-muted)}.atw-workspace-details>button{justify-self:start}.atw-workspace-details>details:last-of-type{margin-top:12px;padding-top:12px;border-top:1px solid var(--atw-line)}.atw-identity-card{margin:12px 0}.atw-identity-card h4{margin:10px 0 4px}.atw-identity-card .atw-actions{margin-top:8px}.atw-mission-nav{display:flex;gap:4px;align-items:center;flex-wrap:wrap}.atw-mission-nav button.atw-link{text-decoration:none!important;font-weight:600;font-size:12px;color:var(--atw-accent-text)!important;padding:4px 9px;border-radius:6px;border:1px solid transparent!important;background:transparent!important;transition:all 140ms}.atw-mission-nav button.atw-link:hover{color:var(--atw-accent)!important;background:color-mix(in srgb,var(--atw-accent) 10%,transparent)!important;border-color:color-mix(in srgb,var(--atw-accent) 26%,transparent)!important;text-decoration:none!important}.atw-mission-nav button.atw-link:focus-visible{outline:2px solid color-mix(in srgb,var(--atw-accent) 55%,transparent);outline-offset:1px}.atw-mission-read{display:flex;gap:8px;align-items:center;flex-wrap:wrap;border-left:1px solid var(--atw-line);padding-left:12px}
.atw-modal-head{display:flex;align-items:center;gap:10px;padding:10px 16px;border-bottom:1px solid var(--atw-line);flex-wrap:wrap;background:var(--atw-card)}
.atw-modal-head h3{font-size:14px;font-weight:700}
.atw-modal-body{padding:24px;overflow:auto;min-height:0;min-width:0}
.atw-modal-foot{margin:0;padding:8px 16px 10px;border-top:1px solid var(--atw-line);font-size:13px;color:var(--atw-muted);background:var(--atw-card)}
.atw-pgrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}
.atw-pcell{display:flex;flex-direction:column;gap:4px;align-items:flex-start;text-align:left;border:1px solid var(--atw-line);border-radius:8px;padding:11px 12px;background:var(--atw-card);min-width:0}
.atw-pcell[aria-current]{border-color:var(--atw-accent);background:color-mix(in srgb,var(--atw-accent) 9%,var(--atw-card))}
.atw-portfolio-toolbar{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:12px}.atw-portfolio-toolbar>input{flex:1 1 230px}.atw-portfolio-toolbar>h3{flex:1}.atw-commander-line{display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding:12px 0;border-bottom:1px solid var(--atw-line);overflow-wrap:anywhere}.atw-commander-line>div{flex:1 1 190px;min-width:0}.atw-commander-line+.atw-portfolio-toolbar{margin-top:16px}.atw-status-chip{color:var(--atw-muted)}.atw-status-chip[data-state=ready]{color:var(--atw-accent-text);border-color:color-mix(in srgb,var(--atw-accent) 40%,var(--atw-line));background:color-mix(in srgb,var(--atw-accent) 9%,var(--atw-card))}.atw-status-chip[data-state=inactive]{color:var(--atw-muted);border-color:var(--atw-line);background:color-mix(in srgb,var(--atw-muted) 7%,var(--atw-card))}.atw-status-chip[data-state=unknown]{border-style:dashed;color:var(--atw-muted)}.atw-status-link .atw-status-chip{display:inline-block}.atw-pcell .atw-row{max-width:100%;flex-wrap:wrap}.atw-pcell>span{max-width:100%}
.atw-bulk-wrap{display:flex;flex-direction:column;gap:14px;min-width:0;margin-bottom:0}.atw-bulk-intro{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}.atw-bulk-stats{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.atw-bulk-card{border:1px solid var(--atw-line);border-radius:10px;padding:14px 16px;background:var(--atw-card);display:flex;flex-direction:column;gap:12px;min-width:0}.atw-bulk-card-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}.atw-bulk-card-head h4{margin:0;font-size:13.5px;font-weight:700}.atw-bulk-toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.atw-bulk-toolbar>input{flex:1 1 200px;min-width:150px}.atw-bulk-filters{display:inline-flex;gap:4px;flex-wrap:wrap;padding:3px;border-radius:8px;background:color-mix(in srgb,var(--atw-line) 24%,var(--atw-bg));border:1px solid var(--atw-line)}.atw-bulk-filters>button{min-height:26px;padding:2px 9px;font-size:12px;border-color:transparent;background:transparent;box-shadow:none;border-radius:6px}.atw-bulk-filters>button[aria-pressed=true]{background:var(--atw-card);border-color:var(--atw-line);font-weight:650;box-shadow:0 1px 2px rgba(0,0,0,.08)}.atw-bulk-quick{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;font-size:12.5px}.atw-bulk-quick-actions{display:inline-flex;align-items:center;gap:10px;flex-wrap:wrap}.atw-bulk-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,265px),1fr));gap:10px;max-height:290px;overflow:auto;padding:2px;overscroll-behavior:contain}.atw-bulk-item{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:start;column-gap:10px;row-gap:5px;min-width:0;padding:10px 12px;border:1px solid var(--atw-line);border-radius:9px;background:var(--atw-bg);cursor:pointer;transition:border-color 140ms,background-color 140ms,box-shadow 140ms}.atw-bulk-item:hover{border-color:color-mix(in srgb,var(--atw-accent) 45%,var(--atw-line));background:var(--atw-card)}.atw-bulk-item[data-selected=true]{border-color:var(--atw-accent);background:color-mix(in srgb,var(--atw-accent) 7%,var(--atw-card));box-shadow:0 1px 4px color-mix(in srgb,var(--atw-accent) 14%,transparent)}.atw-bulk-item-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}.atw-bulk-item-title{font-weight:650;font-size:13px;overflow-wrap:anywhere;min-width:0}.atw-bulk-item-path{grid-column:2;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11.5px;color:var(--atw-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%}.atw-bulk-item-badges{grid-column:2;display:flex;align-items:center;gap:5px;flex-wrap:wrap;min-width:0}.atw-bulk-ops{display:grid;grid-template-columns:minmax(220px,.8fr) minmax(0,1.4fr);gap:12px;align-items:stretch}.atw-bulk-panel{border:1px solid var(--atw-line);border-radius:10px;padding:14px 16px;background:var(--atw-card);display:flex;flex-direction:column;gap:10px;min-width:0}.atw-bulk-panel h4{margin:0;font-size:13.5px;font-weight:700}.atw-bulk-panel-foot{margin-top:auto;padding-top:6px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}.atw-bulk-models{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;align-items:end}.atw-bulk-models .atw-field{margin-bottom:0;gap:4px}.atw-bulk-notice{margin:0;padding:8px 10px;border-radius:7px;font-size:12.5px;background:color-mix(in srgb,#d3a13f 12%,var(--atw-bg));border:1px solid color-mix(in srgb,#d3a13f 45%,var(--atw-line));color:var(--atw-text)}@media(max-width:820px){.atw-bulk-ops{grid-template-columns:1fr}}
.atw-archive{flex:1;min-height:0;overflow:auto;padding:16px 22px}
.atw-archive-tools{margin-bottom:14px}
.atw-archive-tools input{flex:0 0 320px}
.atw-archive-sec{position:sticky;top:0;background:var(--atw-bg);padding:8px 0;margin:18px 0 10px;border-bottom:1px solid var(--atw-line);font-size:15px}
@media (max-width:1100px){.atw-pgrid{grid-template-columns:1fr}}
@container cockpit-layout (max-width:800px){.atw-cockpit{grid-template-columns:minmax(0,1fr);grid-template-areas:'queue' 'team' 'outcomes';grid-template-rows:minmax(0,1fr) minmax(72px,.28fr) minmax(56px,.22fr)}.atw-cockpit.has-empty-team{grid-template-rows:minmax(0,1fr) auto minmax(56px,.22fr)}.atw-cockpit.has-empty-outcomes{grid-template-rows:minmax(0,1fr) minmax(72px,.28fr) auto}.atw-cockpit.has-empty-team.has-empty-outcomes{grid-template-rows:minmax(0,1fr) auto auto}.atw-zone-team.is-empty{display:flex;flex-direction:column;gap:4px}.atw-zone-team.is-empty>.atw-teamlist{align-self:stretch}.atw-zone-team.is-empty>.atw-team-more{align-self:flex-start}.atw-zone-out.is-empty{gap:4px 10px}.atw-zone-out.is-empty>.atw-zone-head{gap:6px}.atw-zone-team.is-empty>.atw-team-foot{font-size:12px}.atw-zone-out>.atw-outcomes{grid-template-columns:1fr}}

.atw :focus-visible{outline:2px solid var(--atw-accent-text);outline-offset:3px}.atw button{min-height:32px}.atw .atw-link{min-height:28px}
.atw-mission{gap:8px}.atw-mission-context{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0;flex:1 0 100%}.atw-mission-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.atw-mission-secondary{display:flex;gap:6px 12px;align-items:center;flex-wrap:wrap;justify-content:flex-start;flex:1 1 560px;min-width:0;font-size:12px}.atw-mission-path{max-width:180px;font-size:12px}.atw-mission select{max-width:230px;min-width:0}.atw-scope{font-size:13px;color:var(--atw-muted)}
.atw-queue-toggle{flex:none;align-self:flex-start;margin-top:8px}.atw-qcard{padding:9px 10px;gap:4px 10px;flex:none;border-radius:9px}.atw-qwhy{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;margin:0}.atw-qrel{margin:0}.atw-zone-head{flex-wrap:wrap}.atw-teamnm{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}.atw-team-foot{font-size:12px}.atw-team-more{margin-top:8px;align-self:flex-start}.atw-identity-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.atw-identity-grid>*{min-width:0}.atw-modal-body pre{white-space:pre-wrap;overflow-wrap:anywhere}.atw-modal-overlay{position:fixed;padding:24px}.atw-modal-head,.atw-modal-foot{flex-shrink:0}.atw-modal-body{overscroll-behavior:contain}@media(max-height:650px){.atw-project-body .atw-main{overflow:auto;display:block;padding:8px 12px}.atw-project-body .atw-main>[role=tabpanel].atw-task-panel{overflow:visible;display:block}.atw-project-body .atw-title{margin-bottom:5px}.atw-project-body .atw-title p{max-height:20px}.atw-task-panel>.atw-banner{max-height:90px;margin-bottom:4px}.atw-task-panel>.atw-filters{margin-bottom:4px}.atw-task-panel>.atw-board{height:auto;min-height:240px}.atw-project-body>.atw-sidebar{max-height:60px}.atw-project-body .atw-stats{grid-template-columns:repeat(5,minmax(0,1fr));gap:4px;margin-bottom:5px}.atw-project-body .atw-stat{padding:3px 5px}.atw-project-body .atw-stat b{font-size:15px}.atw-project-body .atw-tabs{margin-bottom:5px}}.atw-modal-head h3{overflow-wrap:anywhere;min-width:0}.atw-modal label input,.atw-modal label select,.atw-modal label textarea{max-width:100%;box-sizing:border-box}
.atw-teamlist .atw-teamrow:nth-child(n+9){display:none}
.atw-draft-editor{min-width:0}.atw-draft-editor[data-highlight="adopted"],.atw-draft-editor[data-highlight="undone"]{animation:atw-draft-adopt 1.8s ease-out}.atw-draft-diff{max-height:320px;overflow:auto;overscroll-behavior:contain}.atw-draft-diff-row{display:grid;grid-template-columns:minmax(100px,.5fr) minmax(0,1fr) minmax(0,1fr);gap:8px;padding:8px 0;border-bottom:1px solid var(--atw-border,#ccd4dc)}.atw-draft-diff-row p{white-space:pre-wrap;overflow-wrap:anywhere;margin:0}.atw-draft-old{background:#fce8e6;color:#7b2621}.atw-draft-new{background:#e5f4ea;color:#19552b}.atw-draft-editor details{margin:8px 0}.atw-draft-editor pre{white-space:pre-wrap;overflow-wrap:anywhere}.atw-draft-editor textarea{min-height:80px}.atw-draft-editor [role="alert"]{overflow-wrap:anywhere}@keyframes atw-draft-adopt{from{outline:3px solid #a96a13;background:#fff2cb}to{outline:0 solid transparent}}@media(prefers-reduced-motion:reduce){.atw-draft-editor{animation:none!important}}@media(max-width:760px){.atw-draft-diff-row{grid-template-columns:minmax(0,1fr)}.atw-draft-diff-row strong{overflow-wrap:anywhere}}
@media (min-width:1101px) and (max-width:1300px){.atw-teamlist .atw-teamrow:nth-child(n+7){display:none}.atw-qwhy{-webkit-line-clamp:1}.atw-qcard{font-size:12px}.atw-mission-path{max-width:140px}}
@media (max-width:1100px){.atw-zone{min-height:0}.atw-qlist{min-height:0}.atw-mission{padding:10px 16px}.atw-mission-context{flex-basis:100%}.atw-mission-actions{flex:0 1 auto}.atw-mission-secondary{flex-basis:420px}.atw-identity-grid{grid-template-columns:1fr}.atw-modal-overlay{padding:16px}.atw-project-dialog{padding:16px}.atw-modal{max-height:calc(100dvh - 32px)}.atw-cockpit-wrap{padding:12px 16px}}
.atw-mission-context{flex:1 1 460px}.atw-mission-context>.atw-mission-proj{max-width:min(240px,100%)}.atw-mission-secondary{flex:1 0 100%;justify-content:space-between;border-top:1px solid var(--atw-line);padding-top:6px}.atw-mission-read{border:0;padding:0}.atw-pgrid{grid-template-columns:repeat(auto-fit,minmax(min(235px,100%),1fr));gap:10px;margin-top:12px}
@media(max-height:650px){
@container cockpit-layout (max-width:800px){.atw-cockpit{display:flex;flex-direction:column;overflow:auto;overscroll-behavior:contain;gap:8px}.atw-zone-queue{flex:0 0 240px;min-height:240px;overflow:auto}.atw-zone-team,.atw-zone-team.is-empty{flex:0 0 110px;min-height:0;max-height:110px;overflow:auto}.atw-zone-out,.atw-zone-out.is-empty{flex:0 0 90px;min-height:0;max-height:90px;overflow:auto}.atw-cockpit.has-empty-team.has-empty-outcomes>.atw-zone-out{align-self:stretch}}
}
@supports (background:color-mix(in srgb,white 80%,transparent)){.atw,.dsh-agt{--atw-bg:color-mix(in srgb,var(--atw-accent) 6%,var(--dsw-alias-bg-layer-1,#f3f4f7));--atw-accent-text:color-mix(in srgb,var(--atw-accent) 55%,var(--atw-text));--atw-material-color:color-mix(in srgb,var(--atw-accent) 4%,var(--atw-card));--atw-material:color-mix(in srgb,var(--atw-material-color) 82%,transparent)}}
@supports (background:color-mix(in srgb,white 80%,transparent)) and ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){.atw-header,.atw-sidebar,.atw-mission,.atw-modal{background:var(--atw-material);-webkit-backdrop-filter:saturate(145%) blur(18px);backdrop-filter:saturate(145%) blur(18px)}.atw-modal .atw-sidebar{backdrop-filter:none;-webkit-backdrop-filter:none}.atw-modal-head,.atw-modal-foot{background:transparent}.atw-modal-body{background:var(--atw-card);background:var(--atw-material-strong)}}
@media(prefers-color-scheme:dark){.atw:not([data-theme="light"]),.dsh-agt:not([data-theme="light"]){--atw-text:var(--dsw-alias-label-primary,#f2f3f5);--atw-muted:var(--dsw-alias-label-secondary,#b5b8c0);--atw-bg:var(--dsw-alias-bg-layer-1,#202124);--atw-card:var(--dsw-alias-bg-layer-2,#2b2d31);--atw-line:var(--dsw-alias-border-l2,rgba(255,255,255,.16))}}
@supports (background:color-mix(in srgb,white 80%,transparent)){@media(prefers-color-scheme:dark){.atw:not([data-theme="light"]),.dsh-agt:not([data-theme="light"]){--atw-bg:color-mix(in srgb,var(--atw-accent) 6%,var(--dsw-alias-bg-layer-1,#202124))}}}
@media(prefers-reduced-transparency:reduce),(prefers-contrast:more){.atw-header,.atw-sidebar,.atw-mission,.atw-modal,.atw-modal-head,.atw-modal-foot,.atw-modal-body{background:var(--atw-card);-webkit-backdrop-filter:none;backdrop-filter:none}}
@media(forced-colors:active){.atw,.dsh-agt{--atw-control-text:ButtonText;--atw-text:CanvasText;--atw-muted:CanvasText;--atw-bg:Canvas;--atw-card:Canvas;--atw-line:CanvasText;--atw-accent:Highlight;--atw-accent-foreground:HighlightText;--atw-accent-text:Highlight}.atw,.atw-header,.atw-sidebar,.atw-mission,.atw-modal,.atw-modal-head,.atw-modal-foot,.atw-modal-body{background:Canvas;backdrop-filter:none;box-shadow:none}.atw-tabs{background:Canvas}.atw-tab[aria-selected=true]{background:ButtonFace;color:ButtonText;outline:1px solid Highlight}.atw :focus-visible,.dsh-agt :focus-visible{outline:2px solid Highlight}}
@media(prefers-reduced-motion:reduce){:is(.atw,.dsh-agt) :is(button,input,textarea,select),.atw *, .dsh-agt *{scroll-behavior:auto;transition:none}}
`

export function buildClient(React) {
  const h = React.createElement
  const { useState, useEffect, useRef, useCallback } = React
  const {DraftAssistant,RolePromptForm}=createDraftWorkbench(React,{api,draftApi,createDraftEditor,reduceDraftEditor})
  const { TaskDispatch, DispatchRecord, DispatchTracking, DispatchModal } = createDispatchWorkbench(React,{api,collaborationApi,renderSessionPicker,DraftAssistant,recordDraftOperation})
  const {OrgBindings,ProjectCommanders}=createOrgBindingWorkbench(React,{api,collaborationApi})
  const { XMindBranchTree, TopologyPage } = createTopologyPanel(React, { buildIdentifiedOrgTree, activityLabel, date })
  // A single broken pane must never take the whole workbench down: the host turns an
  // uncaught render error into 「工作台加载失败」 and the operator loses every other panel.
  // Test harnesses build this bundle with a minimal React shim that has no Component base.
  // Fall back to a passthrough class so the module still evaluates; the real host always
  // supplies Component and gets the error boundary behaviour.
  const PaneBase = React.Component || class { constructor(props){this.props=props||{};this.state={}} render(){return this.props.children} }
  class SafePane extends PaneBase {
    constructor(props){super(props);this.state={error:''}}
    static getDerivedStateFromError(error){return {error:String(error&&error.message||error||'未知错误')}}
    componentDidCatch(error){try{console.warn('[dsh-agent-team] pane failure',error&&error.stack||error)}catch{}}
    render(){
      if(!this.state.error)return this.props.children
      return h('section',{className:'atw-banner atw-error',role:'alert'},
        h('p',null,'这块面板渲染失败：'+this.state.error),
        h('p',{className:'atw-muted'},'其余功能仍可用。请把上面这句话原样发给开发定位。'),
        this.props.onRetry?h('button',{type:'button',onClick:()=>this.setState({error:''})},'重试渲染'):null)
    }
  }
  function useModalFocus(open,onClose,busy=false) {
    const shell=useRef(null),opener=useRef(null),yielded=useRef(false),state=useRef({open,onClose,busy});state.current={open,onClose,busy}
    const ref=useCallback(node=>{shell.current=node},[])
    useEffect(()=>{
      if(!open)return
      yielded.current=false
      opener.current=globalThis.document?.activeElement
      shell.current?.focus({preventScroll:true})
      const contain=event=>{
        if(yielded.current)return
        const dialogs=[...globalThis.document.querySelectorAll('[role="dialog"],dialog:modal')].filter(el=>el.getClientRects().length)
        if(dialogs.at(-1)===shell.current&&!shell.current.contains(event.target))shell.current.focus({preventScroll:true})
      }
      globalThis.document?.addEventListener('focusin',contain)
      globalThis.document?.addEventListener('keydown',onKeyDown)
      return()=>{globalThis.document?.removeEventListener('focusin',contain);globalThis.document?.removeEventListener('keydown',onKeyDown);if(!yielded.current&&opener.current?.isConnected)opener.current.focus({preventScroll:true})}
    },[open])
    function onKeyDown(event){
      const dialogs=[...globalThis.document.querySelectorAll('[role="dialog"],dialog:modal')].filter(el=>el.getClientRects().length)
      if(event.defaultPrevented||yielded.current||!state.current.open||dialogs.at(-1)!==shell.current)return
      if(event.key==='Escape'&&!state.current.busy){event.preventDefault();event.stopPropagation();state.current.onClose()}
      if(event.key==='Tab'){
        const controls=[...shell.current.querySelectorAll('button,input,select,textarea,a[href],summary,[tabindex="0"]')].filter(el=>!el.disabled&&el.getClientRects().length&&!el.closest('[hidden],[inert]'))
        const first=controls[0],last=controls.at(-1),active=globalThis.document.activeElement
        if(!first){event.preventDefault();shell.current.focus()}
        else if(event.shiftKey&&(active===first||active===shell.current)){event.preventDefault();last.focus()}
        else if(!event.shiftKey&&(active===last||active===shell.current)){event.preventDefault();first.focus()}
      }
    }
    return {ref,onKeyDown,yieldFocus:()=>{yielded.current=true},resumeFocus:()=>{yielded.current=false}}
  }
  function useNativeDialog(open,onClose,busy=false) {
    const element=useRef(null),state=useRef({onClose,busy})
    state.current={onClose,busy}
    const ref=useCallback(node=>{element.current=node},[])
    // A native <dialog> in the top layer paints a viewport-sized ::backdrop. When the
    // panel that owns the dialog is hidden — an ancestor with display:none collapses
    // the dialog to nothing — that backdrop still swallows every click on the page
    // while no dialog is visible at all. So the top layer is only kept while the
    // dialog really has a box, and it is dropped again as soon as that box vanishes.
    const hasBox=dialog=>!!dialog.getClientRects?.().length
    useEffect(()=>{
      if(!open)return
      const dialog=element.current
      if(!dialog||typeof dialog.showModal!=='function')return
      const cancel=event=>{event.preventDefault();if(!state.current.busy)state.current.onClose()}
      const backdrop=event=>{if(event.target===dialog&&!state.current.busy)state.current.onClose()}
      const leaveTopLayer=()=>{if(dialog.open&&!hasBox(dialog))dialog.close()}
      if(!dialog.open){dialog.showModal();leaveTopLayer()}
      dialog.addEventListener('cancel',cancel)
      dialog.addEventListener('click',backdrop)
      const observer=typeof ResizeObserver==='function'?new ResizeObserver(leaveTopLayer):null
      observer?.observe(dialog)
      return()=>{observer?.disconnect();dialog.removeEventListener('cancel',cancel);dialog.removeEventListener('click',backdrop);if(dialog.open)dialog.close()}
    },[open])
    return {ref, close: () => { if (element.current?.open) element.current.close() },
      reopen: () => { const dialog=element.current;if(dialog?.isConnected&&!dialog.open){dialog.showModal?.();if(dialog.open&&!hasBox(dialog))dialog.close()} }}
  }
  // The stylesheet is attached to document.head independently of panel visibility.
  // Detached modal boundaries also carry dsh-agt so scoped controls and tokens
  // remain styled without relying on a particular outer workbench wrapper.
  // The token keeps a second mount from duplicating the sheet.
  const STYLE_ID = 'dsh-agent-team:panels'
  // Call-chain presentation (BU-02): foldable entries, single-line summaries,
  // truncation with an explicit expand control, and a bounded height for the
  // tool output <pre> so a 2910-char result can no longer become an 816px block.
  const CHAIN_CSS = `
.atw-limitations{margin:8px 0;padding-left:18px;min-width:0}
.atw-limitations li{margin:4px 0;overflow-wrap:anywhere}
.atw-chain{display:flex;flex-direction:column;gap:6px;min-width:0;max-width:100%}
.atw-chain>.atw-chain-entry,.atw-chain>.atw-chain-group{min-width:0;max-width:100%;border-left:3px solid var(--atw-accent);background:var(--atw-card);border-radius:0 7px 7px 0;padding:8px 12px}
.atw-chain-error{border-left-color:#c0392b}
.atw-chain-summary{display:flex;flex-direction:column;align-items:stretch;gap:2px;min-width:0;max-width:100%;cursor:pointer}
.atw-chain-head{display:flex;align-items:baseline;flex-wrap:nowrap;gap:6px;min-width:0;width:100%;max-width:100%}
.atw-chain-head>strong{flex:0 1 auto;max-width:100%;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.atw-chain-head>.atw-mini-badge{flex:0 0 auto}
.atw-chain-index{flex:0 0 auto;color:var(--atw-muted);font-size:12px;font-variant-numeric:tabular-nums}
.atw-chain-dur{flex:0 0 auto;font-size:12px}
.atw-chain-time{flex:0 1 96px;min-width:0;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px}
.atw-chain-preview{display:block;width:100%;max-width:100%;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;color:var(--atw-muted)}
.atw-chain-body{min-width:0;padding-top:8px}
.atw-chain-body>p{margin:4px 0}
.atw-chain-args{margin:6px 0;min-width:0}
.atw-chain-args>summary,.atw-long>summary{cursor:pointer;font-size:12.5px;color:var(--atw-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.atw-chain-text{min-width:0}
.atw-chain-cut{margin:4px 0 0;font-size:12px}
.atw-member .atw-chain pre,.atw-recent-events .atw-chain pre,.atw-modal .atw-chain pre{max-height:240px;overflow:auto;overscroll-behavior:contain;white-space:pre-wrap;overflow-wrap:anywhere}
.atw-modal-body pre{max-height:320px;overflow:auto;overscroll-behavior:contain}
.atw-chain-clip{margin:4px 0}
.atw-chain-group-body{display:flex;flex-direction:column;gap:6px}
.atw-chain-group-body .atw-chain-entry{background:color-mix(in srgb,var(--atw-card) 88%,var(--atw-bg))}
.atw-event{min-width:0}
@media(max-width:760px){.atw-chain-time{display:none}.atw-chain-summary>strong{max-width:55%}}
`
  function ensureStyles() {
    if (typeof document === 'undefined' || !document.head) return
    let node = document.getElementById(STYLE_ID)
    if (!node) {
      node = document.createElement('style')
      node.id = STYLE_ID
      document.head.appendChild(node)
    }
    node.textContent = [CSS, SHELL_CSS, COCKPIT_CSS, MODEL_CSS, MANAGER_CSS, CHAIN_CSS].join('\n')
  }  function useStore(store) {
    const [snapshot, setSnapshot] = useState(() => store?.getSnapshot?.() || EMPTY_LIST)
    useEffect(() => {
      const update = () => setSnapshot(store?.getSnapshot?.() || EMPTY_LIST)
      update()
      return store?.subscribe?.(update)
    }, [store])
    return snapshot
  }
  function HealthDimensions({ project }) {
    const dimensions = array(project.health?.dimensions || project.health)
    return h('details', null, h('summary', null, `健康维度 · ${dimensions.length || '未知'}${project.error ? ' · 数据已过期' : ''}`),
      ...dimensions.map((dimension, index) => h('div', { key: dimension.key || index, className: 'atw-session-row' }, h('strong', null, `${dimension.label || dimension.key || '维度'} · ${{ attention: '需关注', observed: '已观察', unknown: '未知' }[dimension.status] || '未知'}`), h('p', null, asText(dimension.reason) || '未提供判断依据'), h('p', { className: 'atw-muted' }, `来源：${asText(dimension.source) || '未知'}`))),
      !dimensions.length ? h('p', { className: 'atw-muted' }, '服务尚未提供健康维度，不计算健康分数。') : null)
  }
  // —— 工具调用链（BU-02）：tool/call 与 tool/result 按调用配对、相邻同名调用合并、
  //    默认折叠、长参数与长输出分别折叠、长文本截断后给出展开入口。 ——
  // observe 端已给出 recentGroups；旧 payload 或概览路径没有该字段时，前端用同一规则
  // 现场分组，保证两个渲染点的条目数一致。
  const CHAIN_TEXT_LIMIT = 600
  const chainMs = (from, to) => {
    const a = typeof from === 'number' ? from : Date.parse(from ?? '')
    const b = typeof to === 'number' ? to : Date.parse(to ?? '')
    return Number.isFinite(a) && Number.isFinite(b) && b >= a ? b - a : null
  }
  const chainDuration = ms => !Number.isFinite(ms) ? '' : ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0)}s`
  const chainPreview = (value, limit = 90) => {
    const line = asText(value).replace(/\s+/g, ' ').trim()
    return line.length > limit ? `${line.slice(0, limit)}…` : line
  }
  const chainStatus = item => item.pending ? { label: '调用中', state: 'unknown' } : item.error ? { label: '失败', state: 'blocked' } : { label: '完成', state: 'ready' }
  function groupChainItems(items) {
    const groups = []
    for (const item of array(items)) {
      const runnable = item.kind === 'tool' || item.kind === 'tool-result'
      const last = groups[groups.length - 1]
      if (runnable && last && last.kind === 'tool-run' && last.name === (item.name ?? null)) { last.items.push(item); last.count += 1; continue }
      if (runnable && last && (last.kind === 'tool' || last.kind === 'tool-result') && last.name === (item.name ?? null)) {
        groups[groups.length - 1] = { kind: 'tool-run', key: `run-${item.name ?? 'tool'}-${last.seq ?? last.key}`, name: item.name ?? null, count: 2, items: [last, item] }
        continue
      }
      groups.push(item)
    }
    return groups
  }
  function chainFromRecent(events) {
    const items = []; const byId = new Map()
    array(events).slice(-12).forEach((event, index) => {
      const base = { seq: event.seq ?? null, time: event.time ?? null }
      const text = asText(event.text ?? '')
      const error = Boolean(event.error)
      if (event.type === 'tool/call') {
        const item = { kind: 'tool', key: `tool-${event.toolId ?? 'x'}-${event.seq ?? index}`, name: event.toolName ?? null, id: event.toolId ?? null, ...base,
          argsText: asText(event.args ?? ''), argsChars: 0, argsTruncated: false, text: '', chars: 0, truncated: false, error, pending: true, duration: null }
        if (event.toolId != null) byId.set(event.toolId, item)
        items.push(item); return
      }
      if (event.type === 'tool/result') {
        const paired = event.toolId != null ? byId.get(event.toolId) : null
        if (paired && paired.pending) {
          paired.text = text; paired.chars = text.length; paired.error = error; paired.pending = false
          paired.duration = chainMs(paired.time, event.time); return
        }
        items.push({ kind: 'tool-result', key: `res-${event.toolId ?? 'x'}-${event.seq ?? index}`, name: event.toolName ?? null, id: event.toolId ?? null, ...base,
          argsText: '', argsChars: 0, argsTruncated: false, text, chars: text.length, truncated: false, error, pending: false, duration: null }); return
      }
      items.push({ kind: 'event', key: `evt-${event.seq ?? index}-${index}`, type: event.type || '事件', ...base,
        argsText: '', argsChars: 0, argsTruncated: false, text, chars: text.length, truncated: false, error, pending: false, duration: null })
    })
    return groupChainItems(items)
  }
  function chainGroups(events, groups) {
    const provided = array(groups)
    if (provided.length) return provided.map((entry, index) => entry && typeof entry === 'object'
      ? { ...entry, key: entry.key ?? `grp-${entry.seq ?? index}-${index}` }
      : { kind: 'event', key: `grp-${index}`, type: '事件', text: asText(entry), truncated: false, chars: 0, pending: false, duration: null })
    return chainFromRecent(events)
  }
  // Text that is truncated by the data layer says so; text that is only long is
  // clipped here and expands in place. Neither path hides content silently.
  function ChainText({ text, truncated, chars }) {
    const value = asText(text)
    if (!value) return h('p', { className: 'atw-muted' }, '无文本内容')
    const clip = !truncated && value.length > CHAIN_TEXT_LIMIT
    return h('div', { className: 'atw-chain-text' },
      h('pre', { className: 'atw-chain-clip' }, clip ? `${value.slice(0, CHAIN_TEXT_LIMIT)}…` : value),
      clip ? h('details', { className: 'atw-long' }, h('summary', null, `展开全部（共 ${value.length} 字）`), h('pre', null, value)) : null,
      truncated ? h('p', { className: 'atw-muted atw-chain-cut' }, `内容过长：数据层仅保留最近 2000 字（原始 ${chars || '未知'} 字），头部已截断，无法展开。`) : null)
  }
  function ChainEntry({ item, order }) {
    const isTool = item.kind === 'tool' || item.kind === 'tool-result'
    const status = chainStatus(item)
    const duration = isTool ? chainDuration(item.duration) : ''
    const preview = chainPreview(item.text || item.argsText || '') || (isTool ? '等待输出' : '无文本内容')
    return h('details', { className: `atw-chain-entry atw-event${item.error ? ' atw-chain-error' : ''}`, key: item.key, 'data-kind': item.kind },
      h('summary', { className: 'atw-chain-summary' },
        h('span', { className: 'atw-chain-head' },
          h('span', { className: 'atw-chain-index' }, String(order)),
          h('strong', null, isTool ? item.name || '工具' : item.type || '事件'),
          isTool ? h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': status.state }, status.label) : null,
          duration ? h('span', { className: 'atw-muted atw-chain-dur' }, duration) : null,
          h('span', { className: 'atw-muted atw-chain-time' }, date(item.time))),
        h('span', { className: 'atw-chain-preview', title: preview }, preview)),
      h('div', { className: 'atw-chain-body' },
        isTool && item.id ? h('p', { className: 'atw-id atw-muted' }, `调用：${item.id}`) : null,
        isTool && item.argsText ? h('details', { className: 'atw-chain-args' },
          h('summary', null, `工具参数（${item.argsChars || item.argsText.length} 字）· 展开`),
          h('pre', null, item.argsText),
          item.argsTruncated ? h('p', { className: 'atw-muted atw-chain-cut' }, '参数过长：仅保留前 2000 字。') : null) : null,
        h('p', { className: 'atw-muted' }, isTool ? '输出' : '内容'),
        ChainText({ text: item.text, truncated: item.truncated, chars: item.chars }),
        asText(item.text).includes('\uFFFD') ? h('p', { className: 'atw-muted atw-chain-cut' }, '原始输出含非 UTF-8 的替换字符（\\uFFFD），无法还原。') : null))
  }
  function ChainGroup({ group, start }) {
    const items = array(group.items)
    const failed = items.filter(item => item.error).length
    const preview = chainPreview(items.map(item => item.text || item.argsText || '').filter(Boolean).join(' · ')) || '相邻同类调用'
    return h('details', { className: 'atw-chain-group atw-event', key: group.key, 'data-kind': 'tool-run', 'data-count': items.length },
      h('summary', { className: 'atw-chain-summary' },
        h('span', { className: 'atw-chain-head' },
          h('span', { className: 'atw-chain-index' }, `${start}–${start + Math.max(items.length, 1) - 1}`),
          h('strong', null, `${group.name || '工具'} ×${items.length}`),
          failed ? h('span', { className: 'atw-mini-badge atw-danger' }, `失败 ${failed}`) : h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': 'ready' }, '全部完成'),
          h('span', { className: 'atw-muted atw-chain-time' }, items[0] ? `${date(items[0].time)} 起` : '暂无时间')),
        h('span', { className: 'atw-chain-preview', title: preview }, preview)),
      h('div', { className: 'atw-chain-body atw-chain-group-body' },
        ...items.map((item, index) => h(ChainEntry, { item, order: start + index, key: item.key ?? `run-item-${start + index}` }))))
  }
  function EventChain({ events, groups, emptyText = '暂无可用的最近事件。' }) {
    const list = chainGroups(events, groups)
    if (!list.length) return h('p', { className: 'atw-muted' }, emptyText)
    let order = 0
    return h('div', { className: 'atw-chain', 'data-chain-entries': list.length },
      ...list.map((entry, index) => {
        if (entry && entry.kind === 'tool-run') {
          const start = order + 1; order += array(entry.items).length || 1
          return h(ChainGroup, { group: entry, start, key: entry.key ?? `run-${start}` })
        }
        order += 1
        return h(ChainEntry, { item: entry, order, key: entry?.key ?? `entry-${order}-${index}` })
      }))
  }
  // Progressive-disclosure helper: strips internal protocol headers and extracts
  // explicitly marked report sections (【结论】【阻塞】【证据】) when present, without
  // ever inventing text. Falls back to a clean clipped preview of the real text.
  function decisionDigest(raw, limit = 160) {
    const original = typeof raw === 'string' ? raw.trim() : ''
    if (!original) return { summary: '', conclusion: '', blocker: '', evidence: '', cleaned: '', truncated: false }
    let cleaned = original
    if (cleaned.startsWith('[[DSH-AGENT-TEAM-IDENTITY]]')) {
      const sepIdx = cleaned.indexOf('\n---\n')
      if (sepIdx !== -1) cleaned = cleaned.slice(sepIdx + 5).trim()
    } else if (cleaned.startsWith('[[DSH-AGENT-TEAM-RESULT]]')) {
      const marker = '下游最终回复摘要：'
      const idx = cleaned.indexOf(marker)
      if (idx !== -1) cleaned = cleaned.slice(idx + marker.length).trim()
    }
    const grab = pattern => {
      const match = cleaned.match(pattern)
      return match && match[1] ? match[1].trim().replace(/\s+/g, ' ') : ''
    }
    const conclusion = grab(/【结论】\s*[:：]?\s*([^\n]+)/)
    const blocker = grab(/【阻塞(?:\/决策)?】\s*[:：]?\s*([^\n]+)/)
    const evidence = grab(/【证据(?:路径)?】\s*[:：]?\s*([^\n]+)/)
    let summary = conclusion
    if (!summary) {
      const flat = cleaned.replace(/\r/g, '').split('\n').map(l => l.trim()).filter(Boolean).join(' ')
      summary = flat.length > limit ? `${flat.slice(0, limit)}…` : flat
    } else if (summary.length > limit) {
      summary = `${summary.slice(0, limit)}…`
    }
    const truncated = cleaned.length > limit || original.length > limit || (Boolean(conclusion) && cleaned.length > conclusion.length + 20)
    return { summary, conclusion, blocker, evidence, cleaned, truncated }
  }
  const { QuickActionCenter, BatchModelSwitchModal } = createRecoveryCenterPanel(React, {
    collaborationApi,
    array,
    date,
    requestId,
    slotName,
    sessionName,
    activityLabel,
    uiFailure,
    decisionDigest,
  })
  function ExecutionDetail({ row, onClose, onProject }) {
    if (!row) return null
    const execution = row.execution || {}, tool = execution.latestTool
    const phase = { tool_calling: '调用工具', working: '执行中', idle: '空闲', unknown: '未知' }[execution.phase] || '未知'
    const limitations = [...new Set(array(execution.limitations).map(asText).filter(Boolean))]
    const recentEvents = array(row.recent).slice(-12)
    const toolArgs = tool && tool.args != null ? asText(tool.args) : ''
    const digest = decisionDigest(row.lastText, 200)
    const hasBlocker = Boolean(digest.blocker && !/^无[。.]?$/.test(digest.blocker))
    return h('section', { className: 'atw-manager-pane', 'aria-label': '执行详情', style: { marginBottom: 16 } },
      h('div', { className: 'atw-row' }, h('h3', { className: 'atw-spacer' }, `执行详情 · ${sessionName(row)}`), closeControl(onClose)),
      row.stale ? h('p', { role: 'status', className: 'atw-danger' }, '此项目数据已过期。') : null,
      h('div', { className: 'atw-decision-digest', 'aria-label': '决策摘要' },
        h('div', { className: 'atw-row' },
          h('strong', null, '决策摘要'),
          h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': execution.phase === 'tool_calling' || execution.phase === 'working' ? 'ready' : 'inactive' }, phase),
          hasBlocker ? h('span', { className: 'atw-mini-badge atw-danger' }, '存在阻塞') : null,
          h('span', { className: 'atw-muted', style: { fontSize: 12 } }, `轮次开始：${execution.turnStartedAt ? date(execution.turnStartedAt) : '未知'}`)),
        h('p', { className: 'atw-muted', style: { margin: 0, fontSize: 12 } }, `执行阶段：${phase} · 来源：${asText(execution.source) || '未知'} · 当前任务：${asText(execution.task) || '未知（无任务关联）'} · Run：${asText(execution.runId) || '未知（无 Run 关联）'}`),
        digest.summary ? h('p', { className: 'atw-digest-preview', style: { margin: 0 } }, digest.conclusion ? `结论：${digest.conclusion}` : digest.summary) : h('p', { className: 'atw-muted', style: { margin: 0 } }, '暂无最新回复摘要。'),
        hasBlocker ? h('p', { className: 'atw-danger', style: { margin: 0, fontSize: 12.5 } }, `阻塞 / 待决策：${digest.blocker}`) : null,
        digest.evidence ? h('p', { className: 'atw-muted', style: { margin: 0, fontSize: 12 } }, `证据：${digest.evidence}`) : null,
        digest.truncated ? h('details', { className: 'atw-disclosure' },
          h('summary', null, `展开最新回复全文（${digest.cleaned.length} 字）`),
          h('pre', { className: 'atw-digest-full' }, digest.cleaned)) : null),
      h('h3', null, '最近工具'),
      // One summary line; long arguments live in their own folded block instead of
      // being stringified into the same pre as the metadata.
      tool ? h('div', { className: 'atw-chain-tool' },
        h('p', null, `工具：${asText(tool.name) || '未知'} · 调用：${asText(tool.id) || '未知'} · 时间：${date(tool.time)}${tool.error ? ' · 失败' : ''}`),
        toolArgs ? h('details', { className: 'atw-chain-args' }, h('summary', null, `最近工具参数（${toolArgs.length} 字）· 展开`), h('pre', null, toolArgs)) : null)
        : h('p', { className: 'atw-muted' }, '未提供最近工具调用。'),
      limitations.length ? h('ul', { className: 'atw-limitations' },
        ...limitations.map((text, index) => h('li', { className: 'atw-muted', key: `lim-${index}` }, text))) : null,
      h('details', { className: 'atw-disclosure', style: { marginTop: 10 } },
        h('summary', null, `过程事件与工具调用链（${recentEvents.length} 条原始事件 · 默认折叠，排障时展开）`),
        h('p', { className: 'atw-muted', style: { margin: '6px 0' } }, `会话来源：${row.origin || '未知'} · 事件来源以服务字段为准；未提供 token、Git 或测试数据。`),
        h('div', { className: 'atw-recent-events' },
          h(EventChain, { events: recentEvents, groups: row.recentGroups, emptyText: '暂无可用的最近事件。' }))),
      onProject ? h('button', { type: 'button', style: { marginTop: 10 }, onClick: () => onProject(row.workspaceId, { sessionId: row.id }) }, '进入项目观察') : null)
  }
  function closeControl(onClose,busy=false) {
    return h('button',{type:'button',className:'atw-icon-button','aria-label':'关闭',title:'关闭',disabled:busy,onClick:onClose},h('svg',{viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.8,'aria-hidden':true},h('path',{d:'M6 6l12 12M18 6L6 18',strokeLinecap:'round'})))
  }
  function Modal({ title, width='w880', height='natural', scope, onClose, foot, children, busy=false }) {
    // Stable identity: an inline ref would re-run focus() on every render (the
    // 5s sync re-renders), stealing the caret from whatever input is typing.
    const focus = useModalFocus(true,onClose,busy)
    return h('div', { className: 'atw-modal-overlay', onClick: e => { if (e.target === e.currentTarget&&!busy) onClose() } },
      h('section', { className: `atw-modal dsh-agt ${width} ${height==='workspace'?'atw-modal-workspace':''}`, role: 'dialog', 'aria-modal': true, 'aria-label': title, tabIndex: -1, ...focus },
        h('div', { className: 'atw-modal-head' }, h('div',{className:'atw-modal-heading'},h('h3', null, title),scope?h('p',null,scope):null),closeControl(onClose,busy)),
        h('div', { className: 'atw-modal-body' }, children),
        foot ? h('p', { className: 'atw-modal-foot' }, foot) : null))
  }
  function OperationGuide({scope,onClose,onWorkspace,onBind,onDispatch,onTasks,canBind=true,canDispatch=true,reason=''}) {
    const go=action=>()=>{onClose();action?.()}
    const step=(title,text,label,action,disabled=false)=>h('li',null,h('strong',null,title),h('p',null,text),label?h('button',{type:'button',onClick:go(action),disabled},label):null,disabled&&reason?h('p',null,reason):null)
    return h(Modal,{title:'操作指引',width:'w880',scope,onClose},h('ol',{className:'atw-guide'},
      step('选择工作区','先选择已注册工作区并查看状态。只读查看不会初始化目录。','查看工作区状态',onWorkspace,!onWorkspace),
      step('确认是否启用','需要写入任务账本时，在工作区状态页显式预检并确认启用。遇到旧请求，先按原请求 ID 查证。'),
      step('核对会话与角色','使用已有根会话，或明确选择模型新建普通会话，再单独绑定项目指挥或全局唯一总指挥。创建会话与绑定角色分别确认。','创建/绑定指挥',onBind,!canBind),
      step('准备下发内容','依次选择目标、填写正文、核对确认与回执。AI 采用只填入本地表单；任务身份关联可选，发送仍需人工确认。','下发任务',onDispatch,!canDispatch),
      step('核查执行与验收','分别查看登记、投递、执行、技术审核与用户验收。accepted 仅代表已接收；unknown 只查原请求号，不自动重发。','任务看板',onTasks,!onTasks)))
  }
  function WorkspaceDetails({workspaceId,workspaces,onEnabled}) {
    const storageKey='dsh-agent-team.enable.v1:'+workspaceId
    const [snapshot,setSnapshot]=useState(null),[error,setError]=useState(''),[ack,setAck]=useState(false),[busy,setBusy]=useState(false),[pending,setPending]=useState(()=>{try{const value=JSON.parse(globalThis.localStorage?.getItem('dsh-agent-team.enable.v1:'+workspaceId)||'null');return value===null?null:value?.action==='workspace-enable'&&value.workspaceId===workspaceId&&typeof value.requestId==='string'&&value.requestId&&value.confirmed===true?value:{corrupt:true}}catch{return {corrupt:true}}}),[notice,setNotice]=useState('')
    const [preview,setPreview]=useState(null),[choices,setChoices]=useState({}),[previewBusy,setPreviewBusy]=useState(false)
    const [disableAck,setDisableAck]=useState(false),[disableBusy,setDisableBusy]=useState(false)
    const [resetAck,setResetAck]=useState(false),[resetName,setResetName]=useState(''),[resetBusy,setResetBusy]=useState(false),[resetResult,setResetResult]=useState(null)
    const flight=useRef(false),alive=useRef(true),previewFlight=useRef(false),scope=useRef(workspaceId),previewTicket=useRef(0),disableFlight=useRef(false),resetFlight=useRef(false)
    scope.current=workspaceId
    useEffect(()=>{alive.current=true;setPreview(null);setAck(false);setDisableAck(false);read();return()=>{alive.current=false}},[workspaceId])
    // Authorization derives from the preview RESULT (fingerprint + candidate set),
    // never from a render-time epoch. Several checks inside one preview therefore
    // stay valid, and only a NEW successful preview result replaces the key.
    const authorizationKey=preview?.authorizationKey||null
    async function inspect(){
      if(flight.current||previewFlight.current)return
      const target=workspaceId;previewFlight.current=true;setPreviewBusy(true);setError('')
      try{
        const next=await api({action:'workspace-migration-preview',workspaceId:target,...(pending&&!pending.corrupt?{enableRequestId:pending.requestId}:{})}),registration=next.identityRegistration
        if(next.workspace?.workspaceId!==target||next.readOnly!==true||next.dryRun!==true||typeof registration?.fingerprint!=='string'||!registration.fingerprint||!Array.isArray(registration.candidates))throw Error('预检范围或身份登记契约不完整，停止启用')
        const slugs=registration.candidates.map(row=>row?.legacySlug)
        if(slugs.some(slug=>typeof slug!=='string'||!slug.trim())||new Set(slugs).size!==slugs.length)throw Error('预检候选目录缺失或重复，停止启用')
        if(alive.current&&scope.current===target)setPreview({...next,authorizationKey:registration.fingerprint+':'+JSON.stringify(slugs)+':'+String(++previewTicket.current)})
      }catch(error){if(alive.current&&scope.current===target)setError('只读预检失败：'+uiFailure(error)+'；本次未产生新的预检结果，上一次预检与用户输入保留（只有一次成功的新预检才会使旧授权失效）。')}
      finally{previewFlight.current=false;if(alive.current&&scope.current===target)setPreviewBusy(false)}
    }
    async function read(){try{const next=await api({action:'workspace-status',workspaceId});if(next.workspace?.workspaceId!==workspaceId)throw Error('工作区状态范围不符');if(alive.current){setSnapshot(next);setError('')}}catch(error){if(alive.current){setSnapshot(null);setError(uiFailure(error))}}}
    async function copy(value){try{await globalThis.navigator.clipboard.writeText(String(value));setNotice('已复制')}catch(error){setError('复制失败：'+error.message)}}
    const registration=preview?.identityRegistration,candidates=registration?.candidates||[],fingerprint=registration?.fingerprint
    const allHandled=!!preview&&candidates.every(row=>choices[row.legacySlug]===authorizationKey)
    // Preview display is de-duplicated by legacySlug: one reason / one pending row
    // per directory, folded under a single "本次不处理 (N 个)" list.
    const oneReason=value=>{const list=Array.isArray(value)?value:[value];const first=list.find(item=>item!==undefined&&item!==null&&String(item).trim());const text=first===undefined?'需人工确认':String(typeof first==='string'?first:asText(first));const line=text.split('\n')[0];return line.length>140?line.slice(0,140)+'…':line}
    const pendingSeen=new Set(),pendingRows=[]
    for(const row of preview?.importPreview?.stopped||[]){
      const slug=typeof row?.legacySlug==='string'?row.legacySlug:'',key=slug||('stopped:'+asText(row))
      if(pendingSeen.has(key))continue
      pendingSeen.add(key)
      pendingRows.push({key:'step-'+key,title:slug?'projects/'+slug:'待处理目录',reason:oneReason(row?.issues)})
    }
    for(const row of preview?.conflicts||[]){
      const slug=typeof row?.slug==='string'&&row.slug?row.slug:'',key=slug||('conflict:'+asText(row?.kind||'')+':'+asText(row?.rel||''))
      if(pendingSeen.has(key))continue
      pendingSeen.add(key)
      pendingRows.push({key:'conflict-'+key,title:slug?'projects/'+slug:asText(row?.rel||row?.kind||'预检冲突'),reason:oneReason(row?.message||row?.kind||row)})
    }
    const pendingDecision=pending?.identityDecision,recovery=preview?.recovery
    const exactPayload=(a,b)=>{const normalize=value=>Array.isArray(value)?value.map(normalize):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,normalize(value[key])])):value;return JSON.stringify(normalize(a))===JSON.stringify(normalize(b))}
    const sameRecoveryScope=!!pending&&recovery?.readOnly===true&&recovery.workspaceId===workspaceId&&recovery.requestId===pending.requestId
    const trustedRecovery=sameRecoveryScope&&typeof recovery.payloadHash==='string'&&exactPayload(recovery.payload,pending)
    const verifiedAbsent=sameRecoveryScope&&recovery.found===false&&recovery.absenceVerified===true
    const safeReplay=trustedRecovery&&recovery.safeReplay===true&&recovery.identityCommitted===true
    // A saved request that already carries an identityDecision still has to be
    // abandonable: when the preview drifted, the old authorization can never be
    // replayed and the panel would otherwise offer no way forward at all.
    const canEndLegacy=(trustedRecovery||verifiedAbsent)&&!safeReplay&&recovery.canEndLegacyIntent===true
    function endLegacyIntent(){if(!canEndLegacy||flight.current||previewFlight.current)return;try{globalThis.localStorage.removeItem(storageKey);if(globalThis.localStorage.getItem(storageKey)!==null)throw Error('旧意图未能结束');setPending(null);setPreview(null);setChoices({});setAck(false);setNotice('已显式结束本地旧意图；服务端原检查点保留。请重新只读预检，确认后使用新请求号。')}catch(error){setError(uiFailure(error))}}
    const pendingIssue=pending&&pending.workspaceId!==workspaceId&&!pending.corrupt?'工作区已切换，原请求属于其他工作区；请重新打开此工作区面板，不发送原请求。':pending?.corrupt?'原启用请求记录损坏，停止新写入；请保留原记录核查。':pending&&!pendingDecision&&!safeReplay&&!canEndLegacy?'旧 pending 请求缺少身份授权，不能给原请求号补入新 payload；原记录已保留。请由管理者核查原请求检查点，确认未执行或完成恢复后再处理，不能自动换号重试。':pending&&pendingDecision&&(!Array.isArray(pendingDecision.newProjectSlugs)||typeof pendingDecision.fingerprint!=='string')?'原启用请求身份授权损坏；保留记录并停止提交。':pending&&pendingDecision&&preview&&!safeReplay&&(pendingDecision.fingerprint!==fingerprint||JSON.stringify([...pendingDecision.newProjectSlugs].sort())!==JSON.stringify(candidates.map(row=>row.legacySlug).sort()))?'预检已漂移，原请求授权不再匹配。保留原请求和用户输入；禁止沿用旧授权或换 payload 重试，请核查检查点后安全恢复。':''
    const ws=snapshot?.workspace,identity=snapshot?.identity||workspaces.find(w=>w.id===workspaceId)?.identity
    const canEnable=ack&&(pending?(safeReplay||!!pendingDecision&&allHandled):allHandled)&&!pendingIssue&&ws?.workspaceId===workspaceId&&preview?.workspace?.workspaceId===workspaceId&&(ws?.initialized===false||safeReplay)&&ws.registered===true&&ws.authorized===true&&ws.writable===true&&!Object.values(snapshot?.reasons||{}).includes('PYTHON_UNAVAILABLE')
    async function enable(event){event.preventDefault();if(!canEnable||flight.current||previewFlight.current)return;flight.current=true;setBusy(true);setError('');try{
      const body=pending||{action:'workspace-enable',workspaceId,requestId:requestId(),confirmed:true,identityDecision:{fingerprint,newProjectSlugs:candidates.map(row=>row.legacySlug)}},encoded=JSON.stringify(body)
      if(!globalThis.localStorage?.setItem)throw Error('无法保存启用请求，请恢复本地存储')
      globalThis.localStorage.setItem(storageKey,encoded);if(globalThis.localStorage.getItem(storageKey)!==encoded)throw Error('启用请求无法持久保存');setPending(body)
      const result=await api(body);if(alive.current){setNotice((result.replayed?'已回放原启用请求':'启用操作已返回，请重新检测四态')+(result.checkpoint?' · 检查点：'+asText(result.checkpoint):''));setAck(false);setPreview(null);await read();onEnabled?.()}
    }catch(error){if(alive.current){setPreview(null);setAck(false);setError(uiFailure(error)+(error.detail?' · 检查点：'+asText(error.detail):'')+'；原请求号与完整 payload 保留，用户输入保留但旧授权失效，必须重新只读预检。')}}finally{flight.current=false;if(alive.current)setBusy(false)}}
    const canDisable=disableAck===true&&ws?.workspaceId===workspaceId&&ws?.initialized===true
    async function disableCollab(event){
      event.preventDefault()
      if(!canDisable||flight.current||previewFlight.current||disableFlight.current||resetFlight.current)return
      disableFlight.current=true;setDisableBusy(true);setError('');setNotice('')
      const target=workspaceId
      try{
        const result=await api({action:'workspace-disable',workspaceId:target,confirmed:true})
        if(result?.workspace?.workspaceId!==target)throw Error('关闭协作结果范围不符')
        try{globalThis.localStorage?.removeItem?.(storageKey)}catch{/* best effort */}
        if(alive.current){
          setPending(null);setPreview(null);setChoices({});setAck(false);setDisableAck(false)
          setNotice(result.notice||'已关闭该工作区的团队协作；项目账本与历史数据原位保留，可随时重新启用。')
          await read();onEnabled?.()
        }
      }catch(error){if(alive.current)setError('关闭协作失败：'+uiFailure(error))}
      finally{disableFlight.current=false;if(alive.current)setDisableBusy(false)}
    }
    // Reset (A 方案): plugin state ONLY. `projects/*` task content is never moved;
    // the server records each moved item with bytes/sha256 in a backup directory.
    const canReset=resetAck===true&&resetName.trim().length>0&&ws?.workspaceId===workspaceId
    async function resetState(event){
      event.preventDefault()
      if(!canReset||flight.current||previewFlight.current||resetFlight.current)return
      resetFlight.current=true;setResetBusy(true);setError('');setNotice('');setResetResult(null)
      const target=workspaceId
      let succeeded=false,failure=''
      try{
        const result=await api({action:'workspace-reset-plugin-state',workspaceId:target,confirmName:resetName.trim(),requestId:requestId()})
        if(result?.workspaceId!==target)throw Error('重置结果范围不符')
        if(result?.ok!==true)throw Error('服务端未确认重置成功')
        let remaining=null
        try{globalThis.localStorage?.removeItem?.(storageKey);remaining=globalThis.localStorage?.getItem?.(storageKey)??null}catch{remaining='unavailable'}
        if(remaining!==null)throw Error('本地启用请求未能清空；已停止，请在浏览器控制台检查 localStorage')
        setPending(null);setPreview(null);setChoices({});setAck(false);setResetAck(false);setResetName('')
        setResetResult({backupPath:result.backupPath||result.backupDir||'',backupDir:result.backupDir||'',moved:Array.isArray(result.moved)?result.moved.length:0,replayed:result.replayed===true})
        setNotice((result.replayed?'已回放同一重置请求，未重复移动。':'已重置本工作区插件状态。')+(result.backupPath?'备份：'+asText(result.backupPath):''))
        succeeded=true
      }catch(error){failure=uiFailure(error)+'；重试请使用新的请求号，原备份与回执路径已在错误信息中给出并保留。'}
      finally{resetFlight.current=false;if(alive.current)setResetBusy(false);await read();if(alive.current&&failure)setError(failure);if(succeeded)onEnabled?.()}
    }
    return h('section',{className:'atw-workspace-details','aria-label':'工作区状态与身份'},h('p',null,'工作区 · '+(workspaces.find(w=>w.id===workspaceId)?.title||workspaceId)),h('details',{className:'atw-disclosure'},h('summary',null,'工作区身份与目录'),h('p',{className:'atw-id'},'workspaceId：'+workspaceId),h('button',{type:'button',onClick:()=>copy(workspaceId)},'复制工作区 ID'),
      h('p',{className:'atw-id'},'规范根路径：'+(ws?.canonicalRoot||'未知')),ws?.canonicalRoot?h('button',{type:'button',onClick:()=>copy(ws.canonicalRoot)},'复制规范根路径'):null,
      h('p',{className:'atw-id'},'项目身份：'+(identity?.projectId||'身份未知（历史记录）')),identity?.projectId?h('button',{type:'button',onClick:()=>copy(identity.projectId)},'复制项目身份'):h('p',null,uiReason(identity?.unknownReason||'IDENTITY_UNKNOWN'))),
      h('div',{className:'atw-summary-grid'},...Object.entries({registered:'已注册',authorized:'已授权',writable:'可写',initialized:'已启用'}).map(([key,label])=>h('p',{key},label+'：'+(typeof ws?.[key]==='boolean'&&!(key==='initialized'&&ws.markerError)?(ws[key]?'是':'否'):'未知')))),
      ws?.markerError?h('p',{role:'alert'},'启用记录无法读取，请核查工作区状态。'):null,
      ws?.initialized===true?h('form',{className:'atw-form-section',onSubmit:disableCollab},
        h('h3',null,'关闭团队协作'),
        h('p',{className:'atw-muted'},'关闭后将移除本工作区的协作启用标记，不再出现在已启用切换列表与拓扑图中；projects/* 任务账本、绑定记录与历史数据原位保留，可随时重新启用。若要中止正在运行的会话，请在 DSH 对话中手动停止。'),
        h('label',null,h('input',{type:'checkbox',name:'disable-ack',checked:disableAck,disabled:busy||disableBusy||resetBusy,onChange:e=>setDisableAck(e.target.checked)}),'我确认关闭此工作区的团队协作（保留账本与历史）'),
        h('button',{type:'submit',name:'disable-submit',disabled:busy||disableBusy||resetBusy||!canDisable},disableBusy?'正在关闭…':'确认关闭团队协作')):null,
      h('h3',null,'能力与原因'),h('div',{className:'atw-summary-grid'},...Object.entries(snapshot?.capabilities||{}).map(([key,value])=>h('p',{key},({sessionCreate:'创建会话',roleBind:'角色绑定',ledgerRead:'读取任务账本',ledgerWrite:'写入任务账本',taskDispatch:'任务下发',aiDraft:'AI 草稿'}[key]||key)+'：'+(value?'可用':'不可用')+(snapshot.reasons?.[key]?' · '+uiReason(snapshot.reasons[key]):'')))),
      h('button',{type:'button',disabled:busy||resetBusy,onClick:read},'重新检测工作区'),
      // The enable form is a WRITE surface, so it must disappear the moment the
      // workspace reports enabled: keeping it mounted because a local request journal
      // still exists made a finished enable look unfinished ("启用团队协作" + a
      // permanently disabled 「原请求不可重试」 button). The retained journal is still
      // reported, just without offering a second enable.
      ws?.initialized===true&&pending&&!pending.corrupt?h('p',{className:'atw-status-note'},'本地仍保存着一条启用请求记录（'+pending.requestId+'）；当前工作区已处于启用状态，本次不再重放。该记录仅用于对账。'):null,
      ws?.initialized!==true&&(ws?.workspaceId===workspaceId&&ws?.initialized===false||!!pending&&!pending.corrupt)?h('form',{onSubmit:enable},h('h3',null,'启用团队协作'),h('p',null,'先只读预检目录与身份原因，再逐项确认将新增的项目身份。启用保留已有文件，不移动目录、不自动创建或下发任务。'),
        h('button',{type:'button',disabled:busy||previewBusy,onClick:inspect},previewBusy?'只读预检中…':'只读预检身份登记'),
        preview?h('section',{className:'atw-identity-preview','aria-label':'身份登记预检'},h('strong',null,`身份登记预检 · ${candidates.length} 个待确认项目`),
          candidates.length?h('div',{className:'atw-identity-list','aria-label':'可勾选的新项目身份'},...candidates.map(row=>h('div',{className:'atw-identity-choice',key:row.legacySlug},h('label',null,h('input',{type:'checkbox',name:'candidate-'+row.legacySlug,checked:!!choices[row.legacySlug],disabled:busy||previewBusy,onChange:e=>setChoices(old=>({...old,[row.legacySlug]:e.target.checked?authorizationKey:false}))}),'确认登记 projects/'+row.legacySlug),h('p',null,'将新增身份：'+asText(row.projectId||row.proposedProjectId||('新项目 · '+row.legacySlug))),h('p',{className:'atw-muted'},'原因：'+oneReason(row.reason||row.issues||'缺少项目身份，需显式登记')),h('details',null,h('summary',null,'查看完整原因'),h('pre',null,asText(row.reason&&row.issues?{reason:row.reason,issues:row.issues}:row.issues||row.reason||'缺少项目身份，需显式登记'))),choices[row.legacySlug]&&choices[row.legacySlug]!==authorizationKey?h('p',{role:'status'},'此前选择已保留，但预检授权已失效；请取消后重新勾选确认。'):null))):h('p',{className:'atw-muted'},'无需登记新项目身份。'),
          pendingRows.length?h('details',{'aria-label':'本次不处理'},h('summary',null,'本次不处理（'+pendingRows.length+' 个）'),...pendingRows.map(row=>h('p',{key:row.key,className:'atw-id'},row.title+' · '+row.reason))):null,
          h('details',null,h('summary',null,'预检范围与指纹'),h('p',{className:'atw-id'},'预检目录：'+(preview.workspace.canonicalRoot||ws.canonicalRoot||'未知')),h('p',{className:'atw-id'},'身份预检指纹：'+fingerprint))):h('p',{role:'status'},'尚无有效预检，不能提交；此前输入保留但不构成授权。'),
        Object.values(snapshot?.reasons||{}).includes('PYTHON_UNAVAILABLE')?h('p',{role:'status'},uiReason('PYTHON_UNAVAILABLE')):null,
        pending?.requestId?h('p',{className:'atw-id'},'原启用请求：'+pending.requestId+'；恢复仅重放已保存的完整 payload，不更换请求号。'):null,
        canEndLegacy?h('p',{role:'status'},'当前工作区未发现原请求的启用提交证据，身份状态也未提交。请先结束本地旧意图，再重新预检并确认。'):null,
        canEndLegacy?h('button',{type:'button',disabled:busy||previewBusy,onClick:endLegacyIntent},'结束旧意图并重新开始'):null,
        safeReplay?h('p',{role:'status'},'服务端检查点证明身份已提交且 mapping / p0 / ledger 一致；仅允许回放原 payload。'):null,
        h('label',null,h('input',{type:'checkbox',name:'enable-ack',checked:ack,disabled:busy||previewBusy||!preview,onChange:e=>setAck(e.target.checked)}),'我确认仅在上述工作区启用团队协作'),h('button',{type:'submit',name:'enable-submit',disabled:busy||previewBusy||!canEnable},pending?(safeReplay?'重试原启用请求':canEndLegacy?'请先结束旧意图':'原请求不可重试'):'确认启用团队协作')):null,
      h('details',null,h('summary',null,'维护：重置本工作区插件状态'),h('form',{onSubmit:resetState,'aria-label':'重置本工作区插件状态',name:'reset-state'},h('p',null,'重置会将本工作区的启用标记及可重置的插件状态移入备份目录。任务账本与宿主会话保留。再次协作时需重新启用并核对指挥绑定。'),
        h('label',null,h('input',{type:'checkbox',name:'reset-ack',checked:resetAck,disabled:resetBusy,onChange:e=>setResetAck(e.target.checked)}),'我确认重置本工作区的插件状态'),
        h('label',null,'确认名称（手动输入工作区标题或 ID）：',h('input',{type:'text',name:'reset-name',value:resetName,disabled:resetBusy,placeholder:workspaceId,onChange:e=>setResetName(e.target.value)})),
        h('button',{type:'submit',name:'reset-submit',disabled:busy||resetBusy||!canReset},resetBusy?'重置中…':'重置插件状态'),
        resetResult?h('section',{'aria-label':'重置结果'},h('p',null,'备份路径：'+(resetResult.backupPath||'（无可移动项）')),h('p',null,'已清项数量：'+resetResult.moved+' 个'),resetResult.replayed?h('p',{role:'status'},'同一 requestId 幂等回放，未重复移动。'):null):null)),
      pendingIssue?h('p',{role:'alert'},pendingIssue):null,error?h('p',{role:'alert'},error):null,notice?h('p',{role:'status'},notice):null)
  }
  function Manager({ guideRequest=0, onDraft, active, enabled, writable, mismatch, workspaces, onProject, catalogError, retryCatalog, capabilities, catalogMeta, onBind, onOverallBind, onBindWorkspace, bindingOpen = false, onCollabRows, onCollaboration, missionSlug='',onMission,onMissions, page = 'cockpit', workspaceId, onWorkspace, onTasks, onDispatch, onDispatchOverseer, onTools, onArchive, onTopology, onBack, hostSyncWorkspace = null, onSyncHostWorkspace, onDismissHostSync, onOpenHostChat, onResumeTask, onQuickModelSwitch, onOpenBatchModelSwitch }) {
    const [data, setData] = useState(null)
    const [error, setError] = useState('')
    const [loading, setLoading] = useState(false)
    const [auto, setAuto] = useState(true)
    const [modal, setModal] = useState(null)
    useEffect(()=>{if(guideRequest)setModal({type:'guide'})},[guideRequest])
    const [expandedQueue,setExpandedQueue]=useState(()=>{try{return globalThis.localStorage?.getItem('dsh-agent-team.queue-expanded')==='true'}catch{return false}})
    const [sessionSearch,setSessionSearch]=useState(''),[sessionFilter,setSessionFilter]=useState('all')
    const [shell,setShell]=useState(null),[shellVersion,setShellVersion]=useState(0)
    const [now,setNow]=useState(Date.now),[lastSuccess,setLastSuccess]=useState(null)
    const [archiveSearch, setArchiveSearch] = useState('')
    const [responses, setResponses] = useState(()=>{try{return JSON.parse(globalThis.localStorage?.getItem('dsh-agent-team.attention-drafts.v1')||'{}')||{}}catch{return {}}})
    function editResponse(key,value){setResponses(old=>{const next={...old,[key]:value};try{globalThis.localStorage?.setItem('dsh-agent-team.attention-drafts.v1',JSON.stringify(next))}catch{}return next})}
    const [managementForms, setManagementForms] = useState({})
    // Runtime outcome observations are kept apart from the ledger snapshot so a
    // failed read can never erase or upgrade a ledger row.
    const [outcomeData, setOutcomeData] = useState(null)
    const [outcomeError, setOutcomeError] = useState('')
    const dispatchFlight = useRef(false)
    const managementRequests = useRef(new Map())
    const outcomeFlight = useRef(null)
    const outcomeReader = useRef(null)
    const [form, setForm] = useState({ workspaceId: '', kind: 'decision', title: '', detail: '' })
    const [chainReview, setChainReview] = useState({ reviewer: 'owner', feedback: '', confirm: false })
    const [autoDecision, setAutoDecision] = useState(null)
    const [autoDecisionBusy, setAutoDecisionBusy] = useState(false)
    const [autoDecisionRev, setAutoDecisionRev] = useState(0)
    const [mutationError, setMutationError] = useState('')
    const [busy, setBusy] = useState(false)
    const [notice, setNotice] = useState('')
    const flight = useRef(null)
    const mutation = useRef(false)
    const alive = useRef(true)
    const state = useRef({ active, enabled })
    state.current = { active, enabled }
    useEffect(() => { alive.current = true; return () => { alive.current = false; flight.current?.abort(); outcomeFlight.current?.abort() } }, [])
    const refresh = useCallback(async () => {
      if (!state.current.active || !state.current.enabled || globalThis.document?.hidden || flight.current) return
      const controller = new AbortController()
      flight.current = controller; setLoading(true)
      try {
        const next = await api({ action: 'overview' }, controller.signal)
        if (alive.current && !controller.signal.aborted) {
          setData(old => ({ ...next, projects: array(next.projects).map(project => {
            const previous = array(old?.projects).find(row => row.id === project.id)
            return project.error && previous ? { ...project, summary: previous.summary, sessions: previous.sessions, lastText: previous.lastText, lastEventTime: previous.lastEventTime, staleAt: previous.staleAt || old.observedAt } : project
          }) }))
          setError('')
          setLastSuccess(Date.now());setNow(Date.now())
        }
      } catch (err) { if (alive.current && !controller.signal.aborted) setError(uiFailure(err)) }
      finally {
        if (flight.current === controller) {
          flight.current = null
          if (alive.current) setLoading(false)
        }
      }
    }, [])
    // Read the runtime verdict only beside the ledger rows it belongs to. This adds
    // no timer of its own: the page effect below rides the existing overview refresh
    // rhythm (and opening the page with data already loaded) and is the only caller.
    outcomeReader.current = async commands => {
      const workspaceIds = [...new Set(array(commands).map(row => row?.workspaceId).filter(id => typeof id === 'string' && id))].slice(0, 8)
      if (!workspaceIds.length) { setOutcomeData(null); setOutcomeError(''); return }
      if (!capabilities?.includes('command-outcome')) { setOutcomeData(null); setOutcomeError('后端未提供 command-outcome 能力'); return }
      outcomeFlight.current?.abort()
      const controller = new AbortController()
      outcomeFlight.current = controller
      try {
        // One workspace may be gone or unauthorized while the others are readable.
        // A per-workspace failure is reported, never allowed to fabricate a verdict.
        const settled = await Promise.all(workspaceIds.map(workspaceId => api({ action: 'command-outcome', workspaceId, limit: 100 }, controller.signal)
          .then(data => ({ data, error: null }))
          .catch(error => ({ data: null, error }))))
        if (!alive.current || controller.signal.aborted) return
        const responses = settled.filter(row => row.data).map(row => row.data)
        const failures = settled.filter(row => !row.data).map(row => row.error?.message || String(row.error))
        if (!responses.length) { setOutcomeData(null); setOutcomeError(failures.join('；') || '结局读取失败'); return }
        setOutcomeData(mergeCommandOutcomes(responses, new Date().toISOString()))
        setOutcomeError(failures.length ? failures.join('；') : '')
      } catch (err) {
        // A failed read degrades to the ledger view. It never breaks the page and
        // never becomes a success verdict.
        if (!alive.current || controller.signal.aborted) return
        setOutcomeData(null)
        setOutcomeError(err?.message || String(err))
      } finally {
        if (outcomeFlight.current === controller) outcomeFlight.current = null
      }
    }
    useEffect(() => {
      if (!active || !enabled) return
      const visibility = () => { if (globalThis.document?.hidden) { flight.current?.abort(); flight.current = null; setLoading(false) } else refresh() }
      globalThis.document?.addEventListener?.('visibilitychange', visibility)
      if (!globalThis.document?.hidden) refresh()
      return () => {
        globalThis.document?.removeEventListener?.('visibilitychange', visibility)
        flight.current?.abort()
        flight.current = null
        setLoading(false)
      }
    }, [active, enabled, refresh])
    useEffect(() => {
      if (!active || !enabled) return
      let timer
      const start=()=>{clearInterval(timer);if(!globalThis.document?.hidden)timer=setInterval(()=>{setNow(Date.now());if(auto)refresh()},5000)}
      start();globalThis.document?.addEventListener?.('visibilitychange',start)
      return()=>{clearInterval(timer);globalThis.document?.removeEventListener?.('visibilitychange',start)}
    }, [active, enabled, auto, refresh])
    useEffect(()=>{
      if(!active||!workspaceId||globalThis.document?.hidden)return
      const controller=new AbortController(),previous=shell?.workspaceId===workspaceId?shell:null
      let cancelled=false
      const read=async()=>{
        const result={workspaceId,at:new Date().toISOString(),status:null,missions:previous?.missions||[],bindings:null,childIds:[],errors:[]}
        await Promise.all([
          api({action:'workspace-status',workspaceId},controller.signal).then(value=>{if(value.workspace?.workspaceId!==workspaceId)throw Error('工作区状态范围不符');result.status=value}).catch(error=>result.errors.push('工作区状态：'+uiFailure(error))),
          capabilities?.includes('snapshot')||workspaces.find(w=>w.id===workspaceId)?.tracker?api({action:'snapshot',workspaceId},controller.signal).then(value=>{if(array(value.errors).length)throw Error(asText(value.errors));result.missions=array(value.projects);result.missionsFresh=true}).catch(error=>result.errors.push('任务分组：'+uiFailure(error))):Promise.resolve(),
          collaborationApi({action:'session-root-inspect',workspaceId},controller.signal).then(async value=>{
            if(!Array.isArray(value.bindings))throw Error('指挥绑定响应不完整');result.bindings=value.bindings;result.slotRevisions=value.slotRevisions
            await Promise.all(value.bindings.filter(b=>b.workspaceId===workspaceId).map(async binding=>{try{const topology=await api({action:'agents',workspaceId,rootSessionId:binding.sessionId},controller.signal);if(topology.root?.id!==binding.sessionId||!Array.isArray(topology.agents))throw Error('成员拓扑范围不符');const allowed=new Set([binding.sessionId]);let size;do{size=allowed.size;for(const row of topology.agents)if(row.id&&allowed.has(row.parentId))allowed.add(row.id)}while(size!==allowed.size);result.childIds.push(...[...allowed].filter(id=>id!==binding.sessionId))}catch(error){result.errors.push('成员拓扑：'+uiFailure(error))}}))
          }).catch(error=>result.errors.push('指挥身份：'+uiFailure(error))),
        ])
        if(!cancelled&&!controller.signal.aborted){setShell(result);if(result.missionsFresh)onMissions?.(result.missions)}
      };read();return()=>{cancelled=true;controller.abort()}
    },[active,workspaceId,data,shellVersion,capabilities,workspaces])
    useEffect(() => {
      if (!active || !enabled || !workspaceId) { setAutoDecision(null); return }
      const controller = new AbortController()
      api({ workspaceId, action: 'auto-decision-status' }, controller.signal).then(res => {
        if (!controller.signal.aborted && alive.current && res?.ok) setAutoDecision(res)
      }).catch(() => {
        if (!controller.signal.aborted && alive.current) setAutoDecision(null)
      })
      return () => controller.abort()
    }, [active, enabled, workspaceId, lastSuccess, autoDecisionRev])
    // Runtime outcomes are read whenever Command rows can render (cockpit
    // outcome strip, chain modal, archive). `data` identity changes once per
    // overview refresh, so this follows the existing rhythm exactly.
    useEffect(() => {
      if (!active || !enabled) return
      const rows = array(data?.commands)
      if (!rows.length) { setOutcomeData(null); setOutcomeError(''); return }
      outcomeReader.current?.(rows)
    }, [active, enabled, data])
    async function submit(body, success) {
      if (mutation.current || !writable) return
      mutation.current = true; setBusy(true); setMutationError(''); setNotice('')
      try {
        const result = await api({ action: 'attention', ...body })
        if (!alive.current) return
        // A pending poll may predate the mutation. Do not let it restore resolved items.
        flight.current?.abort(); flight.current = null
        success(result)
        setNotice(body.operation === 'create' ? '事项已正式提交。' : '回复已保存，事项已解决。保存决定不会自动向 Agent 发送指令。')
        refresh()
      } catch (err) { if (alive.current) setMutationError(err.message || String(err)) }
      finally { mutation.current = false; if (alive.current) setBusy(false) }
    }
    const attention = overviewAttention(data)
    const formal = attention.filter(item => item.kind !== 'suggestion')
    const workspaceCounts = new Map()
    for (const item of formal) workspaceCounts.set(item.workspaceId, (workspaceCounts.get(item.workspaceId) || 0) + 1)
    const count = id => workspaceCounts.get(id) || 0
    const running = project => project.error ? 0 : project.summary?.running || 0
    const projects = array(data?.projects).slice().sort((a, b) => count(b.id) - count(a.id) || running(b) - running(a) || String(a.title || a.id).localeCompare(String(b.title || b.id)))
    const options = workspaces.length ? workspaces : projects
    // Portfolio status: one read tells us, per workspace, whether collaboration is on and
    // whether a commander already exists. The switcher shows exactly that, so an operator
    // never has to open each workspace to find out.
    const [collab, setCollab] = useState(null)
    const [collabError, setCollabError] = useState('')
    const [collabVersion, setCollabVersion] = useState(0)
    const [workspaceSearch, setWorkspaceSearch] = useState('')
    const [topoAgents, setTopoAgents] = useState({})
    const [topoLoading, setTopoLoading] = useState(false)
    const [progressExpanded, setProgressExpanded] = useState(false)
    const [progressShowAll, setProgressShowAll] = useState(false)
    const collabOpen = page === 'topology' || ['portfolio','commanders','batch'].includes(modal?.type) || (active && enabled && bindingOpen)
    const collabScope = JSON.stringify(options.map(row => row.id))
    const reloadCollab = () => { setCollab(null); setCollabError(''); setCollabVersion(v => v + 1) }
    useEffect(() => {
      if (!collabOpen || !workspaceId) return
      const controller = new AbortController()
      setCollab(null)
      setCollabError('')
      api({ action: 'collab-status', workspaceId, workspaceIds: JSON.parse(collabScope) }, controller.signal).then(result => {
        if (result?.workspaceId !== workspaceId || !Array.isArray(result.rows)) throw Error('工作区状态范围不符')
        if (!controller.signal.aborted) setCollab({scope:collabScope,workspaceId,rows:result.rows})
      }).catch(error => { if (!controller.signal.aborted) setCollabError(uiFailure(error)) })
      return () => controller.abort()
    }, [collabOpen, collabScope, workspaceId, collabVersion, api])
    const collabRows = collab?.scope === collabScope && collab.workspaceId === workspaceId ? collab.rows : null
    useEffect(() => {
      if (Array.isArray(collabRows)) onCollabRows?.(collabRows)
    }, [collabRows])
    useEffect(() => {
      if (page !== 'topology' || !Array.isArray(collabRows)) return
      const targets = collabRows
        .filter(row => row?.enabled === true && (row?.projectCommander?.sessionId || (row?.station && row?.overallCommander?.sessionId)))
        .map(row => ({
          wsId: row.workspaceId,
          rootId: row.projectCommander?.sessionId || row.overallCommander?.sessionId,
        }))
      if (!targets.length) { setTopoAgents({}); setTopoLoading(false); return }
      const controller = new AbortController()
      setTopoLoading(true)
      Promise.all(targets.map(async ({ wsId, rootId }) => {
        const [agentsRes, orgRes] = await Promise.allSettled([
          api({ workspaceId: wsId, action: 'agents', rootSessionId: rootId }, controller.signal),
          api({ workspaceId: wsId, action: 'org' }, controller.signal),
        ])
        return [wsId, {
          root: agentsRes.status === 'fulfilled' ? agentsRes.value?.root || null : null,
          members: agentsRes.status === 'fulfilled' && Array.isArray(agentsRes.value?.agents) ? agentsRes.value.agents : null,
          organization: orgRes.status === 'fulfilled' && !orgRes.value?.error ? orgRes.value?.org?.project || null : null,
        }]
      })).then(entries => {
        if (!controller.signal.aborted) setTopoAgents(Object.fromEntries(entries))
      }).finally(() => {
        if (!controller.signal.aborted) setTopoLoading(false)
      })
      return () => controller.abort()
    }, [page, collabRows, collabVersion])
    const collabRow = id => collabRows?.find(row => row.workspaceId === id)
    const collabLoading = !!workspaceId && !collabRows && !collabError
    const statusChip = (label,value,pending=false) => h('span',{className:'atw-mini-badge atw-status-chip', 'data-state':value === true?'ready':value === false?'inactive':'unknown'},`${label} · ${pending?'读取中':value === true?'已启用':value === false?'未启用':'未知'}`)
    const commanderChip = (label,binding,known,pending=false,note='') => h('span',{className:'atw-mini-badge atw-status-chip','data-state':binding?'ready':known?'inactive':'unknown'},`${label} · ${note || (binding?'已绑定':known?'未绑定':pending?'读取中':'未知')}`)
    const openPortfolio = () => { setWorkspaceSearch(''); reloadCollab(); setModal({type:'portfolio'}) }
    const openCommanders = () => { reloadCollab(); setModal({type:'commanders'}) }
    const title = id => id ? options.find(item => item.id === id)?.title || projects.find(item => item.id === id)?.title || id : '全局管理数据'
    const resolved = array(data?.resolved)
    const canEnter = id => options.some(item => item.id === id) || projects.some(item => item.id === id)
    const sessionRows = projects.flatMap(project => array(project?.sessions).map(session => ({ ...session, stale: !!project.error, workspaceId: project.id, projectTitle: project.title || project.id })))
    const projectRunning = project => project.error || project.summary?.running == null ? null : Number(project.summary.running)
    const openProject = id => onProject(id)
    const priorityRank = item => /^P[0-3]$/.test(item.priority) ? Number(item.priority.slice(1)) : 4
    const commands = array(data?.commands)
    // Ledger rows join to runtime observations by commandId, then by requestId.
    // There is no fallback to another command's or another agent's values.
    function observedOutcome(command) {
      if (!outcomeData) return null
      const byCommand = command?.id ? outcomeData.byCommandId.get(command.id) : null
      if (byCommand) return byCommand
      return command?.requestId ? outcomeData.byRequestId.get(command.requestId) || null : null
    }
    const subscription = outcomeData?.subscription || null
    function outcomeBadge(value, extra) {
      const key = outcomeKey(value)
      const [label, className] = OUTCOME_BADGES[key]
      return h('span', { className: `atw-outcome-badge ${className}`, 'data-outcome': key, title: extra || label }, label)
    }
    // Reason + evidence shown under every Command. `unknown` is explicit about WHY:
    // the backend reason code (awaiting-claim / delivered-not-claimed /
    // claim-timeout / claimed-without-terminal-event / subscription-unavailable), or
    // the honest client-side statement that no runtime record was returned at all.
    function commandRuntime(command) {
      const observed = observedOutcome(command)
      const key = outcomeKey(observed?.outcome)
      const reason = observed && typeof observed.reason === 'string' && observed.reason ? observed.reason : null
      const explanation = reason ? OUTCOME_REASON_TEXT[reason] : null
      const unmapped = !!observed && observed.basis === 'turn/end' && observed.reasonMapped === false
      let reasonText
      if (!outcomeData) reasonText = outcomeError ? `结局读取失败：${outcomeError}` : '尚未读取运行时结局'
      else if (!observed) reasonText = '未观测到运行时记录（可能未登记，或超出本次读取范围）'
      else reasonText = `原因：${reason || '未观测'}${explanation ? ` · ${explanation}` : unmapped ? ' · 宿主报告了未映射的结束原因，按未验证处理' : ''}${key === 'unknown' && subscription?.available === false ? ' · 事件订阅不可用，无法归因' : ''}`
      const turn = observed && Number.isInteger(observed.turn) ? String(observed.turn) : '未观测'
      const reasonKind = observed?.evidence?.reasonKind || (observed?.basis === 'turn/end' ? observed?.reason : null) || '未观测'
      const claimedAt = observed?.times?.claimedAt ? date(observed.times.claimedAt) : '未观测'
      const settledAt = observed?.times?.settledAt ? date(observed.times.settledAt) : '未观测'
      const recordState = observed?.state || '未观测'
      return {
        key,
        reasonText,
        evidence: `证据：turn=${turn} · reasonKind=${reasonKind} · claimedAt=${claimedAt} · settledAt=${settledAt} · 记录状态=${recordState}`,
      }
    }
    function commandRecord(command) {
      if(command.operationId&&['commander','member','session'].includes(command.target?.kind))return h(DispatchRecord,{key:command.id,record:{command}})
      const runtime = commandRuntime(command)
      return h('article', { key: command.id, className: 'atw-member atw-attention-item' },
        h('div', { className: 'atw-row' }, h('h3', { className: 'atw-spacer' }, `Command · ${{ 'provide-context': '提供上下文', 'request-rework': '要求返工' }[command.action] || command.action || '管理动作'}`), h('span', { className: 'atw-muted' }, '运行时观测'), outcomeBadge(runtime.key)),
        h('p', { className: 'atw-muted' }, `${title(command.workspaceId)} · ${date(command.createdAt)} · ${command.id || '未知 ID'}`),
        h('p', null, `Decision：${command.decisionId || '未知'} · Command：${{ submitted: '已提交', accepted: '已接收（不代表完成）', failed: '投递失败', unknown: '结果未知' }[command.status] || '结果未知'}`),
        h('details',{className:'atw-disclosure'},h('summary',null,'目标与完整正文'),h('pre',{className:'atw-technical'},asText(command.target)),h('pre',{className:'atw-technical'},command.text || '')),
        command.receipt ? h('details', null, h('summary', null, '接收回执'), h('pre', null, asText(command.receipt))) : null,
        command.error ? h('p', { className: 'atw-danger' }, asText(command.error)) : null,
        h('p', null, `账本口径：Outcome 未核实（unverified） · ${command.outcome?.note || '尚无执行结果证据，接收回执不代表执行完成。'}`),
        h('p', { className: 'atw-outcome-evidence' }, `运行时观测：${runtime.reasonText}`),
        h('p', { className: 'atw-muted atw-outcome-evidence' }, runtime.evidence))
    }
    function managementForm(item) {
      const key = attentionKey(item), project = projects.find(row => row.id === item.workspaceId)
      if (item.source !== 'explicit' || !(project?.tracker || workspaces.find(row => row.id === item.workspaceId)?.tracker) || !capabilities?.includes('management-actions')) return null
      const draft = managementForms[key] || { managementAction: 'provide-context', rootSessionId: '', parentSessionId: '', childSessionId: '', text: '', confirmed: false }
      const pending = managementRequests.current.get(key)
      const update = patch => setManagementForms(old => ({ ...old, [key]: { ...draft, ...patch, confirmed: false } }))
      const locked = busy || !!pending
      return h('details', { style: { marginTop: 16 } }, h('summary', null, '执行管理动作'),
        h('p', { className: 'atw-muted' }, '只向指定的 tracker 下可继续执行的真实成员发送；目标关系与权限由后端最终校验。发送不会改变 Decision 状态，也不代表任务完成。'),
        h('form', { onSubmit: async event => {
          event.preventDefault()
          if (dispatchFlight.current || busy) return
          if (!draft.confirmed || !draft.text.trim() || !draft.rootSessionId.trim() || !draft.parentSessionId.trim() || !draft.childSessionId.trim()) { setMutationError('请填写真实 root / parent / child ID、动作说明，并确认。'); return }
          const body = pending || { action: 'management-dispatch', workspaceId: item.workspaceId, decisionId: item.id, managementAction: draft.managementAction, rootSessionId: draft.rootSessionId.trim(), parentSessionId: draft.parentSessionId.trim(), childSessionId: draft.childSessionId.trim(), text: draft.text.trim(), requestId: requestId(), confirmed: true }
          managementRequests.current.set(key, body)
          dispatchFlight.current = true; setBusy(true); setMutationError(''); setNotice('')
          try {
            const result = await api(body)
            if (!alive.current) return
            const command = result.command
            if (command) setData(old => ({ ...(old || {}), commands: [command, ...array(old?.commands).filter(row => row.id !== command.id)] }))
            if (command && ['accepted', 'failed'].includes(command.status)) {
              managementRequests.current.delete(key)
              if (command.status === 'accepted') setManagementForms(old => ({ ...old, [key]: { ...draft, text: '', confirmed: false } }))
              else setManagementForms(old => ({ ...old, [key]: { ...draft, confirmed: false } }))
            }
            setNotice(command?.status === 'accepted' ? '管理命令已接收；执行结果尚未核实，事项状态未改变。' : command?.status === 'failed' ? '管理命令投递失败，输入已保留。' : '管理命令结果尚未明确，保留同一请求标识供重试。')
            flight.current?.abort(); flight.current = null; refresh()
          } catch (err) { if (alive.current) setMutationError(`${err.message || err}。请求结果未明确，输入和 requestId 已保留；重试将使用同一请求。`) }
          finally { dispatchFlight.current = false; if (alive.current) setBusy(false) }
        } },
          h('label', { className: 'atw-field' }, h('span', null, '动作类型'), h('select', { value: draft.managementAction, disabled: locked, onChange: e => update({ managementAction: e.target.value }) }, h('option', { value: 'provide-context' }, '提供上下文'), h('option', { value: 'request-rework' }, '要求返工'))),
          h('label', { className: 'atw-field' }, h('span', null, '从当前项目会话辅助选择 child（不推断 root）'), h('select', { value: '', disabled: locked, onChange: e => { const row = array(project?.sessions).find(row => row.id === e.target.value); if (row) update({ childSessionId: row.id, parentSessionId: row.parentId || '' }) } }, h('option', { value: '' }, '选择真实会话 ID；后端校验 continuable 与权限'), ...array(project?.sessions).filter(row => row.parentId && row.mode !== 'external' && row.continuable !== false).map(row => h('option', { key: row.id, value: row.id }, `${row.title || row.id} · ${row.id}`)))),
          ...[['rootSessionId', 'Root 真实会话 ID'], ['parentSessionId', 'Parent 真实会话 ID'], ['childSessionId', 'Child 真实成员 ID'], ['text', '管理指令内容']].map(([field, label]) => h('label', { className: 'atw-field', key: field }, h('span', null, label), h(field === 'text' ? 'textarea' : 'input', { value: draft[field], required: true, maxLength: field === 'text' ? 12000 : 240, disabled: locked, onChange: e => update({ [field]: e.target.value }) }))),
          h('label', { className: 'atw-row' }, h('input', { type: 'checkbox', checked: draft.confirmed, disabled: busy || !!pending, onChange: e => setManagementForms(old => ({ ...old, [key]: { ...draft, confirmed: e.target.checked } })) }), '确认向以上指定真实成员执行此管理动作'),
          pending ? h('p', { className: 'atw-muted' }, `请求 ${pending.requestId} 结果尚未明确；保持原内容重试以避免重复投递。`) : null,
          h('button', { type: 'submit', className: 'atw-primary', disabled: busy || !draft.confirmed }, pending ? '使用同一请求重试' : '确认提交管理动作')),
        ...commands.filter(command => command.workspaceId === item.workspaceId && command.decisionId === item.id).map(commandRecord))
    }
    const itemView = item => {
      const key = attentionKey(item)
      const explicit = item.source === 'explicit'
      const ledgerReviewable = item.source === 'ledger' && item.kind === 'review' && Boolean(item.slug && item.taskId)
      const submitChainReview = async approve => {
        if (busy || !ledgerReviewable) return
        const reviewer = (chainReview.reviewer || '').trim() || 'owner'
        const fb = (chainReview.feedback || '').trim()
        if (!fb) { setMutationError('请先填写审核意见（说明通过依据或退回修改点）。'); return }
        if (!chainReview.confirm) { setMutationError('请先勾选确认已核对交付产物与验收标准。'); return }
        setBusy(true); setMutationError(''); setNotice('')
        try {
          await api({ workspaceId: item.workspaceId, action: 'command', argv: ['review-task', item.slug, item.taskId, '--reviewer', reviewer, approve ? '--approve' : '--reject', '--feedback', fb] })
          if (alive.current) {
            setChainReview({ reviewer, feedback: '', confirm: false })
            setModal(null)
            setNotice(approve ? `已审核通过 ${item.taskId}，账本状态已更新为 completed。` : `已退回 ${item.taskId}，账本状态已更新为 blocked。`)
            flight.current?.abort(); flight.current = null; refresh()
          }
        } catch (err) {
          if (alive.current) setMutationError(`写入账本审核失败：${uiFailure(err)}`)
        } finally { if (alive.current) setBusy(false) }
      }
      return h('article', { key, className: 'atw-attention-item' },
        h('div', { className: 'atw-chain-hero' },
          h('h3', { className: 'atw-chain-title' }, prioBadge(item), ' ', item.title || '未命名事项'),
          h('p', { className: 'atw-chain-meta' }, `${title(item.workspaceId)} · ${{ explicit: '正式提交', ledger: '任务账本', observation: '观察信息' }[item.source] || item.source || '未知来源'} · ${date(item.createdAt || item.updatedAt)}`),
          h('div', { className: 'atw-chain-why' },
            h('p', null, h('strong', null, '介入原因：'), asText(item.reason) || '未提供'),
            h('p', { style: { marginTop: 4 } }, h('strong', null, '建议动作：'), asText(item.suggestedAction) || '未提供'))),
        item.evidence ? h('details', { className: 'atw-disclosure' }, h('summary', null, '原始证据'), h('pre', { className: 'atw-technical' }, asText(item.evidence))) : null,
        item.detail ? h('details', { className: 'atw-disclosure' }, h('summary', null, '原始事项说明详情'), h('pre', { className: 'atw-technical' }, asText(item.detail))) : h('p', { className: 'atw-muted' }, '暂无详情'),
        explicit ? h('div', { className: 'atw-chain-action' },
          h('h4', null, '处理决定'),
          h('form', { onSubmit: event => {
            event.preventDefault()
            const response = (responses[key] || '').trim()
            if (!response) { setMutationError('请填写回复或处理意见。'); return }
            submit({ workspaceId: item.workspaceId, operation: 'resolve', id: item.id, response }, result => {
              setData(old => old ? {
                ...old,
                attention: array(old.attention).filter(row => attentionKey(row) !== key),
                projects: array(old.projects).map(project => ({ ...project, attention: array(project.attention).filter(row => attentionKey({ ...row, workspaceId: row.workspaceId || project.id }) !== key) })),
                resolved: result.item ? [result.item, ...array(old.resolved).filter(row => attentionKey(row) !== key)].slice(0, 100) : old.resolved,
              } : old)
              editResponse(key,'')
            })
          } }, h('label', { className: 'atw-field' }, h('span', null, '回复 / 处理意见'), h('textarea', { value: responses[key] || '', required: true, maxLength: 12000, disabled: busy || !writable, onChange: e => editResponse(key,e.target.value) })), h('button', { type: 'submit', className: 'atw-primary', disabled: busy || !writable }, '提交回复并解决')))
        : ledgerReviewable ? h('div', { className: 'atw-chain-action' },
            h('h4', null, '账本技术审核结单（review-task）'),
            h('p', { className: 'atw-muted', style: { marginBottom: 8 } }, '提交「审核通过」会将任务账本状态从 review 更新为 completed 并从「待你决定」移除；提交「退回返工」会将状态置为 blocked。建议先点下方「进入任务分组核验原文」查看产物。'),
            mutationError ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, mutationError) : null,
            h('label', { className: 'atw-field' }, h('span', null, '审核人标识（不得与执行者同名）'), h('input', { type: 'text', value: chainReview.reviewer, disabled: busy, maxLength: 120, onChange: e => setChainReview(old => ({ ...old, reviewer: e.target.value })) })),
            h('label', { className: 'atw-field' }, h('span', null, '审核意见（必填）'), h('textarea', { value: chainReview.feedback, disabled: busy, maxLength: 4000, placeholder: '写明验收通过的证据核对结论，或退回返工的具体修改要求…', onChange: e => setChainReview(old => ({ ...old, feedback: e.target.value })) })),
            h('label', { className: 'atw-row', style: { marginBottom: 10 } }, h('input', { type: 'checkbox', checked: chainReview.confirm, disabled: busy, onChange: e => setChainReview(old => ({ ...old, confirm: e.target.checked })) }), '我已核对交付产物与验收标准，确认写入任务账本'),
            h('div', { className: 'atw-row' },
              h('button', { type: 'button', className: 'atw-primary', disabled: busy || !chainReview.confirm || !chainReview.feedback.trim(), onClick: () => submitChainReview(true) }, busy ? '提交中…' : '审核通过（结单）'),
              h('button', { type: 'button', className: 'atw-danger', disabled: busy || !chainReview.confirm || !chainReview.feedback.trim(), onClick: () => submitChainReview(false) }, '退回返工')))
        : h('div', { className: 'atw-chain-note' }, h('p', { className: 'atw-muted' }, item.source === 'ledger' ? '请在项目任务账本中处理；此处不会改变账本状态。' : '观察信息供核查，不作为正式待决策事项。')),
        h('div', { className: 'atw-chain-evidence' },
          managementForm(item),
          h('button', { type: 'button', disabled: busy || !canEnter(item.workspaceId), style: { marginTop: 8 }, onClick: () => { setModal(null); onProject(item.workspaceId, item) } }, item.source === 'ledger' ? '进入任务分组核验原文' : '查看工作区')))
    }
    const queueItems = formal.slice().sort((a, b) => priorityRank(a) - priorityRank(b) || String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')))
    const suggestions = attention.filter(item => item.kind === 'suggestion')
    const wsProject = projects.find(row => row.id === workspaceId)
    const context=shell?.workspaceId===workspaceId?shell:null,workspaceState=context?.status?.workspace
    const missions=context?.missions||[],bindings=context?.bindings
    const collaborationEnabled = workspaceState?.markerError ? null : workspaceState?.initialized
    const projectCommander = array(bindings).find(row => row.slot === 'project-commander' && row.workspaceId === workspaceId)
    const overallCommander = array(bindings).find(row => row.slot === 'overall-commander')
    const currentMission=missions.find(m=>m.slug===missionSlug)
    const boundIds=new Set(array(bindings).filter(b=>b.workspaceId===workspaceId).map(b=>b.sessionId)),childIds=new Set(context?.childIds||[])
    const allSessions=sessionRows.filter(row=>row.workspaceId===workspaceId)
    const blockedFor=row=>missions.flatMap(m=>array(m.tasks)).filter(t=>t.status==='blocked'&&(t.sessionId===row.id||t.execution?.sessionId===row.id))
    const teamRows=allSessions.filter(row=>boundIds.has(row.id)||childIds.has(row.id)||row.activity==='running'||recentSession(row,now)).map(row=>({...row,blockedTasks:blockedFor(row)})).sort((a,b)=>(a.activity==='running'?0:a.blockedTasks.length?1:2)-(b.activity==='running'?0:b.blockedTasks.length?1:2)||String(b.lastEventTime||'').localeCompare(String(a.lastEventTime||'')))
    const stale=!!data&&(!!error||lastSuccess!==null&&now-lastSuccess>60000)
    const incomplete=!data||!!error||array(data.errors).length>0
    const totalCount=!data?'未知':incomplete?'已知 '+formal.length:formal.length
    const canBind=!!workspaceId&&(context?.status?workspaceState.authorized===true&&(context.status.capabilities?.sessionCreate===true||context.status.capabilities?.roleBind===true):true)
    const dispatchEnabled=!!workspaceId&&catalogMeta?.taskDispatch?.enabled===true&&context?.status?.capabilities?.taskDispatch===true&&workspaceState?.authorized===true&&collaborationEnabled===true&&workspaceState?.writable===true
    const dispatchWhy=!workspaceId?'请选择工作区':collaborationEnabled==null?'协作状态未知，请重新检测':collaborationEnabled===false?uiReason('WORKSPACE_NOT_INITIALIZED'):workspaceState.writable!==true?uiReason('ROOT_NOT_WRITABLE'):catalogMeta?.taskDispatch?.enabled!==true?(catalogMeta?.taskDispatch?.reason||'DISPATCH_DISABLED：任务下发未启用'):uiReason(context.status.reasons?.taskDispatch)
    async function copyIdentity(value){try{if(!globalThis.navigator?.clipboard?.writeText)throw Error('剪贴板不可用，请手动复制');await globalThis.navigator.clipboard.writeText(String(value));setNotice('已复制')}catch(error){setMutationError('复制失败：'+error.message)}}
    const withSessionBinding = row => ({
      ...row,
      binding: array(bindings).find(item => item.sessionId === row.id && item.workspaceId === row.workspaceId),
    })
    const sessionRow=(row,index,compact=false)=>{
      const digest = decisionDigest(row.lastText, 90)
      const tail = asText(row.execution?.task) || (digest.summary ? (digest.conclusion ? '结论：'+digest.conclusion : '进展：'+digest.summary) : '尚无任务关联')
      return h('button',{type:'button',key:row.workspaceId+':'+row.id,className:compact?'atw-teamrow':'atw-session-row',onClick:()=>setModal({type:'exec',row:withSessionBinding(row),returnToSessions:modal?.type==='sessions'})},
        h('i',{className:'atw-dot '+row.activity}),h('span',{className:'atw-teamnm'},sessionName(withSessionBinding(row))),activityBadge(row.activity),h('span',{className:'atw-teamtk'},(row.blockedTasks?.length?'阻塞 · '+row.blockedTasks.map(t=>t.id).join(', ')+' · ':'')+tail+' · '+date(row.lastEventTime)))
    }
    const kindAction = { decision: '决策', review: '验收', blocked: '解决', data: '核查' }
    const sourceLabel = { explicit: '正式提交', ledger: '任务账本', observation: '观察信息' }
    const prioBadge = item => h('span', { className: `atw-prio ${/^P[0-3]$/.test(item.priority) ? item.priority : 'PX'}` }, /^P[0-3]$/.test(item.priority) ? item.priority : '未知')
    const activityBadge = value => h('span', { className: `atw-cb ${{ running: 'info', idle: 'neutral', inactive: 'neutral' }[value] || 'unknown'}` }, activityLabel(value))
    const downstream = item => commands.filter(command => command.decisionId === item.id)
    const commandLabel = command => ({ 'provide-context': '提供上下文', 'request-rework': '要求返工' }[command.action] || command.action || '管理动作')
    function createForm() {
      return h('form', { onSubmit: event => {
        event.preventDefault()
        const selected = form.workspaceId || options[0]?.id
        if (!selected || !form.title.trim() || !form.detail.trim()) { setMutationError('请选择工作区并填写标题和说明。'); return }
        submit({ workspaceId: selected, operation: 'create', kind: form.kind, title: form.title.trim(), detail: form.detail.trim(), ...(form.priority ? { priority: form.priority } : {}) }, result => {
          if (result.item) setData(old => ({ ...(old || {}), attention: [...array(old?.attention), result.item] }))
          setForm(old => ({ ...old, title: '', detail: '' }))
          setModal(null)
        })
      } }, h('label', { className: 'atw-field' }, h('span', null, '工作区'), h('select', { value: form.workspaceId || options[0]?.id || '', required: true, disabled: busy, onChange: e => setForm(old => ({ ...old, workspaceId: e.target.value })) }, !options.length ? h('option', { value: '' }, '暂无可用工作区') : null, ...options.map(project => h('option', { key: project.id, value: project.id }, project.title || project.path || project.id)))),
        h('label', { className: 'atw-field' }, h('span', null, '事项类型'), h('select', { value: form.kind, disabled: busy, onChange: e => setForm(old => ({ ...old, kind: e.target.value })) }, ...KINDS.slice(0, 3).map(([kind, label]) => h('option', { key: kind, value: kind }, label)))),
        h('label', { className: 'atw-field' }, h('span', null, '人工管理优先级'), h('select', { value: form.priority || '', disabled: busy, onChange: e => setForm(old => ({ ...old, priority: e.target.value })) }, h('option', { value: '' }, '按服务规则确定'), ...['P0', 'P1', 'P2', 'P3'].map(priority => h('option', { key: priority, value: priority }, priority)))),
        ...[['title', '标题', 200], ['detail', '说明', 12000]].map(([key, label, maxLength]) => h('label', { key, className: 'atw-field' }, h('span', null, label), h(key === 'detail' ? 'textarea' : 'input', { value: form[key], required: true, maxLength, disabled: busy, onChange: e => setForm(old => ({ ...old, [key]: e.target.value })) }))),
        h('p', { className: 'atw-muted' }, '只有明确提交才成为正式待决策事项；优先级留空则由结构化状态与规则生成，不从会话文本推断。'),
        h('button', { type: 'submit', className: 'atw-primary', disabled: busy || !writable || !options.length }, busy ? '提交中…' : '正式提交'))
    }
    const topModeSwitch = h('div', { className: 'atw-top-mode-switch', role: 'tablist', 'aria-label': '工作台主视图切换' },
      h('button', { type: 'button', role: 'tab', 'aria-selected': page === 'cockpit', onClick: onBack }, '首页'),
      h('button', { type: 'button', role: 'tab', 'aria-selected': false, onClick: onTasks }, '任务看板'),
      h('button', { type: 'button', role: 'tab', 'aria-selected': page === 'topology', onClick: () => { reloadCollab(); onTopology?.() } }, '成员拓扑'),
      h('button', { type: 'button', role: 'tab', 'aria-selected': page === 'archive', onClick: onArchive }, '档案'))
    const missionBar = () => page === 'archive'
      ? h('div', { className: 'atw-mission' }, topModeSwitch, h('button', { type: 'button', className: 'atw-link', onClick: onBack }, '← 指挥舱'), h('span', { className: 'atw-muted' }, '复盘模式：只读追溯，不在此下达命令'),h('button',{type:'button',onClick:onDraft,disabled:!workspaceId},'AI草稿'), h('span', { className: 'atw-spacer' }), h('span', { className: 'atw-muted' }, `账本快照 · ${date(data?.observedAt)}`))
      : h('header', { className: 'atw-mission' },
        h('div',{className:'atw-mission-context'},topModeSwitch,h('button', { type: 'button', className: 'atw-mission-proj atw-clip','aria-label':'切换工作区','aria-haspopup':'dialog',title:title(workspaceId),onClick:openPortfolio }, `${workspaceId?title(workspaceId):'选择工作区'} ▾`),
          workspaceId?h('button',{type:'button',className:'atw-link atw-status-link','aria-label':'工作区状态',onClick:()=>setModal({type:'workspace'})},statusChip('协作',collaborationEnabled,!context)):null,
          workspaceId?h('button',{type:'button',className:'atw-link atw-status-link','aria-label':'查看本区指挥身份',onClick:()=>setModal({type:'identity'})},commanderChip('项目指挥',projectCommander,Array.isArray(bindings),!context)):null,
          h('label',null,'任务分组 ',h('select',{'aria-label':'当前任务分组',value:currentMission?missionSlug:'',disabled:!missions.length,onChange:e=>onMission?.(e.target.value)},h('option',{value:''},missions.length?'全部分组':'尚无任务分组'),...missions.map(m=>h('option',{value:m.slug,key:m.slug},(m.title||m.metadata?.title||m.slug)+' · '+m.slug))))),
        h('div',{className:'atw-mission-actions'},h('button',{type:'button',className:'atw-primary',disabled:!canBind,title:canBind?'角色绑定与任务绑定是两个独立动作':uiReason(context?.status?.reasons?.roleBind||'WORKSPACE_FORBIDDEN'),onClick:()=>onBind?.()},'创建/绑定指挥'),
          // 总览页直达指挥站：总指挥是全局角色，允许从任何工作区向它下发。
          overallRow?h('button',{type:'button',className:'atw-primary',disabled:!workspaceId,title:'下发给指挥站的总指挥，由它分配到各工作区的项目指挥',onClick:()=>onDispatchOverseer?.()},'下发给总指挥'):null,
          h('button',{type:'button',className:'atw-primary',disabled:!dispatchEnabled,title:dispatchEnabled?'下发需再次确认目标和正文':dispatchWhy,onClick:onDispatch},'下发任务')),
        h('div',{className:'atw-mission-secondary'},
          h('nav',{className:'atw-mission-nav','aria-label':'工作台导航'},h('button',{type:'button',className:'atw-link',onClick:onTasks},'任务看板'),h('button',{type:'button',className:'atw-link',onClick:onDraft,disabled:!workspaceId},'AI 草稿'),h('button',{type:'button',className:'atw-link',onClick:onArchive},'档案'),h('button',{type:'button',className:'atw-link',onClick:openCommanders},'指挥官'),h('button',{type:'button',className:'atw-link',onClick:onTools},'工具'),h('button',{type:'button',className:'atw-link',onClick:()=>onOpenBatchModelSwitch?.()},'批量换模型'),h('button',{type:'button',className:'atw-link',onClick:()=>setModal({type:'guide'})},'操作指南'),!dispatchEnabled&&workspaceId?h('button',{type:'button',className:'atw-link',onClick:onDispatch},'查询原下发请求'):null),
          h('div',{className:'atw-mission-read'},h('label',{className:'atw-row atw-muted'},h('input',{type:'checkbox',checked:auto,onChange:e=>setAuto(e.target.checked)}),'5 秒同步'),h('button',{type:'button',disabled:loading||!enabled||!active,onClick:()=>{setShellVersion(v=>v+1);refresh()}},loading?'刷新中…':'刷新'),h('span',{className:'atw-muted'},'快照 · '+date(data?.observedAt)))))
    const banners = h(React.Fragment, null,
      mismatch ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, '前后端版本不一致：后端未提供管理总览能力。请结束当前任务后重启 Harness，再打开指挥舱。') : null,
      catalogError ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, `读取服务能力失败：${catalogError}`, h('button', { type: 'button', onClick: retryCatalog }, '重新连接')) : null,
      !enabled && !mismatch && !catalogError ? h('p', { className: 'atw-muted' }, '正在确认管理总览服务能力…') : null,
      error ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, `总览刷新失败：${error}。${data ? '下列内容为上次成功数据，已过期。' : '尚无成功数据，请刷新重试。'}`) : null,
      stale?h('p',{role:'status',className:'atw-banner atw-warning'},'已过期 · 上次成功快照 '+date(data?.observedAt)+'；提交仍由服务端核对最新版本。',h('button',{type:'button',disabled:loading,onClick:refresh},'刷新重试')):null,
      !workspaceId?h('p',{role:'status'},'尚无注册工作区，请先在宿主中注册工作区；纯观察不会自动创建身份。'):null,
      context?.errors?.length?h('div',{role:'alert',className:'atw-banner atw-warning'},...context.errors.map((message,i)=>h('p',{key:i},message)),h('button',{type:'button',onClick:()=>setShellVersion(v=>v+1)},'重新检测')):null,
      ...array(data?.errors).map((item, index) => h('div', { key: index, className: 'atw-banner atw-error' }, `${title(item.workspaceId)}：${asText(item.error || item)}`)),
      outcomeError ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, outcomeData ? `部分工作区结局读取失败：${outcomeError}。已读取的结局照常显示，失败部分不推断成功或完成。` : `结局读取失败：${outcomeError}。命令只显示账本口径与投递状态，不推断成功或完成。`) : null,
      mutationError ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, mutationError) : null,
      notice ? h('div', { role: 'status', className: 'atw-banner' }, notice) : null)
    const workspaceQuery = workspaceSearch.trim().toLocaleLowerCase()
    const portfolioReady = Array.isArray(collabRows)
    // 切换指挥站/工作区时仅展示已启用协作的目录；未启用目录统一在「批量设置」中查看与启用。
    const enabledWorkspaces = portfolioReady
      ? options.filter(row => collabRow(row.id)?.enabled === true)
      : []
    const hiddenUnenabledCount = portfolioReady
      ? options.filter(row => collabRow(row.id)?.enabled !== true).length
      : 0
    const visibleWorkspaces = enabledWorkspaces
      .filter(row => [row.title,row.path,row.id].some(value => String(value ?? '').toLocaleLowerCase().includes(workspaceQuery)))
      .sort((a,b) => Number(b.id===workspaceId)-Number(a.id===workspaceId))
    const collabFeedback = collabError
      ? h('p',{role:'alert',className:'atw-banner atw-error'},`状态读取失败：${collabError}`)
      : collabLoading ? h('p',{role:'status',className:'atw-muted'},'正在读取工作区状态…')
        : collabRows?.some(row => row.enabled == null || row.commanderKnown !== true)
          ? h('p',{role:'status',className:'atw-muted'},'部分状态无法核实，已标为未知。') : null
    const reloadButton = h('button',{type:'button',disabled:collabLoading||!workspaceId,onClick:reloadCollab},'重新检测')
    const openBulk = () => setModal({type:'batch',back:modal?.type})
    const overallRow = collabRows?.find(row => row.overallCommander)
    const overallStationId = collabRows?.find(row => row.station === true)?.workspaceId ?? overallRow?.overallStation ?? null
    // 绑定记录存在不等于会话存在：本机没有可用的总指挥会话时按「未设置」显示。
    const overallState = collabRows?.find(row => row.overallState)?.overallState ?? (overallRow ? 'ready' : 'unbound')
    // 宿主明确给出状态时才写「未设置」；没有该字段（老宿主或测试夹具）保持原来的「未知」措辞。
    const overallNote = overallState === 'session-missing' ? '未设置：绑定会话不存在' : overallState === 'unbound' && collabRows?.some(row => row.overallState) ? '未设置' : ''
    const overallKnown = options.length>0 && options.every(row => collabRow(row.id)?.commanderKnown===true)
    const modals = h(React.Fragment, null,
      modal?.type === 'chain' ? h(Modal, { title: modal.item.title || '事项详情', scope:'工作区 · '+title(modal.item.workspaceId||workspaceId), onClose: () => setModal(null), foot: 'Decision / Command / Outcome 是三条独立记录；accepted ≠ 完成。' }, h('details',null,h('summary',null,'记录标识'),h('p',{className:'atw-id'},modal.item.id||'未知')),itemView(modal.item)) : null,
      modal?.type==='guide'?h(OperationGuide,{scope:'工作区 · '+title(workspaceId),onClose:()=>setModal(null),onWorkspace:workspaceId?()=>setModal({type:'workspace'}):null,onBind,onDispatch,onTasks,canBind,canDispatch:dispatchEnabled,reason:dispatchWhy}):null,
      modal?.type === 'exec' ? h(Modal, { title: `执行详情 · ${sessionName(modal.row)}`, onClose: () => setModal(modal.returnToSessions?{type:'sessions'}:null), foot: '消息与工具统计仅来自已载入会话的内存事件，不代表完整历史或 token 计费。' }, h(ExecutionDetail, { row: modal.row, onClose: () => setModal(modal.returnToSessions?{type:'sessions'}:null), onProject })) : null,
      modal?.type==='sessions'?(()=>{
        const filteredSessions = allSessions.filter(row=>(sessionFilter==='all'||(row.activity||'unknown')===sessionFilter)&&[sessionName(withSessionBinding(row)),row.lastText].join(' ').toLocaleLowerCase().includes(sessionSearch.toLocaleLowerCase()))
        const boundSessions = filteredSessions.filter(row => boundIds.has(row.id))
        const otherSessions = filteredSessions.filter(row => !boundIds.has(row.id))
        return h(Modal,{title:'全部会话 · '+title(workspaceId),onClose:()=>setModal(null)},
          h('p',{className:'atw-scope'},'工作区 · '+title(workspaceId)+' · 已绑定协作角色置顶展示，其余历史/未绑定会话默认折叠'),
          h('label',{className:'atw-field'},'搜索会话',h('input',{type:'search','aria-label':'搜索全部会话',value:sessionSearch,onChange:e=>setSessionSearch(e.target.value)})),
          h('label',{className:'atw-field'},'活动筛选',h('select',{'aria-label':'全部会话活动筛选',value:sessionFilter,onChange:e=>setSessionFilter(e.target.value)},...Object.entries({all:'全部',running:'运行中',idle:'空闲',inactive:'非运行',unknown:'未知'}).map(([key,label])=>h('option',{key,value:key},label)))),
          boundSessions.length ? h(React.Fragment, null,
            h('div', { className: 'atw-session-group-head' }, '已绑定协作角色', h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': 'ready' }, boundSessions.length)),
            ...boundSessions.map((row,i)=>sessionRow(row,i))) : null,
          otherSessions.length ? h('details', { className: 'atw-disclosure', open: !boundSessions.length || Boolean(sessionSearch.trim()), style: { marginTop: 10 } },
            h('summary', null, `其他会话（${otherSessions.length} 个未绑定 / 历史会话）`),
            ...otherSessions.map((row,i)=>sessionRow(row,i))) : null,
          !allSessions.length?h('p',null,wsProject?.error?'会话观察不可用，请重新检测。':'当前工作区没有已观察会话。'):(!filteredSessions.length?h('p',{className:'atw-muted'},'没有匹配的会话。'):null))
      })():null,
      modal?.type==='workspace'?h(Modal,{title:'工作区状态与身份',scope:'当前工作区 · '+title(workspaceId),onClose:()=>setModal(null)},h(WorkspaceDetails,{key:workspaceId,workspaceId,workspaces,onEnabled:()=>{setShellVersion(v=>v+1);retryCatalog?.();refresh()}})):null,
      modal?.type==='identity'?h(Modal,{title:'指挥身份与来源',width:'w640',scope:'当前工作区 · '+title(workspaceId),onClose:()=>setModal(null)},!Array.isArray(bindings)?h('p',{role:'status'},context?'身份未知，请重新检测。':'正在读取指挥身份…'):!array(bindings).some(b=>b.workspaceId===workspaceId)?h('p',null,'本工作区暂无角色绑定'):null,
        ...array(bindings).filter(b=>b.workspaceId===workspaceId).map(binding=>h('article',{key:binding.bindingId,className:'atw-member atw-identity-card'},h('span',{className:'atw-pill'},slotName(binding.slot)),h('h4',null,sessionTitle(allSessions.find(s=>s.id===binding.sessionId)||{})||'已绑定会话'),h('p',null,'模型状态：'+(binding.modelState==='ready'?'就绪':binding.modelState||'未知')),h('details',{className:'atw-disclosure'},h('summary',null,'完整绑定信息'),h('pre',{className:'atw-technical'},asText(binding))),h('div',{className:'atw-actions'},h('button',{type:'button',onClick:()=>copyIdentity(binding.sessionId)},'复制会话 ID'),h('button',{type:'button',onClick:()=>copyIdentity(binding.bindingId)},'复制绑定 ID')))),
        currentMission?h('details',null,h('summary',null,'任务分组来源证据'),h('p',null,'legacySlug：'+currentMission.slug),h('p',null,'物理路径：projects/'+currentMission.slug+'/'),h('p',{className:'atw-id'},asText(currentMission.missionIdentity||{unknownReason:'IDENTITY_UNKNOWN'})),currentMission.missionIdentity?.missionId?h('button',{type:'button',onClick:()=>copyIdentity(asText(currentMission.missionIdentity))},'复制任务分组身份'):h('p',null,uiReason('IDENTITY_UNKNOWN'))):h('p',null,'全部分组 / 尚无任务分组；会话协作不要求任务分组。'),
        h('button',{type:'button',onClick:()=>{setModal(null);onBind?.()}},'绑定指挥角色'),h('button',{type:'button',onClick:()=>setShellVersion(v=>v+1)},'重新检测指挥身份')):null,
      modal?.type === 'command' ? h(Modal, { title: '下发记录详情',scope:'工作区 · '+title(modal.command.workspaceId||workspaceId), onClose: () => setModal(null), foot: '账本未核实不等于未执行；accepted 不代表完成。' },
        commandRecord(modal.command),
        (() => { const decision = resolved.find(item => item.id === modal.command.decisionId) || attention.find(item => item.id === modal.command.decisionId); return decision ? h('article', { className: 'atw-member atw-attention-item' }, h('h3', null, `Decision · ${decision.title || '未命名事项'}`), h('p', { className: 'atw-muted' }, `${title(decision.workspaceId)} · ${date(decision.resolvedAt || decision.createdAt)}`), h('p', { style: { whiteSpace: 'pre-wrap' } }, asText(decision.response) || '尚无回复')) : h('p', { className: 'atw-muted' }, '未找到该命令对应的 Decision 记录。') })()) : null,
      // 术语（操作者定义，2026-11-28）：总指挥所在的那一个注册目录叫「指挥站」，
      // 其余承载项目指挥的注册目录叫「工作区」。两者都是宿主注册目录，区别只有一点：
      // 全局总指挥的绑定落在哪一个，哪一个就是指挥站。界面上必须用这两个词，
      // 不能把指挥站笼统说成“工作区”。
      modal?.type === 'portfolio' ? h(Modal, { title: '切换指挥站 / 工作区', width: 'w880', onClose: () => setModal(null), foot: !portfolioReady ? `正在核验 ${options.length} 个注册目录的协作状态…` : `${visibleWorkspaces.length} / ${enabledWorkspaces.length} 个已启用协作目录${hiddenUnenabledCount ? `（已隐藏 ${hiddenUnenabledCount} 个未启用目录，可在「批量设置」中管理）` : ''}` },
        h('div',{className:'atw-portfolio-toolbar'},h('input',{type:'search','aria-label':'搜索指挥站或工作区',placeholder:'搜索已启用协作的名称、目录或 ID',value:workspaceSearch,onChange:e=>setWorkspaceSearch(e.target.value)}),reloadButton,h('button',{type:'button',disabled:!workspaceId,onClick:openBulk},'批量设置')),
        collabFeedback,
        portfolioReady && !visibleWorkspaces.length ? h('div',{className:'atw-empty'},
          h('p',null,enabledWorkspaces.length ? '没有匹配的已启用指挥站或工作区。' : options.length ? `当前没有已启用协作的目录（共有 ${options.length} 个未启用注册目录）。` : '暂无注册目录。'),
          !enabledWorkspaces.length && options.length ? h('button',{type:'button',className:'atw-primary',style:{marginTop:10},disabled:!workspaceId,onClick:openBulk},'打开批量设置启用协作') : null) : null,
        portfolioReady && visibleWorkspaces.length ? h('div',{className:'atw-pgrid'},...visibleWorkspaces.map(option=>{
          const row=collabRow(option.id),selected=option.id===workspaceId,path=option.path||row?.path||option.id,station=row?.station===true
          return h('button',{type:'button',key:option.id,className:'atw-pcell','aria-current':selected||undefined,onClick:()=>{if(!selected)onWorkspace(option.id);setModal(null)}},
            h('span',{className:'atw-row'},h('strong',{className:'atw-clip'},option.title||option.id),station?h('span',{className:'atw-mini-badge'},'指挥站'):null,selected?h('span',{className:'atw-mini-badge'},'当前'):null),
            h('span',{className:'atw-id atw-muted atw-clip',title:path},path),
            h('span',{className:'atw-row'},statusChip('协作',row?.enabled,collabLoading),station?commanderChip('总指挥/指挥站',row?.overallCommander,row?.commanderKnown,collabLoading):null,commanderChip('项目指挥',row?.projectCommander,row?.commanderKnown,collabLoading)))
        })) : null) : null,
      modal?.type==='commanders'?h(Modal,{title:'指挥站与工作区的指挥',width:'w880',onClose:()=>setModal(null)},
        h('p',{className:'atw-muted'},'总指挥只有一个，它所在的那个注册目录就是「指挥站」；其余注册目录是「工作区」，每个工作区由自己的项目指挥负责。'),
        h('div',{className:'atw-commander-line'},h('div',null,h('h3',null,'全局指挥官'),overallRow?h('p',{className:'atw-muted'},'指挥站：'+title(overallStationId)):h('p',{className:'atw-muted'},overallState==='session-missing'?'未设置：原绑定指向的会话在本机不存在或为空，已按未设置处理。/ 重新设置后会新建或选择一条真实会话。':'未设置：还没有绑定全局指挥官；绑定后该目录即成为指挥站。')),commanderChip('全局总指挥',overallRow?.overallCommander,overallKnown,collabLoading, overallNote),h('button',{type:'button',disabled:!canBind,onClick:()=>{setModal(null);onOverallBind?.(overallCommander?.workspaceId===workspaceId?overallCommander.sessionId:'')}},'设置全局总指挥')),
        h('div',{className:'atw-portfolio-toolbar'},h('h3',null,'工作区的项目指挥'),reloadButton,h('button',{type:'button',disabled:!workspaceId,onClick:openBulk},'批量设置')),
        collabFeedback,
        ...options.map(option=>{const row=collabRow(option.id),binding=row?.projectCommander,station=row?.station===true;return h('div',{className:'atw-commander-line',key:option.id},h('div',null,h('strong',null,title(option.id)),station?h('span',{className:'atw-mini-badge'},'指挥站'):null,binding?h('p',{className:'atw-id atw-muted'},binding.modelState==='ready'?'模型就绪':'模型未确认'):null),commanderChip('项目指挥',binding,row?.commanderKnown,collabLoading),row?.enabled===true&&onBindWorkspace?h('button',{type:'button',onClick:()=>{setModal(null);onBindWorkspace(option.id,binding?.sessionId||'')}},binding?'更换项目指挥':'创建项目指挥'):null)})) : null,
      modal?.type==='batch'?h(Modal,{title:'批量设置（指挥站与工作区）',width:'w1080',onClose:()=>setModal({type:modal.back||'portfolio'})},
        collabFeedback,h(SafePane,{onRetry:true},h(ProjectCommanders,{key:workspaceId,workspaceId,standalone:true,workspaceList:options,statusRows:collabRows,onChanged:()=>{reloadCollab();setShellVersion(v=>v+1);retryCatalog?.();refresh()}}))) : null,
      modal?.type === 'submit' ? h(Modal, { title: '正式提交事项', width: 'w640', busy,onClose: () => setModal(null) }, createForm()) : null)
    const hostSyncBar = hostSyncWorkspace && hostSyncWorkspace.id !== workspaceId
      ? h('div', { className: 'atw-host-sync-bar', role: 'status', 'aria-label': '宿主工作区同步提示' },
          h('span', null, `宿主当前对话位于「${hostSyncWorkspace.title || hostSyncWorkspace.id}」，工作台当前查看「${title(workspaceId)}」。`),
          h('button', { type: 'button', className: 'atw-primary', onClick: () => onSyncHostWorkspace?.() }, '切换到此工作区'),
          h('button', { type: 'button', className: 'atw-link', onClick: () => onDismissHostSync?.() }, '暂不切换'))
      : null
    if (page === 'topology') {
      return h('div', { className: 'atw-cockpit-root', 'aria-busy': loading || topoLoading }, h('style', null, MANAGER_CSS), missionBar(), hostSyncBar,
        h('div', { className: 'atw-cockpit-notices', style: { padding: '0 16px' } }, banners),
        h(SafePane, { onRetry: true }, h(TopologyPage, {
          workspaceId,
          workspaces: options,
          collabRows,
          collabLoading,
          collabError,
          overviewProjects: projects,
          agentsByWorkspace: topoAgents,
          topologyLoading: topoLoading,
          onRefresh: () => { reloadCollab(); setShellVersion(v => v + 1); refresh() },
          onSelectWorkspace: id => onWorkspace?.(id),
          onEnterProject: (id, item) => onProject?.(id, item),
          onOpenExec: node => setModal({ type: 'exec', row: { ...(node.raw || {}), id: node.sessionId, title: node.title, activity: node.activity, workspaceId: node.workspaceId, projectTitle: title(node.workspaceId) } }),
          onOpenChat: onOpenHostChat ? (sessionId => onOpenHostChat(sessionId)) : null,
          onOpenCommanders: openCommanders,
          onOpenBatch: openBulk,
          onBind: () => onBind?.(),
          onQuickModelSwitch: target => onQuickModelSwitch?.(target),
          onBatchModelSwitch: () => onOpenBatchModelSwitch?.(),
        })),
        modals)
    }
    if (page === 'archive') {
      const match = value => String(value || '').toLowerCase().includes(archiveSearch.toLowerCase())
      const shownCommands = commands.filter(command => match(command.id) || match(command.operationId) || match(command.requestId) || match(command.text) || match(command.decisionId) || match(JSON.stringify(command.target)) || match(JSON.stringify(command.taskIdentity)))
      const shownResolved = resolved.filter(item => match(item.id) || match(item.title) || match(item.response))
      return h('div', { className: 'atw-cockpit-root', 'aria-busy': loading }, h('style', null, MANAGER_CSS), missionBar(), hostSyncBar,
        h('div', { className: 'atw-archive' }, banners,
          h('div', { className: 'atw-title' }, h('div', null, h('h2', null, '档案'), h('p', { className: 'atw-muted' }, '处理记录、决策与证据链 · 供复盘与追溯'))),
          h('div', { className: 'atw-row atw-archive-tools' }, h('input', { value: archiveSearch, placeholder: '搜索命令 / 决策 / 任务 ID', 'aria-label': '搜索档案', onChange: e => setArchiveSearch(e.target.value) }), h('span', { className: 'atw-mini-badge' }, `命令 ${commands.length}`), h('span', { className: 'atw-mini-badge' }, `决策 ${resolved.length}`)),
          subscription && subscription.available === false ? h('div', { role: 'alert', className: 'atw-banner atw-warning' }, `结局归因不可用：${subscription.reason || '宿主未提供事件订阅'}。运行时结局只能停在“未验证”，这不代表命令没有执行；账本口径仍是“未核实”。`) : null,
          outcomeError ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, outcomeData ? `部分工作区结局读取失败：${outcomeError}。已读取的结局照常显示，失败部分不推断成功或完成。` : `结局读取失败：${outcomeError}。下列 Command 只显示账本口径与投递状态，不推断成功或完成。`) : null,
          h('h3', { className: 'atw-archive-sec' }, '处理记录 · Command'),
          h(DispatchTracking,{commands:shownCommands,workspaceId,active,refreshKey:data}),
          ...shownCommands.filter(command=>!((command.operationId||command.requestId)&&['commander','member','session'].includes(command.target?.kind))).map(commandRecord),
          !shownCommands.length ? h('div', { className: 'atw-empty' }, commands.length ? '没有匹配的命令记录。' : '尚无管理命令记录。') : null,
          h('h3', { className: 'atw-archive-sec' }, '决策记录 · Decision'),
          ...shownResolved.map(item => h('article', { className: 'atw-member atw-attention-item', key: attentionKey(item) }, h('h3', null, `Decision · ${item.title || '未命名事项'}`), h('p', { className: 'atw-muted' }, `${title(item.workspaceId)} · ${date(item.resolvedAt)} · ${item.id}`), h('p', { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }, asText(item.response) || '暂无回复'), item.detail ? h('details', null, h('summary', null, '原始事项说明'), h('pre', null, asText(item.detail))) : null)),
          !shownResolved.length ? h('div', { className: 'atw-empty' }, resolved.length ? '没有匹配的决策记录。' : '尚无已解决事项；在指挥舱提交回复并解决正式事项后，处理意见会保留在这里。') : null),
        h('p', { className: 'atw-muted' }, '档案只读：追溯不改变任何状态。'), modals)
    }
    const ledgerProjects = array(wsProject?.ledger?.projects)
    const allLedgerTasks = ledgerProjects.flatMap(proj => array(proj?.tasks).map(task => ({ ...task, _projectSlug: proj.slug || 'default', _projectTitle: proj.goal || proj.title || proj.slug || 'default' })))
    const taskCounts = { total: allLedgerTasks.length, done: 0, in_progress: 0, review: 0, blocked: 0, pending: 0 }
    for (const t of allLedgerTasks) {
      if (t.status === 'done' || t.status === 'completed') taskCounts.done += 1
      else if (t.status === 'in_progress') taskCounts.in_progress += 1
      else if (t.status === 'review') taskCounts.review += 1
      else if (t.status === 'blocked') taskCounts.blocked += 1
      else taskCounts.pending += 1
    }
    const completionPct = taskCounts.total ? Math.round((taskCounts.done / taskCounts.total) * 100) : 0
    const statusOrder = { in_progress: 0, blocked: 1, review: 2, pending: 3, done: 4, completed: 4 }
    const statusTextMap = { in_progress: '进行中', review: '待审核', blocked: '阻塞', pending: '待开始', done: '已完成', completed: '已完成' }
    const activeTasks = allLedgerTasks
      .filter(t => ['in_progress', 'review', 'blocked'].includes(t.status))
      .sort((a, b) => (statusOrder[a.status] ?? 9) - (statusOrder[b.status] ?? 9) || String(b.progress_updated_at || b.updated_at || '').localeCompare(String(a.progress_updated_at || a.updated_at || '')))
    const orderedAllTasks = [...allLedgerTasks]
      .sort((a, b) => (statusOrder[a.status] ?? 9) - (statusOrder[b.status] ?? 9) || String(b.progress_updated_at || b.updated_at || '').localeCompare(String(a.progress_updated_at || a.updated_at || '')))
    const visibleBoardTasks = progressShowAll ? orderedAllTasks : activeTasks
    const assigneeInfo = task => {
      const assignee = task?.assignee
      let matchedSession = assignee ? allSessions.find(s => s.id === assignee) : null
      let matchedBinding = assignee ? array(bindings).find(b => b.sessionId === assignee || b.slot === assignee) : null
      if (!matchedBinding && task?.role) {
        const roleSlot = String(task.role).startsWith('role:') ? task.role : `role:${task.role}`
        matchedBinding = array(bindings).find(b => b.slot === roleSlot) || null
      }
      if (!matchedSession && matchedBinding?.sessionId) {
        matchedSession = allSessions.find(s => s.id === matchedBinding.sessionId) || null
      }
      const label = matchedBinding
        ? `${slotName(matchedBinding.slot)}${matchedSession?.title && matchedSession.title !== matchedBinding.sessionId ? ' · ' + matchedSession.title : ''}`
        : matchedSession ? sessionName(withSessionBinding(matchedSession))
        : (assignee || (task?.role ? `待认领 (${task.role})` : '未指派'))
      const exec = matchedSession?.execution || {}
      const latestToolName = typeof exec.latestTool === 'string' ? exec.latestTool : (exec.latestTool?.name || '')
      const liveHint = (exec.phase === 'tool_calling' || exec.phase === 'tool') && latestToolName ? `工具:${latestToolName}`
        : exec.phase === 'working' ? '工作中'
        : matchedSession?.activity === 'running' ? '运行中' : ''
      return { label, activity: matchedSession?.activity || (assignee ? 'unknown' : 'inactive'), liveHint, sessionId: matchedSession?.id || matchedBinding?.sessionId || null }
    }
    const progressOverview = taskCounts.total > 0
      ? h('section', { className: 'atw-progress-panel', 'aria-label': '项目任务板与实时进展' },
          h('div', { className: 'atw-progress-head' },
            h('h2', null, '项目任务板 · 实时进展'),
            h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': completionPct === 100 ? 'ready' : 'unknown' }, `${taskCounts.done}/${taskCounts.total}（${completionPct}%）`),
            h('div', { className: 'atw-progress-track', role: 'progressbar', 'aria-valuenow': completionPct, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': '总体任务完成进度' },
              h('div', { className: 'atw-progress-fill', style: { width: `${completionPct}%` } })),
            taskCounts.in_progress ? h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': 'ready' }, `进行中 ${taskCounts.in_progress}`) : null,
            taskCounts.review ? h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': 'unknown' }, `待审核 ${taskCounts.review}`) : null,
            taskCounts.blocked ? h('span', { className: 'atw-mini-badge atw-danger' }, `阻塞 ${taskCounts.blocked}`) : null,
            taskCounts.pending ? h('span', { className: 'atw-mini-badge' }, `待开始 ${taskCounts.pending}`) : null,
            h('span', { className: 'atw-spacer' }),
            h('button', { type: 'button', className: 'atw-link', onClick: () => setProgressShowAll(v => !v) }, progressShowAll ? '只看推进中' : `显示全部 (${taskCounts.total})`),
            h('button', { type: 'button', className: 'atw-link', onClick: onTasks }, '打开完整看板')),
          ledgerProjects.length > 1 ? h('div', { className: 'atw-progress-projects' },
            ...ledgerProjects.slice(0, 6).map(proj => {
              const list = array(proj.tasks)
              const done = list.filter(t => t.status === 'done' || t.status === 'completed').length
              const activeCnt = list.filter(t => ['in_progress', 'review', 'blocked'].includes(t.status)).length
              const pct = list.length ? Math.round((done / list.length) * 100) : 0
              return h('span', { key: proj.slug, className: 'atw-progress-proj' },
                h('strong', null, proj.slug),
                h('span', { className: 'atw-muted' }, `${done}/${list.length} (${pct}%)`),
                activeCnt ? h('span', { className: 'atw-mini-badge' }, `推进中 ${activeCnt}`) : null)
            })) : null,
          visibleBoardTasks.length ? h('div', { className: 'atw-progress-rows' },
            ...(progressExpanded ? visibleBoardTasks : visibleBoardTasks.slice(0, 6)).map(task => {
              const who = assigneeInfo(task)
              const stageLabel = [task.stage, Number.isInteger(task.progress_percent) ? `${task.progress_percent}%` : ''].filter(Boolean).join(' · ')
              const rawNote = task.progress_note || task.block_reason || task.summary || (task.status === 'review' ? '已提交，等待独立评审' : task.status === 'blocked' ? '任务阻塞，待处理' : task.status === 'pending' ? '待前置或认领开工' : '执行中（尚未上报阶段进展）')
              const updatedHint = task.progress_updated_at ? ` · ${date(task.progress_updated_at)}` : ''
              const progressText = `${rawNote}${updatedHint}`
              return h('div', { key: `${task._projectSlug}:${task.id}`, className: 'atw-progress-row' },
                h('span', { className: `atw-cb ${task.status === 'blocked' ? 'err' : task.status === 'review' ? 'info' : task.status === 'completed' || task.status === 'done' ? 'ok' : task.status === 'in_progress' ? 'ok' : ''}` }, statusTextMap[task.status] || task.status),
                h('span', { className: 'atw-progress-row-title', title: `${task._projectSlug} / ${task.id} · ${task.title}` },
                  h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis' } }, `${task.id} · ${task.title}`),
                  stageLabel ? h('span', { className: 'atw-stage-pill' }, stageLabel) : null),
                h('span', { className: 'atw-progress-row-who', title: `${who.label}${who.liveHint ? ' · ' + who.liveHint : ''}` },
                  h('i', { className: `atw-dot ${who.activity}` }),
                  h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis' } }, who.label),
                  who.liveHint ? h('span', { className: 'atw-progress-live' }, who.liveHint) : null),
                h('span', { className: 'atw-progress-row-sum', title: progressText }, progressText),
                h('button', { type: 'button', className: 'atw-link', onClick: () => onProject?.(workspaceId, { slug: task._projectSlug, taskId: task.id }) }, '查看'))
            })) : h('p', { className: 'atw-muted', style: { margin: 0, fontSize: 12.5 } }, taskCounts.done === taskCounts.total ? '当前工作区所有已登记任务均已完成。' : `当前无进行中/待审核/阻塞任务，尚有 ${taskCounts.pending} 项待开始任务；可点右上角「显示全部」查看。`),
          visibleBoardTasks.length > 6 ? h('button', { type: 'button', className: 'atw-link', style: { alignSelf: 'flex-start' }, onClick: () => setProgressExpanded(v => !v) }, progressExpanded ? '收起为前 6 项' : `展开全部 ${visibleBoardTasks.length} 项任务`) : null)
      : (allSessions.length > 0 ? h('section', { className: 'atw-progress-panel', 'aria-label': '项目任务板提示' },
          h('div', { className: 'atw-progress-head' },
            h('h2', null, '项目任务板 · 暂无已登记任务'),
            h('span', { className: 'atw-spacer' }),
            h('button', { type: 'button', className: 'atw-link', onClick: onTasks }, '打开任务看板')),
          h('p', { className: 'atw-muted', style: { margin: 0, fontSize: 12.5 } }, `当前工作区有 ${allSessions.length} 个会话，但尚未登记任务账本（projects/<slug>/tasks.json）。各角色可使用共享任务板工具 project_board_read / task_progress_update 同步阶段进展。`)) : null)
    async function toggleAutoDecision(nextEnabled) {
      if (!workspaceId || autoDecisionBusy) return
      setAutoDecisionBusy(true); setMutationError('')
      try {
        await api({ workspaceId, action: 'auto-decision-config', policy: { enabled: Boolean(nextEnabled) } })
        setAutoDecisionRev(v => v + 1)
        if (nextEnabled) {
          await api({ workspaceId, action: 'auto-decision-run', force: true }).catch(() => null)
          refresh()
          setAutoDecisionRev(v => v + 1)
        }
      } finally {
        if (alive.current) setAutoDecisionBusy(false)
      }
    }
    async function updateAutoDecisionPolicy(patch) {
      if (!workspaceId || autoDecisionBusy) return
      setAutoDecisionBusy(true); setMutationError('')
      try {
        await api({ workspaceId, action: 'auto-decision-config', policy: patch })
        setAutoDecisionRev(v => v + 1)
      } finally {
        if (alive.current) setAutoDecisionBusy(false)
      }
    }
    async function runAutoDecision(opts = {}) {
      if (!workspaceId || autoDecisionBusy) return null
      setAutoDecisionBusy(true); setMutationError(''); setNotice('')
      try {
        const res = await api({ workspaceId, action: 'auto-decision-run', force: true, ...(opts?.slug ? { slug: opts.slug } : {}), ...(opts?.taskId ? { taskId: opts.taskId } : {}) })
        refresh()
        setAutoDecisionRev(v => v + 1)
        const s = res?.summary || {}
        setNotice(`自动决策巡检完成：通过 ${s.approved || 0} · 退回返工 ${s.rejected || 0} · 派审 ${s.dispatched || 0} · 升级人工 ${s.escalated || 0}。`)
        return res
      } finally {
        if (alive.current) setAutoDecisionBusy(false)
      }
    }
    async function quickBlockTask({ workspaceId: targetWsId, slug: targetSlug, taskId, reason }) {
      await api({ workspaceId: targetWsId, action: 'command', argv: ['block-task', targetSlug, taskId, '--reason', reason] })
      refresh()
    }
    async function quickReviewTask({ workspaceId: targetWsId, slug: targetSlug, taskId, reviewer, approve, feedback }) {
      await api({ workspaceId: targetWsId, action: 'command', argv: ['review-task', targetSlug, taskId, '--reviewer', reviewer, approve ? '--approve' : '--reject', '--feedback', feedback] })
      refresh()
    }
    return h('div', { className: 'atw-cockpit-root', 'aria-busy': loading }, h('style', null, MANAGER_CSS), missionBar(), hostSyncBar,
      h('div', { className: 'atw-cockpit-wrap' }, h('div',{className:'atw-cockpit-notices'},banners),
        h(QuickActionCenter, {
          workspaceId,
          workspaces: options,
          projects,
          bindings: array(bindings),
          autoDecision,
          autoDecisionBusy,
          onToggleAutoDecision: toggleAutoDecision,
          onUpdateAutoDecisionPolicy: updateAutoDecisionPolicy,
          onRunAutoDecision: runAutoDecision,
          busy: busy || loading,
          onResumeTask: payload => onResumeTask?.(payload),
          onBlockTask: quickBlockTask,
          onReviewTask: quickReviewTask,
          onOpenTask: (wsId, item) => onProject?.(wsId, item),
          onQuickModelSwitch: target => onQuickModelSwitch?.(target),
          onOpenBatchModelSwitch: () => onOpenBatchModelSwitch?.(),
          onOpenChat: onOpenHostChat,
        }),
        progressOverview,
        h('div', { className: 'atw-cockpit'+(!teamRows.length?' has-empty-team':'')+(!commands.length?' has-empty-outcomes':'') },
          h('section', { className: 'atw-zone atw-zone-queue', 'aria-label': '待你决定' },
            h('div', { className: 'atw-zone-head' }, h('h2', null, '待你决定'), h('span', { className: 'atw-cb info' }, '全局 '+totalCount), h('span', { className: 'atw-muted', style: { fontSize: 12 } }, '按优先级与更新时间排序'), h('span', { className: 'atw-spacer' }), workspaceId ? h('button', { type: 'button', disabled: busy || autoDecisionBusy, onClick: () => runAutoDecision({}) }, autoDecisionBusy ? '巡检中…' : '🤖 全自动巡检') : null, h('button', { type: 'button', onClick: () => setModal({ type: 'submit' }) }, '＋ 正式提交')),
            h('div', { className: 'atw-qlist' },
              ...(expandedQueue?queueItems:queueItems.slice(0,5)).map(item => h('article', { key: attentionKey(item), className: 'atw-qcard' },
                prioBadge(item),
                h('div', { className: 'atw-qttl' }, item.title || '未命名事项', item.preflight ? h('span', { className: `atw-cb ${item.preflight.tone === 'warn' ? 'info' : item.preflight.tone}`, style: { marginLeft: 8, fontSize: 11 }, title: item.preflight.reason }, item.preflight.label) : null),
                h('div', { className: 'atw-qmeta' }, `工作区 · ${title(item.workspaceId)} · ${sourceLabel[item.source] || item.source || '未知来源'} · ${date(item.createdAt || item.updatedAt)}`),
                h('div', { className: 'atw-qwhy' }, item.preflight ? `预检结论：${item.preflight.reason}` : `介入原因：${asText(item.reason) || '未提供'}。建议：`, item.preflight ? null : h('strong', null, asText(item.suggestedAction) || '未提供')),
                h('div', { className: 'atw-qrel' }, downstream(item).length ? `下游 ${downstream(item).map(command => `${command.id} ${{ submitted: '已提交', accepted: '已接收', failed: '投递失败' }[command.status] || command.status}`).join(' · ')}` : '下游命令：无'),
                h('div', { className: 'atw-qgo' }, h('button', { type: 'button', className: 'atw-primary', onClick: () => setModal({ type: 'chain', item }) }, kindAction[item.kind] || '处理'), h('button', { type: 'button', className: 'atw-link', onClick: () => setModal({ type: 'chain', item }) }, '证据')))),
              suggestions.length ? h('div', { className: 'atw-qsep' }, '建议关注 · 不计入上方计数') : null,
              ...suggestions.map(item => h('article', { key: attentionKey(item), className: 'atw-qcard suggested' },
                h('span', { className: 'atw-prio PX' }, '观'),
                h('div', { className: 'atw-qttl' }, item.title || '未命名事项'),
                h('div', { className: 'atw-qmeta' }, `${title(item.workspaceId)} · 观察信息 · ${date(item.createdAt || item.updatedAt)}`),
                h('div', { className: 'atw-qgo' }, h('button', { type: 'button', onClick: () => setModal({ type: 'chain', item }) }, '核查')))),
              !queueItems.length && !suggestions.length ? h('div', { className: 'atw-empty' }, data ? '目前没有正式待处理事项；需要人工决定时，点「＋ 正式提交」。' : '等待管理数据。') : null),queueItems.length>5?h('button',{type:'button',className:'atw-queue-toggle','aria-expanded':expandedQueue,onClick:()=>{setExpandedQueue(v=>!v);try{globalThis.localStorage?.setItem('dsh-agent-team.queue-expanded',String(!expandedQueue))}catch{}}},expandedQueue?'收起为前 5 条':'查看全部（'+queueItems.length+'）'):null),
          h('section', { className: 'atw-zone atw-zone-team'+(!teamRows.length?' is-empty':''), 'aria-label': '团队实时板' },
            h('div', { className: 'atw-zone-head' }, h('h2', null, '团队实时板'), h('span', { className: 'atw-scope' },'工作区 · '+title(workspaceId)),h('button',{type:'button',onClick:onCollaboration},'会话协作')),
            h('div', { className: 'atw-teamlist' }, ...teamRows.slice(0,8).map((row,i)=>sessionRow(row,i,true)),!teamRows.length?h('p',null,wsProject?.error?'会话观察不可用，请重新检测。':data?'当前工作区没有活跃或已绑定协作成员。':'等待会话观察数据。'):null),
            h('button',{type:'button',className:'atw-team-more',onClick:()=>setModal({type:'sessions'})},'全部会话（'+(data&&!wsProject?.error?allSessions.length:'未知')+'）'),
            h('div', { className: 'atw-team-foot' },'● 运行中 · ● 空闲 · ○ 非运行/未载入 · ？未知 · 非运行不代表完成')),
          h('section', { className: 'atw-zone-out'+(!commands.length?' is-empty':''), 'aria-label': '最近结局' },
            h('div', { className: 'atw-zone-head' }, h('h2', null, '最近结局'), h('span', { className: 'atw-muted', style: { fontSize: 13 } }, '结局以审核证据为准 · 点条目看决策链')),
            h(DispatchTracking,{commands,workspaceId,active,recent:true,refreshKey:data}),
            h('div', { className: 'atw-outcomes' }, ...commands.filter(command=>!((command.operationId||command.requestId)&&['commander','member','session'].includes(command.target?.kind))).slice(0, 3).map(command => {
              const runtime = commandRuntime(command)
              const tone = runtime.key === 'succeeded' ? 'ok' : ['failed', 'interrupted'].includes(runtime.key) ? 'err' : 'unknown'
              return h('button', { type: 'button', key: command.id, className: `atw-outcome ${tone}`, onClick: () => setModal({ type: 'command', command }) },
                h('span', { className: 'atw-oic' }, tone === 'ok' ? '✔' : tone === 'err' ? '✘' : '?'),
                h('span', null, h('span', { className: 'atw-ot' }, `${command.id || '未知 ID'} · ${commandLabel(command)}`), h('span', { className: 'atw-od', title: runtime.reasonText }, runtime.reasonText)))
            }), !commands.length ? h('p', { className: 'atw-muted' }, '尚无管理命令记录。') : null)))),
      modals)
  }
  const BatchBoard = createBatchBoardPanel(React, {
    api,
    date,
    batchDraftState,
    batchDraftKey,
    batchDraftParse,
    batchDraftTemplate,
    nextBatchDraft,
    applyBatchDraftResult,
  })
  const CONTEXT_FIELDS = [['goal', '项目目标'], ['stack', '技术栈'], ['architecture', '架构说明'], ['development', '开发规范'], ['execution', '执行规范'], ['plan', '当前计划'], ['knownIssues', '已知问题']]
  function ProjectContext({ workspaceId, enabled, writable }) {
    const [context, setContext] = useState(null)
    const [draft, setDraft] = useState({})
    const [decision, setDecision] = useState('')
    const [error, setError] = useState('')
    const [notice, setNotice] = useState('')
    const [busy, setBusy] = useState(false)
    const [revision, setRevision] = useState(0)
    const pending = useRef(false)
    const controller = useRef(null)
    useEffect(() => {
      if (!enabled || !workspaceId) return
      const request = new AbortController()
      controller.current = request
      setBusy(true); setError('')
      api({ action: 'context', workspaceId }, request.signal).then(result => {
        if (request.signal.aborted) return
        setContext(result.context || {}); setDraft(Object.fromEntries(CONTEXT_FIELDS.map(([key]) => [key, asText(result.context?.[key])])))
      }).catch(err => { if (!request.signal.aborted) setError(err.message || String(err)) }).finally(() => { if (!request.signal.aborted) setBusy(false) })
      return () => request.abort()
    }, [workspaceId, enabled, revision])
    async function save(action) {
      if (!enabled || !writable || busy || pending.current) return
      if (action === 'context-decision' && !decision.trim()) { setError('请填写技术决策。'); return }
      pending.current = true; setBusy(true); setError(''); setNotice('')
      const request = controller.current
      try {
        const result = await api({ action, workspaceId, ...(action === 'context-save' ? { context: Object.fromEntries(CONTEXT_FIELDS.map(([key]) => [key, draft[key] || ''])) } : { text: decision.trim() }) }, request?.signal)
        if (request?.signal.aborted) return
        if (result.context) setContext(result.context)
        else if (action === 'context-save') setContext(old => ({ ...old, ...draft }))
        else if (result.decision) setContext(old => ({ ...old, decisions: [...array(old?.decisions), result.decision] }))
        else setRevision(old => old + 1)
        if (action === 'context-decision') setDecision('')
        setNotice(action === 'context-save' ? '人工项目背景已保存。' : '技术决策已追加。')
      } catch (err) { if (!request?.signal.aborted) setError(err.message || String(err)) }
      finally { pending.current = false; if (!request?.signal.aborted) setBusy(false) }
    }
    return h('section', { className: 'atw-section', 'aria-label': '项目背景' }, h('h3', null, '项目背景'),
      h('p', { className: 'atw-muted' }, '人工维护的管理元数据，集中存放于配置 root；不写入其他工作区文件，不自动注入 Agent。'),
      !writable ? h('p', { className: 'atw-muted' }, '此项目未启用 tracker，项目背景仅供读取，不可保存或追加决策。') : null,
      !enabled ? h('p', { className: 'atw-muted' }, '服务尚未提供 project-context 能力，表单不可用。') : null,
      error ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, error, !context ? h('button', { disabled: busy, onClick: () => setRevision(old => old + 1) }, '重新读取') : null) : null,
      notice ? h('p', { role: 'status' }, notice) : null,
      h('form', { onSubmit: e => { e.preventDefault(); save('context-save') } }, ...CONTEXT_FIELDS.map(([key, label]) => h('label', { className: 'atw-field', key }, h('span', null, label), h('textarea', { value: draft[key] || '', maxLength: 20000, disabled: !enabled || !writable || busy || !context, onChange: e => setDraft(old => ({ ...old, [key]: e.target.value })) }))), h('button', { type: 'submit', className: 'atw-primary', disabled: !enabled || !writable || busy || !context }, busy ? '处理中…' : '保存人工项目背景')),
      h('h3', null, '技术决策日志'), ...array(context?.decisions).map((item, index) => h('article', { className: 'atw-event', key: item.id || index }, h('p', { className: 'atw-muted' }, `${date(item.time)} · ${item.id || ''}`), h('pre', null, asText(item.text)))),
      h('form', { onSubmit: e => { e.preventDefault(); save('context-decision') } }, h('label', { className: 'atw-field' }, h('span', null, '追加技术决策'), h('textarea', { value: decision, required: true, maxLength: 12000, disabled: !enabled || !writable || busy || !context, onChange: e => setDecision(e.target.value) })), h('button', { type: 'submit', disabled: !enabled || !writable || busy || !context || !decision.trim() }, '追加决策日志')))
  }
  const P0Workbench = createP0WorkbenchPanel(React, { api, array })
  const ModelDispatch = createModelDispatchPanel(React, {
    api,
    modelApi,
    array,
    MODEL_CSS,
    MODEL_ERROR_CODES,
    MODEL_ERROR_TEXT,
  })
  function DraftPage({workspaceId,active,missionScope,contextKey=''}){
    const draftKey='dsh-agent-team.ai-local.v1:'+JSON.stringify([workspaceId,contextKey,missionScope])
    const saved=()=>{try{return JSON.parse(globalThis.localStorage?.getItem(draftKey)||'{}')||{}}catch{return {}}}
    const [kind,setKind]=useState(()=>saved().kind||'command-message'),[text,setText]=useState(()=>saved().texts?.[saved().kind||'command-message']||'')
    function edit(value){setText(value);try{const old=saved();globalThis.localStorage?.setItem(draftKey,JSON.stringify({kind,texts:{...old.texts,[kind]:value}}))}catch{}}
    function choose(next){setKind(next);setText(saved().texts?.[next]||'');try{const old=saved();globalThis.localStorage?.setItem(draftKey,JSON.stringify({...old,kind:next}))}catch{}}
    return h('section',null,h('label',{className:'atw-field'},'草稿类型',h('select',{'aria-label':'AI草稿类型',value:kind,onChange:e=>choose(e.target.value)},...['command-message','task','role-prompt'].map((v,i)=>h('option',{key:v,value:v},['指挥消息','任务','角色提示词'][i])))),
      h('label',{className:'atw-field'},'本地草稿（可编辑）',h('textarea',{'aria-label':'本地AI草稿',value:text,onChange:e=>edit(e.target.value)})),
      h(DraftAssistant,{workspaceId,kind,contextKey:'standalone',value:text,onApply:edit,active,missionScope}))
  }

  function SessionCollaboration({ ctx, workspaceId, workspaces, workspaceOptions = null, hiddenWorkspaceCount = 0, workspaceDisabledNotice = '', onSelectWorkspace = null, active, roots, selectedSession, onSelectSession, missionScope, roleEntry, onBindingsChange, onOpenConversation }) {
    const storageKey = `dsh-agent-team.collaboration.v1:${workspaceId}`
    // Bindings are globally unique. Keep one journal across workspace selectors
    // so choosing the same source in another view cannot bypass its uncertainty.
    const messageStorageKey = 'dsh-agent-team.collaboration.messages.v1'
    function readMessageJournal() {
      try {
        if (typeof globalThis.localStorage?.getItem !== 'function' || typeof globalThis.localStorage?.setItem !== 'function') throw new Error('本地持久存储不可用')
        const raw = globalThis.localStorage.getItem(messageStorageKey)
        if (!raw) return { records: {}, error: '' }
        const value = JSON.parse(raw)
        if (value?.version !== 1 || !value.records || typeof value.records !== 'object' || Array.isArray(value.records)) throw new Error('发送恢复记录格式不完整')
        for (const [id, row] of Object.entries(value.records)) {
          if (!row?.workspaceId || row.sourceBindingId !== id || !row.requestId || row.payload?.requestId !== row.requestId || row.payload?.sourceBindingId !== id || !['command-message-send', 'command-message-reply'].includes(row.payload?.action) || typeof row.payload?.body !== 'string' || row.source?.bindingId !== id || !row.source?.workspaceId || !row.source?.sessionId || !row.target?.sessionId) throw new Error('发送恢复记录不能确认，已停止新发送')
        }
        return { records: value.records, error: '' }
      } catch (error) { return { records: {}, error: error.message } }
    }
    const saved = () => { try { const value = JSON.parse(globalThis.localStorage?.getItem(storageKey) || '{}'); return value && typeof value === 'object' && !Array.isArray(value) ? value : {} } catch { return {} } }
    const [bindings, setBindings] = useState([])
    const [slotRevisions, setSlotRevisions] = useState(null)
    const [bindingsFresh, setBindingsFresh] = useState(false)
    const [pickerRoots, setPickerRoots] = useState([])
    const [pickerIssues, setPickerIssues] = useState({})
    const [capability, setCapability] = useState(null)
    const [rootError, setRootError] = useState('')
    const [rootErrorSection,setRootErrorSection] = useState('service')
    const [messageError, setMessageError] = useState('')
    const [notice, setNotice] = useState('')
    const [busy, setBusy] = useState(false)
    const [detection, setDetection] = useState(0)
    const [mode, setMode] = useState('existing')
    const [flowStep,setFlowStep] = useState(()=>saved().ensure?.operation?.state==='created'?'confirm':'choose')
    const [section,setSection] = useState('binding')
    const [sessionId, setSessionId] = useState('')
    const [provider, setProvider] = useState('')
    const [model, setModel] = useState('')
    const [effort, setEffort] = useState('')
    const [catalog, setCatalog] = useState(null)
    const [catalogError, setCatalogError] = useState('')
    const [title, setTitle] = useState('')
    const [selectionAck, setSelectionAck] = useState(false)
    const [slot, setSlot] = useState('project-commander')
    const [bindAck, setBindAck] = useState(false)
    const [rootWork, setRootWork] = useState(() => saved().ensure || null)
    const [bindWork, setBindWork] = useState(() => saved().bind || null)
    const [modelObservation, setModelObservation] = useState(null)
    const [repairWork, setRepairWork] = useState(() => saved().repair || null)
    const [sourceId, setSourceId] = useState('')
    const [target, setTarget] = useState(null)
    const [sourceQuery, setSourceQuery] = useState('')
    const [targetQuery, setTargetQuery] = useState('')
    const [body, setBody] = useState('')
    const messageAdoption=useRef(null)
    const [replyTo, setReplyTo] = useState(null)
    const [items, setItems] = useState([])
    const [pendingMessage, setPendingMessage] = useState(null)
    const [journalError, setJournalError] = useState(() => readMessageJournal().error)
    const [pendingCount, setPendingCount] = useState(() => Object.keys(readMessageJournal().records).length)
    const alive = useRef(true), generation = useRef(0), flight = useRef(false)
    const sourceSelection = useRef(null)
    const draftCache = useRef(null)
    // S5: human text belongs to workspace/source/reply, while target changes
    // invalidate AI proposals independently. Workspace changes clear recipients.
    const messageDraftKey = (sender, _recipient, reply) => JSON.stringify([workspaceId,
      sender ? [sender.bindingId,sender.sessionId,sender.workspaceId,sender.revision] : null,
      reply?.messageId || null])
    function readMessageDrafts() {
      if (draftCache.current) return draftCache.current
      const raw = globalThis.localStorage?.getItem(`dsh-agent-team.collaboration.drafts.v1:${workspaceId}`)
      const value = raw ? JSON.parse(raw) : {version:1,entries:{}}
      if (value?.version !== 1 || !value.entries || Array.isArray(value.entries) || typeof value.entries !== 'object'
        || Object.values(value.entries).some(text => typeof text !== 'string' || text.length > 30000)) throw new Error('消息草稿存储无法确认，请保留原文后核对本地存储。')
      draftCache.current = value
      return value
    }
    function restoreDraft(sender, recipient = null, reply = null) {
      try { return readMessageDrafts().entries[messageDraftKey(sender,recipient,reply)] ?? '' }
      catch (error) { setMessageError(error.message); return '' }
    }
    function editBody(text, recipient = replyTo ? replyTo.source || target : target, reply = replyTo, sender = sourceSelection.current) {
      setBody(text)
      if (!sender) return
      try {
        const drafts = readMessageDrafts(), key = messageDraftKey(sender,recipient,reply)
        const entries = {...drafts.entries}; if (text) entries[key] = text; else delete entries[key]
        draftCache.current = {version:1,entries}
        const storageKey = `dsh-agent-team.collaboration.drafts.v1:${workspaceId}`, encoded = JSON.stringify(draftCache.current)
        if (typeof globalThis.localStorage?.setItem !== 'function') throw new Error('本地存储不可用')
        globalThis.localStorage.setItem(storageKey,encoded)
        if (globalThis.localStorage.getItem(storageKey) !== encoded) throw new Error('草稿未持久保存')
      } catch (error) { setMessageError(`消息草稿未能持久保存，请保留原文：${error.message}`) }
    }
    function chooseTarget(row) {
      if (row && !permitted(row)) return
      const text = restoreDraft(sourceSelection.current,row) || (!target && !replyTo ? body : '')
      setTarget(row); editBody(text,row,null)
    }
    const latest = useRef({ workspaceId, sourceId, active })
    latest.current = { workspaceId, sourceId, active }
    const valid = (ticket, source) => alive.current && generation.current === ticket && latest.current.workspaceId === workspaceId && latest.current.active && (source === undefined || latest.current.sourceId === source)
    function saveMessageHandle(selected, handle, expectedId) {
      try {
        const journal = readMessageJournal()
        if (journal.error) throw new Error(journal.error)
        const existing = journal.records[selected]
        if (existing && existing.requestId !== expectedId) throw new Error('该来源已有另一条未决发送，不能覆盖其请求标识')
        if (handle) journal.records[selected] = handle
        else delete journal.records[selected]
        const encoded = JSON.stringify({ version: 1, records: journal.records })
        globalThis.localStorage.setItem(messageStorageKey, encoded)
        if (globalThis.localStorage.getItem(messageStorageKey) !== encoded) throw new Error('发送记录未能持久保存')
        if (alive.current) { setJournalError(''); setPendingCount(Object.keys(journal.records).length) }
      } catch (error) {
        if (alive.current) setJournalError(`持久发送记录不可用，已停止新发送：${error.message}`)
        throw error
      }
    }
    function restoreMessageHandle(selected) {
      const journal = readMessageJournal()
      setJournalError(journal.error); setPendingCount(Object.keys(journal.records).length)
      const handle = journal.records[selected] || null
      setPendingMessage(handle)
      if (handle) {
        setBody(handle.payload.body); setTarget(handle.target)
        setReplyTo(handle.payload.replyToMessageId ? { messageId: handle.payload.replyToMessageId, senderSessionId: handle.target.sessionId } : null)
      }
      return handle
    }
    function matchingReceipt(handle, message) {
      return message?.messageId && message.requestId === handle.requestId && message.senderSessionId === handle.source.sessionId && message.recipientSessionId === handle.target.sessionId && message.body === handle.payload.body
    }
    function recordMessageReceipt(handle, message) {
      if (!matchingReceipt(handle, message)) throw new Error('回执未能对应原始来源、目标和请求，请继续查证')
      const resolved = ['accepted', 'rejected'].includes(message.deliveryState)
      if(handle.draftAdoption)recordDraftOperation(handle.draftAdoption,handle.requestId,message.deliveryState)
      const next = { ...handle, messageId: message.messageId, deliveryState: message.deliveryState }
      saveMessageHandle(handle.sourceBindingId, resolved ? null : next, handle.requestId)
      return resolved ? null : next
    }
    const rememberWork = (kind, value) => {
      try {
        if (typeof globalThis.localStorage?.setItem !== 'function') throw new Error('存储不可用')
        const raw = globalThis.localStorage.getItem(storageKey)
        const previous = raw ? JSON.parse(raw) : {}
        if (!previous || typeof previous !== 'object' || Array.isArray(previous)) throw new Error('原操作恢复记录无法确认')
        const encoded = JSON.stringify({ ...previous, [kind]: value })
        globalThis.localStorage.setItem(storageKey, encoded)
        if (globalThis.localStorage.getItem(storageKey) !== encoded) throw new Error('写入未持久保存')
      } catch (error) { throw new Error(`操作恢复记录无法安全保存，请查证原操作：${error.message}`) }
      if (kind === 'ensure') setRootWork(value); else if (kind === 'repair') setRepairWork(value); else setBindWork(value)
    }
    const uncertain = rootOperationUncertain
    const source = bindings.find(row => row.bindingId === sourceId)
    const workspaceLabel = id => workspaces.find(row => row.id === id)?.title || id
    const roleLabel = row => slotName(row.slot)
    const modelLabel = row => row.modelState === 'ready' ? '模型就绪' : '待设置模型'
    const label = row => roleLabel(row) + ' · ' + workspaceLabel(row.workspaceId) + ' · ' + modelLabel(row)
    const pickerRow = row => row && pickerIssues[row.workspaceId] ? {...row,error:pickerIssues[row.workspaceId]} : row
    async function copyPickerId(value) {
      try {
        if (!globalThis.navigator?.clipboard?.writeText) throw new Error('剪贴板不可用，请在详情中手动复制')
        await globalThis.navigator.clipboard.writeText(value)
        if (alive.current) setNotice('已复制')
      } catch (error) { if (alive.current) setMessageError(error.message || '复制失败，请在详情中手动复制') }
    }
    function bindingPicker(kind) {
      return renderSessionPicker({h,kind,bindings:bindings.map(pickerRow),source:pickerRow(source),chosen:pickerRow(kind==='source'?source:target),
        query:kind==='source'?sourceQuery:targetQuery,roots:[...array(roots),...pickerRoots],workspaces,bindingsFresh,busy,
        onQuery:kind==='source'?setSourceQuery:setTargetQuery,
        onChoose:row=>kind==='source'?chooseSource(row?.bindingId || ''):chooseTarget(row),onCopy:copyPickerId})
    }
    const currentTarget = bindings.find(row => row.bindingId === target?.bindingId)
    const targetFresh = target && currentTarget?.revision === target.revision && currentTarget?.sessionId === target.sessionId
    const sourceReady = !!source && !sessionPickerReason({row:pickerRow(source),bindings,kind:'source',bindingsFresh})
    const permitted = row => sourceReady && !sessionPickerReason({row:pickerRow(row),source,bindings,kind:'target',bindingsFresh})
    const {current:previous,revision:expectedRevision} = roleBindingPreview({workspaceId,slot,bindings,slotRevisions})
    const candidateReceipt = rootWork?.operation?.state === 'created' ? rootWork : rootWork?.creationReceipt
    const candidate = candidateReceipt?.operation?.sessionId || candidateReceipt?.sessionId || null
    const completionValid = bindingReceiptMatches({receipt:bindWork?.operation?.binding,input:bindWork?.input,workspaceId,slot,candidate,bindings,bindingsFresh})
    useEffect(()=>{if(completionValid){setFlowStep('complete');setNotice('角色绑定已核对；请选择发送身份。')}},[completionValid])
    const pendingCandidate = roleCandidatePending({rootWork,bindWork,bindings})
    const creationReceipt = rootWork?.creationReceipt || rootWork
    const repairEligible = creationReceipt?.input?.mode === 'new' && creationReceipt?.operation?.state === 'created' && candidate === (creationReceipt.operation.sessionId || creationReceipt.sessionId)
    const candidateModelState = modelObservation?.sessionId === candidate ? modelObservation.modelState
      : repairWork?.input?.sessionId === candidate ? repairWork.operation?.modelState : rootWork?.operation?.modelState
    const repairUnresolved = !!repairWork && uncertain(repairWork) && !repairWork.checked
    const canRepair = repairEligible && modelObservation?.sessionId === candidate && modelObservation.modelState === 'model-required' && !repairUnresolved
    const canEnsure = nextMode => !uncertain(rootWork) && !uncertain(bindWork) && !repairUnresolved
      && (!pendingCandidate || (nextMode === 'existing' && sessionId.trim() === candidate))
    // A disabled button must say why. Every gate below mirrors one conjunct of
    // canEnsure/bindRoot above so the operator never has to guess.
    const ensureBlocked = uncertain(rootWork) ? rootWork.operation?.state==='unknown'
      ? '上一步会话操作结果未知，可查证原请求或作废记录。'
      : '上一步会话操作尚未查证，请先查证原请求。'
      : uncertain(bindWork) ? '请先查证上一条绑定操作。确认尚未提交时可以作废。'
      : repairUnresolved ? '模型修复结果未知，请先查证原修复请求。'
      : pendingCandidate ? '已有创建成功的会话待绑定，请先完成绑定或核对原候选。'
      : !capability?.roots?.inspect ? '工作区能力不足：inspect。'
      : ''
    const bindBlocked = !candidate ? '请先在①完成会话核对或创建；没有候选会话时不能绑定。'
      : !bindAck ? '请先勾选「我已核对候选会话与上述角色绑定」。'
      : !bindingsFresh ? '持久绑定尚未刷新完成，请稍候或点「刷新持久绑定」。'
      : expectedRevision === null ? '角色版本尚未确认，请点「刷新持久绑定」后再试。'
      : uncertain(rootWork) ? '上一步会话操作结果未知，请先查证或放弃。'
      : uncertain(bindWork) ? '上一条绑定操作结果未知，请先查证或放弃。'
      : !capability?.roots?.bind ? '工作区能力不足：roleBind。'
      : ''
    async function discover(ticket) {
      setBindingsFresh(false)
      const result = await collaborationApi({ action: 'session-root-inspect', workspaceId })
      if (!Array.isArray(result?.bindings)) throw new Error('持久绑定响应不完整，暂不能确认路由。')
      // Enrich only workspaces already authorized/returned to this owner. A
      // missing root in this filtered listing is not proof of archive/deletion.
      const metadata = [], issues = {}
      for (const id of [...new Set(result.bindings.map(row => row.workspaceId))].filter(id => workspaces.some(row => row.id === id))) {
        if (!valid(ticket)) return result
        try {
          const listed = await collaborationApi({action:'session-root-list',workspaceId:id})
          if (listed.workspaceId !== id || !Array.isArray(listed.sessions)) throw new Error('根会话列表范围无法确认')
          metadata.push(...listed.sessions.map(row => ({...row,id:row.sessionId})))
        } catch (error) { issues[id] = {code:error.code || 'HOST_UNAVAILABLE',message:error.message} }
      }
      if (valid(ticket)) { setBindings(array(result.bindings)); setPickerRoots(metadata); setPickerIssues(issues); setSlotRevisions(result.slotRevisions || null); setBindingsFresh(true); setRootError(''); setBindAck(false); onBindingsChange?.(array(result.bindings)) }
      return result
    }
    async function loadMessages(ticket = generation.current, selected = sourceId) {
      if (!selected) return
      try {
        const result = await collaborationApi({ action: 'command-message-inspect', sourceBindingId: selected, limit: 200 })
        if (!Array.isArray(result?.items)) throw new Error('消息记录响应不完整，请稍后查证。')
        if (valid(ticket, selected)) {
          setItems(array(result.items)); setMessageError('')
          const journal = readMessageJournal()
          if (journal.error) throw new Error(journal.error)
          const handle = journal.records[selected]
          const match = handle && result.items.find(row => matchingReceipt(handle, row))
          if (match) {
            const next = recordMessageReceipt(handle, match)
            setPendingMessage(next)
            if (!next) { editBody(''); setReplyTo(null) }
          }
        }
        return array(result.items)
      } catch (error) { if (valid(ticket, selected)) setMessageError(`${error.code || '读取失败'}：${error.message}`); return null }
    }
    useEffect(() => { alive.current = true; return () => { alive.current = false; generation.current++ } }, [])
    useEffect(() => {
      const ticket = ++generation.current
      if (!active) return
      setCapability(null); setBindingsFresh(false); setRootErrorSection('service'); setRootError('')
      restoreMessageHandle(sourceId)
      ;(async () => {
        try {
          const result = await collaborationApi()
          if (!valid(ticket)) return
          const caps = result?.capabilities
          setCapability(caps)
          if (caps?.model?.catalog) {
            try {
              const modelCatalog = await collaborationApi({ action: 'model-catalog', workspaceId })
              if (valid(ticket)) { setCatalog(modelCatalog); setCatalogError('') }
            } catch (error) { if (valid(ticket)) { setCatalog(null); setCatalogError(`${error.code || '模型目录不可用'}：${error.message}`) } }
          } else if (valid(ticket)) { setCatalog(null); setCatalogError('宿主未提供模型目录，无法以下拉方式选择模型。') }
          if (caps?.roots?.inspect) await discover(ticket)
          else { setRootErrorSection('service'); setRootError(caps?.roots?.reason || '普通会话读取能力不可用。') }
        } catch (error) { if (valid(ticket)) { setRootErrorSection('service'); setRootError(`${error.code || '连接失败'}：${error.message}`) } }
      })()
      return () => { generation.current++ }
    }, [workspaceId, active, detection])
    // The entry is applied exactly once per navigation (`entryId`). `active`
    // flips on every tab switch, and re-running the reset there silently
    // rewrote the chosen slot back to 项目指挥 — the completion receipt then
    // reported a role the operator never picked.
    const appliedEntry = useRef(null)
    useEffect(() => {
      if (!active || roleEntry?.workspaceId !== workspaceId) return
      if (appliedEntry.current === roleEntry.entryId) return
      // Entry navigation may prefill a candidate but cannot erase a pending receipt.
      if (uncertain(rootWork) || uncertain(bindWork)) { setRootErrorSection(uncertain(bindWork)?'bind':'ensure'); setRootError('原操作仍待查证，请先查证后再开始。'); return }
      if (pendingCandidate && (roleEntry.mode === 'new' || roleEntry.sessionId !== candidate)) { setRootErrorSection('bind'); setRootError('已有创建成功的会话待绑定，请先完成或核对原候选。'); return }
      appliedEntry.current = roleEntry.entryId
      setSection('binding'); setFlowStep('choose')
      setMode(roleEntry.mode === 'new' ? 'new' : 'existing')
      if (roleEntry.sessionId) setSessionId(roleEntry.sessionId)
      setSlot(roleEntry.slot||'project-commander'); setBindAck(false); setSelectionAck(false)
    }, [roleEntry, active])
    useEffect(() => { if (active && sourceId && capability?.messages?.inspect) loadMessages(generation.current, sourceId) }, [active, workspaceId, sourceId, capability])
    useEffect(() => {
      const original = sourceSelection.current
      if (original && (source?.revision !== original.revision || source?.sessionId !== original.sessionId)) {
        chooseSource(''); setMessageError('来源绑定已变化，请重新明确选择发送身份。')
      }
    }, [bindings])
    function chooseSource(id) {
      sourceSelection.current = bindings.find(row => row.bindingId === id) || null
      setTargetQuery('')
      generation.current++; latest.current = { ...latest.current, sourceId: id }
      setSourceId(id); setTarget(null); setReplyTo(null); setItems([]); setPendingMessage(null); setMessageError(''); setNotice('')
      setBody(restoreDraft(sourceSelection.current))
      restoreMessageHandle(id)
    }
    // Synchronous guard protects double clicks before React has rerendered.
    async function run(channel, operation, section = 'ensure') {
      if (flight.current || !active) return
      if(channel !== 'message') { setRootErrorSection(channel === 'bind'?'bind':section); setRootError('') }
      flight.current = true; setBusy(true); setNotice('')
      const ticket = generation.current, selected = sourceId
      try { await operation(ticket, selected) }
      catch (error) {
        if (valid(ticket, channel === 'message' ? selected : undefined)) {
          const text = `${error.code || '结果未知'}：${sessionPickerErrorText(error.code) || error.message}`
          if (channel === 'message') setMessageError(text); else setRootError(text)
        }
      } finally { flight.current = false; if (alive.current) setBusy(false) }
    }
    function ensureRoot(event) {
      event?.preventDefault()
      if (!workspaceId || !canEnsure(mode) || !capability?.roots?.inspect || (mode === 'new' && (!capability.roots.create || !selectionAck || !provider.trim() || !model.trim())) || (mode === 'existing' && !sessionId.trim())) return
      const input = { workspaceId, mode, modelPolicy: mode === 'new' ? 'explicit' : 'preserve',
        ...(mode === 'existing' ? { sessionId: sessionId.trim() } : { selection: { provider: provider.trim(), model: model.trim(), ...(effort.trim() ? { reasoningEffort: effort.trim() } : {}) } }),
        ...(title.trim() ? { title: title.trim() } : {}) }
      run('root', async ticket => {
        const operationId = requestId()
        const work = { input, operationId, ...(pendingCandidate ? {creationReceipt:rootWork.creationReceipt || rootWork} : {}) }
        rememberWork('ensure', work)
        let result
        try { result = await collaborationApi({ action: 'session-root-ensure', operationId, ...input }) }
        catch (error) {
          if (valid(ticket) && error.status && error.status < 500) rememberWork('ensure', { ...work, operation: { state: 'rejected', error: { code: error.code } } })
          throw error
        }
        if (!valid(ticket)) return
        rememberWork('ensure', { ...work, ...result }); setBindAck(false); setModelObservation(null)
        // A new candidate must not inherit another session's repair observation.
        if (!pendingCandidate) rememberWork('repair', null)
        if (result.operation?.sessionId || result.sessionId) setSessionId(result.operation?.sessionId || result.sessionId)
        if(result.operation?.state==='created')setFlowStep('confirm')
        setRootError(result.operation?.error ? `会话操作详情：${result.operation.error.code || asText(result.operation.error)}` : result.operation?.state === 'rejected' ? '会话操作未成功：rejected' : '')
        setNotice(result.operation?.state === 'created'
          ? result.operation?.modelState === 'model-required'
            ? '会话已核对；可绑定角色，但模型待确认，确认前不可下发。'
            : '会话已核对；请在下一步明确绑定角色。'
          : result.operation?.state === 'rejected'
            ? '会话操作已明确拒绝；请修正原因后重新核对，不会自动创建会话。'
            : '创建结果未知，请只查证，不重复创建。')
      })
    }
    function checkModel() {
      if (!candidate || !capability?.roots?.inspect) return
      run('root', async ticket => {
        // Unknown mutations are inspected using their original ID, never replayed.
        let observedRepair = repairWork
        if (repairWork?.input?.sessionId === candidate) {
          const receipt = await collaborationApi({action:'session-root-inspect',operationId:repairWork.operationId})
          if (!valid(ticket)) return
          observedRepair = {...repairWork,...receipt}
          rememberWork('repair', observedRepair)
        }
        const observation = await collaborationApi({action:'session-root-model-check',workspaceId,sessionId:candidate})
        if (!valid(ticket)) return
        if (observation.workspaceId !== workspaceId || observation.sessionId !== candidate || !['ready','model-required'].includes(observation.modelState) || observation.changesHostDefault !== false) throw new Error('模型核对响应范围无法确认')
        setModelObservation(observation); setSelectionAck(false)
        if (observedRepair?.input?.sessionId === candidate) rememberWork('repair',{...observedRepair,checked:['created','unknown','rejected'].includes(observedRepair.operation?.state),observation})
        await discover(ticket)
        if (valid(ticket)) setNotice(observation.modelState === 'ready' ? '模型重核就绪；未选择模型，也未修改宿主默认。' : '模型重核仍待设置；保留原会话，可明确选择修复，不会重建。')
      })
    }
    function repairModel() {
      const recorded = saved().repair
      // Read the durable gate too: a stale event handler must not re-submit an
      // unknown request after the first async turn has already completed.
      if (recorded && uncertain(recorded) && !recorded.checked) return
      if (!canRepair || !selectionAck || !provider.trim() || !model.trim() || !capability?.roots?.create) return
      run('root', async ticket => {
        const input = {workspaceId,sessionId:candidate,selection:{provider:provider.trim(),model:model.trim(),...(effort.trim()?{reasoningEffort:effort.trim()}:{})}}
        const work = {operationId:requestId(),input,...(recorded ? {previousRepairs:[...(recorded.previousRepairs || []),{operationId:recorded.operationId,input:recorded.input,operation:recorded.operation,checked:recorded.checked,observation:recorded.observation}]} : {})}
        rememberWork('repair',work); setModelObservation(null); setSelectionAck(false)
        let result
        try { result = await collaborationApi({action:'session-root-model-repair',operationId:work.operationId,...input}) }
        catch (error) {
          if (valid(ticket)) rememberWork('repair',{...work,operation:{state:'unknown',sessionId:candidate,modelState:'model-required',error:{code:error.code || 'RECEIPT_UNKNOWN'}}})
          throw error
        }
        if (!valid(ticket)) return
        rememberWork('repair',{...work,...result})
        setNotice(result.operation?.state === 'created' && result.operation?.modelState === 'ready'
          ? '原会话模型修复成功；未创建另一会话。' : '模型修复结果未知；保留原请求号，请先模型重核与查证，不会重复选模或重建。')
        await discover(ticket)
      })
    }
    function bindRoot(event) {
      event?.preventDefault()
      if (!candidate || !bindAck || !bindingsFresh || expectedRevision === null || uncertain(rootWork) || uncertain(bindWork) || !capability?.roots?.bind) return
      // Commander slots get their identity descriptor delivered on bind: the binding grants
      // authority, the descriptor is what the session reads to know what it now is.
      const input = { workspaceId, slot, sessionId: candidate, expectedRevision, ...(String(slot).startsWith('role:') ? {} : { deliverIdentity: true }) }
      run('bind', async ticket => {
        const operationId = requestId()
        const work = { input, operationId }; rememberWork('bind', work)
        let result
        try { result = await collaborationApi({ action: 'session-root-bind', operationId, ...input }) }
        catch (error) {
          if (valid(ticket) && error.status && error.status < 500) { rememberWork('bind', { ...work, operation: { state: 'rejected', error: { code: error.code } } }); setBindAck(false); await discover(ticket) }
          throw error
        }
        if (!valid(ticket)) return
        rememberWork('bind', { ...work, operation: { state: 'created', binding: result.binding } }); setBindAck(false)
        await discover(ticket)
        if (valid(ticket)) setNotice('绑定请求已返回；正在核对持久绑定快照。')
      })
    }
    function inspectWork(kind, work) {
      run(kind === 'bind' ? 'bind' : 'root', async ticket => {
        let result
        try {
          result = await collaborationApi({ action: 'session-root-inspect', operationId: work.operationId })
        } catch (error) {
          // A 404 is conclusive: the server kept no such attempt, so there is nothing
          // left to reconcile. Rewrite the local record instead of blocking the panel.
          if (error?.code !== 'OPERATION_NOT_FOUND') throw error
          if (valid(ticket)) {
            rememberWork(kind, missingOperationRecord(work))
            setNotice('服务端没有这条操作记录；已按未提交处理，可以重新新建/核对会话。')
          }
          await discover(ticket)
          return
        }
        if (!valid(ticket)) return
        rememberWork(kind, { ...work, ...result })
        await discover(ticket)
      })
    }
    // Abandoning is the only way out of an attempt that can never be resolved.
    // It rewrites the local record only, so a host session that may exist stays
    // untouched and its id remains visible for a manual bind or delete.
    function abandonWork(kind, work) {
      if (!work?.operationId) return
      run(kind === 'bind' ? 'bind' : 'root', async ticket => {
        let result
        try {
          result = await collaborationApi({ action: 'session-root-abandon', operationId: work.operationId })
        } catch (error) {
          // Same conclusion as inspect: no server record means the attempt never
          // committed there. Keep the ids, drop the "uncertain" gate.
          if (error?.code !== 'OPERATION_NOT_FOUND') throw error
          if (valid(ticket)) {
            rememberWork(kind, missingOperationRecord(work))
            setNotice('服务端没有这条操作记录；已就地作废本地记录，宿主会话未被删除。')
          }
          await discover(ticket)
          return
        }
        if (!valid(ticket)) return
        rememberWork(kind, { ...work, operation: result.operation, abandoned: result.abandoned === true })
        await discover(ticket)
      })
    }
    function send(event) {
      event?.preventDefault()
      if (!bindingsFresh || journalError || !sourceReady || sourceSelection.current?.sessionId !== source.sessionId || sourceSelection.current?.revision !== source.revision || !body.trim() || body.length > 30000 || pendingMessage || (!replyTo && (!targetFresh || !permitted(target)))) return
      if (replyTo ? !capability?.messages?.reply : !capability?.messages?.send) return
      const input = replyTo ? { replyToMessageId: replyTo.messageId, body } : { targetBindingId: target.bindingId, expectedRevision: target.revision, body, kind: 'request' }
      const action = replyTo ? 'command-message-reply' : 'command-message-send'
      const adopted=messageAdoption.current?.value===body?messageAdoption.current.metadata:null
      run('message', async (ticket, selected) => {
        const journal = readMessageJournal()
        if (journal.error) { setJournalError(journal.error); throw new Error(journal.error) }
        if (journal.records[selected]) { restoreMessageHandle(selected); throw new Error('原发送仍待查证，不创建新的请求标识') }
        // A fresh deliberate submission owns a fresh ID. Only this in-flight
        // lifetime retains it, durably, BEFORE any POST may reach the backend.
        const key = requestId()
        const handle = { workspaceId, sourceBindingId: selected, requestId: key, source, target: replyTo ? items.find(row => row.messageId === replyTo.messageId)?.source : target,
          payload: { action, sourceBindingId: selected, requestId: key, ...input }, createdAt: new Date().toISOString(),draftAdoption:adopted }
        if (!handle.target?.sessionId) throw new Error('不能确认原回复端点，请重新读取消息记录')
        saveMessageHandle(selected, handle)
        setPendingMessage(handle)
        let result
        try { result = await collaborationApi({ action, sourceBindingId: selected, requestId: key, ...input }) }
        catch (error) {
          if (error.status && error.status < 500) { saveMessageHandle(selected, null, key); if (valid(ticket, selected)) setPendingMessage(null) }
          throw error
        }
        // Persist late receipts in their original workspace/source, even after
        // unmount; only the current matching view may consume the UI update.
        const next = recordMessageReceipt(handle, result?.message)
        if (!valid(ticket, selected)) return
        setPendingMessage(next); if (!next) { editBody(''); setReplyTo(null) }; setMessageError('')
        setItems(old => [result.message, ...old.filter(row => row.messageId !== result.message.messageId)])
        setNotice(result.message.deliveryState === 'unknown' ? '投递结果未知；仅可查证，不会自动重发。' : '消息已保存；接收、执行与回复状态分别显示。')
      })
    }
    function reconcile(messageId) {
      run('message', async (ticket, selected) => {
        const result = await collaborationApi({ action: 'command-message-reconcile', sourceBindingId: selected, messageId })
        const journal = readMessageJournal()
        if (journal.error) throw new Error(journal.error)
        const handle = journal.records[selected]
        const next = handle && matchingReceipt(handle, result.message) ? recordMessageReceipt(handle, result.message) : handle
        if (valid(ticket, selected)) {
          setItems(old => [result.message, ...old.filter(row => row.messageId !== messageId)])
          setPendingMessage(next || null); if (handle && !next) { editBody(''); setReplyTo(null) }
        }
      })
    }
    const button = (text, onClick, disabled = false) => h('button', { type: 'button', onClick, disabled: busy || disabled }, text)
    const card = (heading, ...children) => h('section', { className: 'atw-manager-pane', style: { marginBottom: 14 } }, h('h3', null, heading), ...children)
    const catalogGroups = array(catalog?.groups)
    const providerOptions = catalogGroups.map(group => ({ value: group.id, label: group.name }))
    const currentGroup = catalogGroups.find(group => group.id === provider) || null
    const modelOptions = array(currentGroup?.models).map(item => ({ value: item.id, label: item.name }))
    const currentModel = array(currentGroup?.models).find(item => item.id === model) || null
    const effortOptions = array(currentModel?.efforts).map(item => ({ value: item.id, label: item.name }))
    // The pick list shows the title but keys on the session id; a session with no
    // title falls back to the id rather than to an empty clickable row.
    const rootRows = array(roots).map(row => ({
      ...row,
      label: sessionName({ ...row, binding: bindings.find(binding => binding.sessionId === row.id) }),
    }))
    // Choosing a provider invalidates the model below it: a route only exists as
    // (provider, model) and keeping a stale model would send an impossible pair.
    const chooseProvider = value => { setProvider(value); setModel(''); setEffort(''); setSelectionAck(false) }
    const chooseModel = value => {
      const next = array(catalogGroups.find(group => group.id === provider)?.models).find(item => item.id === value)
      setModel(value); setEffort(next?.defaultEffort || ''); setSelectionAck(false)
    }
    const stateLabel = (kind, value) => ({ delivery: { reserved: '已预留', dispatching: '投递中，结果待确认', accepted: '宿主已接收（不代表执行完成）', rejected: '明确拒绝', unknown: '结果未知' }, execution: { unknown: '未观测', claimed: '已领取', running: '运行中', ended: '已结束（需核对结果）' }, response: { pending: '尚无关联回复', replied: '已有持久回复' } }[kind]?.[value] || '未知')
    // Opening a real conversation is the host's job, not this panel's: the workbench
    // renders a control plane, so binding and messaging happen here while the actual
    // chat lives in the host's conversation view. `uiWorkspace.openSession(id)` is the
    // documented host seam (the chat UI injects it for exactly this purpose) and it
    // switches the shell to that session; without it a session row is a dead end.
    const hostWorkspace = (() => { try { return ctx?.get?.('uiWorkspace') ?? ctx?.uiWorkspace ?? null } catch { return null } })()
    const canOpenConversation = typeof hostWorkspace?.openSession === 'function' && typeof onOpenConversation === 'function'
    const [openError, setOpenError] = useState('')
    const openConversation = async sessionId => {
      if (!sessionId) return
      if (!canOpenConversation) { setOpenError('宿主未提供 openSession，无法在此打开对话。'); return }
      try { await onOpenConversation(sessionId); setOpenError('') }
      catch (error) { setOpenError(`打开对话失败：${error?.message ?? error}`) }
    }
    const effectiveWorkspaceOptions = Array.isArray(workspaceOptions) && workspaceOptions.length
      ? workspaceOptions
      : array(workspaces).map(row => ({ value: row.id, label: row.title || row.path || row.id }))
    const roleForm = renderRoleBindingForm({
      h,React,busy,workspaceId,workspaceLabel,workspaceOptions:effectiveWorkspaceOptions,hiddenWorkspaceCount,workspaceDisabledNotice,
      onSelectWorkspace:onSelectWorkspace?(nextId=>onSelectWorkspace(nextId,{slot,mode})):null,capability,slot,setSlot:value=>{setSlot(value);setBindAck(false)},previous,expectedRevision,
      mode,setMode,uncertain,rootWork,rootRows,sessionId,setSessionId,title,setTitle,catalogError,
      providerOptions,provider,chooseProvider,modelOptions,model,chooseModel,effortOptions,effort,
      setEffort:value=>{setEffort(value);setSelectionAck(false)},catalog,catalogGroups,selectionAck,setSelectionAck,canEnsure,onEnsure:ensureRoot,bindWork,
      candidate,bindAck,setBindAck,bindingsFresh,onBind:bindRoot,canOpenConversation,openConversation,button,
      pendingCandidate,onInspectEnsure:()=>inspectWork('ensure',rootWork),onInspectBind:()=>inspectWork('bind',bindWork),label,
      onAbandonEnsure:()=>abandonWork('ensure',rootWork),onAbandonBind:()=>abandonWork('bind',bindWork),
      ensureBlocked,bindBlocked,ensureError:rootErrorSection==='ensure'?rootError:'',bindError:rootErrorSection==='bind'?rootError:'',rootError,rootErrorSection,
      candidateModelState,repairEligible,repairWork,canRepair,onCheckModel:checkModel,onRepairModel:repairModel,onInspectRepair:()=>inspectWork('repair',repairWork),modelObservation,
      flowStep,setFlowStep,section,completionValid,onOpenMessages:()=>setSection('messages'),
    })
    const roleSlots=[['overall-commander','总指挥'],['project-commander','项目指挥']]
    const bindingSummary=()=>h(React.Fragment,null,...roleSlots.map(([key,name])=>{
      const row=bindings.find(item=>item.slot===key&&(key==='overall-commander'||item.workspaceId===workspaceId))
      return h('p',{key},h('strong',null,name),h('br'),row?label(row):'尚未绑定',h('br'),h('span',{className:'atw-muted'},row?`${modelLabel(row)} · 版本 ${row.revision??'未知'}`:'等待绑定快照'))
    }))
    return h('main', { className: 'atw-main atw-collaboration', 'aria-label': '会话协作', 'aria-busy': busy },
      h('h2', null, '会话协作'),
      h('p',{className:'atw-scope'},'当前管理工作区 · '+workspaceLabel(workspaceId)),
      h('p', { className: 'atw-help' }, 'owner 人工代发，不代表模型会话已认证调用。无需先创建任务分组；接收不等于执行，重绑不能撤销已投递指令。'),
      !canOpenConversation?h('p',{role:'status',className:'atw-muted atw-help'},'宿主未提供 openSession；会话可查看，暂不能从这里切换到对话。'):null,
      notice ? h('p', { role: 'status', 'aria-live': 'polite', className: 'atw-banner' }, notice) : null,
      h('section',{className:'atw-service-summary','aria-label':'服务能力'},h('div',{className:'atw-row'},h('h3',null,'服务能力'),h('p', {className:'atw-help'}, `会话管理：${capability?.roots?.inspect ? '可读取' : '不可用 / 检测中'} · 消息：${capability?.messages?.available ? '可用' : '不可用 / 检测中'} · 会话工具：${capability?.tools?.available ? '已注册（仍待真实可见性验收）' : '不可用'}`)),
        capability?.messages?.reason ? h('p', null, asText(capability.messages.reason)) : null,
        capability?.tools?.reason ? h('p', null, asText(capability.tools.reason)) : null,
        rootError && rootErrorSection === 'service' ? h('p', { role: 'alert', className: 'atw-error' }, rootError,
          uncertain(rootWork) || uncertain(bindWork) ? ' 操作结果不明时请查证原操作，不要重新创建。' : '') : null,
        button('重新检测服务', () => setDetection(value => value + 1)), button('刷新持久绑定', () => run('root', ticket => discover(ticket)), !capability?.roots?.inspect),
        h('details',{className:'atw-disclosure'},h('summary',null,'已绑定会话（'+bindings.length+'）'),...bindings.map(row => h('div', { key: row.bindingId, className: 'atw-row' },
          h('span', { className: 'atw-id' }, label(row)),
          button('打开对话', () => openConversation(row.sessionId), !row.sessionId || !canOpenConversation))))),
      openError ? h('p', { role: 'alert', className: 'atw-error' }, openError) : null,
      roleForm[0],
      journalError?h('div',{role:'alert',className:'atw-banner atw-error'},journalError,' 请恢复本地存储后重新检测服务；当前不会发送。'):null,
      pendingCount?h('p',{role:'status',className:'atw-status-note'},`有 ${pendingCount} 项持久发送记录待查证；请选择对应来源，不会因刷新或切换自动重发。`,button('打开消息协作查证',()=>setSection('messages'))):null,
      pendingMessage?h('div',{role:'status',className:'atw-status-note'},'本次发送结果未知；此消息不会自动重发。 ',h('span',{className:'atw-id'},`原请求：${pendingMessage.requestId}`),pendingMessage.messageId?button('查证原请求投递',()=>reconcile(pendingMessage.messageId),!capability?.messages?.reconcile):null,button('查看消息工作区',()=>setSection('messages'))):null,
      h('nav',{className:'atw-collab-nav','aria-label':'会话协作区域'},...[["binding","角色绑定"],["messages","消息协作"],["organization","组织权限"],["prompts","角色提示词"]].map(([id,name])=>h('button',{key:id,type:'button','aria-current':section===id?'page':undefined,onClick:()=>setSection(id)},name))),
      section==='binding'?h('div',{className:'atw-collab-layout'},
        h('aside',{className:'atw-manager-pane atw-collab-summary-desktop','aria-label':'已绑定会话摘要'},h('h3',null,'绑定摘要'),bindingSummary(),!bindingsFresh?h('p',{className:'atw-muted'},'绑定快照尚未确认。'):null),
        h('details',{className:'atw-disclosure atw-collab-summary-mobile',open:uncertain(rootWork)||uncertain(bindWork),'aria-label':'已绑定会话摘要'},h('summary',null,'查看已绑定会话（'+bindings.length+'）'),bindingSummary(),!bindingsFresh?h('p',{className:'atw-muted'},'绑定快照尚未确认。'):null),
        h('div',{className:'atw-collab-current'},roleForm[1])):null,
      section==='messages'?card('指挥消息与关联回复',
        h('p',{className:'atw-status-note'},'消息方向：'+(source?.workspaceId?workspaceLabel(source.workspaceId):'来源工作区未选择')+' → '+((replyTo?items.find(row=>row.messageId===replyTo.messageId)?.source:target)?.workspaceId?workspaceLabel((replyTo?items.find(row=>row.messageId===replyTo.messageId)?.source:target).workspaceId):'目标工作区未核实')),
        bindingPicker('source'),
        h('form', { onSubmit: send },
          replyTo ? h('div', null, h('p', { className: 'atw-id' }, `关联回复：${replyTo.messageId} → ${replyTo.senderSessionId}`), button('取消关联回复', () => { setReplyTo(null); editBody(restoreDraft(sourceSelection.current,target),target,null) })) : bindingPicker('target'),
          target && !targetFresh ? h('p', { role: 'alert' }, '目标绑定已变化，请重新选择目标。') : null,
          h('p',{className:'atw-help'},'AI 草稿上下文：当前管理工作区 · '+workspaceLabel(workspaceId)+'；采用仅填入本地正文，消息仍按上方来源 → 目标发送。'),
          h(DraftAssistant,{workspaceId,kind:'command-message',contextKey:JSON.stringify([sourceId,source?.sessionId,source?.revision,target,currentTarget?.sessionId,currentTarget?.revision,replyTo?.messageId]),value:body,onApply:text=>editBody(text),onAdoption:(metadata,value)=>{messageAdoption.current=metadata?{metadata,value}:null},active:active&&!busy&&!pendingMessage,missionScope}),
          h('label', { className: 'atw-field' }, h('span', null, '消息正文'), h('textarea', { 'aria-label': '消息正文', value: body, maxLength: 30000, rows: 5, disabled: busy || !!pendingMessage, onChange: event => editBody(event.target.value) })),
          h('button', { type: 'submit', disabled: busy || !!journalError || !bindingsFresh || !!pendingMessage || !sourceReady || !body.trim() || (replyTo ? !capability?.messages?.reply : !capability?.messages?.send || !targetFresh || !permitted(target)) }, replyTo ? '发送关联回复' : '发送消息')),
        messageError ? h('p', { role: 'alert', className: 'atw-error' }, messageError) : null,
        journalError ? h('p', { role: 'alert', className: 'atw-error' }, journalError, ' 请恢复本地存储后重新检测服务；当前不会发送。') : null,
        pendingCount ? h('p', { role: 'status' }, `有 ${pendingCount} 项持久发送记录待查证；请选择对应来源，不会因刷新或切换自动重发。`) : null,
        pendingMessage ? h('div', null, h('p', { role: 'status' }, '本次发送结果未知。请读取消息记录查证；不会自动重发。'),
          h('p', { className: 'atw-id' }, `原请求：${pendingMessage.requestId} · 目标版本 ${pendingMessage.target.revision}`),
          h('p', { className: 'atw-muted' }, '查不到记录时仍保持未知并禁止隐式新发；新建另一请求可能重复执行，需人工核查。'),
          pendingMessage.messageId ? button('查证原请求投递', () => reconcile(pendingMessage.messageId), !capability?.messages?.reconcile) : null) : null,
        button('读取消息记录', () => run('message', (ticket, selected) => loadMessages(ticket, selected)), !sourceId || !capability?.messages?.inspect),
        ...items.map(message => h('article', { key: message.messageId, className: 'atw-session-row' },
          h('p', { className: 'atw-id' }, `消息：${message.messageId} · 来源：${message.senderSessionId} → 目标：${message.recipientSessionId}`),
          h('p', null, `投递：${stateLabel('delivery', message.deliveryState)} · 执行：${stateLabel('execution', message.executionState)} · 回复：${stateLabel('response', message.responseState)}`),
          h('p',null,'消息审核：'+({accepted:'消息审核已接受',rejected:'消息审核已拒绝',pending:'消息待审核'}[message.reviewStatus]||'消息审核状态未知')+' · 来源 messages.reviewStatus；独立于任务审核和用户验收'),
          h('p', null, `来源类型：${message.actor?.kind === 'owner-on-behalf' ? '人工代发' : message.actor?.kind === 'session' ? '会话工具' : '未知（历史来源未标注）'} · 绑定版本 ${message.source?.revision ?? '未知'} → ${message.target?.revision ?? '未知'}`),
          message.replyToMessageId ? h('p', { className: 'atw-id' }, `关联原消息：${message.replyToMessageId}；本回复默认无需再回复。`) : null,
          h('pre', { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }, message.body),
          message.failureCode ? h('p', null, `${message.failureCode}：${message.failureMessage || '请核对投递记录'}`) : null,
          message.deliveryState === 'unknown' ? button('查证投递', () => reconcile(message.messageId), !capability?.messages?.reconcile) : null,
          source?.sessionId === message.recipientSessionId ? button('关联回复', () => { setReplyTo(message); editBody(restoreDraft(sourceSelection.current,message.source,message),message.source,message) }, !!pendingMessage || !capability?.messages?.reply) : null))):null,
      section==='organization'?h(OrgBindings,{key:workspaceId,workspaceId,active,onBindingsChange}):null,
      section==='prompts'?h(RolePromptForm,{key:'role-prompts:'+workspaceId,workspaceId,active,missionScope}):null)
  }
  function Panel({ ctx, service, entry, active, conversation }) {
    const sessions = useStore(ctx.sessions?.list)
    const hostWorkspaces = useStore(ctx.workspaces?.list)
    const [workspaces, setWorkspaces] = useState([])
    const [workspaceId, setWorkspaceId] = useState(() => preference().workspaceId || '')
    const [mode, setMode] = useState(() => ['archive', 'project', 'topology'].includes(preference().mode) ? preference().mode : 'cockpit')
    const [projectModal, setProjectModal] = useState(() => preference().mode === 'project')
    const [sidebarOpen, setSidebarOpen] = useState(true)
    const [dismissedHostWsId, setDismissedHostWsId] = useState('')
    const [hostDefaultWorkspace, setHostDefaultWorkspace] = useState(null)
    const [toolsOpen, setToolsOpen] = useState(false)
    const [guideRequest,setGuideRequest]=useState(0)
        const [toolsTab, setToolsTab] = useState('p0')
    const [toolsPurpose,setToolsPurpose]=useState('tools')
    const [roleEntry, setRoleEntry] = useState(null)
    const [knownCollabRows, setKnownCollabRows] = useState(null)
    const [capabilities, setCapabilities] = useState(null)
    const [catalogMeta,setCatalogMeta]=useState(null)
    const [catalogError, setCatalogError] = useState('')
    const [projectAuto, setProjectAuto] = useState(true)
    const [projects, setProjects] = useState([])
    const [snapshotErrors, setSnapshotErrors] = useState([])
    const [slug, setSlug] = useState('')
    const [tab, setTab] = useState('tasks')
    const [taskView, setTaskView] = useState('kanban')
    const [collapsedTreeIds, setCollapsedTreeIds] = useState({})
    const [agentTopoCollapsed, setAgentTopoCollapsed] = useState({})
    const [agentTopoSelectedId, setAgentTopoSelectedId] = useState('')
    const [observeData, setObserveData] = useState(null)
    const [observeError, setObserveError] = useState('')
    const [expandedSession, setExpandedSession] = useState('')
    const [search, setSearch] = useState('')
    const [team, setTeam] = useState('')
    const [rootId, setRootId] = useState('')
    const [agentData, setAgentData] = useState(null)
    const [agentError, setAgentError] = useState('')
    const [error, setError] = useState('')
    const [notice, setNotice] = useState('')
    const [loading, setLoading] = useState(false)
    const [busy, setBusy] = useState(false)
    const [lastRefresh, setLastRefresh] = useState(null)
    const [drawer, setDrawer] = useState(null)
    const [dispatchOpen,setDispatchOpen] = useState(false)
    const [dispatchPrefill,setDispatchPrefill] = useState({})
    const [modelSwitchModal, setModelSwitchModal] = useState(null)
    const [drawerBlockOpen, setDrawerBlockOpen] = useState(false)
    const [drawerBlockReason, setDrawerBlockReason] = useState('原会话中断或停滞，标为阻塞以便重新派发续跑')
    const [drawerProgressOpen, setDrawerProgressOpen] = useState(false)
    const [drawerProgress, setDrawerProgress] = useState({ stage: '', percent: '', note: '' })
    const [drawerReview, setDrawerReview] = useState({ reviewer: 'owner', feedback: '', confirm: false })
    const [ledgerTarget, setLedgerTarget] = useState(null)
    const [form, setForm] = useState({})
    const taskAdoption=useRef(null)
    const [formError, setFormError] = useState('')
    const [artifact, setArtifact] = useState(null)
    const [showConversation, setShowConversation] = useState(false)
    const [catalogVersion, setCatalogVersion] = useState(0)
    const [rootBindings, setRootBindings] = useState(null)
    const flight = useRef(null)
    const mutation = useRef(false)
    const generation = useRef(0)
    const mounted = useRef(true)
    const current = useRef({ workspaceId, rootId, active, mode })
    current.current = { workspaceId, rootId, active, mode }
    useEffect(() => { remember(mode, workspaceId) }, [mode, workspaceId])
    const workspace = workspaces.find(item => item.id === workspaceId)
    const project = projects.find(item => item.slug === slug)
    const tasks = array(project?.tasks)
    const draftScope=workspace?.identity?.projectId?{projectId:workspace.identity.projectId,...(project?.missionIdentity?.missionId?{missionId:project.missionIdentity.missionId}:{})}:undefined
    // The acceptance projection is built per project: when it cannot be
    // built the backend records the reason on the project, not on each task.
    // Reading it from the task would silently lose the reason, so this
    // project-level field is the single source for both the board banner and
    // the task drawer.
    const acceptanceError = project?.acceptanceError || ''
    // Commander candidates are ordinary root sessions of this workspace. Auxiliary
    // sessions spawned by other plugins (mnemon task/review/run workers) share the same
    // cwd but can never be a commander, and they used to win the default selection.
    const AUXILIARY_SESSION_PREFIXES = ['mnemon-task-v1-', 'mnemon-review-v1-', 'mnemon-run-v1-']
    const isAuxiliarySession = id => AUXILIARY_SESSION_PREFIXES.some(prefix => String(id).startsWith(prefix))
    const roots = Object.values(sessions.byId || {}).filter(row => !row.parentId && normalizePath(row.cwd) === normalizePath(workspace?.path) && workspace?.path && !isAuxiliarySession(row.id))
    // The client-side session store carries no title; the server resolves it from the
    // session projection (live or cached) and this map feeds the commander picker.
    const [rootTitles, setRootTitles] = useState({})
    const [workspaceSessionSnapshot, setWorkspaceSessionSnapshot] = useState(null)
    const workspaceSessionRows = workspaceSessionSnapshot?.workspaceId === workspaceId ? workspaceSessionSnapshot.rows : null
    const workspaceSessionError = workspaceSessionSnapshot?.workspaceId === workspaceId ? workspaceSessionSnapshot.error : ''
    useEffect(() => {
      if (!workspaceId || active === false) return
      let live = true
      collaborationApi({ action: 'session-root-list', workspaceId }).then(result => {
        if (!live) return
        const map = {}
        const rows = array(result?.sessions).filter(row => row && typeof row.sessionId === 'string' && row.sessionId)
        for (const row of rows) if (typeof row.title === 'string') map[row.sessionId] = row.title
        setRootTitles(map)
        setWorkspaceSessionSnapshot({workspaceId,rows,error:''})
      }).catch(error => { if (live) { setRootTitles({}); setWorkspaceSessionSnapshot({workspaceId,rows:[],error:error.message || '读取工作区会话失败'}) } })
      return () => { live = false }
    }, [workspaceId, active, catalogVersion, rootBindings])
    const rootLabel = row => {
      const bound = array(rootBindings).find(item => item.sessionId === row.id)
      return [sessionIdentity({...row, binding: bound}), sessionTitle({...row, title: rootTitles[row.id] || row.title}), ownCurrent?.id === row.id ? '当前会话' : null].filter(Boolean).join(' · ')
    }
    // The bound project commander of THIS workspace: model dispatch authorizes only a
    // bound root, so the panel offers a one-click switch instead of a bare error.
    const boundRootSessionId = (array(rootBindings).find(row => row && row.sessionId && row.slot !== 'overall-commander' && (row.workspaceId === undefined || row.workspaceId === workspaceId)) || {}).sessionId || null
    const pickRoot = id => {
      if (!id) return
      current.current.rootId = id
      setRootId(id)
    }
    const owned = id => !!id && !!entry?.id && service?.state?.sessionBindings?.[id] === entry.id
    const currentSession = mode === 'project' ? service?.currentSession?.() : null
    const ownCurrent = roots.find(row => row.id === currentSession && owned(row.id))
    let hostWorkspace = null
    try { hostWorkspace = ctx?.get?.('uiWorkspace') ?? ctx?.uiWorkspace ?? null } catch { /* reported in the session section below */ }
    const canOpenHostSession = typeof hostWorkspace?.openSession === 'function'
    const hostSessionOpening = useRef(false)
    const canRestoreProjectDialog = useRef(false)
    canRestoreProjectDialog.current = active && mode === 'project' && projectModal
    const openHostSession = async id => {
      if (!id || hostSessionOpening.current) return
      if (!canOpenHostSession) { setFormError('宿主未提供 openSession，无法从工作区打开此会话。'); return }
      hostSessionOpening.current = true
      setFormError('')
      try {
        projectModalFocus.yieldFocus()
        projectDialog.close()
        await hostWorkspace.openSession(id)
        if (mounted.current) {
          setProjectModal(false)
          setMode('cockpit')
        }
      } catch (error) {
        if (mounted.current && canRestoreProjectDialog.current) {
          projectModalFocus.resumeFocus()
          projectDialog.reopen()
          setFormError(`打开会话失败：${error?.message ?? error}`)
        }
      } finally {
        hostSessionOpening.current = false
      }
    }
    const openHostChatDirect = async id => {
      if (!id || !canOpenHostSession || hostSessionOpening.current) return
      hostSessionOpening.current = true
      try { await hostWorkspace.openSession(id) } catch (error) { if (mounted.current) setFormError(`打开会话失败：${error?.message ?? error}`) }
      finally { hostSessionOpening.current = false }
    }
    const focusWorkbenchSession = (targetWsId, sessionId, targetTab = 'agents') => {
      if (!sessionId) return
      if (targetWsId && targetWsId !== workspaceId) switchWorkspace(targetWsId)
      current.current.rootId = sessionId
      setRootId(sessionId)
      setExpandedSession(sessionId)
      setTab(targetTab)
    }
    useEffect(() => {
      if (active === false) return
      let next = null
      try { next = service?.defaultWorkspace?.() || null } catch { next = null }
      setHostDefaultWorkspace(old => (old?.workspaceId === next?.workspaceId && old?.path === next?.path) ? old : next)
    }, [active, service, workspaces, sessions, hostWorkspaces])
    const hostMatchedWorkspace = hostDefaultWorkspace
      ? workspaces.find(item => item.id === hostDefaultWorkspace.workspaceId || (hostDefaultWorkspace.path && normalizePath(item.path) === normalizePath(hostDefaultWorkspace.path))) || null
      : null
    const hostSyncWorkspace = hostMatchedWorkspace && workspaceId && hostMatchedWorkspace.id !== workspaceId && dismissedHostWsId !== hostMatchedWorkspace.id
      ? hostMatchedWorkspace
      : null
    const allEvents = array(project?.events).slice().reverse()
    useEffect(() => { mounted.current = true; return () => { mounted.current = false; generation.current++; flight.current?.controller.abort() } }, [])
    useEffect(() => {
      if (active === false) return
      const controller = new AbortController()
      setCatalogError('')
      api(null, controller.signal).then(data => {
        if (controller.signal.aborted || !mounted.current) return
        setCapabilities(array(data.capabilities))
        setCatalogMeta(data)
        setCatalogError('')
        const items = array(data.workspaces)
        setWorkspaces(items)
        let currentWorkspace
        try { currentWorkspace = service?.defaultWorkspace?.() } catch { /* fallback to server default */ }
        const selected = items.find(item => item.id === currentWorkspace?.workspaceId || normalizePath(item.path) === normalizePath(currentWorkspace?.path))
        setWorkspaceId(old => items.some(item => item.id === old) ? old : selected?.id || data.defaultWorkspaceId || items[0]?.id || '')
      }).catch(err => { if (!controller.signal.aborted) setCatalogError(err.message || String(err)) })
      return () => controller.abort()
    }, [active, catalogVersion, service])
    // Choose a root only from the current cwd. Never adopt/rebind native sessions.
    useEffect(() => {
      setRootId(old => {
        if (roots.some(row => row.id === old) && !isAuxiliarySession(old)) return old
        const bound = new Set(array(rootBindings).map(row => row.sessionId))
        return ownCurrent?.id || roots.find(row => bound.has(row.id))?.id || roots[0]?.id || ''
      })
    }, [workspaceId, workspace?.path, sessions, currentSession, rootBindings])
    const refresh = useCallback(async () => {
      const state = current.current
      if (!state.workspaceId || state.active === false || state.mode !== 'project' || globalThis.document?.hidden || flight.current) return
      const controller = new AbortController()
      const ticket = generation.current
      let settle
      const record = { controller, workspaceId: state.workspaceId, rootId: state.rootId, done: new Promise(resolve => { settle = resolve }) }
      flight.current = record
      setLoading(true)
      const valid = () => mounted.current && !controller.signal.aborted && ticket === generation.current && current.current.mode === 'project' && current.current.active !== false && current.current.workspaceId === state.workspaceId && current.current.rootId === state.rootId
      try {
        await Promise.all([
          api({ workspaceId: state.workspaceId, action: 'snapshot' }, controller.signal).then(data => {
            if (!valid()) return
            const next = array(data.projects)
            setProjects(next); setSnapshotErrors(array(data.errors)); setError('')
            setSlug(old => next.some(item => item.slug === old) ? old : next[0]?.slug || '')
            setLastRefresh(new Date().toISOString())
          }).catch(err => { if (valid()) setError(err.message) }),
          api({ workspaceId: state.workspaceId, action: 'observe' }, controller.signal).then(data => {
            if (valid()) { setObserveData(data); setObserveError(''); setLastRefresh(data.observedAt || new Date().toISOString()) }
          }).catch(err => { if (valid()) setObserveError(err.message) }),
          state.rootId ? api({ workspaceId: state.workspaceId, action: 'agents', rootSessionId: state.rootId }, controller.signal).then(data => {
            if (valid()) { setAgentData(data); setAgentError('') }
          }).catch(err => { if (valid()) { setAgentError(err.message); setAgentData(null) } }) : Promise.resolve(),
        ])
      } finally {
        if (flight.current === record) flight.current = null
        settle()
        if (mounted.current && ticket === generation.current) setLoading(false)
      }
    }, [])
    useEffect(() => {
      generation.current++
      const previous = flight.current
      previous?.controller.abort()
      // An aborted fetch still owns the single-flight slot until it settles.
      const start = async () => {
        if (previous) await previous.done
        if (!cancelled) refresh()
      }
      let cancelled = false
      setLoading(false); setAgentData(null); setAgentError('')
      if (active !== false && mode === 'project') start()
      return () => { cancelled = true; generation.current++; flight.current?.controller.abort() }
    }, [workspaceId, rootId, active, mode, refresh])
    useEffect(() => {
      if (active === false || mode !== 'project' || !projectAuto) return
      // Same policy as the Manager poll: a hidden page does not keep spawning snapshot
      // (Python) / observe / agents requests; coming back refreshes once, then resumes.
      let interval
      const start = () => {
        clearInterval(interval)
        if (globalThis.document?.hidden) return
        interval = setInterval(refresh, 5000)
      }
      const onVisibility = () => { if (!globalThis.document?.hidden) refresh(); start() }
      start(); globalThis.document?.addEventListener?.('visibilitychange', onVisibility)
      return () => { clearInterval(interval); globalThis.document?.removeEventListener?.('visibilitychange', onVisibility) }
    }, [active, mode, projectAuto, refresh])
    useEffect(() => {
      if (active === false || !workspaceId || (mode !== 'project' && !modelSwitchModal)) return
      const controller = new AbortController()
      collaborationApi({ action: 'session-root-inspect' }, controller.signal)
        .then(data => { if (!controller.signal.aborted) setRootBindings(array(data.bindings)) })
        .catch(() => { if (!controller.signal.aborted) setRootBindings(null) })
      return () => controller.abort()
    }, [active, mode, workspaceId, rootId, lastRefresh, modelSwitchModal])
    function switchWorkspace(id) {
      generation.current++
      current.current = { ...current.current, workspaceId: id, rootId: '' }
      flight.current?.controller.abort()
      setWorkspaceId(id); setRootId(''); setProjects([]); setSnapshotErrors([]); setSlug(''); setAgentData(null); setObserveData(null); setObserveError(''); setExpandedSession(''); setDrawer(null); setError(''); setNotice(''); setSearch(''); setTeam(''); setLastRefresh(null); setShowConversation(false)
    }
    useEffect(() => {
      if (!ledgerTarget || ledgerTarget.workspaceId !== workspaceId || mode !== 'project') return
      const group = projects.find(item => item.slug === ledgerTarget.slug)
      if (!group) return
      setSlug(group.slug); setTab('tasks')
      if (array(group.tasks).some(task => task.id === ledgerTarget.taskId)) { setDrawerBlockOpen(false); setDrawerProgressOpen(false); setDrawer({ type: 'task', taskId: ledgerTarget.taskId }) }
      setLedgerTarget(null)
    }, [ledgerTarget, projects, workspaceId, mode])
    function enterProject(id, item) {
      switchWorkspace(id)
      if (item?.sessionId) setExpandedSession(item.sessionId)
      setProjectModal(true)
      setMode('project')
      setTab(item?.source === 'ledger' || item?.slug ? 'tasks' : 'observe')
      setLedgerTarget(item?.slug ? { ...item, workspaceId: id } : null)
    }
    function open(type, details = {}) { let saved={};if(type==='task-form')try{saved=JSON.parse(globalThis.localStorage?.getItem('dsh-agent-team.task-form.v1:'+JSON.stringify([workspaceId,slug,draftScope]))||'{}')}catch{}taskAdoption.current=null;setForm(saved); setFormError(''); setArtifact(null); setDrawerBlockOpen(false); setDrawerProgressOpen(false); setDrawer({ type, ...details }) }
    async function run(operation, success) {
      if (mutation.current) return
      mutation.current = true; setBusy(true); setFormError(''); setNotice('')
      const selectedWorkspace = workspaceId
      try {
        const result = await operation()
        if (mounted.current && current.current.workspaceId === selectedWorkspace) {
          success?.(result); setNotice('操作成功。指令入队不代表任务已完成。'); refresh()
        }
      } catch (err) {
        if (mounted.current && current.current.workspaceId === selectedWorkspace) setFormError(err.message || String(err))
      } finally { mutation.current = false; if (mounted.current) setBusy(false) }
    }
    function command(argv) {
      if (!workspace?.tracker) return Promise.reject(new Error('此项目未启用任务账本，仅支持只读观察。'))
      return api({ workspaceId, action: 'command', argv })
    }
    function submitProject(event) {
      event.preventDefault()
      const goal = (form.goal || '').trim(), newSlug = (form.slug || '').trim()
      if (!goal || !/^[a-z0-9][a-z0-9-]*$/.test(newSlug)) { setFormError('请填写目标及小写英文/数字/连字符组成的项目标识。'); return }
      run(() => command(['create-project', goal, '--slug', newSlug]), () => { setDrawer(null); setSlug(newSlug) })
    }
    function submitTask(event) {
      event.preventDefault()
      if (!project) return
      if (['id', 'title', 'team', 'role', 'acceptance'].some(key => !(form[key] || '').trim())) { setFormError('请填写任务编号、标题、团队、角色和验收标准。'); return }
      const argv = ['add-task', project.slug, form.id.trim(), form.title.trim(), '--team', form.team.trim(), '--role', form.role.trim(), '--acceptance', form.acceptance.trim()]
      if (form.depends?.trim()) argv.push('--depends-on', form.depends.split(',').map(x => x.trim()).filter(Boolean).join(','))
      if(form.goal?.trim()||form.scope?.trim())argv.push('--description',[form.goal?.trim(),form.scope?.trim()?'范围：'+form.scope.trim():''].filter(Boolean).join('\n'))
      const adopted=taskAdoption.current?.value===JSON.stringify(form)?taskAdoption.current.metadata:null
      run(() => command(argv), result => {if(adopted)try{if(result.operationId||result.requestId)recordDraftOperation(adopted,result.operationId||result.requestId,'CLI task created');else globalThis.localStorage?.setItem('dsh-agent-team.ai-adoption.v1:'+adopted.draftRequestId,JSON.stringify({...adopted,targetOperationId:null,targetEntity:{workspaceId,mission:project.slug,taskId:form.id.trim()},operationState:'CLI add-task returned; route supplies no operationId'}))}catch(error){setFormError(error.message)}setDrawer(null)})
    }
    function instruction(task) {
      return [
        '请先读取工作区 README.md、AGENTS.md 及适用的项目规则，核对当前任务账本和已有会话。此正文不授予或更改任何指挥角色；按已确认的身份、目标和权限处理。',
        '工作区：'+(workspace?.path||'未知'),
        '项目：'+(project?.slug||'未关联任务分组'),
        '目标：'+(project?.metadata?.goal||project?.goal||'未提供'),
        task ? ['本次任务 '+task.id+'：'+task.title,'任务内容：'+(task.description||'未提供'),'团队：'+task.team+'；任务角色：'+task.role,'验收：'+array(task.acceptance_criteria).join('；'),'依赖：'+(array(task.depends_on).join(', ')||'无')].join('\n') : '请核对任务目标、依赖及已有进度，按当前真实职责处理；不得据此正文自动取得指挥身份或重复启动仍在工作的会话。',
        '执行、产物、技术审核和用户验收分别记录；投递被接收不代表任务完成。需要额外权限或不可逆操作时先明确确认。'
      ].join('\n')
    }
    function writable() {
      if (workspace?.tracker) return true
      setFormError('此项目未启用任务账本，仅支持只读观察。')
      return false
    }
    function openRoleBinding(mode = 'existing', sessionId = '', slot = 'project-commander') {
      setRoleEntry({workspaceId,mode,sessionId,slot,entryId:requestId()})
      setDrawer(null);setToolsPurpose('binding'); setToolsOpen(true); setToolsTab('collaboration')
    }
    function openRoleBindingForWorkspace(targetWorkspaceId, sessionId = '', slot = 'project-commander') {
      const nextId = targetWorkspaceId || workspaceId
      if (nextId && nextId !== workspaceId) switchWorkspace(nextId)
      setRoleEntry({workspaceId:nextId,mode:sessionId?'existing':'new',sessionId:sessionId||'',slot,entryId:requestId()})
      setDrawer(null);setToolsPurpose('binding'); setToolsOpen(true); setToolsTab('collaboration')
    }
    function switchBindingWorkspace(nextId, preserve = {}) {
      if (!nextId || nextId === workspaceId) return
      switchWorkspace(nextId)
      if (toolsOpen && toolsTab === 'collaboration') {
        const nextSlot = preserve.slot || roleEntry?.slot || 'project-commander'
        const nextMode = preserve.mode || roleEntry?.mode || 'existing'
        setRoleEntry({workspaceId:nextId,mode:nextMode,sessionId:'',slot:nextSlot,entryId:requestId()})
      }
    }
    function openCollaboration(){setToolsPurpose('collaboration');setToolsTab('collaboration');setToolsOpen(true)}
    function restoreCommander() {
      if (!writable()) return
      if (!owned(rootId) || !workspace?.path || !service?.ensureSession) return
      run(() => service.ensureSession({ folder: workspace.path, sessionId: rootId }), () => { setShowConversation(true); setFormError('') })
    }
    function prepareSend(task, extra) {
      setDispatchPrefill({text:task||project?instruction(task):'',taskId:task?.id,missionSlug:project?.slug,...(extra||{})})
      setDispatchOpen(true)
    }
    function handleResumeTask(payload) {
      if (!payload) return
      if (payload.workspaceId && payload.workspaceId !== workspaceId) switchWorkspace(payload.workspaceId)
      setDispatchPrefill({
        text: payload.text || '',
        taskId: payload.task?.id,
        missionSlug: payload.slug,
      })
      setDispatchOpen(true)
    }
    function openModelSwitch(target = null) {
      setModelSwitchModal({ initialTarget: target || null })
    }
    function memberAction(event) {
      event.preventDefault()
      if (!writable()) return
      if (!form.confirm) { setFormError('请勾选确认此成员操作。'); return }
      if (drawer.type === 'message' && !form.text?.trim()) { setFormError('消息不能为空。'); return }
      const member = drawer.member
      run(() => api({ workspaceId, action: drawer.type === 'message' ? 'agent-message' : 'agent-interrupt', rootSessionId: rootId, parentSessionId: member.parentId || rootId, childSessionId: member.id, ...(drawer.type === 'message' ? { text: form.text.trim(), delivery: 'queue', requestId: requestId(), clientTimeZone: timeZone() } : {}) }), () => setDrawer(null))
    }
    function viewArtifact(path) {
      if (!writable()) return
      open('artifact', { path, slug: project.slug })
      run(() => api({ workspaceId, action: 'artifact', slug: project.slug, path }), data => setArtifact(data))
    }
    const button = (label, onClick, disabled = false, className = '', extra = {}) => h('button', { type: 'button', onClick, disabled: busy || disabled, className, ...extra }, label)
    const empty = text => h('div', { className: 'atw-empty' }, text)
    const section = (title, content) => h('section', { className: 'atw-section' }, h('h3', null, title), content)
    const field = (name, label, options = {}) => h('label', { className: 'atw-field', key: name }, h('span', null, label), h(options.multiline ? 'textarea' : 'input', { 'aria-label': label, value: form[name] || '', required: options.required, placeholder: options.placeholder, maxLength: options.maxLength || 20000, onChange: e => setForm(old => {const next={...old,[name]:e.target.value};if(drawer?.type==='task-form')try{globalThis.localStorage?.setItem('dsh-agent-team.task-form.v1:'+JSON.stringify([workspaceId,slug,draftScope]),JSON.stringify(next))}catch{}return next}), disabled: busy }))
    const confirmation = label => h('label', { className: 'atw-row atw-toolbar-note' }, h('input', { type: 'checkbox', checked: !!form.confirm, disabled: busy, onChange: e => setForm(old => ({ ...old, confirm: e.target.checked })) }), label)
    const submit = label => h('button', { type: 'submit', className: 'atw-primary', disabled: busy }, busy ? '处理中…' : label)
    function renderObserve() {
      const summary = observeData?.summary
      const cards = [['会话总数', 'sessions'], ['已载入', 'loaded'], ['运行中', 'running'], ['空闲', 'idle'], ['非运行', 'inactive'], ['消息', 'messages'], ['工具调用', 'toolCalls'], ['工具结果', 'toolResults']]
      return h(React.Fragment, null,
        h('p', { className: 'atw-muted atw-toolbar-note' }, '只读观察当前项目的所有会话，不主动恢复会话。消息与工具统计仅来自已载入会话的内存事件，不代表完整历史或 token 计费；非运行不代表任务完成。'),
        observeError ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, `观察失败：${observeError}${observeData ? '。下列内容为上次成功数据，已过期。' : ''}`) : null,
        !observeData ? empty(observeError ? '当前没有有效观察数据，请刷新重试。' : loading ? '正在观察会话…' : '等待项目观察数据。') : h(React.Fragment, null,
          h('section', { className: 'atw-stats', 'aria-label': '项目会话统计' }, ...cards.map(([label, key]) => h('div', { className: 'atw-stat', key }, h('b', null, summary?.[key] ?? '未知'), h('span', null, label)))),
          h('p', { className: 'atw-muted atw-toolbar-note' }, `观察时间：${date(observeData.observedAt)}`),
          ...array(observeData.errors).map((item, index) => h('div', { key: index, className: 'atw-banner atw-error' }, `${item.id || '会话'}：${asText(item.error || item)}`)),
          !array(observeData.sessions).length ? empty('此项目暂无会话。') : h('div', { className: 'atw-grid' }, ...array(observeData.sessions).map(row => {
            const digest = decisionDigest(row.lastText, 140)
            const hasBlocker = Boolean(digest.blocker && !/^无[。.]?$/.test(digest.blocker))
            return h('article', { className: 'atw-member', key: row.id },
              h('div', { className: 'atw-row' }, h('i', { className: `atw-dot ${row.activity}` }), h('h3', null, sessionName({...row, binding: array(rootBindings).find(binding => binding.sessionId === row.id)})), h('span', { className: 'atw-pill' }, activityLabel(row.activity)), hasBlocker ? h('span', { className: 'atw-mini-badge atw-danger' }, '有阻塞') : null),
              h('p', { className: 'atw-muted' }, `${row.loaded ? '已载入' : '未载入 · 不扫描事件'} · 来源：${row.origin || '未知'} · 最新事件：${date(row.lastEventTime)}`),
              h('p', { className: 'atw-digest-preview', title: digest.summary || '' }, digest.summary ? (digest.conclusion ? `结论：${digest.conclusion}` : digest.summary) : (row.loaded ? '暂无文本事件' : '未载入会话，暂无内存事件文本')),
              hasBlocker ? h('p', { className: 'atw-danger', style: { margin: '0 0 6px', fontSize: 12 } }, `阻塞：${digest.blocker}`) : null,
              digest.truncated ? h('details', { className: 'atw-disclosure', style: { marginBottom: 6 } },
                h('summary', null, `展开最新回复全文（${digest.cleaned.length} 字）`),
                h('pre', { className: 'atw-digest-full' }, digest.cleaned)) : null,
              row.loaded ? h('p', { className: 'atw-muted' }, `消息 ${row.metrics?.messages ?? 0} · 工具调用 ${row.metrics?.toolCalls ?? 0} · 工具结果 ${row.metrics?.toolResults ?? 0}`) : null,
              capabilities?.includes('execution-details') ? button(expandedSession === row.id ? '收起执行详情' : '查看执行详情', () => setExpandedSession(old => old === row.id ? '' : row.id)) : null,
              expandedSession === row.id && capabilities?.includes('execution-details') ? h(ExecutionDetail, { row, onClose: () => setExpandedSession('') }) : null,
              row.loaded ? button(expandedSession === row.id ? '收起最近事件' : '展开最近事件（最多 12 条）', () => setExpandedSession(old => old === row.id ? '' : row.id), false, '', { 'aria-expanded': expandedSession === row.id }) : null,
              expandedSession === row.id && row.loaded ? h('div', { className: 'atw-events', style: { marginTop: 10 } }, h(EventChain, { events: array(row.recent).slice(-12), groups: row.recentGroups, emptyText: '暂无内存事件。' })) : null)
          }))))
    }
    function renderBoard() {
      const selectedTasks = tasks.filter(task => (!team || task.team === team) && `${task.id} ${task.title} ${task.role} ${task.stage || ''} ${task.progress_note || ''} ${task.summary}`.toLowerCase().includes(search.toLowerCase()))
      // A task whose acceptance state could not be projected has an UNKNOWN
      // state — it is not "approved but not yet accepted". Two signals say so:
      // the project-level failure, and the task itself carrying
      // userAcceptance === null (the backend writes that explicitly when the
      // projection fails). Either one must exclude the task, so the client
      // does not depend on the backend always setting both together.
      // The check is "not an object" rather than "=== null" so that the
      // MISSING-field shape is excluded too: `review?.approved &&
      // !userAcceptance?.latest` is true for a task that has no
      // userAcceptance field at all, which would again present an unknown
      // state as an approved one.
      const unprojected=task=>!task.userAcceptance||typeof task.userAcceptance!=='object'||Array.isArray(task.userAcceptance)
      // A recorded decision value outside the known set means the record
      // comes from a version this build does not understand. The workbench
      // cannot tell what it is asking you to decide, so it must not guess
      // — such a task is not listed as a pending decision.
      const knownDecisions=['accepted','changes_requested']
      const undecidable=task=>{
        const decision=task.userAcceptance?.latest?.decision
        return decision!==undefined && !knownDecisions.includes(decision)
      }
      const userDecisionTasks=acceptanceError?[]:tasks.filter(task=>!unprojected(task) && !undecidable(task) && (task.userAcceptance?.stale || task.userAcceptance?.latest?.decision==='changes_requested' || (task.review?.approved && !task.userAcceptance?.latest)))
      // Order by how much the decision actually matters: a task you already
      // asked to change and a task whose delivery moved are waiting on you
      // again, while a freshly approved task is still untouched. Without this
      // the banner would open on an arbitrary first row.
      const decisionRank=task=>task.userAcceptance?.latest?.decision==='changes_requested'?0:task.userAcceptance?.stale?1:2
      const orderedDecisionTasks=[...userDecisionTasks].sort((a,b)=>decisionRank(a)-decisionRank(b))
      const shownDecisionTasks=orderedDecisionTasks.slice(0,4)
      const hiddenDecisionCount=orderedDecisionTasks.length-shownDecisionTasks.length
      // The label and the priority must agree. A task that was sent back for
      // changes AND whose delivery moved is still "you asked for a change,
      // waiting on you" — so the label follows the same order as the sort.
      // The label must describe a state the ledger supports. Three are
      // legitimate: you asked for changes, the delivery moved, or the
      // technical review passed and you have not accepted it yet.
      //
      // There is deliberately no catch-all for an unrecognised decision:
      // the filter excludes such a task from the pending list entirely, so
      // the label is never asked to describe it. An earlier version had a
      // fourth branch here; it was unreachable, so no test could pin it,
      // and a mutation to it survived the suite.
      const decisionLabel=task=>task.userAcceptance?.latest?.decision==='changes_requested'?'（修改后待复验）':task.userAcceptance?.stale?'（验收过时）':'（审核已通过）'
      const hasFilter = Boolean(team || search.trim())
      const taskMatches = task => (!team || task.team === team) && `${task.id} ${task.title} ${task.role} ${task.stage || ''} ${task.progress_note || ''} ${task.summary}`.toLowerCase().includes(search.toLowerCase())
      const stateLabel = status => STATES.find(item => item[0] === status)?.[1] || status || '未知'
      const renderWorkViewSwitcher = activeView => h('div', { className: 'atw-view-switch', role: 'group', 'aria-label': '任务与拓扑视图切换' },
        h('button', { type: 'button', 'aria-pressed': activeView === 'kanban', onClick: () => { setTaskView('kanban'); if (tab !== 'tasks') setTab('tasks') } }, '状态看板'),
        h('button', { type: 'button', 'aria-pressed': activeView === 'tree', onClick: () => { setTaskView('tree'); if (tab !== 'tasks') setTab('tasks') } }, '依赖树'),
        h('button', { type: 'button', 'aria-pressed': activeView === 'topology', onClick: () => { if (tab !== 'agents') setTab('agents') } }, '成员拓扑图'))
      function renderTaskTree() {
        const tree = buildTaskDependencyTree(tasks, { match: hasFilter ? taskMatches : null })
        const parentIds = []
        const collectParents = node => {
          if (!node.ref && node.children.length) parentIds.push(node.id)
          node.children.forEach(collectParents)
        }
        tree.roots.forEach(collectParents)
        tree.cycles.forEach(collectParents)
        const toggleNode = id => setCollapsedTreeIds(old => ({ ...old, [id]: !old[id] }))
        const expandAll = () => setCollapsedTreeIds({})
        const collapseAll = () => setCollapsedTreeIds(Object.fromEntries(parentIds.map(id => [id, true])))
        function renderNode(node, pathKey) {
          if (hasFilter && !node.subtreeMatched) return null
          const key = `${pathKey}/${node.id}${node.ref ? ':ref' : ''}`
          if (node.ref) {
            return h('li', { key, className: 'atw-tree-item' },
              h('button', { type: 'button', className: 'atw-tree-ref', onClick: () => open('task', { taskId: node.id }) },
                `${node.cycleRef ? '↻ 循环指向' : '↳ 已在上方展开'}：${node.id} · ${node.task.title}`,
                node.primaryParentId && !node.cycleRef ? h('span', { className: 'atw-mini-badge' }, `主上游 ${node.primaryParentId}`) : null))
          }
          const visibleChildren = node.children.filter(child => !hasFilter || child.subtreeMatched)
          const collapsed = Boolean(collapsedTreeIds[node.id])
          return h('li', { key, className: 'atw-tree-item' },
            h('div', { className: 'atw-tree-row' },
              visibleChildren.length ? h('button', {
                type: 'button', className: 'atw-tree-toggle',
                'aria-label': collapsed ? `展开 ${node.id} 下游任务` : `折叠 ${node.id} 下游任务`,
                'aria-expanded': !collapsed,
                onClick: () => toggleNode(node.id),
              }, collapsed ? '▸' : '▾') : null,
              h('button', {
                type: 'button', className: 'atw-tree-card',
                'data-status': node.task.status,
                'data-ready': node.ready ? 'true' : undefined,
                'data-dim': hasFilter && !node.matched ? 'true' : undefined,
                onClick: () => open('task', { taskId: node.id }),
              },
                h('div', { className: 'atw-tree-card-head' },
                  h('i', { className: `atw-dot ${node.task.status}` }),
                  h('span', { className: 'atw-id atw-muted' }, node.id),
                  h('span', { className: 'atw-tree-title' }, node.task.title),
                  h('span', { className: 'atw-mini-badge' }, stateLabel(node.task.status)),
                  (node.task.stage || Number.isInteger(node.task.progress_percent)) ? h('span', { className: 'atw-stage-pill' }, [node.task.stage, Number.isInteger(node.task.progress_percent) ? `${node.task.progress_percent}%` : ''].filter(Boolean).join(' · ')) : null,
                  node.ready ? h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': 'ready' }, '可开工') : null,
                  node.blockedByFailed ? h('span', { className: 'atw-mini-badge atw-danger' }, '上游阻塞') : null,
                  node.missingDeps.length ? h('span', { className: 'atw-mini-badge atw-danger' }, `缺失依赖 ${node.missingDeps.join(', ')}`) : null),
                h('div', { className: 'atw-tree-meta' },
                  h('span', { className: 'atw-pill' }, node.task.team),
                  h('span', null, node.task.role),
                  node.task.assignee ? h('span', null, `执行者 ${node.task.assignee}`) : null,
                  node.knownDeps.length > 1 ? h('span', null, `全部前置：${node.knownDeps.join(', ')}`) : null,
                  node.downstreamCount ? h('span', null, `下游 ${node.downstreamCount}`) : null),
                (node.task.progress_note || node.task.block_reason) ? h('p', { className: 'atw-card-progress' }, node.task.progress_note || node.task.block_reason) : null)),
            visibleChildren.length && !collapsed ? h('ul', { className: 'atw-tree-list' }, ...visibleChildren.map(child => renderNode(child, key))) : null)
        }
        const rootElements = tree.roots.map(node => renderNode(node, 'root')).filter(Boolean)
        const cycleElements = tree.cycles.map(node => renderNode(node, 'cycle')).filter(Boolean)
        return h('section', { className: 'atw-task-tree-wrap', 'aria-label': '任务依赖树' },
          h('div', { className: 'atw-tree-summary' },
            h('div', { className: 'atw-tree-summary-badges' },
              h('span', { className: 'atw-mini-badge' }, `总计 ${tree.summary.total}`),
              h('span', { className: 'atw-mini-badge' }, `根任务 ${tree.summary.roots}`),
              h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': tree.summary.ready ? 'ready' : 'inactive' }, `可开工 ${tree.summary.ready}`),
              h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': tree.summary.blocked ? 'unknown' : 'inactive' }, `阻塞/缺依赖 ${tree.summary.blocked}`),
              h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': tree.summary.completed ? 'ready' : 'inactive' }, `已完成 ${tree.summary.completed}`),
              tree.summary.cycleCount ? h('span', { className: 'atw-mini-badge atw-danger' }, `循环依赖 ${tree.summary.cycleCount}`) : null),
            parentIds.length ? h('div', { className: 'atw-row' },
              h('button', { type: 'button', className: 'atw-link', onClick: expandAll }, '全部展开'),
              h('button', { type: 'button', className: 'atw-link', onClick: collapseAll }, '全部折叠')) : null),
          tree.cycles.length ? h('p', { role: 'alert', className: 'atw-banner atw-warning' }, `检测到循环依赖，已单独列出避免遗漏：${tree.summary.cycleIds.join(', ')}`) : null,
          !rootElements.length && !cycleElements.length ? empty('当前筛选条件下没有匹配的任务。') : null,
          rootElements.length ? h('ul', { className: 'atw-tree-list atw-tree-roots' }, ...rootElements) : null,
          cycleElements.length ? h('div', null, h('h4', { className: 'atw-topology-heading' }, '循环依赖任务'), h('ul', { className: 'atw-tree-list atw-tree-roots' }, ...cycleElements)) : null)
      }
      const compactDecision = !acceptanceError && capabilities?.includes('task-acceptance') && userDecisionTasks.length === 0
      const boardDone = tasks.filter(t => t.status === 'done' || t.status === 'completed').length
      const boardInProgress = tasks.filter(t => t.status === 'in_progress').length
      const boardReview = tasks.filter(t => t.status === 'review').length
      const boardBlocked = tasks.filter(t => t.status === 'blocked').length
      const boardPending = tasks.filter(t => t.status === 'pending').length
      const boardPct = tasks.length ? Math.round((boardDone / tasks.length) * 100) : 0
      return h(React.Fragment, null,
        tasks.length ? h('div', { className: 'atw-board-progress', 'aria-label': '项目任务总体进度' },
          h('strong', null, `总体进度：${boardDone}/${tasks.length}（${boardPct}%）`),
          h('div', { className: 'atw-progress-track', role: 'progressbar', 'aria-valuenow': boardPct, 'aria-valuemin': 0, 'aria-valuemax': 100 },
            h('div', { className: 'atw-progress-fill', style: { width: `${boardPct}%` } })),
          boardInProgress ? h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': 'ready' }, `进行中 ${boardInProgress}`) : null,
          boardReview ? h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': 'unknown' }, `待审核 ${boardReview}`) : null,
          boardBlocked ? h('span', { className: 'atw-mini-badge atw-danger' }, `阻塞 ${boardBlocked}`) : null,
          boardPending ? h('span', { className: 'atw-mini-badge' }, `待开始 ${boardPending}`) : null) : null,
        compactDecision
          ? h('div', { className: 'atw-banner atw-decision-strip' },
              h('div', { className: 'atw-row' },
                h('strong', null, '待你决定：0 项'),
                h('span', { className: 'atw-muted' }, '当前没有待决定任务。')),
              button('查看交付并验收', () => { const first = orderedDecisionTasks[0] || tasks[0]; if (first) open('task', { taskId: first.id }) }, !tasks.length, 'atw-primary'))
          : h('div',{className:'atw-banner'},acceptanceError?h('strong',null,'待决定项：无法统计（验收记录不可读取）'):h('strong',null,`待你决定：${userDecisionTasks.length} 项`),h('p',{className:'atw-muted'},acceptanceError?'本项目的验收状态未知，因此不列出待决定项——列出也无法判断哪一项真的需要你决定。':shownDecisionTasks.map(task=>`${task.id} ${task.title}${decisionLabel(task)}`).join(' · ') || '当前没有待决定任务。'),!acceptanceError&&hiddenDecisionCount>0?h('p',{className:'atw-muted'},`另有 ${hiddenDecisionCount} 项待决定未列出，可在任务看板中查找。`):null,!capabilities?.includes('task-acceptance')?h('p',{role:'alert'},'当前后端不支持验收记录；请安装对应候选版本后再操作。此页不会伪装已保存。'):null,acceptanceError?h('p',{role:'status',className:'atw-muted'},`本项目的验收记录不可读取（已停用，未伪造记录）：${acceptanceError}`):null,button('查看交付并验收',()=>{const first=orderedDecisionTasks[0]||tasks[0];if(first)open('task',{taskId:first.id})},!tasks.length,'atw-primary')),
        h('div', { className: 'atw-filters' }, renderWorkViewSwitcher(taskView), h('input', { 'aria-label': '搜索任务', placeholder: '搜索编号、标题、角色、摘要…', value: search, onChange: e => setSearch(e.target.value) }), h('select', { 'aria-label': '团队筛选', value: team, onChange: e => setTeam(e.target.value) }, h('option', { value: '' }, '全部团队'), ...[...new Set(tasks.map(task => task.team))].sort().map(value => h('option', { key: value, value }, value))), button('+ 新增任务', () => open('task-form'), !project || !workspace?.tracker, 'atw-primary')),
        !tasks.length ? empty('还没有任务。新增任务后，由你明确发送执行指令给 Commander。') : taskView === 'tree' ? renderTaskTree() :
        h('div', { className: 'atw-board' }, ...STATES.map(([status, label]) => {
          const rows = selectedTasks.filter(task => task.status === status)
          return h('section', { key: status, className: 'atw-column', 'aria-label': label }, h('div', { className: 'atw-column-title' }, h('i', { className: `atw-dot ${status}` }), label, h('span', { className: 'atw-muted' }, rows.length)), ...rows.map(task => {
            const stageTag = [task.stage, Number.isInteger(task.progress_percent) ? `${task.progress_percent}%` : ''].filter(Boolean).join(' · ')
            const cardNote = task.progress_note || task.block_reason || task.summary || ''
            return h('button', { key: task.id, className: 'atw-card', type: 'button', onClick: () => open('task', { taskId: task.id }) },
              h('div', { className: 'atw-row', style: { justifyContent: 'space-between', marginBottom: 4 } },
                h('span', { className: 'atw-id atw-muted' }, task.id),
                stageTag ? h('span', { className: 'atw-stage-pill' }, stageTag) : null),
              h('h3', null, task.title),
              h('div', { className: 'atw-row' },
                h('span', { className: 'atw-pill' }, task.team),
                h('span', { className: 'atw-muted' }, task.assignee ? `${task.role} · ${task.assignee}` : task.role),
                array(task.artifacts).length ? h('span', { className: 'atw-mini-badge' }, `产物 ${task.artifacts.length}`) : null),
              cardNote ? h('p', { className: 'atw-card-progress', title: cardNote }, cardNote) : null,
              array(task.depends_on).length ? h('p', { className: 'atw-muted', style: { marginTop: 6, fontSize: 11.5 } }, `依赖 ${task.depends_on.join(', ')}`) : null)
          }), !rows.length ? h('p', { className: 'atw-muted', style: { textAlign: 'center', padding: 14 } }, '暂无任务') : null)
        })))
    }
    // Only the member's OWN route, exactly as getAgents reports it
    // (src/index.js:73-99). A missing route stays "未观测": the parent's or a
    // sibling's model is never substituted and no default model is invented.
    function memberRoute(member) {
      const route = member?.route
      const provider = route && typeof route === 'object' && typeof route.provider === 'string' ? route.provider.trim() : ''
      const model = route && typeof route === 'object' && typeof route.model === 'string' ? route.model.trim() : ''
      if (!provider || !model) return h('span', null, '未观测')
      const effort = typeof route.reasoningEffort === 'string' && route.reasoningEffort.trim() ? route.reasoningEffort.trim() : null
      const label = `${provider} / ${model}${effort ? ` / effort=${effort}` : ''}`
      return h('code', { title: label }, label)
    }
    const [topologyOrganization, setTopologyOrganization] = useState(null)
    useEffect(() => {
      if (tab !== 'agents' || mode !== 'project' || active === false || !workspaceId || !rootId) return
      const controller = new AbortController()
      api({workspaceId, action: 'org'}, controller.signal).then(result => {
        if (controller.signal.aborted) return
        setTopologyOrganization(result.workspaceId === workspaceId && !result.error ? {workspaceId, project: result.org?.project} : null)
      }).catch(() => {
        if (!controller.signal.aborted) setTopologyOrganization(null)
      })
      return () => controller.abort()
    }, [workspaceId, rootId, tab, mode, active, catalogVersion])

    function renderMemberTopology(members) {
      const organization = topologyOrganization?.workspaceId === workspaceId ? topologyOrganization.project : null
      const topology = buildMemberTopology({rootId, members, projects, organization})
      const boundRoot = array(rootBindings).find(row => row.sessionId === rootId) || null
      const rootRow = roots.find(r => r.id === rootId)
      const identifiedTree = buildIdentifiedOrgTree({
        workspaces: [workspace || { id: workspaceId || 'workspace', title: workspace?.title || workspaceId || '当前工作区', path: workspace?.path || '' }],
        collabRows: [{
          workspaceId: workspaceId || 'workspace',
          enabled: true,
          station: boundRoot?.slot === 'overall-commander',
          commanderKnown: true,
          overallState: boundRoot?.slot === 'overall-commander' ? 'ready' : 'unbound',
          overallCommander: boundRoot?.slot === 'overall-commander' ? { sessionId: rootId, bindingId: boundRoot.bindingId, modelState: boundRoot.modelState } : null,
          projectCommander: { sessionId: rootId, bindingId: boundRoot?.bindingId || null, modelState: boundRoot?.modelState || null },
          roleBindings: array(rootBindings)
            .filter(row => typeof row?.slot === 'string' && row.slot.startsWith('role:') && row.workspaceId === workspaceId && row.sessionId)
            .map(row => ({ ...row, role: row.slot.slice(5) })),
        }],
        overviewProjects: [{ id: workspaceId || 'workspace', sessions: array(observeData?.sessions), ledger: { projects } }],
        agentsByWorkspace: {
          [workspaceId || 'workspace']: {
            root: agentData?.root?.id === rootId ? agentData.root : { id: rootId, title: rootRow ? rootLabel(rootRow) : 'Commander', activity: 'unknown' },
            members,
            organization,
          },
        },
        scopeWorkspaceId: workspaceId || 'workspace',
      })
      const flatNodes = []
      const walkTopo = node => { flatNodes.push(node); for (const c of node.children || []) walkTopo(c) }
      identifiedTree.roots.forEach(walkTopo)
      const selectedNode = flatNodes.find(n => n.id === agentTopoSelectedId) || null
      const selectedMember = selectedNode?.kind === 'member' ? members.find(m => m.id === selectedNode.sessionId) || null : null
      const taskLink = (task, index) => h('li', { key: index }, `${task.title || task.id} · ${task.id} · ${task.project || '任务分组未核实'}`)
      function renderMember({member, tasks, teams}) {
        return h('li', {key: member.id},
          h('article', {className: 'atw-member'},
            h('div', {className: 'atw-row'}, h('strong', null, sessionTitle({id:member.id,title:member.label}) || '团队成员'), h('span', {className: 'atw-pill'}, activityLabel(member.activity))),
            tasks.length ? h('div', null, '当前任务', h('ul', null, ...tasks.map(taskLink))) : h('p', null, '当前任务：未关联'),
            h('details', null, h('summary', null, '会话详情'), h('p', null, '模型路线：', memberRoute(member)), h('p', {className: 'atw-muted'}, `模式：${member.mode || '未知'} · ${date(member.lastEventTime)}`), member.lastText ? h('pre', null, member.lastText) : null),
            h('div', {className: 'atw-row'}, button('发消息…', () => open('message', {member}), !workspace?.tracker), button('中断…', () => open('interrupt', {member}), !workspace?.tracker, 'atw-danger'))),
          teams.length ? renderTeams(teams) : null)
      }
      function renderTeams(teams) {
        return h('ul', {className: 'atw-topology-list'}, ...teams.map(({team, groups}) =>
          h('li', {key: team === null ? 'unknown' : 'team:' + team},
            h('h4', {className: 'atw-topology-heading'}, team || '团队未核实'),
            h('ul', {className: 'atw-topology-list'}, ...groups.map(({key, roleLabel, idle, entries}) =>
              h('li', {key}, h('details', {open: entries.length === 1},
                h('summary', null, `${roleLabel || '身份未核实'} · 空闲 ${idle}/${entries.length}`),
                h('ul', {className: 'atw-topology-list'}, ...entries.map(renderMember)))))))))
      }
      return h('section', {className: 'atw-topology', 'aria-label': '成员拓扑图'},
        h('div', { className: 'atw-row', style: { justifyContent: 'space-between', marginBottom: 8 } },
          h('div', { className: 'atw-row' },
            h('h3', null, '成员拓扑图'),
            h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': identifiedTree.stats.members ? 'ready' : 'inactive' }, `有身份成员 ${identifiedTree.stats.members}`),
            identifiedTree.stats.filteredAnonymous > 0 ? h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': 'unknown' }, `已过滤 ${identifiedTree.stats.filteredAnonymous} 个无身份会话`) : null),
          h('div', { className: 'atw-row' },
            h('button', { type: 'button', className: 'atw-link', onClick: () => setAgentTopoCollapsed({}) }, '全部展开'),
            h('button', { type: 'button', className: 'atw-link', onClick: () => { setProjectModal(false); setMode('topology') } }, '切到全局成员拓扑 ↗'))),
        h('div', { className: 'atw-xmind-canvas atw-xmind-inline' },
          identifiedTree.roots.length
            ? h('div', { className: 'atw-xmind-stage' },
                h(XMindBranchTree, {
                  roots: identifiedTree.roots,
                  collapsedMap: agentTopoCollapsed,
                  selectedId: agentTopoSelectedId,
                  onToggle: id => setAgentTopoCollapsed(old => ({ ...old, [id]: !old[id] })),
                  onSelect: node => setAgentTopoSelectedId(old => old === node.id ? '' : node.id),
                }))
            : empty('尚未选择已绑定的指挥根会话。')),
        identifiedTree.stats.members === 0 && members.length > 0 ? h('p', { role: 'status', className: 'atw-muted', style: { marginTop: 8 } }, `当前观测到 ${members.length} 个子会话，但均未绑定组织角色或任务账本身份；XMind 架构图仅展示有身份节点。`) : null,
        selectedNode?.kind === 'member' ? h('div', { className: 'atw-xmind-inspector', style: { marginTop: 10 }, 'aria-label': '选中成员操作' },
          h('div', { className: 'atw-row' },
            h('span', { className: 'atw-xmind-identity', 'data-accent': selectedNode.accent || 'member' }, selectedNode.identity),
            h('strong', null, selectedNode.title),
            h('span', { className: 'atw-muted' }, activityLabel(selectedMember ? selectedMember.activity : selectedNode.activity)),
            selectedNode.sessionId ? h('span', { className: 'atw-id atw-muted' }, selectedNode.sessionId) : null,
            h('span', { className: 'atw-spacer' }),
            selectedMember ? button('发消息…', () => open('message', { member: selectedMember }), !workspace?.tracker) : null,
            selectedMember ? button('中断…', () => open('interrupt', { member: selectedMember }), !workspace?.tracker, 'atw-danger') : null,
            !selectedMember && selectedNode.sessionId && openHostSession ? button('↗ 去聊天窗口', () => openHostSession(selectedNode.sessionId)) : null,
            h('button', { type: 'button', className: 'atw-link', onClick: () => setAgentTopoSelectedId('') }, '收起'))) : null,
        h('details', { className: 'atw-disclosure', style: { marginTop: 10 } },
          h('summary', null, `全部观测成员与模型路线明细（${members.length}）`),
          h('p', {className: 'atw-muted'}, '身份优先采用组织绑定。团队和账本角色按会话 ID 核对；此明细包含所有真实观测到的子会话及其模型路线。'),
          topology.teams.length ? renderTeams(topology.teams) : null,
          topology.unattached.length ? h('p', {role: 'status'}, `${topology.unattached.length} 位成员的上级关系未核实。列表未将其归入当前组织。`) : null))
    }

    function renderAgents() {
      const agentSnapshot = agentData?.root?.id === rootId ? agentData : null
      const members = array(agentSnapshot?.agents)
      const workspaceRoleBindings = array(rootBindings).filter(row => typeof row?.slot === 'string' && row.slot.startsWith('role:') && row.workspaceId === workspaceId && row.sessionId && row.sessionId !== rootId)
      const hasTopologyMembers = members.length > 0 || workspaceRoleBindings.length > 0
      return h(React.Fragment, null,
        h('div', { className: 'atw-agents-switch-bar' },
          h('div', { className: 'atw-view-switch', role: 'group', 'aria-label': '任务与拓扑视图切换' },
            h('button', { type: 'button', 'aria-pressed': false, onClick: () => { setTaskView('kanban'); setTab('tasks') } }, '状态看板'),
            h('button', { type: 'button', 'aria-pressed': false, onClick: () => { setTaskView('tree'); setTab('tasks') } }, '依赖树'),
            h('button', { type: 'button', 'aria-pressed': true, onClick: () => {} }, '成员拓扑图')),
          h('span', { className: 'atw-muted' }, '在状态看板、任务依赖树与真实成员拓扑图之间切换')),
        h('div', { className: 'atw-row' }, h('strong', null, 'Commander 根会话'), h('select', { value: rootId, 'aria-label': '选择 Commander 根会话', disabled: busy, onChange: e => { current.current.rootId = e.target.value; setRootId(e.target.value) }, style: { flex: 1, minWidth: 180 } }, h('option', { value: '' }, '选择此工作区的根会话'), ...roots.map(row => h('option', { key: row.id, value: row.id }, `${rootLabel(row)}${owned(row.id) ? ' · 本工作台' : ''}`))), button('新建普通会话并绑定角色…', () => openRoleBinding('new'), !workspaceId)),
        h('p', { className: 'atw-muted atw-toolbar-note' }, '仅显示 cwd 匹配当前工作区的根会话。既有会话保持原生 owner；创建不会自动执行项目。inactive 仅表示当前不运行，不等于任务完成。'),
        !workspace?.tracker ? h('p', { className: 'atw-banner atw-muted' }, '此项目未启用任务账本。可新建普通会话并绑定角色；任务账本操作需先启用账本。') : null,
        rootId ? h('div', { className: 'atw-banner' }, h('div', { className: 'atw-row' }, h('strong', null, agentSnapshot?.root?.title || 'Commander'), h('span', { className: 'atw-pill' }, activityLabel(agentSnapshot?.root?.activity))), h('div', { className: 'atw-row', style: { marginTop: 10 } }, button('发送任务分组执行指令', () => prepareSend(), !project || !workspace?.tracker, 'atw-primary'), ownCurrent?.id === rootId && conversation ? button(showConversation ? '收起当前会话' : '显示当前会话', () => setShowConversation(old => !old)) : owned(rootId) ? button('恢复本工作台会话', restoreCommander, !workspace?.tracker) : null)) : empty('尚无 Commander。你仍可以查看项目和任务；按需创建会话，或选择现有根会话。'),
        h('div', { className: 'atw-banner', 'aria-label': '指挥身份' },
          h('div', { className: 'atw-row' },
            h('strong', null, '指挥身份'),
            h('span', null, rootId ? (array(rootBindings).find(row => row.sessionId === rootId) ? `${slotName(array(rootBindings).find(row => row.sessionId === rootId).slot)} · 模型状态 ${array(rootBindings).find(row => row.sessionId === rootId).modelState || '未知'}` : '未绑定：会话已存在，但尚未担任指挥角色') : '尚未选择根会话'),
            h('span', { className: 'atw-spacer' }),
            rootId && !array(rootBindings).some(row => row.sessionId === rootId) ? button('绑定指挥角色…', () => openRoleBinding('existing', rootId)) : null,
            button('选模创建普通会话…', () => openRoleBinding('new'))),
          h('p', { className: 'atw-muted' }, '创建会话 ≠ 担任指挥：绑定后该会话才能以指挥身份使用会话协作与模型分派工具。普通会话落在当前工作区（项目分组账本按 slug 管理，会话层只有工作区）。')),
        agentError ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, agentError) : null,
        ...array(agentSnapshot?.diagnostics).map((item, index) => h('div', { className: 'atw-banner atw-muted', key: index }, asText(item))),
        rootId && hasTopologyMembers ? renderMemberTopology(members) : null,
        rootId && !hasTopologyMembers && !agentError ? empty(loading ? '正在读取真实成员状态…' : '未发现成员。这里不会把任务角色虚构为 Agent。') : null,
        showConversation && ownCurrent?.id === rootId && conversation ? h('div', { className: 'atw-conversation' }, conversation) : null)
    }
    function renderEvents() {
      return !allEvents.length ? empty('当前项目还没有事件。') : h('div', { className: 'atw-events' }, ...allEvents.map((event, index) => h('article', { className: 'atw-event', key: `${event.at || event.time || ''}-${index}` }, h('div', { className: 'atw-row' }, h('strong', null, event.type || event.event || '事件'), h('span', { className: 'atw-pill' }, event.task_id || event.task || '项目'), h('span', { className: 'atw-spacer' }), h('time', { className: 'atw-muted' }, date(event.at || event.time || event.timestamp))), h('details', null, h('summary', { className: 'atw-muted' }, '事件详情'), h('pre', null, asText(event))))))
    }
    async function saveTaskAcceptance(task, decision) {
      // Guard with the same conditions as the disabled button, not only the
      // confirmation checkbox: the control is disabled for several reasons and
      // a submission must not slip through when the state it would write is
      // untrustworthy (e.g. the project projection failed). A task whose
      // acceptance view is missing entirely is blocked for the same reason.
      if (mutation.current || !workspace?.tracker || !form.acceptanceConfirm || acceptanceError || !task.userAcceptance) return
      mutation.current = true; setBusy(true); setFormError('')
      const ticket = generation.current
      try {
        await api({action:'task-acceptance',workspaceId,slug,taskId:task.id,submissionKey:task.userAcceptance?.submissionKey,decision,note:form.acceptanceNote || '',confirmed:true,requestId:requestId()})
        if (mounted.current && ticket === generation.current) {
          setForm(old=>({...old,acceptanceConfirm:false}))
          setNotice('用户验收已保存；技术审核、账本状态及执行链均未改变。')
          await refresh()
        }
      } catch(err) { if (mounted.current && ticket === generation.current) setFormError(err.message) }
      finally { mutation.current = false; if (mounted.current) setBusy(false) }
    }
    function renderTaskAcceptance(task) {
      const view=task.userAcceptance, latest=view?.latest
      const capable=!!capabilities?.includes('task-acceptance')
      // One disabled reason set for every control, so no button can look enabled
      // while the backend cannot record the decision. A failed project
      // projection makes every task view untrustworthy, so it blocks too.
      const blocked=busy || !form.acceptanceConfirm || !view || !capable || !workspace?.tracker || !!acceptanceError
      const unsupported=!capable
      return section('用户验收（独立于技术审核）', h(React.Fragment,null,
        // The project-level failure reason must be visible here even when the
        // task still carries a (now untrustworthy) view: a task-level view
        // cannot vouch for itself once the project projection failed.
        acceptanceError ? h('p',{role:'alert',className:'atw-banner atw-error'},`用户验收记录不可读取（已停用，未伪造记录）：${acceptanceError}`) : null,
        h('p',{role:'status'},!view ? (acceptanceError ? `用户验收记录不可用：${acceptanceError}` : '用户验收记录不可用') : view.stale ? '交付已变化，原验收已过期，请重新核对' : !latest ? '尚未验收' : latest.decision==='accepted' ? '已接受调查结论' : '已要求修改'),
        unsupported ? h('p',{role:'alert',className:'atw-banner atw-error'},'当前后端不支持验收记录；请安装对应候选版本后再操作。此页不会伪装已保存。') : null,
        latest ? h('p',null,`${date(latest.at)} · ${latest.note || '无备注'}`) : null,
        h('p',{className:'atw-muted'},'仅记录显式提交的用户验收意向；未认证操作人身份，不把聊天接受当作 GUI 操作，不改变技术审核/账本状态，不发送命令或证明执行链。'),
        h('p',{className:'atw-muted'},'证据强度限定：本次验收只核对已声明产物能否读取；若该任务没有独立技术审核、或没有声明任何产物，界面不会替你判断结论是否成立，请自行确认后再记录。'),
        h('label',{className:'atw-field'},h('span',null,'验收 / 修改意见'),h('textarea',{value:form.acceptanceNote || '',maxLength:4000,disabled:busy,onChange:e=>setForm(old=>({...old,acceptanceNote:e.target.value}))})),
        h('label',null,h('input',{type:'checkbox',checked:!!form.acceptanceConfirm,disabled:busy,onChange:e=>setForm(old=>({...old,acceptanceConfirm:e.target.checked}))}),' 我已核对交付原文与独立审核，确认记录本次选择'),
        // Say why the control is unavailable. A disabled button with no
        // explanation is indistinguishable from a broken one, and a failed
        // project projection must not look like an ordinary disabled control.
        // `busy` comes first: while a submission is in flight it is the
        // actual reason, and it would otherwise be masked by the other
        // conditions (which are all true at that moment too).
        blocked ? h('p',{className:'atw-muted'},busy ? '正在提交，请稍候。' : acceptanceError ? '当前不可记录：本项目的验收记录不可读取，请刷新后重试。' : !capable ? '当前不可记录：后端不支持验收记录。' : !workspace?.tracker ? '当前不可记录：该工作区未启用任务账本。' : !view ? '当前不可记录：未能取得该任务的验收状态。' : '当前不可记录：请先勾选上方确认框。') : null,
        h('div',{className:'atw-row'},button('接受调查结论',()=>saveTaskAcceptance(task,'accepted'),blocked,'atw-primary'),button('要求修改',()=>saveTaskAcceptance(task,'changes_requested'),blocked)),
        view?.history?.length ? h('details',null,h('summary',null,`验收历史 · ${view.history.length}`),...view.history.map(row=>h('p',{key:row.id},`${date(row.at)} · ${row.decision==='accepted'?'接受调查结论':'要求修改'} · ${row.note || '无备注'}`))) : null))
    }
    function renderDrawer() {
      if (!drawer) return null
      let title = '', content
      if (drawer.type === 'ai-draft') {
        title='AI草稿'
        content=h(DraftPage,{key:JSON.stringify([workspaceId,slug]),workspaceId,active:active!==false,missionScope:draftScope,contextKey:slug})
      } else if (drawer.type === 'project') {
        title = '创建任务分组'
        content = h('form', { onSubmit: submitProject }, field('slug', '任务分组标识', { required: true, placeholder: '例如 dashboard-v2', maxLength: 100 }), field('goal', '任务分组目标', { required: true, multiline: true, placeholder: '说明目标、交付物和约束…' }), h('p', { className: 'atw-muted atw-toolbar-note' }, '创建只维护任务分组账本，不自动创建会话或执行任务。'), submit('创建任务分组'))
      } else if (drawer.type === 'task-form') {
        title = '新增任务'
        content = h('form', { onSubmit: submitTask }, h(DraftAssistant,{workspaceId,kind:'task',contextKey:JSON.stringify(['new-task',slug]),active:active!==false&&!busy,missionScope:draftScope,value:JSON.stringify(form),onAdoption:(metadata,value)=>{taskAdoption.current=metadata?{metadata,value}:null},onApply:(text,proposal)=>{
          const next=proposal?{...form,title:proposal.title||'',goal:proposal.goal||'',scope:proposal.scope||'',team:proposal.team||form.team||'',role:proposal.role||form.role||'',acceptance:array(proposal.acceptanceCriteria).join(' | '),depends:array(proposal.dependsOnCandidates).map(row=>row.taskRef?.taskId).filter(id=>tasks.some(task=>task.id===id)).join(','),confirm:false}:{...JSON.parse(text),confirm:false}
          setForm(next);try{globalThis.localStorage?.setItem('dsh-agent-team.task-form.v1:'+JSON.stringify([workspaceId,slug,draftScope]),JSON.stringify(next))}catch{}return JSON.stringify(next)
        }}), field('id', '任务编号', { required: true, placeholder: 'ENG-001' }), field('title', '标题', { required: true }), field('goal','任务目标',{multiline:true}), field('scope','任务范围',{multiline:true}), field('team', '团队', { required: true, placeholder: 'engineering' }), field('role', '角色', { required: true, placeholder: 'worker' }), field('acceptance', '验收标准（用 | 分隔）', { required: true, multiline: true, placeholder: '实现接口 | 测试通过 | 提交证据' }), field('depends', '依赖编号（逗号分隔，依赖须已存在）', { placeholder: 'PLAN-001,ENG-001' }), submit('保存任务'))
      } else if (drawer.type === 'task') {
        const task = tasks.find(item => item.id === drawer.taskId)
        title = task ? `${task.id} · 任务详情` : '任务已不可用'
        const canBlockDrawerTask = Boolean(task && workspace?.tracker && ['in_progress', 'pending', 'review'].includes(task.status))
        const canProgressDrawerTask = Boolean(task && workspace?.tracker && ['in_progress', 'blocked', 'review'].includes(task.status))
        const canLedgerReview = Boolean(task && workspace?.tracker && task.status === 'review')
        const sameReviewerAsAssignee = Boolean(task?.assignee && (drawerReview.reviewer || '').trim() === task.assignee)
        const switchSessionId = task?.assignee && array(rootBindings).some(b => b.sessionId === task.assignee) ? task.assignee : boundRootSessionId
        const progressHistory = array(task?.progress_history).slice().reverse()
        const submitDrawerProgress = () => {
          if (!canProgressDrawerTask) return
          const note = (drawerProgress.note || '').trim()
          if (!note) { setFormError('请填写当前阶段进展说明。'); return }
          const argv = ['progress-task', project.slug, task.id, '--note', note, '--by', 'owner']
          const stage = (drawerProgress.stage || '').trim()
          if (stage) argv.push('--stage', stage)
          const pctRaw = String(drawerProgress.percent ?? '').trim()
          if (pctRaw !== '') {
            const pct = Number(pctRaw)
            if (!Number.isInteger(pct) || pct < 0 || pct > 100) { setFormError('进度百分比必须是 0 到 100 的整数。'); return }
            argv.push('--percent', String(pct))
          }
          run(() => command(argv), () => {
            setDrawerProgress({ stage: '', percent: '', note: '' })
            setDrawerProgressOpen(false)
            setNotice(`已记录 ${task.id} 阶段进展。`)
          })
        }
        const submitDrawerReview = approve => {
          if (!canLedgerReview) return
          const reviewer = (drawerReview.reviewer || '').trim() || 'owner'
          const fb = (drawerReview.feedback || '').trim()
          if (!fb) { setFormError('请填写审核意见（通过依据或退回修改要求）。'); return }
          if (!drawerReview.confirm) { setFormError('请先勾选确认已核对交付产物与验收标准。'); return }
          if (task.assignee && task.assignee === reviewer) { setFormError(`审核人不能与执行者（${task.assignee}）相同。`); return }
          run(() => command(['review-task', project.slug, task.id, '--reviewer', reviewer, approve ? '--approve' : '--reject', '--feedback', fb]), () => {
            setDrawerReview(old => ({ ...old, feedback: '', confirm: false }))
            setNotice(approve ? `已审核通过 ${task.id}，账本状态已更新为 completed。` : `已退回 ${task.id}，账本状态已更新为 blocked。`)
          })
        }
        content = task ? h(React.Fragment, null, h('h2', null, task.title), h('p', { className: 'atw-muted atw-toolbar-note' }, `${STATES.find(item => item[0] === task.status)?.[1] || task.status} · ${task.team} / ${task.role} · 执行者：${task.assignee || '未分派'}`), section('任务目标', h('p', null, task.description || task.title || '暂无')), section('当前阶段与进展（共享任务板）', h(React.Fragment, null,
          h('div', { className: 'atw-row', style: { marginBottom: 6 } },
            h('span', { className: 'atw-stage-pill' }, `阶段：${task.stage || '未标记'}`),
            Number.isInteger(task.progress_percent) ? h('span', { className: 'atw-mini-badge' }, `完成度 ${task.progress_percent}%`) : null,
            task.progress_by ? h('span', { className: 'atw-muted', style: { fontSize: 12 } }, `上报人：${task.progress_by}`) : null,
            task.progress_updated_at ? h('span', { className: 'atw-muted', style: { fontSize: 12 } }, `更新于 ${date(task.progress_updated_at)}`) : null),
          h('p', { style: { whiteSpace: 'pre-wrap' } }, task.progress_note || '尚未上报中间阶段进展（角色可通过 task_progress_update 或 progress-task 实时更新）。'),
          progressHistory.length ? h('details', null,
            h('summary', null, `阶段进展时间线 · ${progressHistory.length}`),
            h('div', { className: 'atw-progress-timeline' }, ...progressHistory.map((item, index) => h('div', { key: `${item.at || index}-${index}`, className: 'atw-progress-entry' },
              h('div', { className: 'atw-muted', style: { fontSize: 11.5 } }, [date(item.at), item.stage ? `阶段:${item.stage}` : '', Number.isInteger(item.percent) ? `${item.percent}%` : '', item.by || ''].filter(Boolean).join(' · ')),
              h('div', { style: { whiteSpace: 'pre-wrap' } }, item.note || ''),
              array(item.artifacts).length ? h('div', { className: 'atw-muted', style: { fontSize: 11.5 } }, `附产物：${item.artifacts.join(', ')}`) : null)))) : null,
          canProgressDrawerTask && !drawerProgressOpen ? h('div', { style: { marginTop: 8 } }, button('补充阶段进展', () => { setDrawerProgress({ stage: task.stage || '', percent: Number.isInteger(task.progress_percent) ? String(task.progress_percent) : '', note: '' }); setDrawerProgressOpen(true) }, false)) : null,
          canProgressDrawerTask && drawerProgressOpen ? h('div', { className: 'atw-banner', style: { marginTop: 8 } },
            h('div', { className: 'atw-row' },
              h('label', { className: 'atw-field', style: { flex: 1 } }, h('span', null, '当前阶段（可选）'), h('input', { type: 'text', value: drawerProgress.stage, disabled: busy, maxLength: 40, placeholder: '如：调研 / 设计 / 实现 / 自测', onChange: e => setDrawerProgress(old => ({ ...old, stage: e.target.value })) })),
              h('label', { className: 'atw-field', style: { width: 110 } }, h('span', null, '进度 %（0-100）'), h('input', { type: 'number', min: 0, max: 100, value: drawerProgress.percent, disabled: busy, placeholder: '0-100', onChange: e => setDrawerProgress(old => ({ ...old, percent: e.target.value })) }))),
            h('label', { className: 'atw-field' }, h('span', null, '进展说明（必填）'), h('textarea', { value: drawerProgress.note, disabled: busy, maxLength: 500, placeholder: '一句话写明当前处理到哪一步、产出了什么、下一步做什么…', onChange: e => setDrawerProgress(old => ({ ...old, note: e.target.value })) })),
            h('div', { className: 'atw-row' },
              button('保存进展', submitDrawerProgress, !drawerProgress.note.trim(), 'atw-primary'),
              button('取消', () => setDrawerProgressOpen(false)))) : null)), section('验收标准', h('ul', null, ...array(task.acceptance_criteria).map((text, i) => h('li', { key: i }, text)))), section('依赖', h('p', null, array(task.depends_on).join(', ') || '无依赖')), section('提交摘要', h('p', null, task.summary || '尚未提交')), task.block_reason ? section('阻塞原因', h('p', null, task.block_reason)) : null, section('独立技术审核结论（账本记录）', h(React.Fragment,null,h('p',null,task.review ? `${task.review.approved ? '通过' : '要求修改'} · 审核者：${task.review.reviewer || '未提供'} · ${date(task.review.at)}` : '尚未审核'),h('p',{style:{whiteSpace:'pre-wrap'}},task.review?.feedback || '暂无审核意见'),h('details',null,h('summary',null,'审核原始记录与历史'),h('pre', null, asText({ review: task.review || '尚未审核', history: task.review_history || [] }))),
          canLedgerReview ? h('div', { className: 'atw-chain-action', style: { marginTop: 10 } },
            h('h4', null, '写入账本审核结论（review-task）'),
            h('p', { className: 'atw-muted', style: { marginBottom: 8 } }, '审核通过会将账本状态置为 completed 并移出首页「待你决定」；退回返工会置为 blocked。'),
            h('label', { className: 'atw-field' }, h('span', null, '审核人标识（不得与执行者同名）'), h('input', { type: 'text', value: drawerReview.reviewer, disabled: busy, maxLength: 120, onChange: e => setDrawerReview(old => ({ ...old, reviewer: e.target.value })) })),
            sameReviewerAsAssignee ? h('p', { role: 'alert', className: 'atw-danger', style: { fontSize: 12 } }, `审核人不能与执行者（${task.assignee}）相同。`) : null,
            h('label', { className: 'atw-field' }, h('span', null, '审核意见（必填）'), h('textarea', { value: drawerReview.feedback, disabled: busy, maxLength: 4000, placeholder: '写明通过依据或退回修改要求…', onChange: e => setDrawerReview(old => ({ ...old, feedback: e.target.value })) })),
            h('label', { className: 'atw-row', style: { marginBottom: 10 } }, h('input', { type: 'checkbox', checked: drawerReview.confirm, disabled: busy, onChange: e => setDrawerReview(old => ({ ...old, confirm: e.target.checked })) }), '我已核对下方交付原文与验收标准，确认写入任务账本'),
            h('div', { className: 'atw-row' },
              button('审核通过（结单）', () => submitDrawerReview(true), !drawerReview.confirm || !drawerReview.feedback.trim() || sameReviewerAsAssignee, 'atw-primary'),
              button('退回返工', () => submitDrawerReview(false), !drawerReview.confirm || !drawerReview.feedback.trim() || sameReviewerAsAssignee, 'atw-danger'))) : null)), section('交付物 / 可读原文', array(task.artifacts).length ? h('div', { className: 'atw-row' }, ...array(task.artifacts).map(path => button(`阅读原文：${path}`, () => viewArtifact(path), false, '', { key: path }))) : h('p', null, '暂无产物')), h('details',null,h('summary',null,'提交 / 审核原始账本'),button('读取任务账本原文',()=>viewArtifact('tasks.json'))), renderTaskAcceptance(task),
          drawerBlockOpen && canBlockDrawerTask ? h('div', { className: 'atw-banner', style: { marginTop: 12 } },
            h('label', { className: 'atw-field' }, h('span', null, '阻塞 / 转交原因'), h('input', { type: 'text', value: drawerBlockReason, disabled: busy, onChange: e => setDrawerBlockReason(e.target.value) })),
            h('div', { className: 'atw-row' },
              button('确认标记阻塞', () => run(() => command(['block-task', project.slug, task.id, '--reason', drawerBlockReason.trim() || '原会话中断或停滞，标为阻塞以便重新派发续跑']), () => setDrawerBlockOpen(false)), false, 'atw-danger'),
              button('取消', () => setDrawerBlockOpen(false)))) : null,
          h('div', { className: 'atw-row', style: { marginTop: 12 } },
            button('将此任务发送给 Commander…', () => prepareSend(task), !workspace?.tracker, 'atw-primary'),
            canBlockDrawerTask && !drawerBlockOpen ? button('标为阻塞（转交/重开）', () => setDrawerBlockOpen(true), false) : null,
            switchSessionId ? button('快捷换模型', () => openModelSwitch({ workspaceId, sessionId: switchSessionId, label: `${task.id} · ${task.title}`, resumeContext: { workspaceId, slug: project.slug, task, text: instruction(task) } }), false) : null)) : empty('任务已从当前快照移除，请刷新。')
      } else if (drawer.type === 'artifact') {
        title = '文本产物'
        content = h(React.Fragment, null, h('div', { className: 'atw-id atw-muted' }, `${drawer.slug}/${drawer.path}`), artifact ? h('pre', null, artifact.content) : h('p', { className: 'atw-loading' }, busy ? '正在读取…' : '内容未载入；仅支持项目内 UTF-8 文本产物。'))
      } else {
        const interrupt = drawer.type === 'interrupt'
        title = interrupt ? '确认中断成员' : '给成员发送消息'
        content = h('form', { onSubmit: memberAction }, h('h3', null, sessionTitle({id:drawer.member.id,title:drawer.member.label}) || '团队成员'), interrupt ? h('p', null, '将请求停止该成员当前工作。中断不会自动更新任务账本、撤回产物或标记任务完成。') : field('text', '消息内容（入队投递）', { multiline: true, required: true }), confirmation(interrupt ? '我确认中断此成员。' : '我确认向此真实成员发送上述消息。'), submit(interrupt ? '确认中断' : '确认发送消息'))
      }
      return h('div', { className: 'atw-overlay', onClick: e => { if (e.target === e.currentTarget && !busy) setDrawer(null) } }, h('aside', { className: 'atw-drawer', role: 'dialog', 'aria-modal': true, 'aria-label': title, tabIndex:-1, ...drawerFocus }, h('div', { className: 'atw-drawer-head' }, h('h2', null, title), closeControl(() => setDrawer(null),busy)), h('div', { className: 'atw-drawer-body' }, formError ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, formError) : null, content)))
    }
    const stats = [['任务总数', tasks.length], ['执行中', tasks.filter(t => t.status === 'in_progress').length], ['待审核', tasks.filter(t => t.status === 'review').length], ['阻塞', tasks.filter(t => t.status === 'blocked').length], ['已完成', `${tasks.filter(t => t.status === 'completed').length}/${tasks.length}`]]

    const closeProject=()=>{setProjectModal(false);setMode('cockpit')}
    const projectDialog=useNativeDialog(active&&mode==='project'&&projectModal,closeProject,busy)
    const projectModalFocus=useModalFocus(active&&mode==='project'&&projectModal,closeProject,busy)
    const projectModalRef=useCallback(node=>{projectDialog.ref(node);projectModalFocus.ref(node)},[projectDialog.ref,projectModalFocus.ref])
    const toolsModalFocus=useModalFocus(toolsOpen,()=>setToolsOpen(false),busy)
    const toolsOverlayRef=useRef(null)
    const toolSessionOpening=useRef(false)
    const toolHandoffContext=useRef({active:active!==false,workspaceId,mode})
    toolHandoffContext.current={active:active!==false,workspaceId,mode}
    const openToolConversation=async sessionId=>{
      if(!sessionId||toolSessionOpening.current)return
      toolSessionOpening.current=true
      const restore=active!==false&&toolsOpen
      const origin={workspaceId,mode}
      const overlay=toolsOverlayRef.current
      if(restore){
        toolsModalFocus.yieldFocus()
        if(overlay?.style)overlay.style.display='none'
        setToolsOpen(false)
      }
      try{await hostWorkspace.openSession(sessionId)}
      catch(error){
        const currentOrigin=toolHandoffContext.current
        if(restore&&currentOrigin.active&&currentOrigin.workspaceId===origin.workspaceId&&currentOrigin.mode===origin.mode){
          if(overlay?.style)overlay.style.display=''
          toolsModalFocus.resumeFocus()
          setToolsOpen(true)
        }
        throw error
      }finally{toolSessionOpening.current=false}
    }
    const drawerFocus=useModalFocus(!!drawer,()=>setDrawer(null),busy)
    const toolTabs = [['p0', 'P0 项目准备'], ['model', '模型分派'], ['collaboration', '会话协作']]
    const collabStatusById = new Map(array(knownCollabRows).map(row => [row.workspaceId, row]))
    const hasKnownCollabStatus = Array.isArray(knownCollabRows) && knownCollabRows.length > 0
    const commanderWorkspaceRows = hasKnownCollabStatus
      ? workspaces.filter(row => collabStatusById.get(row.id)?.enabled === true || row.id === workspaceId)
      : workspaces
    const hiddenUnenabledWorkspaceCount = hasKnownCollabStatus
      ? workspaces.filter(row => collabStatusById.get(row.id)?.enabled === false && row.id !== workspaceId).length
      : 0
    const commanderWorkspaceOptions = commanderWorkspaceRows.map(row => {
      const statusRow = collabStatusById.get(row.id)
      const tags = [
        statusRow?.station === true ? '指挥站' : null,
        statusRow?.projectCommander ? '已有项目指挥' : null,
        statusRow?.enabled === false ? '未启用协作' : null,
      ].filter(Boolean)
      const base = row.title || row.path || row.id
      return { value: row.id, label: tags.length ? `${base}（${tags.join(' · ')}）` : base }
    })
    const selectedWorkspaceDisabledNotice = hasKnownCollabStatus && collabStatusById.get(workspaceId)?.enabled === false
      ? '当前工作区尚未启用协作，创建或绑定指挥前需先在「批量设置」或「工作区状态」中启用，或直接切换至上方已启用协作的工作区。'
      : ''
    const managerProps = { guideRequest, active: active !== false&&mode!=='project', enabled: capabilities?.includes('overview'), writable: capabilities?.includes('overview') && capabilities?.includes('attention'), mismatch: capabilities !== null && !capabilities.includes('overview'), catalogError, retryCatalog: () => setCatalogVersion(x => x + 1), capabilities,catalogMeta,onBind:()=>openRoleBinding(roots.length?'existing':'new',rootId),onOverallBind:sessionId=>openRoleBinding(sessionId||roots.length?'existing':'new',sessionId,'overall-commander'),onBindWorkspace:(id,sid)=>openRoleBindingForWorkspace(id,sid,'project-commander'),bindingOpen:toolsOpen&&toolsPurpose==='binding',onCollabRows:setKnownCollabRows,onCollaboration:openCollaboration,missionSlug:slug,onMission:setSlug,onMissions:setProjects, workspaces, onProject: enterProject, workspaceId, onWorkspace: switchWorkspace }
    const [directoryEntries, setDirectoryEntries] = useState({})
    const directoryRequests = useRef(null)
    const directoryScope = JSON.stringify(workspaces.map(row => row.id).sort())
    const bindingRevision = JSON.stringify(array(rootBindings)
      .map(row => JSON.stringify([row.workspaceId, row.bindingId, row.revision, row.sessionId]))
      .sort())
    useEffect(() => {
      if (active === false || mode !== 'project' || !projectModal) return
      const controller = new AbortController()
      const ids = JSON.parse(directoryScope)
      const pending = new Set()
      const load = async id => {
        if (controller.signal.aborted || pending.has(id) || !ids.includes(id)) return
        pending.add(id)
        const update = value => {
          if (!controller.signal.aborted) setDirectoryEntries(previous => ({
            ...previous, [id]: value(previous[id])
          }))
        }
        update(previous => ({ ...previous, loading: true, error: '' }))
        try {
          const result = await api({ action: 'workspace-status', workspaceId: id }, controller.signal)
          const state = result.workspace
          if (state?.workspaceId !== id) throw Error('工作区状态范围不符')
          if (state.authorized !== true || (!state.markerError && state.initialized !== true)) {
            update(() => ({ visible: false }))
            return
          }
          if (state.markerError) throw Error('协作状态暂不可用')
          update(previous => ({ ...previous, visible: true, loading: true }))
          const listed = await collaborationApi({ action: 'session-root-list', workspaceId: id }, controller.signal)
          if (listed.workspaceId !== id || !Array.isArray(listed.sessions)) throw Error('会话范围不符')
          const sessions = listed.sessions.filter(session => session?.sessionId && session.binding?.bindingId && session.binding.slot)
          update(() => ({ visible: true, sessions }))
        } catch {
          update(() => ({ error: '读取协作状态或身份会话失败' }))
        } finally {
          pending.delete(id)
        }
      }
      directoryRequests.current = load
      setDirectoryEntries(previous => Object.fromEntries(ids.map(id => [id, previous[id]])))
      ids.forEach(load)
      return () => { controller.abort(); directoryRequests.current = null }
    }, [active, mode, projectModal, directoryScope, catalogVersion, bindingRevision])

    const collaborationDirectory = workspaces.map(workspace => ({ ...workspace, ...directoryEntries[workspace.id] }))
      .filter(row => row.visible || row.error || row.loading)
    const renderCollaborationDirectory = () => h('section', { className: 'atw-sb-section', 'aria-label': '协作工作区' },
      h('div', { className: 'atw-sb-head' },
        h('span', { className: 'atw-sb-head-title' }, '协作工作区', h('span', { className: 'atw-mini-badge' }, collaborationDirectory.length))),
      !collaborationDirectory.length ? h('p', { className: 'atw-muted', style: { padding: '4px 2px', fontSize: 12 } }, '暂无已核实的协作工作区') : null,
      ...collaborationDirectory.map(row => h('div', { key: row.id, className: 'atw-sb-ws-group', 'data-active': row.id === workspaceId ? 'true' : undefined },
        h('button', { type: 'button', className: 'atw-sb-ws-btn', title: row.path || row.title || row.id, disabled: !row.visible || row.loading, 'aria-current': row.id === workspaceId, onClick: () => switchWorkspace(row.id) },
          h('strong', null, row.title || row.id),
          row.id === workspaceId ? h('span', { className: 'atw-mini-badge' }, '当前') : null),
        row.loading ? h('p', { role: 'status', className: 'atw-muted', style: { fontSize: 11.5, padding: '0 7px' } }, '正在读取…') : null,
        row.error ? h('div', { className: 'atw-row', style: { padding: '2px 7px' } }, h('span', { role: 'alert', style: { fontSize: 11.5 } }, row.error),
          button('重试', () => directoryRequests.current?.(row.id))) : null,
        array(row.sessions).length ? h('div', { className: 'atw-sb-sessions' },
          ...array(row.sessions).map(session => {
            const roleText = slotName(session.binding.slot)
            const labelText = sessionTitle(session)
            const focused = row.id === workspaceId && (rootId === session.sessionId || expandedSession === session.sessionId)
            return h('div', { key: session.sessionId, className: 'atw-sb-sess-row' },
              h('button', {
                type: 'button', className: 'atw-sb-sess-btn',
                title: `在工作台内查看 ${roleText} · ${labelText}（不跳出工作台）`,
                disabled: row.loading, 'aria-current': focused || currentSession === session.sessionId,
                onClick: () => focusWorkbenchSession(row.id, session.sessionId, 'agents')
              }, h('strong', { className: 'atw-sb-role' }, roleText), h('span', { className: 'atw-sb-sess-title' }, labelText)),
              canOpenHostSession ? h('button', {
                type: 'button', className: 'atw-sb-jump-btn',
                'aria-label': `在宿主聊天窗口打开 ${roleText} · ${labelText}`,
                title: '在 DSH 原生聊天窗口打开此对话',
                disabled: row.loading,
                onClick: () => openHostSession(session.sessionId),
              }, '↗') : null)
          })) : null)))

    const directorySessionIds = new Set(array(collaborationDirectory.find(row => row.id === workspaceId)?.sessions).map(session => session.sessionId))
    const extraWorkspaceSessions = workspaceSessionRows
      ? workspaceSessionRows.filter(row => !directorySessionIds.has(row.sessionId) && !(row.binding?.bindingId && row.binding?.slot))
      : null
    const projectBody = h(React.Fragment, null,
      sidebarOpen ? h('nav', { className: 'atw-sidebar atw-project-sidebar', 'aria-label': '项目与会话导航' },
        renderCollaborationDirectory(),
        h('section', { className: 'atw-sb-section', 'aria-label': '任务分组列表' },
          h('div', { className: 'atw-sb-head' },
            h('span', { className: 'atw-sb-head-title' }, '任务分组', h('span', { className: 'atw-mini-badge' }, projects.length)),
            button('+ 新建', () => open('project'), !workspace?.tracker)),
          ...projects.map(item => h('button', { type: 'button', key: item.slug, className: 'atw-sb-mission-btn', disabled: busy, 'aria-current': item.slug === slug, onClick: () => { setSlug(item.slug); setDrawer(null); setTeam(''); setSearch('') } },
            h('strong', null, item.slug),
            h('span', { className: 'atw-sb-mission-meta' }, `${array(item.tasks).length} 个任务 · ${item.metadata?.status === 'completed' ? '已完成' : item.metadata?.status || 'active'}`))),
          !projects.length ? h('p', { className: 'atw-muted', style: { padding: '4px 2px', fontSize: 12 } }, workspace?.tracker ? loading ? '读取任务分组中…' : '暂无任务分组' : '此工作区未启用任务账本；可在项目概览中只读观察会话。') : null),
        h('section', { className: 'atw-sb-section' },
          h('details', { className: 'atw-sb-disclosure', open: Boolean(extraWorkspaceSessions && extraWorkspaceSessions.length > 0 && extraWorkspaceSessions.length <= 3) },
            h('summary', { title: '属于当前工作区、但尚未绑定到任何协作角色槽位的普通根会话' }, `本工作区未绑定会话 · ${extraWorkspaceSessions?.length ?? '…'}`),
            h('div', { className: 'atw-sb-disclosure-body' },
              h('div', { className: 'atw-row', style: { justifyContent: 'flex-end' } }, button('刷新', () => setCatalogVersion(value => value + 1), busy)),
              workspaceSessionError ? h('p', { role: 'alert', className: 'atw-muted' }, `会话列表不可用：${workspaceSessionError}`) : null,
              !canOpenHostSession ? h('p', { className: 'atw-muted', style: { fontSize: 12 } }, '宿主未提供 openSession；会话可在工作台内查看，暂不能跳到对话窗口。') : null,
              extraWorkspaceSessions === null ? h('p', { className: 'atw-muted', style: { fontSize: 12 } }, '正在读取宿主会话…') : extraWorkspaceSessions.map(row => h('div', { key: row.sessionId, className: 'atw-sb-sess-row' },
                h('button', { type: 'button', className: 'atw-sb-mission-btn', style: { flex: 1 }, title: '属于当前工作区，但未绑定到任何协作角色槽位（若曾绑定过，可能已被替换或解绑）', 'aria-current': expandedSession === row.sessionId || currentSession === row.sessionId, onClick: () => focusWorkbenchSession(workspaceId, row.sessionId, 'observe') }, h('strong', null, sessionIdentity(row)), h('span', { className: 'atw-sb-mission-meta' }, `${[currentSession === row.sessionId ? '当前会话' : null, sessionTitle(row)].filter(Boolean).join(' · ')}`)),
                canOpenHostSession ? h('button', { type: 'button', className: 'atw-sb-jump-btn', 'aria-label': `在宿主聊天窗口打开 ${sessionTitle(row)}`, title: '在 DSH 原生聊天窗口打开此对话', onClick: () => openHostSession(row.sessionId) }, '↗') : null)),
              extraWorkspaceSessions?.length === 0 && !workspaceSessionError ? h('p', { className: 'atw-muted', style: { fontSize: 12 } }, '当前工作区暂无未绑定的普通会话。') : null)))) : null,
      h('main', { className: 'atw-main', 'aria-busy': loading || busy }, !drawer && formError ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, formError) : null, error ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, error) : null, notice ? h('div', { role: 'status', className: 'atw-banner' }, notice) : null, ...snapshotErrors.map((item, index) => h('div', { key: index, className: 'atw-banner atw-error' }, `${item.slug || '任务分组'}：${asText(item.error || item)}`)),
        h('div', { className: 'atw-project-hero' },
          h('div', { className: 'atw-project-hero-id' },
            h('h2', null, workspace?.title || workspace?.path || '选择工作区'),
            h('p', { className: 'atw-muted atw-project-path', title: workspace?.path || '观察该工作区会话；账本按任务分组管理。' }, workspace?.path || '观察该工作区会话；账本按任务分组管理。')),
          !['observe', 'context', 'batches'].includes(tab) && project ? h('section', { className: 'atw-stats atw-stats-inline', 'aria-label': '任务分组统计' }, ...stats.map(([label, value]) => h('div', { className: 'atw-stat', key: label }, h('b', null, value), h('span', null, label)))) : null),
        h('div', { className: 'atw-tabs', role: 'tablist', 'aria-label': '内容视图' }, ...[[ 'observe', '项目概览' ], ['context', '项目背景'], ['tasks', '任务看板'], ['agents', 'Agent 团队'], ['batches', '批次看板'], ['events', `最近事件 · ${allEvents.length}`]].map(([key, label]) => h('button', { type: 'button', role: 'tab', id: `atw-tab-${key}`, 'aria-controls': `atw-panel-${key}`, 'aria-selected': tab === key, tabIndex: tab === key ? 0 : -1, key, className: 'atw-tab', onClick: () => setTab(key), onKeyDown: e => { const keys = ['observe', 'context', 'tasks', 'agents', 'batches', 'events']; if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); const next = keys[(keys.indexOf(key) + (e.key === 'ArrowRight' ? 1 : keys.length - 1)) % keys.length]; setTab(next); e.currentTarget.parentElement.querySelector(`#atw-tab-${next}`)?.focus() } } }, label))),
        h('div', { role: 'tabpanel', className:tab==='tasks'?'atw-task-panel':undefined, id: `atw-panel-${tab}`, 'aria-labelledby': `atw-tab-${tab}` }, tab === 'context' ? h(ProjectContext, { key: workspaceId, workspaceId, writable: !!workspace?.tracker, enabled: !!workspaceId && capabilities?.includes('project-context') }) : tab === 'observe' ? renderObserve() : tab === 'agents' ? renderAgents() : tab === 'batches' ? (workspaceId ? h(SafePane, { onRetry: () => setTab('tasks') }, h(BatchBoard, { workspaceId, active: active !== false, projects, onOpenTask: taskId => open('task', { taskId }), onOpenProject: targetSlug => { setSlug(targetSlug); setTab('tasks') }, onViewArtifact: path => viewArtifact(path) })) : empty('选择工作区后可查看批次看板。')) : !project ? empty(loading ? '正在加载任务分组快照…' : !workspace?.tracker ? '此项目未启用任务账本，可在项目概览中只读观察所有会话。' : workspaces.length ? '选择或创建一个任务分组开始。' : '未配置工作区，请刷新工作区列表。') : tab === 'events' ? renderEvents() : renderBoard())))
    const modalViewSwitch = () => h('div', { className: 'atw-top-mode-switch', role: 'group', 'aria-label': '工作台主视图切换' },
      h('button', { type: 'button', 'aria-selected': !toolsOpen && mode === 'cockpit', onClick: () => { setToolsOpen(false); setProjectModal(false); setMode('cockpit') } }, '首页'),
      h('button', { type: 'button', 'aria-selected': !toolsOpen && mode === 'project', onClick: () => { setToolsOpen(false); setProjectModal(true); setMode('project'); setTab('tasks') } }, '任务看板'),
      h('button', { type: 'button', 'aria-selected': !toolsOpen && mode === 'topology', onClick: () => { setToolsOpen(false); setProjectModal(false); setMode('topology') } }, '成员拓扑'),
      h('button', { type: 'button', 'aria-selected': !toolsOpen && mode === 'archive', onClick: () => { setToolsOpen(false); setProjectModal(false); setMode('archive') } }, '档案'))
    const inProjectDialog = mode === 'project' && projectModal
    const dispatchModalNode = dispatchOpen
      ? h(DispatchModal, { title: '下发任务', onClose: () => setDispatchOpen(false) }, h(TaskDispatch, { key: workspaceId, workspaceId, workspaces, active: active !== false, prefill: dispatchPrefill }))
      : null
    const batchModelModalNode = modelSwitchModal
      ? h(SafePane, { onRetry: () => setModelSwitchModal(null) }, h(BatchModelSwitchModal, {
          open: true,
          workspaceId,
          workspaces,
          bindings: array(rootBindings),
          initialTarget: modelSwitchModal.initialTarget,
          onClose: () => setModelSwitchModal(null),
          onCompleted: () => { setCatalogVersion(v => v + 1); refresh() },
          onResumeAfterSwitch: payload => handleResumeTask(payload),
        }))
      : null
    return h('div', { className: 'atw dsh-agt', 'aria-label': '团队指挥台' }, h('style', null, CSS), h('style', null, SHELL_CSS), h('style', null, COCKPIT_CSS),
      h('div',{style:{display:mode==='project'?'none':'contents'}},h(Manager, { ...managerProps, hostSyncWorkspace, onSyncHostWorkspace: () => { if (hostSyncWorkspace) { switchWorkspace(hostSyncWorkspace.id); setDismissedHostWsId('') } }, onDismissHostSync: () => { if (hostSyncWorkspace) setDismissedHostWsId(hostSyncWorkspace.id) }, onOpenHostChat: canOpenHostSession ? openHostChatDirect : null, onDraft:()=>open('ai-draft'), page: mode === 'archive' ? 'archive' : mode === 'topology' ? 'topology' : 'cockpit', onBack: () => setMode('cockpit'), onTopology: () => setMode('topology'), onArchive: () => setMode('archive'), onTasks: () => { setProjectModal(true); setMode('project'); setTab('tasks') }, onDispatch: () => prepareSend(), onDispatchOverseer: () => prepareSend(undefined, {preferOverseer:true}), onTools: () => {setToolsPurpose('tools');setToolsOpen(true)}, onResumeTask: handleResumeTask, onQuickModelSwitch: target => openModelSwitch(target), onOpenBatchModelSwitch: () => openModelSwitch(null) })),
      !inProjectDialog ? dispatchModalNode : null,
      !inProjectDialog ? batchModelModalNode : null,
      inProjectDialog ? h('dialog', { className: 'atw-project-dialog dsh-agt', role:'dialog', 'aria-modal':true, 'aria-label': '任务看板与工作区钻取', tabIndex: -1, ref: projectModalRef, onKeyDown:projectModalFocus.onKeyDown }, h('section', { className: 'atw-modal w1440 atw-modal-workspace dsh-agt' },
        h('div',{className:'atw-modal-head'},h('div',{className:'atw-modal-heading'},h('h3',null,'任务看板'),h('p',null,'当前工作区 · '+(workspace?.title||workspace?.path||'未选择'))),h('div',{className:'atw-modal-actions'},button(sidebarOpen?'收起侧栏':'展开侧栏',()=>setSidebarOpen(v=>!v),false,'',{'aria-pressed':sidebarOpen,'aria-label':'切换任务看板侧栏'}),modalViewSwitch(),button('⚡ 批量换模型',()=>openModelSwitch(null),!workspaceId),button('AI草稿',()=>open('ai-draft'),!workspaceId),button('下发任务',()=>prepareSend(),!workspaceId,'atw-primary'),h('label',{className:'atw-row atw-muted'},h('input',{type:'checkbox',checked:projectAuto,onChange:e=>setProjectAuto(e.target.checked)}),'自动刷新'),button(loading?'刷新中…':'刷新',()=>{if(workspaceId&&workspaces.length)refresh();else setCatalogVersion(x=>x+1)},loading)),closeControl(closeProject,busy)),
        h('div', { className: 'atw-modal-body atw-project-body' }, projectBody)), renderDrawer(), dispatchModalNode, batchModelModalNode) : null,
      h('div', { className: 'atw-modal-overlay', ref:toolsOverlayRef, style: toolsOpen ? undefined : { display: 'none' } }, h('section', { className: 'atw-modal w1080 atw-modal-workspace dsh-agt', role: 'dialog', 'aria-modal': true, 'aria-label': toolsPurpose==='tools'?'工具':toolsPurpose==='binding'?'创建/绑定指挥':'会话协作', tabIndex: -1, ...toolsModalFocus },
        h('div',{className:'atw-modal-head'},h('div',{className:'atw-modal-heading'},h('h3',null,toolsPurpose==='tools'?'工具':toolsPurpose==='binding'?'创建/绑定指挥':'会话协作'),h('p',null,'当前工作区 · '+(workspace?.title||workspace?.path||'未选择'))),modalViewSwitch(),button('操作指引',()=>{setToolsOpen(false);setProjectModal(false);setMode('cockpit');setGuideRequest(x=>x+1)}),closeControl(()=>setToolsOpen(false),busy)),
        h('div',{className:'atw-modal-tools-tabs'},h('div',{className:'atw-tabs'},...toolTabs.map(([key,label])=>h('button',{type:'button',key,className:'atw-tab','aria-selected':toolsTab===key,onClick:()=>setToolsTab(key)},label)))),
        h('div', { className: 'atw-modal-body atw-tools-body', style: { display: 'flex', flexDirection: 'column' } },
          h('div', { className: 'atw-body', style: toolsTab === 'p0' ? undefined : { display: 'none' } }, h(P0Workbench, { key: workspaceId, workspaceId, enabled: !!workspaceId && capabilities?.includes('p0-contract-v1'), active: active !== false && toolsOpen && toolsTab === 'p0' })),
          h('div', { className: 'atw-body', style: toolsTab === 'model' ? undefined : { display: 'none' } }, h(ModelDispatch, { workspaceId, rootSessionId: rootId, roots, boundRootSessionId, onPickRoot: pickRoot, ledgerTasks: tasks, enabled: !!workspaceId, active: active !== false && toolsOpen && toolsTab === 'model' })),
          h('div', { className: 'atw-body', style: toolsTab === 'collaboration' ? undefined : { display: 'none' } }, h(SessionCollaboration, { key: workspaceId, ctx, workspaceId, workspaces, workspaceOptions: commanderWorkspaceOptions, hiddenWorkspaceCount: hiddenUnenabledWorkspaceCount, workspaceDisabledNotice: selectedWorkspaceDisabledNotice, onSelectWorkspace: switchBindingWorkspace, roots, roleEntry, onBindingsChange:setRootBindings, missionScope:draftScope, active: active !== false && toolsOpen && toolsTab === 'collaboration', onOpenConversation:openToolConversation }))))),
      h('p', { className: 'atw-foot' }, `${workspace?.path || '未选择工作区'} · 任务完成以账本及审核证据为准；此面板不是后台调度器。`), !inProjectDialog ? renderDrawer() : null)
  }
  return {
    inject: ['desktopWorkbenches', 'sessions', 'workspaces', 'remote', 'remote.session', 'uiWorkspace'],
    apply(ctx) {
      ensureStyles()
      ctx.effect(() => ctx.desktopWorkbenches.register({ title: '团队指挥台', panelTitle: '团队指挥台', description: '统一管理团队项目、任务看板、真实 Agent 成员与审核产物，显式下发指令并追踪协作进展。', repository: 'https://github.com/local-dev/dsh-agent-team', customFrame: true }, props => h(Panel, { ...props, ctx })))
    },
  }
}
