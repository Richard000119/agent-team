// V06-RUN-001 rev.2 narrow re-review probe (read-only).
// Run with: C:\nvm4w\nodejs\node.exe projects\workbench-v06\artifacts\v06-run-001-review2-probe.mjs
// Only reads: app.asar, project artifacts, plugin src, session logs. Writes nothing.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import zlib from 'node:zlib'

const ROOT = 'D:\\技术研发部\\agent-team'
const PJ = path.join(ROOT, 'projects', 'workbench-v06')
const EX = path.join(PJ, 'artifacts', 'V06-RUN-001-host-extracts')
const EX2 = path.join(PJ, 'artifacts', 'V06-RUN-001-host-extracts-rev2')
const ASAR = 'C:\\Users\\Administrator\\AppData\\Local\\Programs\\DSH Desktop\\resources\\app.asar'
const SESS = path.join(process.env.DSH_HOME, 'sessions')
const TEAM = path.join(SESS, '--D-~6280~672F~7814~53D1~90E8-agent-team--')

const out = []
let n = 0
const h = (t) => out.push(`\n===== [${++n}] ${t} =====`)
const p = (...a) => out.push(a.join(' '))
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex')

function openAsar() {
  const buf = fs.readFileSync(ASAR)
  const hs = buf.readUInt32LE(12)
  const hdr = JSON.parse(buf.subarray(16, 16 + hs).toString('utf8'))
  const ds = 8 + buf.readUInt32LE(4)
  const files = new Map()
  ;(function walk(node, parent) {
    for (const [name, e] of Object.entries(node.files || {})) {
      const rel = parent ? `${parent}/${name}` : name
      if (e.files) walk(e, rel)
      else if (e.offset !== undefined) files.set(rel, e)
    }
  })(hdr, '')
  return { buf, ds, files }
}
const A = openAsar()
const bytes = (e) => A.buf.subarray(A.ds + Number(e.offset), A.ds + Number(e.offset) + Number(e.size))

