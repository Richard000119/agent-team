import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mkdirSync, mkdtempSync, readFileSync, rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createCommandMessageStore} from '../src/command-message-store.js'
import {auth, request, harness} from './command-message-fixtures.mjs'

test('reservation/dispatching and attempt are committed before host; another connection can write during host wait', async t => {
  let release, started
  const gate = new Promise(resolve => { release = resolve })
  const ready = new Promise(resolve => { started = resolve })
  const h = harness(t, {hostPrompt: async () => { started(); await gate; return {accepted: true} }})
  const sending = h.service.send(auth('sa'), request())
  await ready
  const other = createCommandMessageStore({root: h.root})
  try {
    const message = other.list({sessionIds: ['sa']})[0]
    assert.equal(message.deliveryState, 'dispatching')
    assert.equal(message.attempts.length, 1)
    assert.equal(message.attempts[0].status, 'dispatching')
    assert.equal(other.beginDispatch(message.messageId), null)
    other.markReview(message.messageId, 'rejected', 'concurrent manual review')
  } finally { other.close(); release() }
  assert.equal((await sending).message.reviewStatus, 'rejected')
})

test('v1 SQLite migrates transactionally, preserving bytes/route/review and requiring unknown recovery', () => {
  const root = mkdtempSync(join(tmpdir(), 'cmd-msg-migration-'))
  const directory = join(root, '.agent-team-command-messages')
  mkdirSync(directory)
  const file = join(directory, 'messages.sqlite3')
  const schema = readFileSync(new URL('./command-message-v1.sql', import.meta.url), 'utf8')
  const old = new DatabaseSync(file)
  old.exec(schema)
  old.prepare('INSERT INTO messages VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(
    'old-message', 'old-thread', null, 'old-key', 'legacy-hash', 'overall-commander', 'wa', 'sa',
    'project-commander', 'wb', 'sb', '{}', 'request', 'original body', 'created', 'accepted', '2026-01-01T00:00:00.000Z', null, null, null)
  old.prepare('INSERT INTO message_events VALUES(?,?,?,?,?)').run('e', 'old-message', 'replied', '{}', '2026-01-01T00:01:00.000Z')
  old.close()
  let store
  try {
    store = createCommandMessageStore({root})
    const before = store.get('old-message')
    assert.equal(before.body, 'original body')
    assert.equal(before.reviewStatus, 'accepted')
    assert.equal(before.responseState, 'replied')
    assert.equal(before.recipientSessionId, 'sb')
    assert.equal(store.recover('old-message').deliveryState, 'unknown')
    store.close()
    store = createCommandMessageStore({root})
    assert.equal(store.get('old-message').deliveryState, 'unknown')
    assert.equal(store.get('old-message').reviewStatus, 'accepted')
  } finally { store?.close(); rmSync(root, {recursive: true, force: true}) }
})

test('accepted evidence cannot be overwritten by a late unknown receipt', async t => {
  const h = harness(t)
  const sent = await h.service.send(auth('sa'), request())
  const updated = h.store.recordDelivery(sent.message.messageId, {requestId: sent.message.messageId, targetSessionId: 'sb', status: 'unknown', failureCode: 'LATE_TIMEOUT'})
  assert.equal(updated.deliveryState, 'accepted')
  assert.equal(updated.failureCode, null)
})
