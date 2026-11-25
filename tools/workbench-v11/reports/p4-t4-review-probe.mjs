// P4-004 independent re-verification probe (read-only, zero model calls).
// Token is read from the harness log in-memory and never written to disk.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import os from 'node:os'

const logPath = join(process.env.APPDATA, 'dsh-desktop', 'logs', 'harness.log')
const log = readFileSync(logPath, 'utf8')
const re = /dsh web: http:\/\/127\.0\.0\.1:(\d+)\/\?token=(\S+)/g
let m, last = null, hits = 0
while ((m = re.exec(log))) { hits++; last = m }
if (!last) { console.error('NO_TOKEN'); process.exit(1) }
const port = last[1]
const token = last[2]
console.log(`[auth] port=${port} tokenLen=${token.length} hits=${hits}`)

const base = `http://127.0.0.1:${port}`
let cookie = ''
{
  // The host answers `/?token=…` with 303 + Set-Cookie. Follow it manually so
  // the auth cookie is captured from the FIRST response, not the redirect target.
  const r = await fetch(`${base}/?token=${encodeURIComponent(token)}`, { redirect: 'manual' })
  const setCookies = r.headers.getSetCookie?.() ?? []
  cookie = setCookies.map(s => s.split(';')[0]).join('; ')
  console.log(`[auth] HTTP ${r.status} setCookieNames=${setCookies.map(c => c.split('=')[0].trim()).join(',')}`)
  if (!cookie) { console.error('[auth] NO_COOKIE'); process.exit(1) }
}

async function call(action, extra = {}) {
  const body = { action, ...extra }
  const r = await fetch(`${base}/api/agent-team`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  })
  let j = null
  try { j = await r.json() } catch { /* non-json */ }
  return { status: r.status, j }
}

const WS = '24730db3-5382-4239-b570-8ab946ad1bd5'

// --- 1. GET /api/agent-team ---
{
  const r = await fetch(`${base}/api/agent-team`, { headers: { cookie } })
  const j = await r.json()
  console.log(`[GET] HTTP ${r.status} version=${j.version} defaultWorkspaceId=${j.defaultWorkspaceId}`)
  console.log(`[GET] workspaces=${(j.workspaces ?? []).map(w => `${w.title}:${w.id.slice(0,8)}:tracker=${w.tracker}`).join(' | ')}`)
  console.log(`[GET] p0=${JSON.stringify(j.p0)}`)
}

// --- 2. context / org ---
for (const [act, path] of [['context', 'data.context'], ['org', 'data.org']]) {
  const { status, j } = await call(act, { workspaceId: WS })
  console.log(`[${act}] HTTP ${status} ok=${j.ok}`)
  if (act === 'context') console.log(`  context=${JSON.stringify(j.data?.context ?? j.context)}`)
  if (act === 'org') console.log(`  org.project.workspaceId=${j.data?.org?.project?.workspaceId ?? j.org?.project?.workspaceId} org.errors=${JSON.stringify(j.data?.org?.errors ?? j.org?.errors)}`)
}

// --- 3. overview ---
{
  const { status, j } = await call('overview')
  console.log(`[overview] HTTP ${status} ok=${j.ok} projects=${(j.data?.projects ?? j.projects ?? []).length} attention=${(j.data?.attention ?? j.attention ?? []).length} errors=${JSON.stringify(j.data?.errors ?? j.errors)}`)
  const att = (j.data?.attention ?? j.attention ?? [])
  for (const a of att) if (String(a.id).includes('workbench-v11')) console.log(`  v11 attention: id=${a.id} kind=${a.kind} status=${a.status} priority=${a.priority} detail=${String(a.detail).slice(0,120)}`)
}

// --- 4. p0-read (bootstrap) ---
{
  const { status, j } = await call('p0-read', { contractVersion: 1, workspaceId: WS, workspaceKey: null, missionIdentity: null })
  const d = j.data ?? j
  console.log(`[p0-read] HTTP ${status} ok=${j.ok} topIdentityStatus=${d.identityStatus} partial=${d.partial} stale=${d.stale}`)
  console.log(`  binding.projectId=${d.binding?.projectId}`)
  console.log(`  binding.workspaceKey=${d.binding?.workspaceKey}`)
  console.log(`  binding.registryWorkspaceId=${d.binding?.registryWorkspaceId}`)
  const ms = d.missions ?? []
  const dist = {}
  for (const mm of ms) dist[mm.identityStatus] = (dist[mm.identityStatus] ?? 0) + 1
  console.log(`  missions=${ms.length} identityStatusDist=${JSON.stringify(dist)}`)
  console.log(`  errors=${JSON.stringify(d.errors)}`)
  console.log(`  capabilities.confirmCapability=${JSON.stringify(d.capabilities?.confirmCapability)}`)
}

// --- 5. new routes (P4-02) ---
for (const act of ['relation-read', 'loop-read']) {
  const { status, j } = await call(act, { workspaceId: WS })
  console.log(`[${act}] HTTP ${status} body=${JSON.stringify(j).slice(0, 300)}`)
}

// --- 6. negative: illegal kind on relation-read ---
{
  const { status, j } = await call('relation-read', { workspaceId: WS, kind: 'bogus-kind' })
  console.log(`[relation-read bogus-kind] HTTP ${status} body=${JSON.stringify(j).slice(0, 300)}`)
}

// --- 7. counterfactual: harness workspaceId for p0-read ---
{
  const { status, j } = await call('p0-read', { contractVersion: 1, workspaceId: 'b97b1daf-a1ab-43a4-a607-0c9572b4a241', workspaceKey: null, missionIdentity: null })
  console.log(`[p0-read harness-id] HTTP ${status} body=${JSON.stringify(j).slice(0, 220)}`)
}
