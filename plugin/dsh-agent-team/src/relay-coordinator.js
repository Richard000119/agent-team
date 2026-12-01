import { createHash } from 'node:crypto'

const OUTCOME_LABEL = Object.freeze({
  succeeded: '回合正常结束',
  failed: '回合失败',
  interrupted: '回合中断',
  truncated: '输出截断（max-tokens）',
  unknown: '结局未知',
})

function recoveryHintFor(record) {
  const errCode = record?.reasonDetail?.error?.code ? String(record.reasonDetail.error.code) : null
  const errMsg = record?.reasonDetail?.error?.message ? String(record.reasonDetail.error.message).slice(0, 240) : null
  if (record?.outcome === 'truncated' || record?.reasonKind === 'max-tokens') {
    return '建议动作：目标会话触发 max-tokens 上下文截断，请勿继续在原长会话追问；请新建/换绑会话并附精简摘要后承接。'
  }
  if (errCode === 'RATE_LIMIT' || /rate_limit|429/i.test(errMsg || '')) {
    return '建议动作：目标会话触发模型配额限流（429/RATE_LIMIT），请暂停盲目重试，待配额恢复或切换备用模型后再派工。'
  }
  if (record?.outcome === 'failed') {
    return '建议动作：目标回合异常失败，请先核查账本与产物状态后再决定重试或换会话。'
  }
  return null
}

function formatSingleItem(item, index, total) {
  const { record, excerpt } = item
  const slotLabel = record.targetSlot || '执行会话'
  const outcomeText = OUTCOME_LABEL[record.outcome] || record.outcome || '结局未知'
  const errCode = record.reasonDetail?.error?.code ? String(record.reasonDetail.error.code) : null
  const errMsg = record.reasonDetail?.error?.message ? String(record.reasonDetail.error.message).slice(0, 240) : null
  const hint = recoveryHintFor(record)
  const header = total > 1
    ? `### 回执 ${index + 1}/${total} · ${slotLabel}（${record.childSessionId}）`
    : `- 来源会话：${record.childSessionId}（身份：${slotLabel}）`
  return [
    header,
    `- 工作区：${record.workspaceId}`,
    `- 原指令 ID：${record.requestId}${record.commandId ? `（commandId：${record.commandId}）` : ''}`,
    `- 回合结局：${outcomeText}（reason=${record.reasonKind ?? 'unknown'}, turn=${record.turn ?? '未知'}）`,
    ...(errCode || errMsg ? [`- 错误详情：${[errCode, errMsg].filter(Boolean).join(' — ')}`] : []),
    ...(hint ? [`- ${hint}`] : []),
    '- 下游最终回复摘要：',
    excerpt || '（未捕获到助手文本回复，请检查账本与会话事件）',
  ].join('\n')
}

export function formatRelayBatchMessage(items, boardSnapshots = []) {
  const first = items[0]
  const head = items.length === 1
    ? `[[DSH-AGENT-TEAM-RESULT]] requestId=${first.record.requestId}`
    : `[[DSH-AGENT-TEAM-RESULT]] coalesced=${items.length} requestIds=${items.map(i => i.record.requestId).join(',')}`
  const intro = items.length === 1
    ? '下游执行会话回合已结束，以下是自动回传的执行结果：'
    : `你在执行上一回合期间，共有 ${items.length} 个下游执行会话已完成，已自动合并为一次回传并附带当前实时任务板快照（避免逐条过时回执浪费上下文）：`
  const sections = [
    head,
    intro,
    ...items.map((item, idx) => formatSingleItem(item, idx, items.length)),
  ]
  const validSnapshots = boardSnapshots.filter(Boolean)
  if (validSnapshots.length) {
    sections.push('', '---', '## 当前实时任务板快照（投递时刻实测，优先于旧上下文与旧回执）')
    for (const snap of validSnapshots) {
      sections.push(snap)
    }
    sections.push('⚠️ 下发新指令前请核对上方实时状态与 boardRevision；已完成（completed）或已被其他角色修复/推进的事项切勿重复派工。')
  }
  sections.push('', '注：以上为下游回合结束的自动结果回传；业务完成与验收仍以项目账本（tasks.json / events.jsonl）与独立审核证据为准。')
  return sections.join('\n')
}

