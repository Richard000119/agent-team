// 批次下发草稿：多行原格式保留 + 解析失败保稿（BT-P1-01 AC-2）。
//
// 草稿是操作者手写或粘贴的多行文本，按「### 目标编号」分段。这里只做两件事：
//   1. 编辑时逐字节保留原文：不 trim、不折叠空行、不改写换行符与行尾空格；
//   2. 解析失败时保留草稿原文，只回一条错误说明（单条字符串，不是错误列表）。
// 解析与状态推进都是纯函数，与 DOM 无关，测试直接对判据，不依赖浏览器。

/**
 * 草稿正文里的分段标题：三个井号 + 目标编号，编号后只允许空白。
 * 允许行尾的 \r：Windows 剪贴板里的草稿是 CRLF，换行符要原样留在正文里，
 * 但分段标题本身必须认得出来（否则 CRLF 草稿整份都解析不了）。
 */
const HEADER = /^###[ \t]+(\S+)[ \t]*\r?$/

/** 草稿原文：只接受字符串，其他一律按空草稿处理，绝不擅自 String() 掉 null/undefined 的语义。 */
export function batchDraftText(value) {
  return typeof value === 'string' ? value : ''
}

/**
 * 生成草稿模板：每个可见目标一段，段正文是一行占位说明。
 * 生成结果可以直接被 batchDraftParse 解析回同样的目标清单（往返一致）。
 */
export function batchDraftTemplate(targets) {
  const rows = Array.isArray(targets) ? targets : []
  const blocks = []
  for (const row of rows) {
    const targetId = typeof row === 'string' ? row.trim() : batchDraftText(row?.targetId).trim()
    if (!targetId) continue
    const displayName = typeof row === 'object' && row ? batchDraftText(row.displayName).trim() : ''
    const body = typeof row === 'object' && row && typeof row.template === 'string' && row.template.trim()
      ? row.template
      : `（在这里写目标 ${targetId} 的指令正文，可多行）`
    blocks.push(`### ${targetId}${displayName ? `\n${displayName}` : ''}\n${body}`)
  }
  return blocks.join('\n\n')
}

/** 分段标题里的目标编号；不是标题返回 null，是标题但没有编号返回空串（由调用方报错）。 */
function headerOf(line) {
  if (!/^###/.test(line)) return null
  const match = HEADER.exec(line)
  return match ? match[1] : ''
}

/**
 * 解析草稿。
 * @param {string} text 草稿原文
 * @param {Iterable<string>|null} knownTargetIds 允许的目标编号；null 表示不校验目标范围
 * @returns {{ok:true,draft:string,blocks:Array<{targetId:string,text:string}>}|{ok:false,draft:string,error:string}}
 */
export function batchDraftParse(text, knownTargetIds = null) {
  const draft = batchDraftText(text)
  const reject = error => ({ ok: false, draft, error })
  if (!draft.trim()) return reject('草稿为空：先用「生成模板」按「### 目标编号」分段写指令。')

  const known = knownTargetIds === null || knownTargetIds === undefined
    ? null
    : new Set([...knownTargetIds].map(id => batchDraftText(id).trim()).filter(Boolean))

  const lines = draft.split('\n')
  const blocks = []
  const seen = new Set()
  let current = null
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const header = headerOf(line)
    if (header === '') return reject(`第 ${index + 1} 行的分段标题缺少目标编号：应写成「### 目标编号」。`)
    if (header !== null) {
      if (seen.has(header)) return reject(`目标 ${header} 出现了多段：每个目标只保留一段指令。`)
      if (known && !known.has(header)) return reject(`目标 ${header} 不在本批次可见目标内，请核对编号。`)
      seen.add(header)
      current = { targetId: header, lines: [] }
      blocks.push(current)
      continue
    }
    if (!current) {
      if (line.trim()) return reject(`第 ${index + 1} 行不属于任何目标分段：每段指令前要有「### 目标编号」。`)
      continue
    }
    current.lines.push(line)
  }

  if (!blocks.length) return reject('草稿里没有分段：每段指令前要有「### 目标编号」。')
  const parsed = []
  for (const block of blocks) {
    // 只裁掉分段之间的分隔空行；分段内部的缩进、空行和行尾空格原样保留。
    const body = [...block.lines]
    while (body.length && !body[0].trim()) body.shift()
    while (body.length && !body[body.length - 1].trim()) body.pop()
    if (!body.length) return reject(`目标 ${block.targetId} 的分段没有指令正文。`)
    parsed.push({ targetId: block.targetId, text: body.join('\n') })
  }
  return { ok: true, draft, blocks: parsed }
}

/** 新建草稿状态：原文、单条错误、上次解析出的分段。 */
export function batchDraftState(text = '') {
  return { text: batchDraftText(text), error: '', blocks: null }
}

/** 编辑：保留操作者输入的原文（不 trim、不折叠），并清掉上一次的提示。 */
export function nextBatchDraft(state, text) {
  return { text: batchDraftText(text), error: '', blocks: state?.blocks ?? null }
}

/**
 * 应用解析结果：成功则记住分段并清错误；失败则**原文不动**，只写一条错误。
 * 这是 AC-2「解析失败保稿」的可执行判据。
 */
export function applyBatchDraftResult(state, result) {
  const text = state?.text ?? ''
  if (result?.ok) return { text, error: '', blocks: result.blocks }
  return { text, error: batchDraftText(result?.error), blocks: state?.blocks ?? null }
}

/** 草稿在本机的存储键：同一工作区同一批次一条草稿。 */
export function batchDraftKey(workspaceId, batchId) {
  return `dsh-agent-team.batch-draft.v1:${JSON.stringify([batchDraftText(workspaceId), batchDraftText(batchId)])}`
}
