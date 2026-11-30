import { spawn } from 'node:child_process'
import { realpath } from 'node:fs/promises'
import { resolve, normalize } from 'node:path'

export function fail(message, status = 400, code) {
  const error = Object.assign(new Error(message), { status })
  // WB-NEXT-005 (c6): rejection paths may carry a stable machine code beside
  // the human message. Existing callers keep the message+status unchanged.
  if (typeof code === 'string' && code) error.code = code
  return error
}
export function text(value, name, limit = 4000) {
  if (typeof value !== 'string' || !value.trim() || value.length > limit) throw fail(`${name}不能为空，且不能超过 ${limit} 字符`)
  return value.trim()
}
export function samePath(a, b) {
  const clean = x => normalize(resolve(x)).replace(/[\\/]+$/, '')
  return process.platform === 'win32' ? clean(a).toLowerCase() === clean(b).toLowerCase() : clean(a) === clean(b)
}
// Callers must verify workspace registry membership before using a summary
// without cwd. A published directory must match the canonical workspace root.
export async function sessionDirectoryMatches(cwd, canonicalRoot) {
  if (cwd === undefined) return true
  if (typeof cwd !== 'string' || !cwd.trim()) return false
  try { return samePath(await realpath(cwd), canonicalRoot) }
  catch { return false }
}

