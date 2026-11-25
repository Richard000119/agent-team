// Verify the D-13 fix against the REAL repository, WITHOUT deleting anything.
//
// The fix has two independent halves:
//   (a) the code no longer treats a non-project directory under projects/
//       as a project  => p0-read must return errors=[] / partial=false
//   (b) the code no longer writes a lock into a directory it does not own
//
// This probe proves (a) on the live repository by running the patched p0
// read path against the real root. It also records the directory state
// BEFORE and AFTER, proving the read created nothing.
//
// NOTE ON THE READ PATH: `p0-read.py` on its own is the raw legacy sampler.
// The `registered` / `identityStatus` fields and the task identity count
// come from p0-store.py's enrich_read, which is what the plugin's
// `p0-read` ACTION runs. The probe therefore drives the store's execute()
// for the action — the same path the host uses — so that registered /
// unregistered / task_identities are the real numbers.
//
// Nothing is deleted here. Removing the leftover directory is a separate,
// explicitly-authorised step.
//
// READ-ONLY with respect to the repository.

import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

const ROOT = process.cwd()
const PY = process.env.DSH_PYTHON ||
  join(process.env.LOCALAPPDATA, 'Programs', 'DSH Desktop', 'resources', 'office-runtime', 'primary-runtime', 'dependencies', 'python', 'python.exe')
const STRAY = join(ROOT, 'projects', 'workbench-v11')
const SCRIPT = join(process.env.TEMP, 'p4-d13-fix-verify.py')

const out = []
const snapshot = () => {
  if (!existsSync(STRAY)) return '(absent)'
  const walk = (dir, prefix = '') => {
    const items = []
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name)
      const rel = prefix + e.name
      if (e.isDirectory()) items.push(rel + '/', ...walk(p, rel + '/'))
      else items.push(rel + ` (${statSync(p).size}B)`)
    }
    return items
  }
  return walk(STRAY).sort().join(', ')
}

out.push('=== D-13 fix verification on the REAL repository ===')
out.push('')
out.push('--- state BEFORE the read ---')
const before = snapshot()
out.push(`  projects/workbench-v11 = ${before}`)

// The probe script is written to a FILE and run, never passed inline: the
// Windows console code page mangles CJK in an inline payload, and the
// repository path contains CJK.
const PY_SCRIPT = [
  'import importlib.util, json, sys',
  'from pathlib import Path',
  `REPO = Path(r'${ROOT}')`,
  "sys.path.insert(0, str(REPO / 'plugin' / 'dsh-agent-team' / 'src'))",
  "spec = importlib.util.spec_from_file_location('p0store', str(REPO / 'plugin' / 'dsh-agent-team' / 'src' / 'p0-store.py'))",
  'p0 = importlib.util.module_from_spec(spec)',
  'spec.loader.exec_module(p0)',
  "REQ = {'action':'p0-read','contractVersion':1,",
  "       'workspaceId':'24730db3-5382-4239-b570-8ab946ad1bd5',",
  "       'workspaceKey':'9fb74ca6-2831-495b-aa4f-3453710a44cd',",
  "       'missionIdentity':{'missionId':'team-smoke','generation':None}}",
  'try:',
  "    data, err = p0.execute(REPO, REQ)",
  '    if err is None:',
  "        print(json.dumps({'ok': True, 'data': data}))",
  '    else:',
  "        print(json.dumps({'ok': False, 'error': str(err)[:400]}))",
  'except Exception as exc:',
  "    print(json.dumps({'ok': False, 'error': str(exc)[:400], 'type': type(exc).__name__}))",
].join('\n')
writeFileSync(SCRIPT, PY_SCRIPT, 'utf8')

const r = spawnSync(PY, [SCRIPT], {
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
})

out.push('')
out.push(`--- p0-read exit = ${r.status} ---`)
if (r.stderr && r.stderr.trim()) out.push(`  stderr: ${r.stderr.trim().slice(0, 400)}`)

let j = null
try { j = JSON.parse(r.stdout) } catch (e) { out.push(`  stdout not JSON: ${(r.stdout || '').slice(0, 300)}`) }

// p0.execute returns the read payload directly; the wrapper only appears on
// the error path.
const d = j && j.ok === true ? j.data : (j && j.missions ? j : null)
if (d && Array.isArray(d.missions)) {
  const errors = d.errors || []
  const slugs = (d.missions || []).map((m) => m.slug)
  const registered = (d.missions || []).filter((m) => m.identityStatus === 'registered').length
  const taskIdentities = (d.missions || []).reduce((n, m) => n + (m.taskIdentities || []).length, 0)

  out.push('')
  out.push('--- results ---')
  out.push(`  errors            = ${errors.length}`)
  for (const e of errors) out.push(`    ${JSON.stringify(e)}`)
  out.push(`  partial           = ${d.partial}`)
  out.push(`  missions          = ${(d.missions || []).length}`)
  out.push(`  registered        = ${registered}`)
  out.push(`  unregistered      = ${JSON.stringify((d.missions || []).filter((m) => m.identityStatus !== 'registered').map((m) => m.slug))}`)
  out.push(`  task_identities   = ${taskIdentities}`)
  out.push(`  workbench-v11 among missions = ${slugs.includes('workbench-v11')}`)
  out.push('')

  const checks = [
    ['errors == []', errors.length === 0],
    ['partial == false', d.partial === false],
    ['12 missions', (d.missions || []).length === 12],
    ['12 registered', registered === 12],
    ['0 unregistered', (d.missions || []).every((m) => m.identityStatus === 'registered')],
    ['48 task identities', taskIdentities === 48],
    ['workbench-v11 NOT a mission', !slugs.includes('workbench-v11')],
  ]
  let ok = true
  for (const [name, pass] of checks) {
    out.push(`  [${pass ? 'PASS' : 'FAIL'}] ${name}`)
    if (!pass) ok = false
  }
  out.push('')
  out.push(`  OVERALL: ${ok ? 'PASS — the fix works on the real repository' : 'FAIL'}`)
} else {
  out.push('')
  out.push('  OVERALL: FAIL — could not parse the p0-read payload')
}

out.push('')
out.push('--- state AFTER the read (must be identical) ---')
const after = snapshot()
out.push(`  projects/workbench-v11 = ${after}`)
out.push(`  unchanged = ${before === after}`)

process.stdout.write(out.join('\n') + '\n')
process.exit(d && Array.isArray(d.errors) && d.errors.length === 0 && d.partial === false ? 0 : 1)
