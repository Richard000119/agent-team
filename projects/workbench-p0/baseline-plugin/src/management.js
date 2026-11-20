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

export function projectHealth(project, ledger) {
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
  return { dimensions: [
    { key:'task', label:'任务健康', status:blocked || review ? 'attention' : ledger && !ledgerPartial ? 'observed' : 'unknown', reason:ledger ? `账本可见任务：${blocked} 个阻塞，${review} 个待验收${ledgerPartial ? '；账本读取不完整' : ''}` : '未读取任务账本', source:ledger ? 'ledger' : 'unknown' },
    { key:'execution', label:'执行健康', status:toolErrors ? 'attention' : sessions.some(session => session.loaded) ? 'observed' : 'unknown', reason:toolErrors ? `最近可见事件包含 ${toolErrors} 条工具协议错误；不代表项目执行失败` : '最近可见事件未发现工具协议错误；不代表执行成功', source:sessions.some(session => session.loaded || session.recent?.length) ? 'observation' : 'unknown' },
    { key:'collaboration', label:'协作健康', status:'unknown', reason:'尚无明确的协作审核来源，不能推断协作状况', source:'unknown' },
    { key:'data', label:'数据健康', status:partial ? 'attention' : project.summary ? 'observed' : 'unknown', reason:partial ? '观察或账本读取存在错误/partial，未载入会话不覆盖执行详情' : project.summary ? '本次可见数据读取完成；仅覆盖已载入会话' : '本次观察不可用', source:partial && ledgerPartial ? 'observation/ledger' : project.summary || partial ? 'observation' : 'unknown' },
    { key:'delivery', label:'交付健康', status:reviews.length ? rejected ? 'attention' : 'observed' : 'unknown', reason:reviews.length ? `账本中 ${reviews.length} 条带审核人和时间的审核记录，${rejected} 条退回；不推断测试结果` : '暂无带审核人和时间的交付审核记录', source:reviews.length ? 'ledger:task.review' : 'unknown' },
  ] }
}