// Canonical path comparison.
//
// `samePath` compares resolved STRINGS. On Windows that is not enough: the
// same directory can be spelled two ways — the long form
// ("C:\Users\Administrator\AppData\Local\Temp") and the 8.3 short form
// ("C:\Users\ADMINI~1\AppData\Local\Temp") — and `resolve()` does not expand
// the short form. Any check that mixed a short path with a realpath therefore
// reported "different directories".
//
// That was not a theoretical problem: the tracker-workspace check compares the
// workspace the host registered (which can be the short form) against the
// realpath of the configured root. When they differed in spelling the snapshot
// silently answered `{projects: [], tracker: false}` — the workbench showed an
// EMPTY task list instead of an error, and the acceptance route refused every
// decision with "task does not exist".
//
// This resolves BOTH sides to their canonical form before comparing.
//
// It must call `realpath` on BOTH sides. Comparing the raw strings is not
// enough, and `resolve()`/`normalize()` do NOT expand an 8.3 short name —
// `C:\Users\ADMINI~1\AppData\Local\Temp` and
// `C:\Users\Administrator\AppData\Local\Temp` are the same directory but
// different strings. An earlier version of this function compared the raw
// strings, which silently broke the tracker-workspace check again: the
// snapshot answered `{projects: [], tracker: false}`, the workbench showed
// an EMPTY task list instead of an error, and the acceptance route refused
// every decision with "task does not exist".
export async function sameRealPath(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false
  const canonical = async value => {
    try { return await realpath(value) }
    catch { return resolve(value) }
  }
  return samePath(await canonical(a), await canonical(b))
}
export async function resolveWorkspace(registry, id, configuredRoot) {
  const root = await realpath(configuredRoot)
  const workspace = registry.get(text(id, 'workspaceId', 200))
  if (!workspace || !await sameRealPath(workspace.path, root)) throw fail('本版仅管理已授权的当前工作区；请切换回团队项目目录。', 403)
  return { id: workspace.id, title: workspace.title, path: root }
}
// Any workspace the host has registered. Used by the control plane (agent
// listing, message/interrupt delivery, model dispatch): those actions belong to
// the workspace the operator selected, not only to the configured tracker root.
// Task-ledger operations keep using resolveWorkspace above.
export async function resolveAnyWorkspace(registry, id) {
  const workspace = registry.get(text(id, 'workspaceId', 200))
  if (!workspace) throw fail('未知工作区；请先在 DSH 中打开该工作区。', 403)
  return { id: workspace.id, title: workspace.title, path: await realpath(workspace.path) }
}
export async function readBody(request) {
  const reader = request.body?.getReader()
  if (!reader) throw fail('需要 JSON 请求正文')
  const chunks = []; let size = 0
  try {
    while (true) {
      const {done,value} = await reader.read(); if (done) break
      size += value.length
      if (size > 1000000) { await reader.cancel(); throw fail('请求超过大小限制', 413) }
      chunks.push(value)
    }
  } finally { reader.releaseLock() }
  let body
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { throw fail('JSON 格式不正确') }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw fail('请求必须为 JSON 对象')
  return body
}
export function runBridge(python, bridge, workspace, payload) {
  // WB-NEXT-005 (c6 §4, observation A): a missing python used to reach
  // spawn(undefined) and surface as a raw 500 TypeError. Validate BEFORE
  // spawn and report the structured capability error; never fall back to
  // writing the control root.
  if (typeof python !== 'string' || !python.trim()) {
    return Promise.reject(fail('Python 未配置或不可用；无法执行任务工具。', 503, 'PYTHON_UNAVAILABLE'))
  }
  return new Promise((resolveResult, reject) => {
    let child
    try {
      child = spawn(python, ['-X','utf8', bridge, '--workspace', workspace], {shell:false, windowsHide:true, stdio:['pipe','pipe','pipe'], env:{...process.env,PYTHONUTF8:'1'}})
    } catch (error) {
      return reject(fail(`Python 启动失败：${error.message}`, 503, 'PYTHON_UNAVAILABLE'))
    }
    const out = []; const err = []; let size = 0; let settled = false; let timer
    const done = (error, result) => { if (settled) return; settled = true; clearTimeout(timer); error ? reject(error) : resolveResult(result) }
    timer = setTimeout(() => { child.kill(); done(fail('任务工具超时；请核对状态后再重试，不要重复提交。', 504)) }, 30000)
    child.on('error', error => done(fail(`Python 启动失败：${error.message}`, 503, 'PYTHON_UNAVAILABLE')))
    child.stdin.on('error', error => done(fail(`任务工具输入失败：${error.message}`, 503)))
    child.stdout.on('data', chunk => { size += chunk.length; if (size > 12000000) { child.kill(); done(fail('工作区快照过大，请使用 CLI 检查。', 413)) } else out.push(chunk) })
    child.stderr.on('data', chunk => { if (err.reduce((n,x)=>n+x.length,0) < 50000) err.push(chunk) })
    child.on('close', code => {
      try {
        const result = JSON.parse(Buffer.concat(out).toString('utf8'))
        if (code !== 0 || !result.ok) return done(fail(result.error || result.output || `任务工具退出 ${code}`, 400))
        done(null, result)
      } catch (error) { done(fail(`任务工具未返回有效结果（退出 ${code}）：${Buffer.concat(err).toString('utf8').slice(0,1000)}`, 500)) }
    })
    child.stdin.end(JSON.stringify(payload))
  })
}
// The last thing the assistant said in a session, from either a live snapshot or a
// persisted event list. Commanders report with this text, so it must be the same
// extraction the workbench shows; nothing here may invent content.
function extractAssistantMessageText(event) {
  if (event?.type !== 'assistant/message') return ''
  const content = event.data?.content ?? event.data?.message?.content
  return typeof content === 'string' ? content : Array.isArray(content)
    ? content.filter(part => part && part.type === 'text' && typeof part.text === 'string').map(part => part.text).join('\n')
    : ''
}
export function lastAssistantText(events, limit = 2000) {
  const list = Array.isArray(events) ? events : []
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const messageText = extractAssistantMessageText(list[i])
    if (messageText.trim()) return messageText.trimEnd().slice(-Math.max(1, limit))
  }
  return ''
}
// Collect the last several assistant replies in chronological order so structured
// verdict parsers are not blinded when an audit session handles interleaved turns.
export function recentAssistantText(events, limit = 18000, maxMessages = 8) {
  const list = Array.isArray(events) ? events : []
  const picked = []
  for (let i = list.length - 1; i >= 0 && picked.length < Math.max(1, maxMessages); i -= 1) {
    const messageText = extractAssistantMessageText(list[i]).trim()
    if (messageText) picked.push(messageText)
  }
  if (!picked.length) return ''
  const joined = picked.reverse().join('\n\n---\n\n')
  return joined.length > Math.max(1, limit) ? joined.slice(-Math.max(1, limit)) : joined
}
export function sessionView(session) {
  if (!session) return { activity:'inactive', lastText:'', lastEventTime:null }
  const events = session.snapshotEvents?.() ?? []
  const last = events.at(-1)
  let running = false
  const lastText = lastAssistantText(events, 2000)
  for (let i=events.length-1; i>=0; i--) {
    if (events[i].type === 'turn/end') break
    if (events[i].type === 'turn/start') { running = true; break }
  }
  return {activity:running ? 'running':'idle', lastText, lastEventTime:last?.at ?? last?.time ?? null}
}
