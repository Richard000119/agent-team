import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mkdirSync, mkdtempSync, readFileSync, rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createCommandMessageStore} from '../src/command-message-store.js'
import {createCommandMessageService} from '../src/command-message-service.js'
import {auth, fakeRoots, request} from './command-message-fixtures.mjs'

function fixture(t, code, version = 1) {
  const root = mkdtempSync(join(tmpdir(), 'cmd-msg-legacy-failed-'))
  const directory = join(root, '.agent-team-command-messages')
  mkdirSync(directory)
  const file = join(directory, 'messages.sqlite3')
  const db = new DatabaseSync(file)
  db.exec(readFileSync(new URL('./command-message-v1.sql', import.meta.url), 'utf8'))
  db.prepare('INSERT INTO messages VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(
    'legacy-message', 'legacy-thread', null, 'legacy-key', 'unchanged-legacy-fingerprint',
    'overall-commander', 'wa', 'sa', 'project-commander', 'wb', 'sb', '{}',
    'request', 'unchanged legacy body', 'failed', 'accepted', '2026-01-01T00:00:00.000Z', null,
    code, 'original failure detail')
  db.prepare('INSERT INTO delivery_attempts VALUES(?,?,?,?,?,?,?,?)').run(
    'legacy-attempt', 'legacy-message', 'legacy-message', 'sb', 'failed', code,
    'original attempt detail', '2026-01-01T00:00:01.000Z')
  db.prepare('INSERT INTO message_events VALUES(?,?,?,?,?)').run(
    'original-event', 'legacy-message', 'delivery', '{"original":true}', '2026-01-01T00:00:01.000Z')
  if (version === 2) db.exec(`ALTER TABLE messages ADD COLUMN response_state TEXT NOT NULL DEFAULT 'pending';
    ALTER TABLE messages ADD COLUMN execution_state TEXT NOT NULL DEFAULT 'unknown';
    ALTER TABLE messages ADD COLUMN hop INTEGER NOT NULL DEFAULT 1; PRAGMA user_version=2;`)
  db.close()
  let store = createCommandMessageStore({root})
  t.after(() => { store.close(); rmSync(root, {recursive: true, force: true}) })
  return {get store() { return store }, reopen() { store.close(); store = createCommandMessageStore({root}); return store }}
}

for (const code of ['DELIVERY_ABORTED','DELIVERY_REJECTED','DELIVERY_NOT_ACCEPTED',null,'SESSION_CONTROLLER_UNAVAILABLE']) {
  test(`v1 failed/${code}: reopen preserves original receipt and reconciles only matching positive evidence`, async t => {
    const f = fixture(t, code)
    const migrated = f.store.get('legacy-message')
    assert.equal(migrated.deliveryState, 'unknown')
    assert.equal(migrated.deliveryStatus, 'failed', 'raw legacy status must remain available')
    assert.equal(migrated.failureCode, code)
    assert.equal(migrated.failureMessage, 'original failure detail')
    assert.equal(migrated.fingerprint, 'unchanged-legacy-fingerprint')
    assert.equal(migrated.body, 'unchanged legacy body')
    assert.equal(migrated.recipientSessionId, 'sb')
    assert.equal(migrated.reviewStatus, 'accepted')
    assert.equal(migrated.attempts[0].status, 'failed')
    assert.equal(migrated.events.find(event => event.eventId === 'original-event').eventData.original, true)
    assert.equal(f.store.recover('legacy-message').deliveryState, 'unknown')
    const reopened = f.reopen().get('legacy-message')
    assert.equal(reopened.deliveryState, 'unknown')
    assert.equal(reopened.events.filter(event => event.eventType === 'legacy-delivery-unverified').length, 1)
    let evidence = null, prompts = 0
    const service = createCommandMessageService({store: f.store, roots: fakeRoots(),
      delivery: {async deliver() { prompts++; throw Error('must not dispatch') }},
      readEvidence: async () => evidence})
    const input = {messageId: 'legacy-message'}
    assert.equal((await service.reconcile(auth('sa'), input)).message.deliveryState, 'unknown')
    evidence = {sessionId: 'sb', requestId: 'unrelated-request', accepted: true, seq: 41}
    assert.equal((await service.reconcile(auth('sa'), input)).message.deliveryState, 'unknown')
    evidence = {sessionId: 'sb', requestId: 'legacy-message', accepted: true, seq: 42, type: 'user/message'}
    const accepted = (await service.reconcile(auth('sa'), input)).message
    assert.equal(accepted.deliveryState, 'accepted')
    assert.equal(accepted.reviewStatus, 'accepted')
    assert.equal(accepted.failureCode, null)
    const original = accepted.events.find(event => event.eventType === 'legacy-delivery-unverified').eventData
    assert.equal(original.deliveryStatus, 'failed')
    assert.equal(original.failureCode, code)
    assert.equal(original.failureMessage, 'original failure detail')
    assert.equal(original.reason, 'LEGACY_FAILURE_NO_PRE_DISPATCH_PROOF')
    assert.equal(accepted.attempts.length, 1, 'reconciliation must not invent dispatch attempts')
    assert.equal(accepted.attempts[0].failureCode, code)
    assert.equal(accepted.events.at(-1).eventData.seq, 42)
    await assert.rejects(() => service.send(auth('sa'), request('legacy-key')), {code: 'IDEMPOTENCY_CONFLICT'})
    assert.equal(prompts, 0)
    const durable = f.reopen().get('legacy-message')
    assert.equal(durable.deliveryState, 'accepted')
    assert.equal(durable.fingerprint, 'unchanged-legacy-fingerprint')
    assert.equal(durable.events.filter(event => event.eventType === 'legacy-delivery-unverified').length, 1)
  })
}

test('already-upgraded v2 failed rows also receive conservative state and one durable audit snapshot', t => {
  const f = fixture(t, 'DELIVERY_ABORTED', 2)
  assert.equal(f.store.get('legacy-message').deliveryState, 'unknown')
  assert.equal(f.reopen().get('legacy-message').events.filter(event => event.eventType === 'legacy-delivery-unverified').length, 1)
})
