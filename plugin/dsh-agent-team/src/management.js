import { MAX_SHA_BYTES } from './evidence-index.js'
import { createHash } from 'node:crypto'

// Acceptance is bound to the submitted facts, never to ledger completion alone.
export function taskSubmissionKey(task, evidence) {
  return createHash('sha256').update(JSON.stringify({
    title:task.title, description: task.description, acceptance: task.acceptance_criteria,
    artifacts: task.artifacts, summary: task.summary, review: task.review,
    bytes:evidence?.artifacts?.map(row=>({path:row.path,status:row.status,sha256:row.sha256})),
  })).digest('hex')
}

export function taskAcceptanceView(task, records = [], evidence) {
  const submissionKey = taskSubmissionKey(task,evidence)
  const history = records.filter(row => row.taskId === task.id)
  const latest = history.at(-1) || null
  return { submissionKey, latest, history, stale: !!latest && latest.submissionKey !== submissionKey }
}

const rules = {
  blocked: ['P1', '任务或人工事项明确阻塞', '补充上下文或查看阻塞原因'],
  decision: ['P2', '有明确的待决策事项', '查看证据并作出决定'],
  review: ['P2', '任务或人工事项等待验收', '核对验收条件并审核'],
  data: ['P1', '数据读取失败或观察不完整', '检查数据来源并重新观察'],
  suggestion: ['P3', '观察到工具协议错误，仅建议关注', '查看原始工具结果并继续观察'],
}

export function decorateAttention(item) {
  const [priority, reason, suggestedAction] = rules[item.kind] ?? ['P3', '暂无明确管理规则', '查看原始来源']
  const manual = ['explicit', 'manual', 'human'].includes(item.source) && /^P[0-3]$/.test(item.priority)
  return {
    ...item, priority: manual ? item.priority : priority,
    reason: manual ? `人工设置 ${item.priority}；${reason}` : reason,
    suggestedAction,
    evidence: { source: item.source ?? 'unknown', itemId: item.id ?? null,
      taskId: item.taskId ?? null, sessionId: item.sessionId ?? null,
      seq: item.seq ?? null, time: item.time ?? null, detail: item.detail ?? '' },
  }
}

const MIB = Math.round(MAX_SHA_BYTES / (1024 * 1024))

function countOf(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

// Normalize an evidence index into the facts the delivery dimension needs.
// Returns null when the value cannot be understood as an evidence index at all.
// `available` is false when the caller attempted a read and part of it failed:
// a failed read must never be rendered as "0 missing".
function evidenceFacts(evidence) {
  if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)) return null
  const summary = evidence.summary
  if (!summary || typeof summary !== 'object' || Array.isArray(summary)) return null
  const tasks = summary.tasks && typeof summary.tasks === 'object' && !Array.isArray(summary.tasks) ? summary.tasks : {}
  const unavailable = Array.isArray(evidence.unavailable)
    ? evidence.unavailable
      .filter(row => row && typeof row === 'object')
      .map(row => (typeof row.slug === 'string' && row.slug ? row.slug : null))
      .filter(Boolean)
    : []
  const facts = {
    available: evidence.ok !== false,
    ok: countOf(summary.ok) ?? 0,
    missing: countOf(summary.missing) ?? 0,
    invalidPath: countOf(summary.invalidPath) ?? 0,
    unreadable: countOf(summary.unreadable) ?? 0,
    tooLarge: countOf(summary.tooLarge) ?? 0,
    total: countOf(summary.total) ?? 0,
    declared: countOf(tasks.declared) ?? 0,
    taskTotal: countOf(tasks.total) ?? 0,
    invalidDeclaration: countOf(tasks.invalidDeclaration) ?? 0,
    // The caller could not even enumerate projects: a ledger problem, not a slug read failure.
    ledgerIncomplete: evidence.ledgerIncomplete === true,
    unavailable,
  }
  facts.defects = facts.missing + facts.invalidPath + facts.unreadable
  return facts
}

function evidenceCountsText(facts) {
  return `声明产物 ${facts.total} 个：ok ${facts.ok}、missing ${facts.missing}、invalid-path ${facts.invalidPath}、unreadable ${facts.unreadable}、too-large ${facts.tooLarge}`
}

function unavailableText(facts) {
  const parts = []
  if (facts.ledgerIncomplete) parts.push('账本不完整（缺少 projects 数组）')
  if (facts.unavailable.length) parts.push(`${facts.unavailable.length} 个项目证据不可得（${facts.unavailable.join('、')}）`)
  return parts.length ? `；${parts.join('；')}` : ''
}

