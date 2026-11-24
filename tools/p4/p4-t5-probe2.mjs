// t5 read-only probe v2 — node fetch transport (same as t3/t4). ZERO model calls.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
const log = readFileSync(join(process.env.APPDATA,'dsh-desktop','logs','harness.log'),'utf8')
const re = /dsh web: http:\/\/127\.0\.0\.1:(\d+)\/\?token=(\S+)/g
let m,last=null,hits=0; while((m=re.exec(log))){hits++;last=m}
const base=`http://127.0.0.1:${last[1]}`
const r0 = await fetch(`${base}/?token=${encodeURIComponent(last[2])}`,{redirect:'manual'})
const sc = r0.headers.getSetCookie?.() ?? []
const cookie = sc.map(s=>s.split(';')[0]).join('; ')
console.log(`[auth] HTTP ${r0.status} cookies=${sc.length}`)
async function call(b){ const r=await fetch(`${base}/api/agent-team`,{method:'POST',headers:{'content-type':'application/json',cookie},body:JSON.stringify(b)}); let j=null; try{j=await r.json()}catch{}; return {status:r.status,j} }
const WS='24730db3-5382-4239-b570-8ab946ad1bd5'
const T=[
 ['overview(control)',{action:'overview'}],
 ['context(control)',{action:'context',workspaceId:WS}],
 ['relation-read(NEW)',{action:'relation-read',workspaceId:WS,view:'mission'}],
 ['loop-read(NEW)',{action:'loop-read',workspaceId:WS,view:'inspect'}],
 ['relation-read bogus action',{action:'relation-readX',workspaceId:WS}],
]
for(const [n,b] of T){ const {status,j}=await call(b); const code=j?.error?.code??''; const msg=typeof j?.error==='string'?j.error:(j?.error?.message??''); console.log(`${n.padEnd(28)} HTTP ${status} ok=${j?.ok??'-'} code=${code} err=${String(msg).slice(0,40)}`) }
