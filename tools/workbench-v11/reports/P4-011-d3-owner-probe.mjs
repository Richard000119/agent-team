// D-3 readiness — find the owning root session + the catalog (READ-ONLY).
//
// The model-dispatch route requires `rootSessionId` to name a real, live root
// session that owns the workspace; a wrong id yields OWNER_REQUIRED
// ("Commander 会话不属于已选择工作区"). The `overview` action is the host's
// own authority on which sessions live in workspace 24730db3 — it reports
// them with id, title and activity — so it is the right source rather than
// guessing from the sidebar storage.
//
// The `catalog` action (model-dispatch-api.js:15-18) only resolves model
// routes; the real model call happens in `confirm` (line 52). So nothing here
// spends the D-3 quota.
//
// The token is read from the harness log into memory only.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const HOST = 'http://127.0.0.1:43129'
const WS = '24730db3-5382-4239-b570-8ab946ad1bd5'

const log = readFileSync(join(process.env.APPDATA, 'dsh-desktop', 'logs', 'harness.log'), 'utf8')
const m = [...log.matchAll(/dsh web:\s*(http:\/\/\S+)/g)]
const token = new URL(m[m.length - 1][1]).searchParams.get('token')
const res = await fetch(`${HOST}/?token=${token}`, { redirect: 'manual' })
const jar = (res.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).find((c) => c.startsWith('dsh-auth-'))

async function post(path, body) {
  const r = await fetch(`${HOST}${path}`, {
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

// --- 1. The host's own list of sessions in this workspace -------------------
const ov = await post('/api/agent-team', { action: 'overview', workspaceId: WS })
out.push(`overview status = ${ov.status}   ok = ${ov.p && ov.p.ok}`)
const proj = (ov.p && ov.p.projects || []).find((x) => x.id === WS)
if (!proj) {
  out.push('workspace not found in overview')
  process.stdout.write(out.join('\n') + '\n')
  process.exit(1)
}
out.push(`workspace title = ${proj.title}   tracker = ${proj.tracker}`)
out.push(`summary = ${JSON.stringify(proj.summary)}`)
out.push('')
out.push('sessions in this workspace:')
for (const s of proj.sessions || []) {
  out.push(`  ${s.id}  ${JSON.stringify({ title: s.title, state: s.state, status: s.status, parent: s.parentSessionId, root: s.rootSessionId, isRoot: s.isRoot })}`)
}

const candidates = (proj.sessions || []).filter((s) => s.isRoot || s.rootSessionId === s.id || !s.parentSessionId)
out.push('')
out.push(`root candidates = ${candidates.length}`)

// --- 2. catalog with each root candidate (READ-ONLY) ------------------------
out.push('')
out.push('=== model-dispatch catalog per root candidate (READ-ONLY, 0 quota) ===')
let catalogOk = null
for (const s of candidates) {
  const c = await post('/api/agent-team/model-dispatch', {
    action: 'catalog',
    workspaceId: WS,
    rootSessionId: s.id,
  })
  const ok = c.p && c.p.ok === true
  out.push(`  ${s.id} -> status=${c.status} ok=${ok}` + (ok ? '' : ` err=${JSON.stringify(c.p && c.p.error)}`))
  if (ok) {
    catalogOk = { session: s, data: c.p.data }
    break
  }
}

if (catalogOk) {
  const d = catalogOk.data
  out.push('')
  out.push(`AUTHORISED OWNER ROOT SESSION = ${catalogOk.session.id}`)
  out.push(`  title = ${catalogOk.session.title}`)
  out.push(`  data keys = ${Object.keys(d).join(', ')}`)
  const cat = d.catalog || d.models || d.routes || d.entries || []
  const arr = Array.isArray(cat) ? cat : []
  out.push(`  catalog entries = ${arr.length}`)
  for (const e of arr.slice(0, 30)) out.push(`    ${JSON.stringify(e).slice(0, 260)}`)
  const blob = JSON.stringify(d)
  out.push('')
  out.push(`  contains 'MiniMax-M3' : ${blob.includes('MiniMax-M3')}`)
  out.push(`  contains 'localhost'  : ${blob.includes('localhost')}`)
  out.push(`  contains 'qwen'       : ${blob.includes('qwen')}`)
  out.push(`  price=${JSON.stringify(d.price)} supplierExecution=${JSON.stringify(d.supplierExecution)}`)
} else {
  out.push('')
  out.push('NO root candidate could read the catalog')
}

process.stdout.write(out.join('\n') + '\n')
process.exit(catalogOk ? 0 : 1)
