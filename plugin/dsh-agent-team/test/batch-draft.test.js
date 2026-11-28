import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  applyBatchDraftResult,
  batchDraftKey,
  batchDraftParse,
  batchDraftState,
  batchDraftTemplate,
  batchDraftText,
  nextBatchDraft,
} from '../src/batch-draft.js'

// BT-P1-01 AC-2：多行草稿按原格式保留，解析失败保稿并显示一次错误。
// 判据全部打在纯函数上：浏览器里的 textarea 只是把这些函数接起来。

const TARGETS = [
  { targetId: 'ws-a', displayName: '共享工作区 A' },
  { targetId: 'ws-b' },
]

test('模板按「### 目标编号」分段，能解析回同一批目标', () => {
  const template = batchDraftTemplate(TARGETS)
  assert.equal(template.split('\n### ').length, 2)
  assert.ok(template.startsWith('### ws-a\n共享工作区 A\n'))
  assert.ok(template.includes('\n\n### ws-b\n'))

  const parsed = batchDraftParse(template, ['ws-a', 'ws-b'])
  assert.equal(parsed.ok, true, parsed.error)
  assert.deepEqual(parsed.blocks.map(block => block.targetId), ['ws-a', 'ws-b'])
  // 模板正文就是可编辑的占位指令，不是空段。
  assert.ok(parsed.blocks[0].text.includes('ws-a'))
})

test('模板跳过空编号，字符串目标也可用', () => {
  const template = batchDraftTemplate([' ws-1 ', '', null, { targetId: '' }])
  assert.equal(template, '### ws-1\n（在这里写目标 ws-1 的指令正文，可多行）')
})

test('模板接受自定义正文并逐字保留缩进与空行', () => {
  const body = '第一行\n  缩进行\n\n尾行'
  const template = batchDraftTemplate([{ targetId: 'ws-x', template: body }])
  assert.equal(template, `### ws-x\n${body}`)
  const parsed = batchDraftParse(template)
  assert.equal(parsed.blocks[0].text, body)
})

test('解析逐字节保留分段正文：\\r\\n、行尾空格、段内空行都不动', () => {
  const text = '### ws-a\r\n  缩进  \r\n\r\n\t制表\r\n\r\n### ws-b\r\n结尾有空格 \r\n'
  const parsed = batchDraftParse(text)
  assert.equal(parsed.ok, true, parsed.error)
  // 换行符不被改写：\r 仍挂在每行末尾。
  assert.equal(parsed.blocks[0].text, '  缩进  \r\n\r\n\t制表\r')
  // 分段之间的分隔空行被裁掉，但正文最后一行本身的 \r 保留。
  assert.equal(parsed.blocks[1].text, '结尾有空格 \r')
  assert.equal(parsed.draft, text, '解析结果带回原文，调用方无需另存')
})

test('段首段尾的空行被裁掉，段内空行保留', () => {
  const parsed = batchDraftParse('### ws-a\n\n\n  正文一\n\n正文二\n\n\n### ws-b\n正文\n\n')
  assert.equal(parsed.blocks[0].text, '  正文一\n\n正文二')
  assert.equal(parsed.blocks[1].text, '正文')
})

test('空草稿与纯空白草稿给出同一条提示', () => {
  assert.equal(batchDraftParse('').error, '草稿为空：先用「生成模板」按「### 目标编号」分段写指令。')
  assert.equal(batchDraftParse('   \n\n\t\n').error, '草稿为空：先用「生成模板」按「### 目标编号」分段写指令。')
  assert.equal(batchDraftParse(undefined).ok, false)
  assert.equal(batchDraftText(null), '')
  assert.equal(batchDraftText(42), '')
})

test('缺编号的标题按行号报错', () => {
  const parsed = batchDraftParse('### ws-a\n正文\n###\n正文\n')
  assert.equal(parsed.ok, false)
  assert.equal(parsed.error, '第 3 行的分段标题缺少目标编号：应写成「### 目标编号」。')
})

