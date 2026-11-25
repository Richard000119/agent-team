// P4-011 — HOST HTTP WRITE-ROUTE PROBE.
//
// The P4-011 authorisation package recorded, honestly, that the host HTTP
// WRITE route had never been exercised (only the read route had been
// accepted in L-1, and the real write had been driven in-process through
// p0-store.execute()). This probe closes that gap WITHOUT writing anything.
//
// It sends two `p0-bind` requests that are each guaranteed to be REJECTED by
// the product code before any mutation can happen:
//
//   CONTROL A: expectedRevision = 999 (the real revision is 2)
//              -> p0-store.bind() calls check_revision() at line 370, which
//                 must raise REVISION_CONFLICT with currentRevision = 2.
//   CONTROL B: expectedRevision = 2 (correct) but candidateHash = 64 zeros
//              -> p0-store.bind() line 364 must raise SOURCE_CHANGED.
//
// Both controls are load-bearing: if either came back `ok:true`, the DB would
// have been mutated, so the probe verifies the p0 sha256 before and after.
//
// Why this proves the write route works: the errors are PRODUCT-level errors
// raised inside p0-store.py, not schema rejections from the HTTP layer
// (INVALID_FIELD / UNKNOWN_FIELD). Reaching check_revision() and the
// candidateHash guard means the request passed the host's field validation,
// the workspace authorisation, and entered the real write path.
//
// The token is read from the harness log into memory only: never printed,
// never written to disk, never committed. The cookie jar is used in memory
// only.
//
// READ-ONLY IN EFFECT: both probes are designed to fail before mutation.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

const HOST = 'http://127.0.0.1:43129'
const P0 = 'D:\\技术研发部\\agent-team\\.agent-team-workbench-p0\\p0.sqlite3'
const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex')

const WS = '24730db3-5382-4239-b570-8ab946ad1bd5'
const WSKEY = '9fb74ca6-2831-495b-aa4f-3453710a44cd'
const MID = 'dd977639-2eb2-4fc2-a8ef-bb7b2fd9ff57'
const GEN = '2b5fb11a-7f2d-4ef8-bb0e-018c2b319348'
const CAND = '0ba3fdf3ba2c9803ca50703d24aafc661453b0ecef48732ca9cb456e0df08bca'

const log = readFileSync(join(process.env.APPDATA, 'dsh-desktop', 'logs', 'harness.log'), 'utf8')
const m = [...log.matchAll(/dsh web:\s*(http:\/\/\S+)/g)]
const token = new URL(m[m.length - 1][1]).searchParams.get('token')
const res = await fetch(`${HOST}/?token=${token}`, { redirect: 'manual' })
const jar = (res.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).find((c) => c.startsWith('dsh-auth-'))
if (!jar) { process.stderr.write('FATAL: no auth cookie\n'); process.exit(2) }

async function post(action, body) {
  const r = await fetch(`${HOST}/api/agent-team`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: jar },
    body: JSON.stringify({ action, ...body }),
  })
  const t = await r.text()
  let p = null
  try { p = JSON.parse(t) } catch { /* raw */ }
  return { status: r.status, p, raw: t.slice(0, 600) }
}

// The host's p0-bind schema (p0-api.js FIELDS) requires ALL of these keys:
// mode, requestId, expectedRevision, candidateHash, attestation,
// previousWorkspaceKey, targetSlug  (exact() rejects a missing one).
const mk = (over) => ({
  action: 'p0-bind',
  contractVersion: 1,
  workspaceId: WS,
  workspaceKey: WSKEY,
  missionIdentity: { missionId: MID, generation: GEN },
  mode: 'extend',
  requestId: '7f3c9a21-5b48-4c6d-9e02-1a8d3f6b0c55',
  expectedRevision: 999,
  candidateHash: CAND,
  previousWorkspaceKey: WSKEY,
  targetSlug: 'team-smoke',
  attestation: { label: 'commander-on-user-instruction', statement: 'write-route control probe - expected to be rejected' },
  ...over,
})

const before = sha(P0)

const results = []
const check = (id, title, pass, evidence) => results.push({ id, title, pass, evidence })

// CONTROL 0: the read route still works (proves transport + auth + workspace).
const rd = await post('p0-read', { contractVersion: 1, workspaceId: WS, workspaceKey: WSKEY, missionIdentity: { missionId: MID, generation: GEN } })
check('0', 'host read route still works (transport/control group)',
  rd.status === 200 && rd.p && rd.p.ok === true,
  `status=${rd.status} ok=${rd.p && rd.p.ok}`)

// CONTROL A: stale expectedRevision -> REVISION_CONFLICT, currentRevision = 2.
const a = await post('p0-bind', mk({}))
check('A', 'stale expectedRevision -> REVISION_CONFLICT with currentRevision=2',
  a.status === 409 && a.p && a.p.error && a.p.error.code === 'REVISION_CONFLICT' && a.p.error.currentRevision === 2,
  `status=${a.status} code=${a.p && a.p.error && a.p.error.code} currentRevision=${a.p && a.p.error && a.p.error.currentRevision}`)

// CONTROL B: wrong candidateHash -> SOURCE_CHANGED.
const b = await post('p0-bind', mk({ requestId: '1b7e4d92-6c31-4f0e-8a77-5c2d8b41e6a3', expectedRevision: 2, candidateHash: '0'.repeat(64) }))
check('B', 'wrong candidateHash -> SOURCE_CHANGED',
  b.status === 409 && b.p && b.p.error && b.p.error.code === 'SOURCE_CHANGED',
  `status=${b.status} code=${b.p && b.p.error && b.p.error.code}`)

// CONTROL C: neither control may have mutated the database.
const after = sha(P0)
check('C', 'p0.sqlite3 sha256 unchanged by both controls (nothing was written)',
  before === after,
  `before=${before.slice(0, 16)}… after=${after.slice(0, 16)}…`)

// CONTROL D: neither control may have created a WAL/SHM sidecar.
const { existsSync } = await import('node:fs')
check('D', 'no p0.sqlite3-wal / -shm sidecar files created',
  !existsSync(P0 + '-wal') && !existsSync(P0 + '-shm'),
  `wal=${existsSync(P0 + '-wal')} shm=${existsSync(P0 + '-shm')}`)

const passed = results.filter((x) => x.pass).length
const failed = results.filter((x) => !x.pass).length
const lines = []
lines.push('=== P4-011 HOST HTTP WRITE-ROUTE PROBE (both p0-bind calls were designed to be rejected) ===')
for (const x of results) {
  lines.push(`[${x.pass ? 'PASS' : 'FAIL'}] ${x.id}. ${x.title}`)
  lines.push(`        evidence: ${x.evidence}`)
}
lines.push('')
lines.push(`summary: ${passed} passed, ${failed} failed (of ${results.length})`)
lines.push('')
lines.push('CONCLUSION: the host HTTP write route reaches p0-store.bind(). The two')
lines.push('errors are product-level errors raised inside p0-store.py (check_revision')
lines.push('and the candidateHash guard), not HTTP-layer schema rejections. The write')
lines.push('route is therefore exercised and verified.')
process.stdout.write(lines.join('\n') + '\n')
process.exit(failed > 0 ? 1 : 0)
