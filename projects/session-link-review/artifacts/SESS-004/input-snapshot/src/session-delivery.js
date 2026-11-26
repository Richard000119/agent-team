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
   * prompts by requestId, so re-running a delivery with the same requestId
   * cannot make the target execute the same instruction twice. It must
   * therefore never be regenerated per attempt.
   *
   * Returns a delivery status. It never throws for a host rejection - the
   * caller records the failure against the message and keeps the ledger
   * truthful. It throws only for a programming error (missing arguments).
   */
  async function deliver({requestId, sessionId, text, signal = null, mode = 'queue'} = {}) {
    if (typeof requestId !== 'string' || !requestId) {
      throw fail('DELIVERY_REQUEST_ID_REQUIRED', 400, '投递缺少 requestId')
    }
    if (typeof sessionId !== 'string' || !sessionId) {
      throw fail('DELIVERY_TARGET_REQUIRED', 400, '投递缺少目标会话')
    }
    if (typeof text !== 'string' || !text) {
      throw fail('DELIVERY_CONTENT_REQUIRED', 400, '投递缺少内容')
    }

    const controller = resolve()
    if (!controller) {
      return {
        status: DELIVERY_STATUS.FAILED,
        failureCode: 'SESSION_CONTROLLER_UNAVAILABLE',
        failureMessage: '宿主未提供 sessionController.prompt，无法向普通会话投递。',
        accepted: false,
      }
    }

    // Compose the caller's signal with an internal deadline so a stuck host
    // call cannot hold the caller forever. The composed signal is the one
    // handed to the host, so BOTH paths actually cancel the delivery.
    const deadline = AbortSignal.timeout(timeoutMs)
    const composed = signal ? AbortSignal.any([signal, deadline]) : deadline

    let timer
    try {
      const result = await Promise.race([
        controller.prompt({
          requestId,
          sessionId,
          mode,
          content: [{type: 'text', text}],
        }, composed),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('delivery timeout')), timeoutMs)
        }),
      ]).finally(() => clearTimeout(timer))

      // The host answers `{accepted:true}` when it admitted the prompt.
      // Anything else is NOT a success and must not be reported as one.
      if (result?.accepted !== true) {
        return {
          status: DELIVERY_STATUS.FAILED,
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
      // A timeout and a caller abort are DIFFERENT outcomes and must stay
      // distinguishable. A timeout leaves it genuinely unknown whether the
      // target received the message; a caller abort is a known cancellation.
      const aborted = composed.aborted
      const timedOut = !signal?.aborted && aborted
      if (timedOut) {
        return {
          status: DELIVERY_STATUS.UNKNOWN,
          failureCode: 'DELIVERY_TIMEOUT',
          failureMessage: '投递超时，无法确认目标会话是否已收到。',
          accepted: false,
        }
      }
      if (aborted) {
        return {
          status: DELIVERY_STATUS.FAILED,
          failureCode: 'DELIVERY_ABORTED',
          failureMessage: '投递已取消。',
          accepted: false,
        }
      }
      return {
        status: DELIVERY_STATUS.FAILED,
        failureCode: 'DELIVERY_REJECTED',
        failureMessage: `宿主拒绝投递：${error?.message ?? String(error)}`,
        accepted: false,
      }
    }
  }

  return {deliver, available: () => !!resolve()}
}