test('标题前的散行按行号报错', () => {
  const parsed = batchDraftParse('\n前言\n### ws-a\n正文\n')
  assert.equal(parsed.error, '第 2 行不属于任何目标分段：每段指令前要有「### 目标编号」。')
  // 只有空行在前时不算散行。
  assert.equal(batchDraftParse('\n\n### ws-a\n正文\n').ok, true)
})

test('重复目标、越界目标、空正文分别报错', () => {
  assert.equal(batchDraftParse('### ws-a\n一\n### ws-a\n二\n').error,
    '目标 ws-a 出现了多段：每个目标只保留一段指令。')
  assert.equal(batchDraftParse('### ws-z\n正文\n', ['ws-a']).error,
    '目标 ws-z 不在本批次可见目标内，请核对编号。')
  // knownTargetIds 为 null 时不校验目标范围。
  assert.equal(batchDraftParse('### ws-z\n正文\n').ok, true)
  assert.equal(batchDraftParse('### ws-a\n\n   \n').error, '目标 ws-a 的分段没有指令正文。')
})

test('没有分段的草稿单独报错', () => {
  assert.equal(batchDraftParse('就是一段没有标题的指令\n第二行\n').error,
    '第 1 行不属于任何目标分段：每段指令前要有「### 目标编号」。')
})

test('解析失败时草稿原文不动，只多一条错误', () => {
  const text = '### ws-a\n正文\n### ws-a\n重复\n'
  const state = batchDraftState(text)
  const next = applyBatchDraftResult(state, batchDraftParse(text))
  assert.equal(next.text, text)
  assert.equal(next.error, '目标 ws-a 出现了多段：每个目标只保留一段指令。')
  assert.equal(next.blocks, null)
})

test('解析成功清掉错误并记住分段', () => {
  const state = applyBatchDraftResult(batchDraftState('### ws-a\n正文\n'), batchDraftParse('### ws-a\n正文\n'))
  assert.equal(state.error, '')
  assert.deepEqual(state.blocks, [{ targetId: 'ws-a', text: '正文' }])
})

test('编辑只换原文并清提示，不提前改写内容', () => {
  const initial = batchDraftState()
  assert.deepEqual(initial, { text: '', error: '', blocks: null })
  const typed = nextBatchDraft({ ...initial, error: '上一条错误' }, '  ### ws-a  \n  正文  ')
  assert.deepEqual(typed, { text: '  ### ws-a  \n  正文  ', error: '', blocks: null })
  assert.equal(nextBatchDraft(initial, null).text, '')
})

test('解析成功后再失败：错误只有一条，原文仍是最后一次输入', () => {
  const good = applyBatchDraftResult(batchDraftState(), batchDraftParse('### ws-a\n正文\n'))
  const edited = nextBatchDraft(good, '### ws-a\n正文\n###\n')
  assert.equal(edited.error, '')
  assert.deepEqual(edited.blocks, good.blocks, '编辑期间保留上一次解析结果')
  const failed = applyBatchDraftResult(edited, batchDraftParse(edited.text))
  assert.equal(failed.text, edited.text)
  assert.equal(failed.error.split('\n').length, 1)
  assert.equal(failed.blocks, good.blocks, '失败不改上一次的解析结果')
})

test('存储键按工作区与批次区分，且稳定可重复', () => {
  const key = batchDraftKey('ws-a', 'b-1')
  assert.equal(key, 'dsh-agent-team.batch-draft.v1:["ws-a","b-1"]')
  assert.equal(batchDraftKey('ws-a', 'b-1'), key)
  assert.notEqual(batchDraftKey('ws-b', 'b-1'), key)
  assert.notEqual(batchDraftKey('ws-a', 'b-2'), key)
  assert.equal(batchDraftKey(undefined, null), 'dsh-agent-team.batch-draft.v1:["",""]')
})
