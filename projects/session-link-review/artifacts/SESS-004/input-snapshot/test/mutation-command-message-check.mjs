// Mutation check for the command communication authorization model.
//
// The direction matrix, the identity rule, the reply rule and the idempotency
// rule are the security core of the command channel. A test suite that only
// exercises the happy path proves nothing about them.
//
// Mutants are applied to a TEMPORARY COPY. Each mutant must make the test
// suite FAIL; a survivor means the corresponding guard is not load-bearing.
//
//   M1  cross-project send is allowed        -> the direction matrix is dead
//   M2  the reply recipient check is removed -> anyone can reply anywhere
//   M3  the identity check is removed        -> any session can command
//   M4  the idempotency conflict check is removed
//   M5  the request body may declare the sender role
//   M6  the original sender session is replaced by the currently bound one
//       (the rebinding redirect defect)
//   M7  a failed delivery is recorded as accepted

import {mkdtempSync, readFileSync, writeFileSync, cpSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, dirname} from 'node:path'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const PLUGIN = join(HERE, '..')
const TEST = 'test/command-message-service.test.js'

const run = (cwd) => {
  try {
    execFileSync('node', ['--test', TEST], {
      cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    })
    return {code: 0, out: ''}
  } catch (e) {
    return {code: e.status ?? 1, out: `${e.stdout ?? ''}${e.stderr ?? ''}`}
  }
}

const MUTANTS = [
  {
    id: 'M1',
    file: 'src/command-message-service.js',
    from: "if (senderRole === ROLES.PROJECT && recipientRole === ROLES.PROJECT) {",
    to: "if (false) {",
    note: 'cross-project send is allowed',
  },
  {
    id: 'M2',
    file: 'src/command-message-service.js',
    from: "if (original.recipientSessionId !== sender.sessionId) {",
    to: "if (false) {",
    note: 'the reply recipient check is removed',
  },
  {
    id: 'M3',
    file: 'src/command-message-service.js',
    from: "if (!role || !ROLE_LABEL[role.role]) {",
    to: "if (false) {",
    note: 'the identity check is removed',
  },
  {
    id: 'M4',
    file: 'src/command-message-store.js',
    from: "if (existing.fingerprint !== fingerprint) {",
    to: "if (false) {",
    note: 'the idempotency conflict check is removed',
  },
  {
    id: 'M5',
    file: 'src/command-message-service.js',
    from: "async function send({callerSessionId, target, kind = 'request', content, idempotencyKey, signal = null, actor = null}) {\n    const sender = await roleOf(callerSessionId)",
    to: "async function send({callerSessionId, target, kind = 'request', content, idempotencyKey, signal = null, actor = null, senderSessionId: bodySenderSessionId, senderRole: bodySenderRole}) {\n    let sender = await roleOf(callerSessionId)\n    if (bodySenderRole === 'overall-commander') sender = {role: 'overall-commander', workspaceId: null, sessionId: bodySenderSessionId ?? sender.sessionId}",
    note: 'the request body may declare the sender role',
  },
  {
    id: 'M6',
    file: 'src/command-message-service.js',
    from: "recipientSessionId: original.senderSessionId,",
    to: "recipientSessionId: (await resolveCommanderEndpoint('overall'))?.sessionId ?? original.senderSessionId,",
    note: 'the original sender session is replaced by the currently bound one',
  },
  {
    id: 'M7',
    file: 'src/command-message-service.js',
    from: "const updated = store.recordDelivery(message.messageId, {\n      requestId: message.messageId,\n      targetSessionId: message.recipientSessionId,\n      status: outcome.status,",
    to: "const updated = store.recordDelivery(message.messageId, {\n      requestId: message.messageId,\n      targetSessionId: message.recipientSessionId,\n      status: 'accepted',",
    note: 'a failed delivery is recorded as accepted',
  },
]

const out = []
let allKilled = true

{
  const r = run(PLUGIN)
  out.push(`BASELINE (fixed code): exit=${r.code} ${r.code === 0 ? 'PASS' : 'FAIL'}`)
  if (r.code !== 0) {
    allKilled = false
    out.push('  the fixed code must pass, otherwise the mutation result is meaningless')
    if (r.out) out.push(r.out.split('\n').slice(0, 25).map((l) => `    ${l}`).join('\n'))
  }
}

for (const m of MUTANTS) {
  const tmp = mkdtempSync(join(tmpdir(), 'mutant-cmd-msg-'))
  try {
    cpSync(PLUGIN, tmp, {recursive: true})
    const target = join(tmp, m.file)
    const original = readFileSync(target, 'utf8')
    if (!original.includes(m.from)) {
      out.push(`[SPAN-MISSING] ${m.id}: the mutation span was not found in ${m.file}`)
      allKilled = false
      continue
    }
    writeFileSync(target, original.replace(m.from, m.to), 'utf8')
    const r = run(tmp)
    const failed = r.code !== 0
    out.push(`[${failed ? 'KILLED' : 'SURVIVED'}]  ${m.id}: ${m.note}`)
    if (!failed) allKilled = false
  } finally {
    rmSync(tmp, {recursive: true, force: true})
  }
}

out.push('')
out.push(`RESULT: ${allKilled ? 'every mutant killed - the authorization tests are load-bearing' : 'SOME MUTANTS SURVIVED - the authorization tests do not discriminate'}`)
process.stdout.write(out.join('\n') + '\n')
process.exit(allKilled ? 0 : 1)