/**
 * Coordinates automatic result relays from worker sessions back to their caller
 * (e.g. project commander or overall commander).
 *
 * Solves the stale-snapshot / deferred-receipt token waste problem:
 *   1. If the caller is IDLE, delivers immediately WITH a live board snapshot.
 *   2. If the caller is RUNNING (executing its own turn) and turn/end wakeups are
 *      available, defers and coalesces receipts in memory instead of stuffing stale
 *      t0 texts into the host's next-turn queue one by one.
 *   3. When the caller finishes its turn (`onCallerIdle`), flushes all deferred
 *      receipts in ONE coalesced message carrying the FRESH board snapshot at
 *      delivery time.
 *   4. If the caller attempts `task_dispatch` mid-turn while deferred receipts are
 *      waiting, `consumePendingForCaller` lets the dispatch gate intercept the
 *      stale dispatch and hand the fresh receipts + board snapshot back inline.
 */
export function createResultRelayCoordinator({
  isCallerBusy = () => false,
  canDeferOnBusy = () => false,
  extractReply = async () => '',
  readBoardSummary = async () => null,
  deliver = async () => ({ status: 'rejected', failureCode: 'DELIVERY_UNAVAILABLE' }),
  logger = null,
} = {}) {
  const relayedOutcomes = new Set()
  const pendingByCaller = new Map() // callerSessionId -> Array<{ dedupeKey, record, table, excerpt, settledAt }>
  const flushingCallers = new Set()

  const dedupeKeyOf = record => `${record.workspaceId}\u0000${record.requestId}`

  function peekPending(callerSessionId) {
    const list = pendingByCaller.get(callerSessionId)
    if (!Array.isArray(list) || !list.length) return []
    return list.map(item => ({
      workspaceId: item.record.workspaceId,
      requestId: item.record.requestId,
      commandId: item.record.commandId ?? null,
      childSessionId: item.record.childSessionId,
      targetSlot: item.record.targetSlot ?? null,
      outcome: item.record.outcome ?? 'unknown',
      reasonKind: item.record.reasonKind ?? null,
      excerpt: item.excerpt ? item.excerpt.slice(0, 400) : '',
      settledAt: item.settledAt,
    }))
  }

  async function buildSnapshotsFor(items) {
    const workspaceIds = [...new Set(items.map(i => i.record.workspaceId).filter(Boolean))]
    const out = []
    for (const workspaceId of workspaceIds) {
      try {
        const text = await readBoardSummary(workspaceId)
        if (typeof text === 'string' && text.trim()) out.push(text.trim())
      } catch { /* snapshot enrichment is best-effort */ }
    }
    return out
  }

  async function deliverItems(callerSessionId, items) {
    if (!items.length) return { ok: true, count: 0 }
    const callbackRequestId = items.length === 1
      ? `result-relay:${items[0].record.requestId}`
      : `result-relay-batch:${createHash('sha256').update(items.map(i => i.record.requestId).sort().join('|')).digest('hex').slice(0, 16)}`
    try {
      const snapshots = await buildSnapshotsFor(items)
      const text = formatRelayBatchMessage(items, snapshots)
      const delivered = await deliver({
        requestId: callbackRequestId,
        sessionId: callerSessionId,
        text,
      })
      const ok = delivered?.status === 'accepted'
      for (const item of items) {
        item.table?.recordCallback?.({
          workspaceId: item.record.workspaceId,
          requestId: item.record.requestId,
          status: ok ? 'delivered' : 'failed',
          callbackRequestId,
          failureCode: ok ? null : (delivered?.failureCode ?? delivered?.status ?? 'DELIVERY_FAILED'),
          summaryExcerpt: item.excerpt ? item.excerpt.slice(0, 600) : null,
        })
        if (!ok) relayedOutcomes.delete(item.dedupeKey)
      }
      return { ok, count: items.length, callbackRequestId }
    } catch (error) {
      for (const item of items) {
        relayedOutcomes.delete(item.dedupeKey)
        try {
          item.table?.recordCallback?.({
            workspaceId: item.record.workspaceId,
            requestId: item.record.requestId,
            status: 'failed',
            callbackRequestId,
            failureCode: String(error?.code ?? 'RELAY_EXCEPTION'),
            summaryExcerpt: null,
          })
        } catch { /* ignore */ }
      }
      logger?.warn?.('dsh-agent-team: result relay failed for %s: %s', callerSessionId, String(error?.message ?? error))
      return { ok: false, count: items.length, error }
    }
  }

  async function onSettled({ record, table }) {
    if (!record?.callerSessionId || record.callerSessionId === record.childSessionId) return { status: 'ignored' }
    if (record.callback?.status === 'delivered') return { status: 'already_delivered' }
    const dedupeKey = dedupeKeyOf(record)
    if (relayedOutcomes.has(dedupeKey)) return { status: 'duplicate' }
    relayedOutcomes.add(dedupeKey)

    let excerpt = ''
    try { excerpt = await extractReply(record.childSessionId) } catch { excerpt = '' }
    const item = {
      dedupeKey,
      record,
      table,
      excerpt: typeof excerpt === 'string' ? excerpt : '',
      settledAt: new Date().toISOString(),
    }

    if (canDeferOnBusy() && isCallerBusy(record.callerSessionId)) {
      let bucket = pendingByCaller.get(record.callerSessionId)
      if (!bucket) {
        bucket = []
        pendingByCaller.set(record.callerSessionId, bucket)
      }
      bucket.push(item)
      try {
        table?.recordCallback?.({
          workspaceId: record.workspaceId,
          requestId: record.requestId,
          status: 'deferred',
          callbackRequestId: `result-relay:${record.requestId}`,
          failureCode: null,
          summaryExcerpt: item.excerpt ? item.excerpt.slice(0, 600) : null,
        })
      } catch { /* best effort */ }
      // Re-check immediately in case caller finished its turn while we awaited extractReply.
      if (!isCallerBusy(record.callerSessionId)) {
        return flushCaller(record.callerSessionId)
      }
      return { status: 'deferred', pendingCount: bucket.length }
    }

    return deliverItems(record.callerSessionId, [item])
  }

  async function flushCaller(callerSessionId) {
    if (!callerSessionId || flushingCallers.has(callerSessionId)) return { ok: true, count: 0 }
    const bucket = pendingByCaller.get(callerSessionId)
    if (!bucket || !bucket.length) return { ok: true, count: 0 }
    flushingCallers.add(callerSessionId)
    try {
      const drained = bucket.splice(0, bucket.length)
      pendingByCaller.delete(callerSessionId)
      return await deliverItems(callerSessionId, drained)
    } finally {
      flushingCallers.delete(callerSessionId)
      // If more items arrived while flushing and caller is still idle, flush once more.
      if (pendingByCaller.get(callerSessionId)?.length && !isCallerBusy(callerSessionId)) {
        void flushCaller(callerSessionId)
      }
    }
  }

  /**
   * Drain pending relays inline when the caller attempts a mid-turn dispatch,
   * marking them as delivered inline so they do not re-trigger an extra stale turn.
   */
  function consumePendingInline(callerSessionId) {
    const bucket = pendingByCaller.get(callerSessionId)
    if (!bucket || !bucket.length) return []
    const drained = bucket.splice(0, bucket.length)
    pendingByCaller.delete(callerSessionId)
    const summaries = []
    for (const item of drained) {
      try {
        item.table?.recordCallback?.({
          workspaceId: item.record.workspaceId,
          requestId: item.record.requestId,
          status: 'delivered',
          callbackRequestId: `result-relay-inline:${item.record.requestId}`,
          failureCode: null,
          summaryExcerpt: item.excerpt ? item.excerpt.slice(0, 600) : null,
        })
      } catch { /* best effort */ }
      summaries.push({
        workspaceId: item.record.workspaceId,
        requestId: item.record.requestId,
        commandId: item.record.commandId ?? null,
        childSessionId: item.record.childSessionId,
        targetSlot: item.record.targetSlot ?? null,
        outcome: item.record.outcome ?? 'unknown',
        reasonKind: item.record.reasonKind ?? null,
        excerpt: item.excerpt ? item.excerpt.slice(0, 400) : '',
        settledAt: item.settledAt,
      })
    }
    return summaries
  }

  async function onCallerIdle(callerSessionId) {
    if (!callerSessionId) return { ok: true, count: 0 }
    if (!pendingByCaller.get(callerSessionId)?.length) return { ok: true, count: 0 }
    return flushCaller(callerSessionId)
  }

  function stats() {
    let pending = 0
    for (const bucket of pendingByCaller.values()) pending += bucket.length
    return { pendingCallers: pendingByCaller.size, pendingRelays: pending }
  }

  return { onSettled, onCallerIdle, flushCaller, peekPending, consumePendingInline, stats }
}
