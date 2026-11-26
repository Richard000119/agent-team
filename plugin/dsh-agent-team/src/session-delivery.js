// Ordinary-session delivery for the command communication channel.
//
// This module is the ONLY place that calls `sessionController.prompt`. Both
// the workbench entry and the agent-tool entry route through the command
// message service, which routes through here, so the delivery semantics
// (signal handling, requestId stability, status vocabulary) cannot drift
// between the two entry points.
//
// Why `sessionController.prompt` and not the other host channels:
//
//   - `sessionController.prompt({sessionId,...})` resumes and prompts ANY
//     ordinary session, including a root/main session with no parent.
//   - `subagents.prompt({parentSessionId,childSessionId,...})` only accepts a
//     direct continuation child of a live parent Agent.
//   - `startActivation` creates a NEW child Agent - it is not a channel
//     between two existing ordinary sessions.
//
// The command channel is between two existing ordinary sessions (the overall
// commander and a project commander), so only the first applies.
//
// The host's own contract, from the extracted host package
// (@deepseek-ai/dsh-api-session-controller):
//
//   session/prompt request : {requestId, sessionId, mode:'queue', content:[{type:'text',text}]}
//   response               : {accepted: true}
//
// `accepted` means the host ADMITTED the prompt. It does NOT mean the target
// session finished thinking, and it never means the task was accepted. The
// delivery status vocabulary therefore stops at `accepted`; anything beyond
// that belongs to the execution and review dimensions, which are tracked
// separately by the command outcome observer.

/** Delivery outcome vocabulary. `accepted` is the strongest claim available. */
export const DELIVERY_STATUS = Object.freeze({
  CREATED: 'created',
  ACCEPTED: 'accepted',
  FAILED: 'failed',
  REJECTED: 'rejected',
  UNKNOWN: 'unknown',
})

function fail(code, status, message) {
  const error = new Error(message)
  error.code = code
  error.status = status
  return error
}

/**
 * Resolve the host's `sessionController` service without tripping cordis'
 * inject guard. A direct `ctx.sessionController` access throws when the
 * service is not declared for this plugin, so the registry is read instead.
 */