// Delivery health.
//
// v0.5 baseline (no evidence passed at all, or an explicit `null`): only ledger
// review records count, exactly as before — this is a hard compatibility lock.
//
// With an evidence index: artifact existence joins the judgement. A concrete
// defect (missing / invalid-path / unreadable) is attention; a fully verified
// artifact set with at least one declaration is observed; zero declarations is
// unknown, because "not declared" is not "missing". A failed read can never be
// observed and can never be rendered as zero counts.
function deliveryDimension(reviews, rejected, evidence) {
  const reviewReason = reviews.length
    ? `账本中 ${reviews.length} 条带审核人和时间的审核记录，${rejected} 条退回；不推断测试结果`
    : '暂无带审核人和时间的交付审核记录'
  const reviewStatus = reviews.length ? (rejected ? 'attention' : 'observed') : 'unknown'
  if (evidence === undefined || evidence === null) {
    return { status: reviewStatus, reason: reviewReason, source: reviews.length ? 'ledger:task.review' : 'unknown' }
  }
  const facts = evidenceFacts(evidence)
  if (!facts) {
    return {
      status: 'unknown',
      reason: `产物证据不可得（evidence-index 返回无法解析的索引），不能据此判定交付；${reviewReason}`,
      source: 'evidence-index:unavailable',
    }
  }
  const counts = evidenceCountsText(facts)
  const shape = `${facts.taskTotal} 个任务中 ${facts.declared} 个声明了产物`
  const invalidDeclaration = facts.invalidDeclaration ? `；${facts.invalidDeclaration} 个任务的产物声明格式无效，未计入缺失` : ''
  if (facts.defects) {
    return {
      status: 'attention',
      reason: `产物证据异常（evidence-index）：${facts.missing} 个缺失、${facts.invalidPath} 个路径越界、${facts.unreadable} 个不可读；${counts}；${shape}${invalidDeclaration}${unavailableText(facts)}；${reviewReason}`,
      source: facts.available ? 'evidence-index' : 'evidence-index:partial',
    }
  }
  if (!facts.available) {
    const why = facts.ledgerIncomplete
      ? '账本不完整（缺少 projects 数组）'
      : facts.unavailable.length
        ? `${facts.unavailable.length} 个项目读取失败（${facts.unavailable.join('、')}）`
        : '索引不完整'
    return {
      status: 'unknown',
      reason: `产物证据不可得（evidence-index）：${why}，不用 0 覆盖缺失部分；${counts}；${shape}；${reviewReason}`,
      source: 'evidence-index:partial',
    }
  }
  if (!facts.declared) {
    return {
      status: 'unknown',
      reason: `未声明产物不等于产物缺失（evidence-index）：${shape}${invalidDeclaration}，无法据此判定交付；${reviewReason}`,
      source: 'evidence-index',
    }
  }
  if (rejected) {
    return {
      status: 'attention',
      reason: `产物证据可核验（evidence-index），但账本有 ${rejected} 条退回审核记录；${counts}；${reviewReason}`,
      source: 'evidence-index',
    }
  }
  return {
    status: 'observed',
    reason: `产物证据已核验（evidence-index）：${counts}${facts.tooLarge ? `；${facts.tooLarge} 个产物超过 ${MIB} MiB，仅按存在性计入、未做哈希校验` : ''}${invalidDeclaration}；${shape}${unavailableText(facts)}；${reviewReason}`,
    source: 'evidence-index',
  }
}

export function projectHealth(project, ledger, evidence) {
  const groups = ledger?.projects ?? []
  const tasks = groups.flatMap(group => group.tasks ?? [])
  const blocked = tasks.filter(task => task.status === 'blocked').length
  const review = tasks.filter(task => task.status === 'review').length
  const ledgerPartial = Boolean(ledger?.error || ledger?.errors?.length || ledger?.ok === false)
  const sessions = project.sessions ?? []
  const toolErrors = sessions.flatMap(session => session.recent ?? []).filter(event => event.type === 'tool/result' && event.error).length
  const partial = Boolean(project.error || project.errors?.length || project.partial || project.coverage === 'partial' || ledgerPartial || sessions.some(session => !session.loaded))
  const reviews = tasks.filter(task => task.review && typeof task.review.approved === 'boolean' && typeof task.review.reviewer === 'string' && task.review.reviewer.trim() && task.review.at)
  const rejected = reviews.filter(task => task.review.approved === false).length
  const delivery = deliveryDimension(reviews, rejected, evidence)
  return { dimensions: [
    { key:'task', label:'任务健康', status:blocked || review ? 'attention' : ledger && !ledgerPartial ? 'observed' : 'unknown', reason:ledger ? `账本可见任务：${blocked} 个阻塞，${review} 个待验收${ledgerPartial ? '；账本读取不完整' : ''}` : '未读取任务账本', source:ledger ? 'ledger' : 'unknown' },
    { key:'execution', label:'执行健康', status:toolErrors ? 'attention' : sessions.some(session => session.loaded) ? 'observed' : 'unknown', reason:toolErrors ? `最近可见事件包含 ${toolErrors} 条工具协议错误；不代表项目执行失败` : '最近可见事件未发现工具协议错误；不代表执行成功', source:sessions.some(session => session.loaded || session.recent?.length) ? 'observation' : 'unknown' },
    { key:'collaboration', label:'协作健康', status:'unknown', reason:'尚无明确的协作审核来源，不能推断协作状况', source:'unknown' },
    { key:'data', label:'数据健康', status:partial ? 'attention' : project.summary ? 'observed' : 'unknown', reason:partial ? '观察或账本读取存在错误/partial，未载入会话不覆盖执行详情' : project.summary ? '本次可见数据读取完成；仅覆盖已载入会话' : '本次观察不可用', source:partial && ledgerPartial ? 'observation/ledger' : project.summary || partial ? 'observation' : 'unknown' },
    { key:'delivery', label:'交付健康', status:delivery.status, reason:delivery.reason, source:delivery.source },
  ] }
}
