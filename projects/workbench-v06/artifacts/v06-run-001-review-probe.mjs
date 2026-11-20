// V06-RUN-001 independent read-only review probe.
// Run with the real Node binary: C:\nvm4w\nodejs\node.exe (PATH node is the Electron shim).
// Writes nothing except stdout. Never opens the archive for writing.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import zlib from 'node:zlib'

const ROOT = 'D:\\技术研发部\\agent-team'
const PJ = path.join(ROOT, 'projects', 'workbench-v06')
const EX = path.join(PJ, 'artifacts', 'V06-RUN-001-host-extracts')
const ASAR = 'C:\\Users\\Administrator\\AppData\\Local\\Programs\\DSH Desktop\\resources\\app.asar'
const SESS = path.join(process.env.DSH_HOME || path.join(process.env.USERPROFILE, 'AppData', 'Roaming', 'dsh-desktop', 'harness'), 'sessions')

const out = []
let step = 0
function h(title) { out.push(`\n===== [${++step}] ${title} =====`) }
function p(...a) { out.push(a.join(' ')) }
function sha256(buf) { return crypto.createHash('sha256').update(buf).digest('hex') }

// ---------- asar reader (independent implementation) ----------
function openAsar() {
  const buf = fs.readFileSync(ASAR) // read-only
  const headerSize = buf.readUInt32LE(12)
  const header = JSON.parse(buf.subarray(16, 16 + headerSize).toString('utf8'))
  const dataStart = 8 + buf.readUInt32LE(4)
  const files = new Map()
  ;(function walk(node, parent) {
    for (const [name, e] of Object.entries(node.files || {})) {
      const rel = parent ? `${parent}/${name}` : name
      if (e.files) walk(e, rel)
      else if (e.offset !== undefined) files.set(rel, e)
    }
  })(header, '')
  return { buf, files, dataStart }
}
function entryBytes(A, e) {
  const off = A.dataStart + Number(e.offset)
  return A.buf.subarray(off, off + Number(e.size))
}
const findLines = (lines, re) => lines.map((l, i) => [i + 1, l]).filter(([, l]) => re.test(l))

const A = openAsar()
const st = fs.statSync(ASAR)
h('0. archive identity')
p(`asar=${ASAR}`)
p(`asarBytes=${A.buf.length} filesInArchive=${A.files.size}`)
p(`asarMtimeLocal=${st.mtime.toString()}`)

// ---------- 1. manifest integrity ----------
h('1. _extract-manifest.json: every entry vs archive bytes vs extracted copies')
const manifest = JSON.parse(fs.readFileSync(path.join(EX, '_extract-manifest.json'), 'utf8'))
p(`manifest.count=${manifest.count} files.length=${manifest.files.length} readAt=${manifest.readAt} archiveBytes=${manifest.archiveBytes}`)
let shaOk = 0, diskOk = 0, bytesOk = 0, absent = 0
const mismatches = []
for (const f of manifest.files) {
  const entry = A.files.get(f.path)
  if (!entry) { mismatches.push(`${f.path}: NOT-IN-ARCHIVE`); absent++; continue }
  const data = entryBytes(A, entry)
  const archSha = sha256(data)
  if (archSha === f.sha256) shaOk++; else mismatches.push(`${f.path}: archive sha ${archSha} != manifest ${f.sha256}`)
  if (data.length === f.bytes) bytesOk++; else mismatches.push(`${f.path}: archive bytes ${data.length} != manifest ${f.bytes}`)
  const disk = path.join(EX, f.path)
  if (!fs.existsSync(disk)) { mismatches.push(`${f.path}: MISSING-ON-DISK`); continue }
  if (sha256(fs.readFileSync(disk)) === f.sha256) diskOk++; else mismatches.push(`${f.path}: disk sha != manifest`)
}
p(`sha256(archive)==manifest: ${shaOk}/${manifest.files.length}; bytes: ${bytesOk}/${manifest.files.length}; disk sha: ${diskOk}/${manifest.files.length}; absent=${absent}`)
p(`mismatches=${mismatches.length}`)
for (const m of mismatches.slice(0, 10)) p('  ' + m)
for (const name of [
  'node_modules/@deepseek-ai/dsh-subagent/lib/types/lifecycle.js',
  'node_modules/@deepseek-ai/dsh-subagent/lib/types/manager.js',
  'node_modules/@deepseek-ai/dsh-agent-loop/lib/index.js',
  'node_modules/@deepseek-ai/dsh-scope/lib/index.js',
  'node_modules/@deepseek-ai/dsh-session/lib/types/index.js',
]) {
  const e = A.files.get(name)
  if (!e) { p(`SPOT ${name}: not in archive`); continue }
  const d = entryBytes(A, e)
  const mf = manifest.files.find(x => x.path === name)
  p(`SPOT ${name}: archiveSha=${sha256(d)} size=${d.length} manifestSha=${mf ? mf.sha256 : '(none)'}`)
}

