import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DELIVERY_STATUS } from '../src/session-delivery.js'

// P0-1 契约漂移守门。
//
// 契约（docs/batch-traceability-contract.md）一旦冻结，实现就只能新增可选字段；
// 字段改名、枚举收敛、目录约定遗漏都会让「按契约查得到的记录」对不上实际记录。
// 这里把契约里能被机器核对的四件事逐项比对，防止文档与实现各说各话：
//   1. Dispatch 的冻结字段名仍出现在实现里；
//   2. taskIdentity 的键集合与实现默认值一致；
//   3. 文档的 dispatchStatus 枚举覆盖真实投递状态词表；
//   4. 目录约定里 tracker 侧的两个目录确实会被创建。
const PLUGIN = resolve(import.meta.dirname, '..')
const DOC = readFileSync(join(PLUGIN, 'docs', 'batch-traceability-contract.md'), 'utf8')
const DISPATCH_SRC = readFileSync(join(PLUGIN, 'src', 'task-dispatch-service.js'), 'utf8')
const MANAGER_SRC = readFileSync(join(PLUGIN, 'src', 'manager-store.js'), 'utf8')
const TRACKER_SRC = readFileSync(join(PLUGIN, '..', '..', 'agent_team.py'), 'utf8')

// 取出文档里某个表格行中所有反引号包起来的值（支持 a | b 形式）。
function rowValues(label) {
  for (const line of DOC.split('\n')) {
    if (!line.startsWith('|') || !line.includes('`' + label + '`')) continue
    const cells = line.split('|').slice(1, -1).map(cell => cell.trim())
    if (cells.length < 3) continue
    return cells.flatMap(cell => [...cell.matchAll(/`([^`]+)`/g)].map(m => m[1]))
  }
  return null
}

test('contract: frozen Dispatch field names still exist in the implementation', () => {
  const line = DOC.split('\n').find(row => row.includes('现有字段（**已冻结，不改名**）'))
  assert.ok(line, 'the contract must state the frozen Dispatch field list')
  const fields = [...line.matchAll(/`([^`]+)`/g)].map(m => m[1]).filter(name => /^[a-zA-Z][a-zA-Z0-9]*$/.test(name))
  assert.ok(fields.length >= 10, 'expected the frozen field list to be parsed, got ' + fields.length)
  const haystack = DISPATCH_SRC + '\n' + MANAGER_SRC
  const missing = fields.filter(name => !new RegExp('\\b' + name + '\\b').test(haystack))
  assert.deepEqual(missing, [], 'contract names fields the code no longer uses: ' + missing.join(', '))
})

test('contract: taskIdentity keys equal the implementation default object', () => {
  // 文档写的是 `{workspaceId, projectId, …, unknownReason?}`，实现里是同一组键的默认字面量。
  const docLine = DOC.split('\n').find(row => row.includes('`taskIdentity` 既有形状'))
  assert.ok(docLine, 'the contract must state the taskIdentity shape')
  const docBlock = docLine.match(/`\{([^}]*)\}`/)
  assert.ok(docBlock, 'cannot locate the documented key block')
  const docKeys = new Set(docBlock[1].split(',').map(key => key.trim().replace(/\?$/, '')).filter(Boolean))

  const start = DISPATCH_SRC.indexOf('workspaceId:input.workspaceId,projectId:')
  const end = DISPATCH_SRC.indexOf("unknownReason:'IDENTITY_UNKNOWN'", start)
  assert.ok(start > 0 && end > start, 'cannot locate the default taskIdentity literal')
  // 切片止于该键的键名：默认字面量里 unknownReason 是必写的，文档里标为可选，比较时按同名处理。
  const literal = DISPATCH_SRC.slice(start, end + 'unknownReason:'.length)
  const implKeys = new Set([...literal.matchAll(/([a-zA-Z][a-zA-Z0-9]*)\s*:/g)].map(m => m[1]))

  assert.deepEqual([...docKeys].sort(), [...implKeys].sort(),
    'contract taskIdentity keys: ' + [...docKeys].join(',') + ' | impl: ' + [...implKeys].join(','))
})

test('contract: dispatchStatus vocabulary covers every real delivery status', () => {
  const values = rowValues('dispatchStatus')
  assert.ok(values && values.length >= 5, 'the contract must enumerate dispatchStatus')
  const documented = new Set(values)
  const missing = Object.values(DELIVERY_STATUS).filter(status => !documented.has(status))
  // 'submitted' 是 manager 侧的中间态，不在 DELIVERY_STATUS 里，允许文档多列。
  assert.deepEqual(missing, [], 'DELIVERY_STATUS values missing from the contract: ' + missing.join(', '))
  for (const extra of ['reserved', 'unknown']) assert.ok(documented.has(extra), 'contract must keep ' + extra)
})

test('contract: the tracker really creates the two documented project directories', () => {
  for (const dir of ['reports', 'artifacts']) {
    assert.match(DOC, new RegExp(dir + '/'), 'the directory convention must mention ' + dir + '/')
    assert.match(TRACKER_SRC, new RegExp('"' + dir + '"\\s*\\)\\s*\\.mkdir', 'i'),
      'agent_team.py must still create ' + dir + '/ — otherwise the documented layout is a lie')
  }
  // 新约定里只有这两类目录已由 tracker 创建；evidence/ 与 review/ 是 P0-4 才强制的。
  for (const later of ['evidence', 'review']) {
    assert.ok(!new RegExp('"' + later + '"\\s*\\)\\s*\\.mkdir', 'i').test(TRACKER_SRC),
      later + '/ is documented as P0-4-enforced; the tracker must not silently create it now')
  }
})
