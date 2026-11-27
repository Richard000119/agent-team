// The report a finished child session sends back to the overall commander.
//
// A receipt says "it finished"; a report says what it finished with. The body is the last
// assistant message of the dispatched session, forwarded verbatim inside a labelled
// envelope. Nothing here rewrites, summarises or invents content: if the child left no
// readable text, the report says so instead of fabricating a conclusion.
export const REPORT_LIMIT = 4000

export function reportText(dispatch, preview, body, options = {}) {
  const taskId = String(preview?.taskRef?.taskId ?? dispatch?.taskId ?? '?')
  const role = dispatch?.role ? String(dispatch.role) : (dispatch?.target?.kind === 'auto' ? '项目指挥官' : '执行会话')
  const limit = Number.isSafeInteger(options.limit) ? options.limit : REPORT_LIMIT
  const source = dispatch?.childId ?? dispatch?.sessionId ?? null
  const head = `[报告] ${taskId} · ${role} · 已处理完`
  const footer = `${source ? `（来源会话 ${source}；` : '（'}这条报告由团队指挥台在子会话结束后自动转交，不代表你已收到确认）`
  const trimmed = String(body ?? '').replace(/\r\n/g, '\n').trim()
  if (!trimmed) return `${head}\n（子会话没有留下可读的最终回复；请到任务看板与档案核对证据。）\n${footer}`
  const shown = trimmed.length > limit ? `${trimmed.slice(0, limit)}\n…（已截断，原文 ${trimmed.length} 字）` : trimmed
  return `${head}\n${shown}\n${footer}`
}
