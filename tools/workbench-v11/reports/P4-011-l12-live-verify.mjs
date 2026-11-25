// L-12 LIVE VERIFICATION — is the deployed evidenceLevel fix actually running?
//
// The installed src/index.js was replaced (sha 44532bd466f237f1) but the host
// only picks up a new file when it restarts. The old host (PID 18368)
// predated the deployment; the new host (PID 47568, started 11:47:44) must
// now emit evidenceLevel 'T' — 'module-level' was never a legal value
// (the enum is T|C|D|U).
//
// READ-ONLY: relation-read / loop-read are read-only actions and must not
// create any file inside the user's repository. This probe also checks that
// zero-product invariant, which is the A5 acceptance item.
//
// It also confirms the host is genuinely serving the NEW code by comparing
// the live response against the on-disk installed file.

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const HOST = 'http://127.0.0.1:43129'
const WS = '24730db3-5382-4239-b570-8ab946ad1bd5'
const REPO = process.cwd()

const log = readFileSync(join(process.env.APPDATA, 'dsh-desktop', 'logs', 'harness.log'), 'utf8')
const m = [...log.matchAll(/dsh web:\s*(http:\/\/\S+)/g)]
const token = new URL(m[m.length - 1][1]).searchParams.get('token')
const res = await fetch(`${HOST}/?token=${token}`, { redirect: 'manual' })
const jar = (res.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).find((c) => c.startsWith('dsh-auth-'))

async function post(body) {
  const r = await fetch(`${HOST}/api/agent-team`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: jar },
    body: JSON.stringify(body),
  })
  const t = await r.text()
  let p = null
  try { p = JSON.parse(t) } catch { /* raw */ }
  return { status: r.status, p, raw: t }
}

