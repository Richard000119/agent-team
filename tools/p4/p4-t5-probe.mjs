// t5 read-only probe: use the SAME transport as t3/t4 (node fetch + redirect:manual).
// Token/cookie stay in memory only. ZERO model calls.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const logPath = join(process.env.APPDATA, 'dsh-desktop', 'logs', 'harness.log')
const log = readFileSync(logPath, 'utf8')
const re = /dsh web: http:\/\/127\.0\.0\.1:(\d+)\/\?token=(\S+)/g
let m, last = null, hits = 0
while ((m = re.exec(log))) { hits++; last = m }
const port = last[1], token = last[2]
console.log(`[auth] port=${port} tokenLen=${token.length} hits=${hits}`)
const base = `http://127.0.0.1:${port}`
let cookie = ''
{
  const r = await fetch(`${base}/?token=${encodeURIComponent(token)}`, { redirect: 'manual' })
  const sc = r.headers.getSetCookie?.() ?? []
  cookie = sc.map(s => s.split(';')[0]).join('; ')
  console.log(`[auth] HTTP ${r.status} cookieNames=${sc.map(c=>c.split('=')[0].trim()).join(',')}`)
}
async function call(body) {
  const r = await fetch(`${base}/api/agent-team`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  })
  let j = null; try { j = await r.json() } catch {}
  return { status: r.status, j }
}
const WS = '24730db3-5382-4239-b570-8ab946ad1bd5'
console.log('--- A. existing action overview (control: must be 200) ---')
{ const {status,j}=await call({action:'overview'}); console.log(`HTTP ${status} ok=${j?.ok} keys=${Object.keys(j??{}).join(',')}`) }
console.log('--- B. NEW action relation-read (the question) ---')
{ const {status,j}=await call({action:'relation-read',workspaceId:WS,view:'mission'}); console.log(`HTTP ${status} ok=${j?.ok} code=${j?.error?.code??''} msg=${String(j?.error?.message??'').slice(0,60)}`); console.log('  body:', JSON.stringify(j).slice(0,420)) }
console.log('--- C. NEW action loop-read ---')
{ const {status,j}=await call({action:'loop-read',workspaceId:WS,view:'inspect'}); console.log(`HTTP ${status} ok=${j?.ok} code=${j?.error?.code??''} msg=${String(j?.error?.message??'').slice(0,60)}`); console.log('  body:', JSON.stringify(j).slice(0,420)) }
console.log('--- D. control: action=context (t3 proved this works) ---')
{ const {status,j}=await call({action:'context',workspaceId:WS}); console.log(`HTTP ${status} ok=${j?.ok}`) }
