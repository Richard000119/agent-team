// The report envelope must carry the child's real words, and must say so when it has none.
// These assertions pin the three failures that matter: a fabricated conclusion, a silent
// truncation, and a report that does not name its source.
import test from 'node:test'
import assert from 'node:assert/strict'
import { lastAssistantText } from '../src/core.js'
import { reportText, REPORT_LIMIT } from '../src/report-text.js'

const dispatch = { dispatchId: 'd-1', role: 'project-commander', childId: 'session-child-1', taskId: 'T-001' }
const preview = { taskRef: { taskId: 'T-001' } }

test('forwards the child body verbatim inside a labelled envelope', () => {
  const body = '【结论】把 T-001 的读取接口改完了。\n【证据路径】projects/demo/artifacts/T-001/'
  const text = reportText(dispatch, preview, body)
  assert.match(text, /^\[报告\] T-001 · project-commander · 已处理完\n/)
  assert.ok(text.includes(body), 'body must appear unchanged')
  assert.ok(text.includes('session-child-1'), 'source session must be named')
  assert.ok(text.includes('自动转交'))
})

test('never invents a conclusion when the child left no readable text', () => {
  const text = reportText(dispatch, preview, '   \n  ')
  assert.ok(text.includes('没有留下可读的最终回复'))
  assert.ok(!text.includes('已完成'))
})

test('truncates long bodies with an explicit marker instead of silently cutting', () => {
  const body = 'x'.repeat(REPORT_LIMIT + 25)
  const text = reportText(dispatch, preview, body)
  assert.ok(text.includes(`已截断，原文 ${body.length} 字`))
  assert.ok(!text.includes('x'.repeat(REPORT_LIMIT + 1)))
})

test('auto targets are reported as 项目指挥官 without a role string', () => {
  const text = reportText({ ...dispatch, role: null, target: { kind: 'auto' } }, preview, 'ok')
  assert.match(text, /^\[报告\] T-001 · 项目指挥官 · 已处理完\n/)
})

test('lastAssistantText reads the last assistant message, text parts only', () => {
  const events = [
    { type: 'assistant/message', data: { content: [{ type: 'text', text: '第一段' }] } },
    { type: 'turn/end' },
    { type: 'assistant/message', data: { content: [{ type: 'tool_call', id: 'x' }, { type: 'text', text: '最终结论 A' }] } }
  ]
  assert.equal(lastAssistantText(events), '最终结论 A')
  assert.equal(lastAssistantText([]), '')
  assert.equal(lastAssistantText([{ type: 'assistant/message', data: { content: [{ type: 'tool_call', id: 'x' }] } }]), '')
})

test('lastAssistantText keeps the tail when the limit is smaller than the message', () => {
  assert.equal(lastAssistantText([{ type: 'assistant/message', data: { content: 'abcdefghij' } }], 4), 'ghij')
})