// ---------- 2. locate declared contracts ----------
h('2. Where do the _notes declarations actually live inside app.asar?')
const markers = ['TurnEndReasonMap', 'export interface SessionEventMap']
const hits = new Map(markers.map(m => [m, []]))
let scanned = 0
for (const [rel, e] of A.files) {
  if (!/\.(js|cjs|mjs|ts|json|d\.ts)$/.test(rel)) continue
  if (Number(e.size) > 8 * 1024 * 1024) continue
  const d = entryBytes(A, e)
  if (d.length !== Number(e.size)) continue
  const s = d.toString('utf8')
  scanned++
  for (const m of markers) if (s.includes(m) && hits.get(m).length < 8) hits.get(m).push(rel)
}
p(`scannedTextFiles=${scanned}`)
for (const m of markers) p(`  "${m}" -> ${hits.get(m).length} file(s): ${hits.get(m).join(', ')}`)

// ---------- 3. extracted typert file content ----------
h('3. Does the extracted dsh-api-session-controller/lib/typert.host.js contain the two declarations?')
const th = fs.readFileSync(path.join(EX, 'node_modules/@deepseek-ai/dsh-api-session-controller/lib/typert.host.js'), 'utf8')
p(`bytes=${th.length} containsTurnEndReasonMap=${th.includes('TurnEndReasonMap')} containsSessionEventMap=${th.includes('SessionEventMap')}`)
p(`containsMarkedDeclaration=${th.includes('"declaration": "export interface')}`)

