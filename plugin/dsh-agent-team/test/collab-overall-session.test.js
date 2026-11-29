import test from 'node:test'
import assert from 'node:assert/strict'

import { dispatchFixture } from './task-dispatch-fixtures.mjs'

// 操作者裁定（2026-11-29）：本机没有真实的总指挥会话就不要绑定，界面显示“未设置”；
// 从作者宿主机沿用过来的 roots 记录不能冒充可用的全局指挥官。
// 这两条把「绑定记录存在」与「会话真的存在」分开钉住。

const overallRows = result => result.body.rows

test('collab-status: 总指挥绑定与会话都在时，每个工作区都能看到，且只有指挥站有 station 标记', async t => {
  const f = await dispatchFixture(t, { multi: true })
  const overseer = await f.bind('root-b', 'b', 'overall-commander', 0)
  assert.equal(overseer.slot, 'overall-commander')

  const result = await f.post({ action: 'collab-status', workspaceId: 'a' })
  assert.equal(result.status, 200, JSON.stringify(result.body))
  const rows = overallRows(result)
  assert.equal(rows.length, 2)
  for (const row of rows) {
    assert.ok(row.overallCommander, '总指挥应出现在每一行：' + row.workspaceId)
    assert.equal(row.overallState, 'ready')
    assert.equal(row.overallStation, 'b')
    assert.equal(row.station, row.workspaceId === 'b')
  }
})

test('collab-status: 绑定指向的会话在本机不存在时按未设置处理', async t => {
  const f = await dispatchFixture(t, { multi: true })
  await f.bind('root-b', 'b', 'overall-commander', 0)
  // 现场那台机器上的总指挥绑定指向一个 1 字节的空壳会话：绑定时会话存在，之后没了。
  f.sessions.delete('root-b')

  const result = await f.post({ action: 'collab-status', workspaceId: 'a' })
  assert.equal(result.status, 200, JSON.stringify(result.body))
  const rows = overallRows(result)
  assert.equal(rows.length, 2)
  for (const row of rows) {
    assert.equal(row.overallCommander, null, '会话不存在时不得显示为已设置')
    assert.equal(row.overallState, 'session-missing')
    assert.equal(row.station, false)
    assert.equal(row.overallStation, null)
    // 项目指挥不受影响：两者是不同槽位。
    assert.equal(row.projectCommander, null)
  }
})
