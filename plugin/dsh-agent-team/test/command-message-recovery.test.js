import test from 'node:test'
import assert from 'node:assert/strict'
import {fork} from 'node:child_process'
import {once} from 'node:events'
import {readFileSync, existsSync, mkdtempSync, rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {harness, auth, request} from './command-message-fixtures.mjs'

async function child(t, root, mode, key) {
  const proc = fork(new URL('./command-message-process.mjs', import.meta.url), [root, mode, key], {silent: true})
  let stderr = ''
  proc.stderr.on('data', data => { stderr += data })
  t.after(() => { if (proc.exitCode === null) proc.kill() })
  const [ready] = await once(proc, 'message', {signal: AbortSignal.timeout(10000)})
  assert.equal(ready.ready, true, stderr)
  return proc
}
function temporary(t) {
  const root = mkdtempSync(join(tmpdir(), 'cmd-msg-process-'))
  return root
}
async function run(proc) {
  const message = once(proc, 'message', {signal: AbortSignal.timeout(10000)})
  const exited = once(proc, 'exit', {signal: AbortSignal.timeout(10000)})
  proc.send('go')
  const [result] = await message
  await exited
  return result
}
test('two OS processes reserve same request concurrently: one durable message, one admission', async t => {
  const root = temporary(t)
  const [a, b] = await Promise.all([child(t, root, 'normal', 'same'), child(t, root, 'normal', 'same')])
  t.after(() => rmSync(root, {recursive: true, force: true}))
  const results = await Promise.all([run(a), run(b)])
  assert.ok(results.every(result => !result.error), JSON.stringify(results))
  assert.equal(results[0].result.message.messageId, results[1].result.message.messageId)
  assert.equal(readFileSync(join(root, 'host-calls.log'), 'utf8').trim().split('\n').length, 1)
})

test('cross-process frequency transaction admits only one distinct request at limit=1', async t => {
  const root = temporary(t)
  const [a, b] = await Promise.all([child(t, root, 'rate', 'one'), child(t, root, 'rate', 'two')])
  t.after(() => rmSync(root, {recursive: true, force: true}))
  const results = await Promise.all([run(a), run(b)])
  assert.equal(results.filter(result => result.error === 'MESSAGE_RATE_LIMIT').length, 1)
  assert.equal(readFileSync(join(root, 'host-calls.log'), 'utf8').trim().split('\n').length, 1)
})

for (const mode of ['reserved-crash', 'admitted-crash']) test(`${mode}: restart/replay never executes again; reconcile requires evidence`, async t => {
  const root = temporary(t)
  const proc = await child(t, root, mode, 'crash')
  const exited = once(proc, 'exit', {signal: AbortSignal.timeout(10000)})
  proc.send('go')
  const [code] = await exited
  assert.equal(code, mode === 'reserved-crash' ? 24 : 23)
  const h = harness(t, {root})
  const replay = await h.service.send(auth('sa'), request('crash'))
  assert.equal(replay.replayed, true)
  assert.equal(replay.message.deliveryState, 'unknown')
  assert.equal(h.calls.length, 0)
  assert.equal((await h.service.reconcile(auth('sa'), {messageId: replay.message.messageId})).message.deliveryState, 'unknown')
  assert.equal(existsSync(join(root, 'host-calls.log')), mode === 'admitted-crash')
  if (mode === 'admitted-crash') assert.equal(readFileSync(join(root, 'host-calls.log'), 'utf8').trim(), replay.message.messageId)
})