// ---------- 4. runId ----------
h('4. runId: per-activation randomUUID; not in descriptor/catalog/listDescendants/prompt')
const sub = path.join(EX, 'node_modules/@deepseek-ai/dsh-subagent')
const lifecycle = fs.readFileSync(path.join(sub, 'lib/types/lifecycle.js'), 'utf8').split('\n')
const subFull = fs.readFileSync(path.join(sub, 'lib/index.js'), 'utf8').split('\n')
p('lifecycle.js matches:')
for (const [n, l] of findLines(lifecycle, /SubagentRunId|randomUUID|createActivationObserver/)) p(`  lifecycle.js:${n}: ${l.trim()}`)
p('dsh-subagent/lib/index.js matches:')
for (const [n, l] of findLines(subFull, /function createActivationObserver|createActivationObserver\(|observeActivation\(|runId: SubagentRunId|randomUUID\(\)/)) p(`  lib/index.js:${n}: ${l.trim()}`)

h('4b. all runId occurrences across extracted host .js')
const runIdFiles = []
;(function walk(d) {
  for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
    const fp = path.join(d, ent.name)
    if (ent.isDirectory()) walk(fp)
    else if (ent.name.endsWith('.js')) {
      const n = (fs.readFileSync(fp, 'utf8').match(/\brunId\b/g) || []).length
      if (n) runIdFiles.push([path.relative(path.join(EX, 'node_modules/@deepseek-ai'), fp).replace(/\\/g, '/'), n])
    }
  }
})(path.join(EX, 'node_modules/@deepseek-ai'))
p(`files=${runIdFiles.length} occurrences=${runIdFiles.reduce((a, b) => a + b[1], 0)}`)
for (const f of runIdFiles) p(`  ${f[0]}: ${f[1]}`)

h('4c. descriptor / list-children row / prompt() return')
p(`descriptor.js contains runId: ${/runId/.test(fs.readFileSync(path.join(sub, 'lib/types/descriptor.js'), 'utf8'))}`)
const lc = fs.readFileSync(path.join(sub, 'lib/types/list-children.js'), 'utf8').split('\n')
p('list-children.js 140-160:')
for (const [n, l] of lc.map((l, i) => [i + 1, l])) if (n >= 140 && n <= 160) p(`  ${n}: ${l.trim()}`)
const typesIdx = fs.readFileSync(path.join(sub, 'lib/types/index.js'), 'utf8').split('\n')
p('types/index.js 296-336:')
for (const [n, l] of typesIdx.map((l, i) => [i + 1, l])) if (n >= 296 && n <= 336) p(`  ${n}: ${l.trim()}`)

// ---------- 5. turn / status / error / claimed ----------
h('5. turn/start, turn/end, claimed, status, agent/error')
const loop = fs.readFileSync(path.join(EX, 'node_modules/@deepseek-ai/dsh-agent-loop/lib/index.js'), 'utf8').split('\n')
const show = (lines, re, label, max = 12) => {
  p(label)
  let n = 0
  for (const [ln, l] of lines.map((l, i) => [i + 1, l])) if (re.test(l) && n++ < max) p(`  ${ln}: ${l.trim()}`)
}
show(loop, /append\("turn\/start"/, 'agent-loop: turn/start append')
show(loop, /append\("turn\/end"/, 'agent-loop: turn/end append')
show(loop, /agent\/inbox\/claimed/, 'agent-loop: inbox/claimed')
show(loop, /dispatch\.emit\("agent\/status"/, 'agent-loop: agent/status emit')
show(loop, /dispatch\.emit\("agent\/error"/, 'agent-loop: agent/error emit')
show(loop, /get status\(\)/, 'agent-loop: get status()')

// ---------- 6. prompt -> message id -> spliced ----------
h('6. prompt() -> message.id -> spliced inserted[].id / source.rpcId')
const showSub = (re, label, max = 10) => {
  p(label)
  let n = 0
  for (const [ln, l] of subFull.map((l, i) => [i + 1, l])) if (re.test(l) && n++ < max) p(`  lib/index.js:${ln}: ${l.trim()}`)
}
showSub(/createUserMessage\(\{/, 'createUserMessage in submitAdmitted')
showSub(/source: options\.source/, 'source carried into message')
showSub(/rpcId: request\.requestId/, 'rpcId = requestId')
showSub(/return message\.id/, 'return message.id')
{
  const hits = []
  ;(function walk(d) {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const fp = path.join(d, ent.name)
      if (ent.isDirectory()) walk(fp)
      else if (ent.name.endsWith('.js') && fs.readFileSync(fp, 'utf8').includes('agent/inbox/spliced')) hits.push(path.relative(path.join(EX, 'node_modules/@deepseek-ai'), fp).replace(/\\/g, '/'))
    }
  })(path.join(EX, 'node_modules/@deepseek-ai'))
  p(`files mentioning agent/inbox/spliced: ${hits.join(', ')}`)
}

// ---------- 7. scope ----------
h('7. dsh-scope admission rule 305-345')
const scope = fs.readFileSync(path.join(EX, 'node_modules/@deepseek-ai/dsh-scope/lib/index.js'), 'utf8').split('\n')
for (const [n, l] of scope.map((l, i) => [i + 1, l])) if (n >= 305 && n <= 345) p(`  ${n}: ${l.trim()}`)

// ---------- 8. command/run|done ----------
h('8. dsh-commands command/run|done 295-350')
const cmd = fs.readFileSync(path.join(EX, 'node_modules/@deepseek-ai/dsh-commands/lib/index.js'), 'utf8').split('\n')
for (const [n, l] of cmd.map((l, i) => [i + 1, l])) if (n >= 295 && n <= 350) p(`  ${n}: ${l.trim()}`)

// ---------- 9. settle ----------
h('9. settle call sites')
showSub(/\.settle\(|finishDisposal/, 'settle / finishDisposal', 25)

// ---------- 10. plugin subscriptions ----------
h('10. plugin/dsh-agent-team/src: ctx.on|ctx.once|.subscribe|addListener')
{
  const src = path.join(ROOT, 'plugin', 'dsh-agent-team', 'src')
  const re = /ctx\.on\(|ctx\.once\(|\.subscribe\(|addListener\(/
  const found = []
  let files = 0
  const walk = (d) => {
    for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
      const fp = path.join(d, ent.name)
      if (ent.isDirectory()) walk(fp)
      else if (/\.(js|mjs|cjs|ts)$/.test(ent.name)) {
        files++
        fs.readFileSync(fp, 'utf8').split('\n').forEach((l, i) => { if (re.test(l)) found.push(`${path.relative(ROOT, fp)}:${i + 1}: ${l.trim()}`) })
      }
    }
  }
  walk(src)
  p(`scannedFiles=${files} matches=${found.length}`)
  for (const f of found.slice(0, 20)) p('  ' + f)
}

// ---------- 11. sessions ----------
h('11. session logs')
const ZMAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])
function decodeSession(file) {
  const buf = fs.readFileSync(file)
  const starts = []
  let at = buf.indexOf(ZMAGIC)
  while (at !== -1) {
    try { zlib.zstdDecompressSync(buf.subarray(at)); starts.push(at) } catch {}
    at = buf.indexOf(ZMAGIC, at + 1)
  }
  const events = []
  let bad = 0
  for (let i = 0; i < starts.length; i++) {
    const end = i + 1 < starts.length ? starts[i + 1] : buf.length
    let plain
    try { plain = zlib.zstdDecompressSync(buf.subarray(starts[i], end)) }
    catch { try { plain = zlib.zstdDecompressSync(buf.subarray(starts[i])) } catch { bad++; continue } }
    for (const line of plain.toString('utf8').split('\n')) {
      if (!line) continue
      try { events.push(JSON.parse(line)) } catch { bad++ }
    }
  }
  return { bytes: buf.length, frames: starts.length, events, bad }
}
const teamDir = path.join(SESS, '--D-~6280~672F~7814~53D1~90E8-agent-team--')
p(`DSH_HOME=${process.env.DSH_HOME}`)
p(`teamDirExists=${fs.existsSync(teamDir)}`)
if (fs.existsSync(teamDir)) {
  const dirs = fs.readdirSync(teamDir).filter(d => fs.statSync(path.join(teamDir, d)).isDirectory())
  p(`sessionDirs=${dirs.join(', ')}`)
  for (const d of dirs) {
    const f1 = path.join(teamDir, d, 'session.v4.jsonl.zstd')
    const f2 = path.join(teamDir, d, 'session.v4.jsonl')
    const f = fs.existsSync(f1) ? f1 : fs.existsSync(f2) ? f2 : null
    if (!f) { p(`${d}: no session file`); continue }
    const r = decodeSession(f)
    const counts = new Map()
    for (const ev of r.events) { const t = ev.type || ev.event?.type || '(none)'; counts.set(t, (counts.get(t) || 0) + 1) }
    p(`\n-- ${d}: bytes=${r.bytes} frames=${r.frames} events=${r.events.length} bad=${r.bad}`)
    p(`   turn/start=${counts.get('turn/start') || 0} turn/end=${counts.get('turn/end') || 0} agent/inbox/spliced=${counts.get('agent/inbox/spliced') || 0} command/run=${counts.get('command/run') || 0} command/done=${counts.get('command/done') || 0} subagent/descriptor=${counts.get('subagent/descriptor') || 0} subagent/catalog=${counts.get('subagent/catalog') || 0} user/message=${counts.get('user/message') || 0}`)
    const key = new Set(['turn/start', 'turn/end', 'agent/inbox/spliced', 'agent/inbox/claimed', 'command/run', 'command/done', 'subagent/descriptor', 'subagent/catalog'])
    for (const want of [5, 317, 425, 609, 610, 723, 724]) {
      const ev = r.events.find(x => x.seq === want)
      if (ev) p(`   seq${want}: type=${ev.type} data=${JSON.stringify(ev.data).slice(0, 260)}`)
    }
    // runId present anywhere in the persisted log?
    const raw = r.events.filter(e => JSON.stringify(e).includes('"runId"'))
    p(`   events containing runId: ${raw.length}`)
    // first descriptor event
    const desc = r.events.find(e => e.type === 'subagent/descriptor')
    if (desc) p(`   descriptor seq${desc.seq}: ${JSON.stringify(desc.data)}`)
  }
}

// ---------- 12. scan every agent-team session for command pairs / claimed / runId ----------
h('12. all agent-team sessions: command/run|done, claimed, runId, turn/end')
if (fs.existsSync(teamDir)) {
  const dirs = fs.readdirSync(teamDir).filter(d => fs.statSync(path.join(teamDir, d)).isDirectory())
  let totalEvents = 0, withTurnEnd = 0, withCommand = 0, claimed = 0, runId = 0
  const commandSamples = []
  for (const d of dirs) {
    const f1 = path.join(teamDir, d, 'session.v4.jsonl.zstd')
    const f = fs.existsSync(f1) ? f1 : path.join(teamDir, d, 'session.v4.jsonl')
    if (!fs.existsSync(f)) continue
    const r = decodeSession(f)
    totalEvents += r.events.length
    const te = r.events.filter(e => e.type === 'turn/end')
    if (te.length) withTurnEnd++
    const cr = r.events.filter(e => e.type === 'command/run' || e.type === 'command/done')
    if (cr.length) { withCommand++; if (commandSamples.length < 5) commandSamples.push({ d, cr: cr.map(e => ({ seq: e.seq, type: e.type, data: e.data })) }) }
    claimed += r.events.filter(e => e.type === 'agent/inbox/claimed').length
    runId += r.events.filter(e => JSON.stringify(e).includes('"runId"')).length
  }
  p(`sessions=${dirs.length} totalEvents=${totalEvents} withTurnEnd=${withTurnEnd} withCommandEvents=${withCommand} claimedEvents=${claimed} eventsWithRunId=${runId}`)
  for (const s of commandSamples) p(`  command sample ${s.d}: ${JSON.stringify(s.cr).slice(0, 500)}`)
}

// ---------- 13. whole-archive token scan ----------
h('13. whole-archive scan for turnId / executionId / runId')
{
  const groups = new Map([['turnId|TurnId|executionId|ExecutionId', []], ['runId|RunId', []]])
  for (const [rel, e] of A.files) {
    if (!/\.(js|cjs|mjs|ts|json)$/.test(rel)) continue
    if (Number(e.size) > 8 * 1024 * 1024) continue
    const d = entryBytes(A, e)
    if (d.length !== Number(e.size)) continue
    const s = d.toString('utf8')
    if (/\b(turnId|TurnId|executionId|ExecutionId)\b/.test(s)) groups.get('turnId|TurnId|executionId|ExecutionId').push(rel)
    if (/\b(runId|RunId)\b/.test(s)) groups.get('runId|RunId').push(rel)
  }
  for (const [k, v] of groups) {
    p(`  /${k}/ -> ${v.length} file(s)`)
    for (const f of v.slice(0, 12)) p(`    ${f}`)
  }
}

// ---------- 14. settlement paths ----------
h('14. subagent settlement: natural idle close vs explicit dispose')
for (const [ln, l] of subFull.map((l, i) => [i + 1, l])) if (ln >= 1920 && ln <= 1976) p(`  lib/index.js:${ln}: ${l.trim()}`)
p('finishDisposal tail (2034-2046):')
for (const [ln, l] of subFull.map((l, i) => [i + 1, l])) if (ln >= 2034 && ln <= 2046) p(`  lib/index.js:${ln}: ${l.trim()}`)
p('README.zh.md statements:')
{
  const rd = fs.readFileSync(path.join(sub, 'README.zh.md'), 'utf8').split('\n')
  for (const [ln, l] of rd.map((l, i) => [i + 1, l])) {
    if (/结算|驻留|settle/.test(l) && ln >= 115 && ln <= 215) p(`  README:${ln}: ${l.trim().slice(0, 300)}`)
  }
}
p('subagentTiming projection settled fields:')
{
  const pj = fs.readFileSync(path.join(sub, 'lib/types/projection.js'), 'utf8').split('\n')
  for (const [ln, l] of pj.map((l, i) => [i + 1, l])) if (/settled|active|lastTurnCompleted|running/.test(l) && ln >= 30 && ln <= 100) p(`  projection.js:${ln}: ${l.trim()}`)
}

// ---------- 15. persistence read + snapshotEvents deprecation ----------
h('15. sessionPersistence.open(read) and snapshotEvents deprecation')
{
  const sp = fs.readFileSync(path.join(EX, 'node_modules/@deepseek-ai/dsh-session-persistence-jsonl/lib/index.js'), 'utf8').split('\n')
  for (const [ln, l] of sp.map((l, i) => [i + 1, l])) if (ln >= 2478 && ln <= 2520) p(`  persistence-jsonl:${ln}: ${l.trim()}`)
  const ss = fs.readFileSync(path.join(EX, 'node_modules/@deepseek-ai/dsh-session/lib/types/index.js'), 'utf8').split('\n')
  for (const [ln, l] of ss.map((l, i) => [i + 1, l])) if (ln >= 560 && ln <= 590) p(`  dsh-session:${ln}: ${l.trim()}`)
}

// ---------- 16. plugin side ----------
h('16. plugin/dsh-agent-team source key lines')
{
  const idx = fs.readFileSync(path.join(ROOT, 'plugin/dsh-agent-team/src/index.js'), 'utf8').split('\n')
  for (const [ln, l] of idx.map((l, i) => [i + 1, l])) if (ln >= 80 && ln <= 100) p(`  index.js:${ln}: ${l.trim()}`)
  const obs = fs.readFileSync(path.join(ROOT, 'plugin/dsh-agent-team/src/observe.js'), 'utf8').split('\n')
  for (const [ln, l] of obs.map((l, i) => [i + 1, l])) if (ln >= 1 && ln <= 20) p(`  observe.js:${ln}: ${l.trim()}`)
  const core = fs.readFileSync(path.join(ROOT, 'plugin/dsh-agent-team/src/core.js'), 'utf8').split('\n')
  for (const [ln, l] of core.map((l, i) => [i + 1, l])) if (ln >= 50 && ln <= 70) p(`  core.js:${ln}: ${l.trim()}`)
}

// ---------- 17. live chain sample in this reviewer's own session ----------
h('17. live chain sample: spliced inserted[].id / source.rpcId in reviewer child session')
{
  for (const sid of ['74aaa225-5acd-46bb-b046-de6c2cdf8233', 'b3d5bd32-b495-4977-9425-63dc5bf414ee']) {
    const f = path.join(teamDir, sid, 'session.v4.jsonl.zstd')
    if (!fs.existsSync(f)) { p(`${sid}: missing`); continue }
    const r = decodeSession(f)
    p(`\n-- ${sid}: first 8 events of ${r.events.length}`)
    for (const ev of r.events.slice(0, 8)) {
      p(`  seq${ev.seq} ${ev.type}: ${ev.data === undefined ? '(no data)' : JSON.stringify(ev.data).slice(0, 700)}`)
    }
    const spliced = r.events.find(e => e.type === 'agent/inbox/spliced')
    if (spliced) {
      const ins = spliced.data.inserted?.[0]
      p(`  spliced.inserted[0].id=${ins?.id} role=${ins?.role} source=${JSON.stringify(ins?.source)}`)
      const um = r.events.filter(e => e.type === 'user/message')
      p(`  user/message ids=${um.map(e => e.data?.id || e.data?.message?.id).slice(0, 5).join(',')}`)
      p(`  spliced.inserted[0].id appears in a user/message: ${um.some(e => (e.data?.id || e.data?.message?.id) === ins?.id)}`)
    }
    const firstTurnEnd = r.events.find(e => e.type === 'turn/end')
    p(`  first turn/end: ${firstTurnEnd ? JSON.stringify({ seq: firstTurnEnd.seq, data: firstTurnEnd.data }) : '(none yet)'}`)
  }
}

// ---------- 18. writer-boundary scan of the architect session ----------
h('18. architect session b3d5bd32: did it write outside its own artifacts / touch forbidden paths?')
{
  const f = path.join(teamDir, 'b3d5bd32-b495-4977-9425-63dc5bf414ee', 'session.v4.jsonl.zstd')
  const r = decodeSession(f)
  const calls = r.events.filter(e => e.type === 'tool/call')
  const byName = new Map()
  for (const c of calls) byName.set(c.data.name, (byName.get(c.data.name) || 0) + 1)
  p(`tool/call count=${calls.length} byName=${JSON.stringify(Object.fromEntries([...byName].sort()))}`)
  const banned = /workbench-live-readonly|app\.asar\s*['"]?\s*(write|extract)|plugin\\dsh-agent-team\\src|settings\.yaml|\.credentials|Stop-Process|Stop-Service|dsh plugin|plugin (install|uninstall)|restart/i
  const hits = []
  for (const c of calls) {
    const s = JSON.stringify(c.data.arguments || '')
    if (banned.test(s)) hits.push({ seq: c.seq, name: c.data.name, arg: s.slice(0, 300) })
  }
  p(`calls whose arguments match forbidden-write/restart patterns: ${hits.length}`)
  for (const x of hits.slice(0, 12)) p(`  seq${x.seq} ${x.name}: ${x.arg}`)
  const writers = calls.filter(c => ['write', 'edit'].includes(c.data.name))
  p(`write/edit calls: ${writers.length}`)
  for (const w of writers) {
    let a = {}
    try { a = JSON.parse(w.data.arguments || '{}') } catch {}
    p(`  seq${w.seq} ${w.data.name} ${a.file_path || a.path || '(no path)'}`)
  }
  const bash = calls.filter(c => ['bash', 'pwsh'].includes(c.data.name))
  p(`bash/pwsh calls: ${bash.length}`)
  for (const b of bash.slice(0, 40)) {
    let a = {}
    try { a = JSON.parse(b.data.arguments || '{}') } catch {}
    const cmd = (a.command || '').replace(/\s+/g, ' ').slice(0, 180)
    p(`  seq${b.seq} ${b.data.name}: ${cmd}`)
  }
}

// ---------- 19. turnId hit context ----------
h('19. whole-archive turnId/executionId hits: are they session/run identifiers?')
{
  for (const rel of [
    'node_modules/@deepseek-ai/dsh-experimental-inspector/lib/devtools/chunks/common-Bs7hSOUj.js',
    'node_modules/@deepseek-ai/dsh-tool-cordis/lib/types/api-catalog.js',
  ]) {
    const e = A.files.get(rel)
    if (!e) { p(`${rel}: absent`); continue }
    const s = entryBytes(A, e).toString('utf8').split('\n')
    p(`-- ${rel}`)
    for (const [ln, l] of s.map((l, i) => [i + 1, l])) if (/\b(turnId|TurnId|executionId|ExecutionId)\b/.test(l)) p(`  ${ln}: ${l.trim().slice(0, 300)}`)
  }
}

// ---------- 20. spliced source.rpcId: follow-up vs initial ----------
h('20. agent/inbox/spliced with source.rpcId across all agent-team sessions')
{
  let totalSpliced = 0, withRpc = 0, firstSeq5 = 0
  const samples = []
  for (const d of fs.readdirSync(teamDir)) {
    const f = path.join(teamDir, d, 'session.v4.jsonl.zstd')
    if (!fs.existsSync(f)) continue
    const r = decodeSession(f)
    for (const ev of r.events) {
      if (ev.type !== 'agent/inbox/spliced') continue
      totalSpliced++
      const ins = ev.data.inserted || []
      for (const m of ins) if (m.source && m.source.rpcId !== undefined) {
        withRpc++
        if (ev.seq === 5) firstSeq5++
        if (samples.length < 10) samples.push({ session: d, seq: ev.seq, target: ev.data.target, id: m.id, source: m.source })
      }
    }
  }
  p(`splicedEvents=${totalSpliced} insertedWithRpcId=${withRpc} ofWhichSeq5=${firstSeq5}`)
  for (const s of samples) p(`  ${s.session} seq${s.seq} target=${s.target} id=${s.id} source=${JSON.stringify(s.source)}`)
}

console.log(out.join('\n'))
