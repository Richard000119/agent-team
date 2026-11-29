// BU-02 regression: tool/call + tool/result pairing, adjacent-run merge, text
// window flags, and copy-on-write observations (the cache must never hand the
// same `limitations` array to two callers).
import test from 'node:test'
import assert from 'node:assert/strict'
import { summarizeSession, observeWorkspace } from '../src/observe.js'

const t = i => new Date(Date.parse('2026-11-29T22:00:00Z') + i * 1000).toISOString()
const message = (id, name, text) => ({ message: { content: [{ type: 'text', text }, { type: 'tool-call', id, name }] } })
const result = (callId, text) => ({ message: { content: [{ type: 'text', text }], source: { callId } } })

// Same 12-event window BU-01 measured: 4 calls (3 of them adjacent same-name) + 4 results.
function sampleEvents() {
  return [
    { seq: 1, time: t(1), type: 'turn/start', data: {} },
    { seq: 2, time: t(2), type: 'assistant/message', data: message('call-1', 'pwsh', '开始排查看板渲染') },
    { seq: 3, time: t(3), type: 'tool/call', data: { callId: 'call-1', name: 'pwsh', args: { cmd: 'Get-Content', path: 'D:/logs/app.log' } } },
    { seq: 4, time: t(4), type: 'tool/result', data: result('call-1', '第一行\n第二行\n' + 'z'.repeat(4000)) },
    { seq: 5, time: t(5), type: 'tool/call', data: { callId: 'call-2', name: 'read', args: { file: 'a.js' } } },
    { seq: 6, time: t(6), type: 'tool/result', data: result('call-2', 'read ok') },
    { seq: 7, time: t(7), type: 'tool/call', data: { callId: 'call-3', name: 'read', args: { file: 'b.js' } } },
    { seq: 8, time: t(8), type: 'tool/result', data: result('call-3', 'read ok 2') },
    { seq: 9, time: t(9), type: 'tool/call', data: { callId: 'call-4', name: 'grep', args: { pattern: 'atw-event' } } },
    { seq: 10, time: t(10), type: 'tool/result', data: result('call-4', 'hit 1\nhit 2') },
    { seq: 11, time: t(11), type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '继续复核长参数' }] } } },
    { seq: 12, time: t(12), type: 'turn/end', data: {} },
  ]
}
const session = events => ({ snapshotEvents: () => events, isOwnSeq: () => true })

test('call chain pairs tool/call with tool/result and merges adjacent same-name runs (12 → 8 → 7)', () => {
  const row = summarizeSession(session(sampleEvents()), 'running')
  assert.equal(row.recent.length, 12, 'the flat compatibility window keeps 12 raw events')
  const paired = row.recentGroups.length
  const flatCalls = row.recentGroups.reduce((sum, group) => sum + (group.kind === 'tool-run' ? group.items.length : 1), 0)
  assert.equal(flatCalls, 8, 'four calls plus four non-tool events after pairing')
  assert.equal(paired, 7, 'the two adjacent read calls fold into one run')
  assert.deepEqual(row.recentGroups.map(group => group.kind === 'tool-run' ? `${group.name}×${group.count}` : `${group.kind}:${group.name || group.type}`),
    ['event:turn/start', 'event:assistant/message', 'tool:pwsh', 'read×2', 'tool:grep', 'event:assistant/message', 'event:turn/end'])
  const pwsh = row.recentGroups.find(group => group.kind === 'tool')
  assert.equal(pwsh.error, false)
  assert.equal(pwsh.pending, false)
  assert.equal(pwsh.duration, 1000, 'call/result timestamps give the duration')
  assert.match(pwsh.argsText, /Get-Content/, 'tool arguments stay on a separate channel')
  assert.equal(pwsh.text.length, 2000, 'the paired output is the 2000-char data window')
  assert.ok(pwsh.text.endsWith('zzz'), 'the window keeps the tail of the result')
  assert.equal(pwsh.key, 'tool-call-1-3', 'entries carry a stable key')
})

test('the 2000-char data window is reported instead of silently dropping the head', () => {
  const row = summarizeSession(session(sampleEvents()), 'running')
  const pwsh = row.recentGroups.find(group => group.kind === 'tool')
  assert.equal(pwsh.truncated, true)
  assert.ok(pwsh.chars > 2000, `original length must survive: ${pwsh.chars}`)
  assert.equal(pwsh.text.length, 2000)
  const again = summarizeSession(session(sampleEvents()), 'running')
  assert.equal(again.recentGroups.length, row.recentGroups.length)
})

test('a result without its call in the window stays visible as an orphan entry', () => {
  const events = [
    { seq: 1, time: t(1), type: 'tool/result', data: result('call-9', '孤儿输出') },
    { seq: 2, time: t(2), type: 'turn/end', data: {} },
  ]
  const row = summarizeSession(session(events), 'running')
  assert.equal(row.recentGroups.length, 2)
  assert.equal(row.recentGroups[0].kind, 'tool-result')
  assert.equal(row.recentGroups[0].text, '孤儿输出')
})

test('cached observations hand every caller its own copies (no shared limitations array)', async () => {
  const events = sampleEvents()
  const live = { seq: 1, header: { cwd: 'root' }, snapshotEvents: () => events }
  const ctx = {
    workspaceRegistry: { get: () => ({ sessionIds: ['live'] }) },
    sessions: { get: () => live },
    get: name => name === 'agents' ? { get: () => ({ status: 'running' }) } : undefined,
  }
  const first = await observeWorkspace(ctx, { id: 'w' })
  const second = await observeWorkspace(ctx, { id: 'w' })
  assert.equal(first.sessions[0].recentGroups.length, 7)
  assert.notEqual(first.sessions[0].execution.limitations, second.sessions[0].execution.limitations)
  assert.notEqual(first.sessions[0].recentGroups, second.sessions[0].recentGroups)
  // A downstream writer mutates its own copy only; the cache and the next round
  // must be unaffected.
  first.sessions[0].execution.limitations.push('【写者追加】')
  first.sessions[0].recentGroups[0].text = '被改写'
  const third = await observeWorkspace(ctx, { id: 'w' })
  assert.deepEqual(third.sessions[0].execution.limitations.length, 2)
  assert.equal(third.sessions[0].recentGroups[0].text, '')
})