const ZM = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])
function decodeSession(file) {
  const buf = fs.readFileSync(file)
  const starts = []
  let at = buf.indexOf(ZM)
  while (at !== -1) {
    try { zlib.zstdDecompressSync(buf.subarray(at)); starts.push(at) } catch {}
    at = buf.indexOf(ZM, at + 1)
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

// 0. rev2 artifact identity
h('0. rev2 md/json size + sha256')
for (const [name, want] of [
  ['V06-RUN-001-host-run-capability.md', '30d9c09fe229bf9023e3a9d2c163d942223d05f1af4bb680fbae9c6097c48b2a'],
  ['V06-RUN-001-evidence.json', '641492267670e3483a44f5f6bdee93833c6ffe4204b7975d588ac16bb849e986'],
]) {
  const fp = path.join(PJ, 'artifacts', name)
  const st = fs.statSync(fp)
  const got = sha(fs.readFileSync(fp))
  p(`${name}: bytes=${st.size} mtime=${st.mtime.toString()} sha256=${got} matchClaimed=${got === want}`)
}

// 1. base manifest untouched + spot hashes
h('1. base manifest (241) not overwritten; spot sha256 vs asar')
{
  const mf = path.join(EX, '_extract-manifest.json')
  const st = fs.statSync(mf)
  const man = JSON.parse(fs.readFileSync(mf, 'utf8'))
  p(`manifest mtime=${st.mtime.toString()} bytes=${st.size} count=${man.count} files=${man.files.length} readAt=${man.readAt}`)
  p(`manifest sha256=${sha(fs.readFileSync(mf))}`)
  let ok = 0
  for (const rel of [
    'node_modules/@deepseek-ai/dsh-subagent/lib/types/lifecycle.js',
    'node_modules/@deepseek-ai/dsh-subagent/lib/types/manager.js',
    'node_modules/@deepseek-ai/dsh-agent-loop/lib/index.js',
    'node_modules/@deepseek-ai/dsh-session/lib/types/index.js',
    'node_modules/@deepseek-ai/dsh-scope/lib/index.js',
  ]) {
    const f = man.files.find(x => x.path === rel)
    const e = A.files.get(rel)
    if (!f || !e) { p(`  SPOT ${rel}: missing`); continue }
    const d = sha(bytes(e))
    const disk = sha(fs.readFileSync(path.join(EX, rel)))
    if (d === f.sha256 && disk === f.sha256) ok++
    p(`  SPOT ${rel}: archive=${d.slice(0, 16)} disk=${disk.slice(0, 16)} manifest=${f.sha256.slice(0, 16)} ok=${d === f.sha256 && disk === f.sha256}`)
  }
  p(`spot ok=${ok}/5`)
  p(`base manifest includes dsh-tool-cordis: ${man.files.some(x => x.path.includes('dsh-tool-cordis'))}`)
}

// 2. rev2 manifest: 15 files vs asar and disk
h('2. rev2 manifest (15) full sha256 vs asar and extracted copy')
{
  const man = JSON.parse(fs.readFileSync(path.join(EX2, '_extract-manifest.json'), 'utf8'))
  p(`count=${man.count} files=${man.files.length} archiveBytes=${man.archiveBytes} readAt=${man.readAt}`)
  let okA = 0, okD = 0
  const bad = []
  for (const f of man.files) {
    if (!f.path.startsWith('node_modules/@deepseek-ai/dsh-tool-cordis/')) bad.push(`${f.path}: outside dsh-tool-cordis`)
    const e = A.files.get(f.path)
    if (!e) { bad.push(`${f.path}: not in archive`); continue }
    const d = sha(bytes(e))
    if (d === f.sha256 && Number(f.bytes) === Number(e.size)) okA++; else bad.push(`${f.path}: archive mismatch`)
    const disk = path.join(EX2, f.path)
    if (!fs.existsSync(disk) || sha(fs.readFileSync(disk)) !== f.sha256) bad.push(`${f.path}: disk mismatch`)
    else okD++
  }
  p(`archive sha/bytes ok=${okA}/${man.files.length}; disk sha ok=${okD}/${man.files.length}; problems=${bad.length}`)
  for (const b of bad) p('  ' + b)
}

// 3. whole-archive token scan
h('3. whole-archive scan: ModRegister|ModsApi|prompt.submit|turn.complete|ModEvents and Turn* declarations')
{
  const groups = new Map([
    ['ModRegister', []], ['ModsApi', []], ['prompt.submit', []], ['turn.complete', []], ['ModEvents', []],
    ['TurnStartInput', []], ['TurnStartResult', []], ['TurnCompleteInput', []], ['PromptSubmitInput', []],
  ])
  let scanned = 0
  for (const [rel, e] of A.files) {
    if (!/\.(js|cjs|mjs|ts|json)$/.test(rel)) continue
    if (Number(e.size) > 8 * 1024 * 1024) continue
    const d = bytes(e)
    if (d.length !== Number(e.size)) continue
    const s = d.toString('utf8')
    scanned++
    for (const k of groups.keys()) if (s.includes(k)) groups.get(k).push(rel)
  }
  p(`scannedTextFiles=${scanned}`)
  for (const [k, v] of groups) {
    p(`  "${k}" -> ${v.length} file(s)`)
    for (const f of v.slice(0, 8)) p(`    ${f}`)
  }
}

// 4. rev2 catalog line context
h('4. rev2 api-catalog.js cited lines')
{
  const f = path.join(EX2, 'node_modules/@deepseek-ai/dsh-tool-cordis/lib/types/api-catalog.js')
  const lines = fs.readFileSync(f, 'utf8').split('\n')
  for (const [a, b] of [[6182, 6206], [6504, 6511], [8288, 8318]]) {
    p(`-- lines ${a}-${b}`)
    for (let i = a - 1; i < Math.min(b, lines.length); i++) p(`  ${i + 1}: ${lines[i].slice(0, 260)}`)
  }
}

// 5. B7 code/doc lines
h('5. subagent/end settlement lines cited by rev.2')
{
  const sub = path.join(EX, 'node_modules/@deepseek-ai/dsh-subagent')
  const idx = fs.readFileSync(path.join(sub, 'lib/index.js'), 'utf8').split('\n')
  for (const [a, b] of [[1698, 1706], [1920, 1946], [2032, 2046], [2047, 2063]]) {
    p(`-- lib/index.js ${a}-${b}`)
    for (let i = a - 1; i < Math.min(b, idx.length); i++) p(`  ${i + 1}: ${idx[i].trim()}`)
  }
  const rd = fs.readFileSync(path.join(sub, 'README.zh.md'), 'utf8').split('\n')
  for (const ln of [117, 118, 119, 120, 121, 209]) p(`  README.zh.md:${ln}: ${(rd[ln - 1] || '').trim().slice(0, 300)}`)
}

// 6. regression spot checks (rev1-passed conclusions)
h('6. regression: runId / turn / reason / claimed live-only')
{
  const sub = path.join(EX, 'node_modules/@deepseek-ai/dsh-subagent')
  const lifecycle = fs.readFileSync(path.join(sub, 'lib/types/lifecycle.js'), 'utf8').split('\n')
  p(`lifecycle.js:48: ${lifecycle[47].trim()}`)
  const idx = fs.readFileSync(path.join(sub, 'lib/index.js'), 'utf8').split('\n')
  for (const ln of [1834, 1865, 3307, 3308]) p(`  lib/index.js:${ln}: ${idx[ln - 1].trim()}`)
  p(`descriptor.js contains runId: ${/runId/.test(fs.readFileSync(path.join(sub, 'lib/types/descriptor.js'), 'utf8'))}`)
  const lc = fs.readFileSync(path.join(sub, 'lib/types/list-children.js'), 'utf8').split('\n')
  p(`list-children.js:146-151: ${lc.slice(145, 151).map(s => s.trim()).join(' | ')}`)
  const ti = fs.readFileSync(path.join(sub, 'lib/types/index.js'), 'utf8').split('\n')
  p(`types/index.js:329-331: ${ti.slice(328, 331).map(s => s.trim()).join(' | ')}`)
  const loop = fs.readFileSync(path.join(EX, 'node_modules/@deepseek-ai/dsh-agent-loop/lib/index.js'), 'utf8').split('\n')
  p(`agent-loop:945: ${loop[944].trim()}`)
  p(`agent-loop:1029-1032: ${loop.slice(1028, 1032).map(s => s.trim()).join(' | ')}`)
  const notes = fs.readFileSync(path.join(EX, '_notes/TurnEndReasonMap.declaration.txt'), 'utf8')
  p(`reason kinds present: ${['completed', 'aborted', 'blocked', 'error', 'max-tokens', 'interrupted', 'forked'].filter(k => notes.includes(k)).join(',')}`)

  // sessions
  let total = 0, claimed = 0, runId = 0, commandPairs = 0, withTurnEnd = 0
  const dirs = fs.readdirSync(TEAM).filter(d => fs.statSync(path.join(TEAM, d)).isDirectory())
  for (const d of dirs) {
    const f = path.join(TEAM, d, 'session.v4.jsonl.zstd')
    if (!fs.existsSync(f)) continue
    const r = decodeSession(f)
    total += r.events.length
    claimed += r.events.filter(e => e.type === 'agent/inbox/claimed').length
    runId += r.events.filter(e => JSON.stringify(e).includes('"runId"')).length
    commandPairs += r.events.filter(e => e.type === 'command/run' || e.type === 'command/done').length
    if (r.events.some(e => e.type === 'turn/end')) withTurnEnd++
  }
  p(`sessions=${dirs.length} totalEvents=${total} claimedEvents=${claimed} eventsWithRunId=${runId} commandEvents=${commandPairs} withTurnEnd=${withTurnEnd}`)
}

// 7. read-only boundary of the rev.2 author session
h('7. rev.2 author session b3d5bd32: write/edit targets and forbidden patterns')
{
  const f = path.join(TEAM, 'b3d5bd32-b495-4977-9425-63dc5bf414ee', 'session.v4.jsonl.zstd')
  const r = decodeSession(f)
  const calls = r.events.filter(e => e.type === 'tool/call')
  p(`events=${r.events.length} tool/calls=${calls.length}`)
  const writers = calls.filter(c => ['write', 'edit'].includes(c.data.name))
  const paths = []
  for (const w of writers) {
    let a = {}
    try { a = JSON.parse(w.data.arguments || '{}') } catch {}
    paths.push({ seq: w.seq, name: w.data.name, p: a.file_path || a.path || '(none)' })
  }
  p(`write/edit calls since rev.1 (all): ${writers.length}`)
  for (const x of paths) p(`  seq${x.seq} ${x.name} ${x.p}`)
  const outside = paths.filter(x => !/V06-RUN-001/.test(x.p) && !/V06-RUN-001/.test(x.p.replace(/\\/g, '/')))
  p(`write/edit outside V06-RUN-001 artifacts: ${outside.length}`)
  const bad = calls.filter(c => /workbench-live-readonly|dsh-agent-team\\src|settings\.yaml|Stop-Process|Stop-Service|dsh plugin|plugin (install|uninstall)|restart/i.test(JSON.stringify(c.data.arguments || '')))
  p(`calls matching forbidden-write/restart tokens (may include read-only mentions): ${bad.length}`)
  for (const b of bad.slice(0, 10)) p(`  seq${b.seq} ${b.data.name}: ${JSON.stringify(b.data.arguments).slice(0, 240)}`)
}

// 8. shell write-ish commands in the author session
h('8. author session shell commands with write verbs')
{
  const f = path.join(TEAM, 'b3d5bd32-b495-4977-9425-63dc5bf414ee', 'session.v4.jsonl.zstd')
  const r = decodeSession(f)
  const calls = r.events.filter(e => e.type === 'tool/call' && ['bash', 'pwsh'].includes(e.data.name))
  const re = /Out-File|Set-Content|Add-Content|Copy-Item|Move-Item|Remove-Item|New-Item|\s>\s|>>/
  const hits = []
  for (const c of calls) {
    let a = {}
    try { a = JSON.parse(c.data.arguments || '{}') } catch {}
    const cmd = a.command || ''
    if (re.test(cmd)) hits.push({ seq: c.seq, cmd: cmd.replace(/\s+/g, ' ').slice(0, 300) })
  }
  p(`bash/pwsh calls=${calls.length}; write-ish=${hits.length}`)
  for (const x of hits) p(`  seq${x.seq}: ${x.cmd}`)
  p(`asar bytes=${fs.statSync(ASAR).size} mtime=${fs.statSync(ASAR).mtime.toString()}`)
}

// 9. >8MiB archive files: could they hide an implementation?
h('9. archive files >8MiB: token scan (the 2 skipped by the author scan)')
{
  const big = [...A.files.entries()].filter(([, e]) => Number(e.size) > 8 * 1024 * 1024)
  p(`files>8MiB=${big.length}`)
  const toks = ['ModRegister', 'ModsApi', 'prompt.submit', 'turn.complete', 'TurnStartInput', 'TurnCompleteInput', 'PromptSubmitInput', 'ModEvents']
  for (const [rel, e] of big) {
    const s = bytes(e).toString('utf8')
    p(`  ${e.size} ${rel} hits=${JSON.stringify(toks.filter(t => s.includes(t)))}`)
  }
}

// 10. git commands and plugin/live-readonly mtimes
h('10. author session git commands; plugin and live-readonly mtimes')
{
  const f = path.join(TEAM, 'b3d5bd32-b495-4977-9425-63dc5bf414ee', 'session.v4.jsonl.zstd')
  const r = decodeSession(f)
  const calls = r.events.filter(e => e.type === 'tool/call' && ['bash', 'pwsh'].includes(e.data.name))
  const gits = []
  for (const c of calls) {
    let a = {}
    try { a = JSON.parse(c.data.arguments || '{}') } catch {}
    const cmd = a.command || ''
    if (/\bgit\b/.test(cmd)) gits.push({ seq: c.seq, cmd: cmd.replace(/\s+/g, ' ').slice(0, 260) })
  }
  p(`git-mentioning shell calls=${gits.length}`)
  for (const x of gits) p(`  seq${x.seq}: ${x.cmd}`)
  for (const rel of [
    'plugin/dsh-agent-team/src/index.js',
    'plugin/dsh-agent-team/src/evidence-index.js',
    'plugin/dsh-agent-team/test/evidence-index.test.js',
  ]) {
    const st = fs.statSync(path.join(ROOT, rel))
    p(`  ${rel}: mtime=${st.mtime.toString()} bytes=${st.size}`)
  }
  const lr = path.join(ROOT, 'projects', 'workbench-live-readonly')
  if (fs.existsSync(lr)) {
    const newest = []
    ;(function walk(d) {
      for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
        const fp = path.join(d, ent.name)
        if (ent.isDirectory()) walk(fp)
        else { const st = fs.statSync(fp); newest.push([st.mtimeMs, path.relative(ROOT, fp)]) }
      }
    })(lr)
    newest.sort((a, b) => b[0] - a[0])
    p(`  workbench-live-readonly newest files:`)
    for (const [ms, rel] of newest.slice(0, 5)) p(`    ${new Date(ms).toString()} ${rel}`)
  }
}

// 11. who wrote plugin/live-readonly? scan every session's write/edit targets
h('11. all sessions: write/edit targets under plugin/ or workbench-live-readonly')
{
  const dirs = fs.readdirSync(TEAM).filter(d => fs.statSync(path.join(TEAM, d)).isDirectory())
  const bySession = new Map()
  for (const d of dirs) {
    const f = path.join(TEAM, d, 'session.v4.jsonl.zstd')
    if (!fs.existsSync(f)) continue
    const r = decodeSession(f)
    for (const c of r.events) {
      if (c.type !== 'tool/call' || !['write', 'edit'].includes(c.data?.name)) continue
      let a = {}
      try { a = JSON.parse(c.data.arguments || '{}') } catch {}
      const fp = a.file_path || a.path || ''
      if (/plugin[\\/]|workbench-live-readonly/i.test(fp)) {
        const arr = bySession.get(d) || []
        arr.push({ seq: c.seq, name: c.data.name, fp })
        bySession.set(d, arr)
      }
    }
  }
  p(`sessions touching plugin/ or live-readonly via write/edit: ${bySession.size}`)
  for (const [sid, arr] of bySession) {
    p(`  ${sid}: ${arr.length} call(s)`)
    for (const x of arr.slice(0, 8)) p(`    seq${x.seq} ${x.name} ${x.fp}`)
  }
  p(`RUN-001 author b3d5bd32 present: ${bySession.has('b3d5bd32-b495-4977-9425-63dc5bf414ee')}`)
}

console.log(out.join('\n'))