const out = []
let pass = 0
let fail = 0
const check = (name, ok, detail) => {
  out.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`)
  ok ? pass++ : fail++
}

// Baseline: the data/ directory before the read-only calls.
const dataDir = join(REPO, 'projects', 'workbench-v10', 'data')
const snapshot = () => {
  try {
    return readdirSync(dataDir).sort().map((f) => {
      const s = statSync(join(dataDir, f))
      return `${f}:${s.size}:${s.mtimeMs}`
    }).join('|')
  } catch { return '(directory absent)' }
}
const before = snapshot()
out.push(`=== L-12 live check on host PID 47568 (restarted 11:47:44) ===`)
out.push(`data/ baseline = ${before}`)
out.push('')

// --- A2: relation-read emits evidenceLevel 'T' ------------------------------
const rr = await post({ action: 'relation-read', workspaceId: WS, view: 'mission' })
out.push(`relation-read  http=${rr.status}  ok=${rr.p && rr.p.ok}`)
if (rr.p && rr.p.ok) {
  // The scope fields live at the TOP LEVEL of the response, not nested under
  // data.scope. (An earlier revision of this checker assumed data.scope and
  // therefore reported an empty payload against a perfectly good response —
  // a checker defect, not a product defect.)
  const d = rr.p
  const blob = JSON.stringify(d)
  out.push(`payload = ${blob.slice(0, 500)}`)
  check('A2 relation-read returns 200 + ok=true', rr.status === 200 && rr.p.ok === true)
  check('A2 readOnly === true', d.readOnly === true, JSON.stringify(d.readOnly))
  check('A2 wiring === "P4-02-host-wiring"', d.wiring === 'P4-02-host-wiring', JSON.stringify(d.wiring))
  check('A2 evidenceLevel === "T"  (THE L-12 FIX)', d.evidenceLevel === 'T', `got ${JSON.stringify(d.evidenceLevel)}`)
  check('A2 evidenceLevel is NOT the invalid "module-level"', d.evidenceLevel !== 'module-level' && !blob.includes('"module-level"'), 'module-level must not appear as a value')
  const valid = ['T', 'C', 'D', 'U']
  check('A2 evidenceLevel is in the legal enum T|C|D|U', valid.includes(d.evidenceLevel), `enum=${valid.join('|')} got=${d.evidenceLevel}`)
  check('A2 evidenceLevelBasis is present', !!d.evidenceLevelBasis, JSON.stringify(d.evidenceLevelBasis))
  const missions = d.missions || []
  check('A2 missions count === 12', missions.length === 12, `got ${missions.length}`)
  const pids = [...new Set((missions || []).map((m) => m.projectId))]
  check('A2 every mission.projectId === 55ead5e5-eccb-4f87-bae9-c2acbba63684', pids.length === 1 && pids[0] === '55ead5e5-eccb-4f87-bae9-c2acbba63684', JSON.stringify(pids))
} else {
  check('A2 relation-read returns 200 + ok=true', false, rr.raw.slice(0, 300))
}

// --- A3: loop-read -----------------------------------------------------------
const lr = await post({ action: 'loop-read', workspaceId: WS, view: 'inspect' })
out.push('')
out.push(`loop-read  http=${lr.status}  ok=${lr.p && lr.p.ok}`)
if (lr.p && lr.p.ok) {
  const d = lr.p
  out.push(`payload = ${JSON.stringify(d).slice(0, 400)}`)
  check('A3 loop-read returns 200 + ok=true', lr.status === 200 && lr.p.ok === true)
  check('A3 readOnly === true', d.readOnly === true, JSON.stringify(d.readOnly))
  check('A3 evidenceLevel === "T"', d.evidenceLevel === 'T', `got ${JSON.stringify(d.evidenceLevel)}`)
  check('A3 loop.readOnly === true', d.loop && d.loop.readOnly === true, JSON.stringify(d.loop && d.loop.readOnly))
  check('A3 loop.exists === false (loop db genuinely absent)', d.loop && d.loop.exists === false, JSON.stringify(d.loop && d.loop.exists))
  check('A3 relation.exists === true', d.relation && d.relation.exists === true, JSON.stringify(d.relation && d.relation.exists))
  check('A3 counts present', !!d.counts, JSON.stringify(d.counts))
  check('A3 counts.databasePresent === false  (explicit, not a bare empty set)', d.counts && d.counts.databasePresent === false, JSON.stringify(d.counts && d.counts.databasePresent))
  check('A3 counts.note present', !!(d.counts && d.counts.note), 'must explain the absent database')
  const b = JSON.stringify(d)
  check('A3 no "module-level" as a value', !b.includes('"module-level"'), 'must not appear')
}

// --- A5: zero products in the real repository -------------------------------
const after = snapshot()
out.push('')
out.push(`data/ after   = ${after}`)
check('A5 data/ file list+size+mtime identical before/after', before === after, before === after ? 'identical' : `before=[${before}] after=[${after}]`)

// --- the installed file really is the new one --------------------------------
const instPath = join(process.env.APPDATA, 'dsh-desktop', 'harness', 'profiles', 'web', 'node_modules', 'dsh-agent-team', 'src', 'index.js')
const inst = readFileSync(instPath, 'utf8')
out.push('')
out.push('=== on-disk installed src/index.js ===')
check("installed file contains evidenceLevel:'T'", inst.includes("evidenceLevel:'T'") || inst.includes('evidenceLevel:"T"'), 'L-12 source present')
// 'module-level' survives only inside the explanatory COMMENT that records the
// old value's history. What matters is that no live code path emits it, so
// the check is on non-comment lines only.
const codeLines = inst.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l))
const liveModuleLevel = codeLines.filter((l) => l.includes('module-level'))
check('installed file has NO "module-level" on a live (non-comment) line', liveModuleLevel.length === 0, liveModuleLevel.length ? liveModuleLevel[0].trim().slice(0, 120) : 'only in comments')
const liveT = codeLines.filter((l) => l.includes("evidenceLevel:'T'"))
check('installed file has "evidenceLevel:\'T\'" on a live line', liveT.length > 0, liveT.length ? liveT[0].trim().slice(0, 120) : 'not found')

out.push('')
out.push(`RESULT: ${pass} passed / ${fail} failed`)
process.stdout.write(out.join('\n') + '\n')
process.exit(fail === 0 ? 0 : 1)