export function createSessionDelivery({lookup, timeoutMs = 30000} = {}) {
  const resolve = () => {
    if (typeof lookup !== 'function') return undefined
    let value
    try {
      value = lookup('sessionController')
    } catch {
      return undefined
    }
    return typeof value?.prompt === 'function' ? value : undefined
  }

  /**
   * Deliver one text payload to an ordinary session.
   *
   * The `requestId` MUST be the stable message id: the host deduplicates
   * prompts by requestId on a best-effort basis. This is NOT exactly-once;
   * unknown results must be reconciled, never automatically retried.
   *
   * Returns a delivery status. It never throws for a host rejection - the
   * caller records the failure against the message and keeps the ledger
   * truthful. It throws only for a programming error (missing arguments).
   */
  async function deliver({requestId, sessionId, text, signal = null, mode = 'queue', beforeDispatch, prepareDispatch} = {}) {
    if (typeof requestId !== 'string' || !requestId) {
      throw fail('DELIVERY_REQUEST_ID_REQUIRED', 400, '投递缺少 requestId')
    }
    if (typeof sessionId !== 'string' || !sessionId) {
      throw fail('DELIVERY_TARGET_REQUIRED', 400, '投递缺少目标会话')
    }
    if (typeof text !== 'string' || !text) {
      throw fail('DELIVERY_CONTENT_REQUIRED', 400, '投递缺少内容')
    }

    if (mode !== 'queue') throw fail('DELIVERY_MODE_INVALID', 400, '只支持 queue')
    const outcome = (status, failureCode = null, failureMessage = null) => ({
      status, accepted: status === 'accepted', failureCode, failureMessage,
    })
    if (signal?.aborted) return outcome('rejected', 'DELIVERY_ABORTED_BEFORE_DISPATCH', '调用前已取消')
    const controller = resolve()
    if (!controller) {
      return {
        status: DELIVERY_STATUS.REJECTED,
        failureCode: 'HOST_UNAVAILABLE',
        failureMessage: '宿主未提供 sessionController.prompt，无法向普通会话投递。',
        accepted: false,
      }
    }

    // The signal bounds our wait; host admission may continue after abort.
    const controllerSignal = new AbortController()
    let timedOut = false
    const forwardAbort = () => controllerSignal.abort(signal.reason)
    signal?.addEventListener('abort', forwardAbort, {once: true})
    const timer = setTimeout(() => { timedOut = true; controllerSignal.abort() }, timeoutMs)
    const composed = controllerSignal.signal
    let onAbort
    let invoked=false
    try {
      if (signal?.aborted) return outcome('rejected', 'DELIVERY_ABORTED_BEFORE_DISPATCH', '调用前已取消')
      const result = await Promise.race([
        Promise.resolve().then(async () => {
          if(composed.aborted)throw fail('DELIVERY_ABORTED_BEFORE_DISPATCH',409,'调用前已取消')
          // New async preparation returns a synchronous gate. Keep the legacy
          // beforeDispatch hook synchronous: awaiting it would open a new
          // microtask window after callers' final ownership/revision checks.
          const finalGate = prepareDispatch ? await prepareDispatch() : null
          finalGate?.()
          beforeDispatch?.()
          if(composed.aborted)throw fail('DELIVERY_ABORTED_BEFORE_DISPATCH',409,'调用前已取消')
          invoked=true
          return controller.prompt({
          requestId,
          sessionId,
          mode,
          content: [{type: 'text', text}],
          }, composed)
        }),
        new Promise((_, reject) => {
          onAbort = () => reject(new Error('delivery interrupted'))
          composed.addEventListener('abort', onAbort, {once: true})
        }),
      ])

      // The host answers `{accepted:true}` when it admitted the prompt.
      // Anything else is NOT a success and must not be reported as one.
      if (result?.accepted !== true) {
        return {
          status: DELIVERY_STATUS.UNKNOWN,
          failureCode: 'DELIVERY_NOT_ACCEPTED',
          failureMessage: '宿主未确认接收该投递。',
          accepted: false,
        }
      }
      return {
        status: DELIVERY_STATUS.ACCEPTED,
        failureCode: null,
        failureMessage: null,
        accepted: true,
      }
    } catch (error) {
      if(!invoked)return outcome('rejected',error.code??'DELIVERY_ABORTED_BEFORE_DISPATCH',error.message)
      // Timeout and caller abort have distinct reasons, but after invocation
      // neither proves admission did not happen.
      if (timedOut) {
        return {
          status: DELIVERY_STATUS.UNKNOWN,
          failureCode: 'DELIVERY_TIMEOUT',
          failureMessage: '投递超时，无法确认目标会话是否已收到。',
          accepted: false,
        }
      }
      if (composed.aborted) {
        return {
          status: DELIVERY_STATUS.UNKNOWN,
          failureCode: 'DELIVERY_ABORTED',
          failureMessage: '调用后取消，接收结果未知。',
          accepted: false,
        }
      }
      return {
        status: DELIVERY_STATUS.UNKNOWN,
        failureCode: 'DELIVERY_EXCEPTION',
        failureMessage: `宿主结果未知：${error?.message ?? String(error)}`,
        accepted: false,
      }
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', forwardAbort)
      if (onAbort) composed.removeEventListener('abort', onAbort)
    }
  }

  async function evidence({sessionId, requestId, signal}) {
    const host = resolve()
    if (typeof host?.inspect !== 'function') return null
    const inspected = await host.inspect(sessionId, signal)
    if (inspected?.meta?.id !== sessionId) return null
    for (const event of inspected.events ?? []) {
      const matches = event.type === 'agent/inbox/spliced'
        ? event.data?.inserted?.some(item => item.source?.rpcId === requestId)
        : event.type === 'user/message' && event.data?.source?.rpcId === requestId
      if (matches) return {sessionId, requestId, accepted: true, seq: event.seq ?? null, type: event.type}
    }
    return null
  }
  return {deliver, evidence, available: () => !!resolve()}
}
