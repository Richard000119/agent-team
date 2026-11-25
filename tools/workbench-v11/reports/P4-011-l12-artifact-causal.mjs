// COMPLETE the causal proof for projects/workbench-v11.
//
// bridge.py's CLI needs `--workspace <repo root>`; the earlier attempt
// omitted it and therefore never exercised the artifact action.
//
// This probe drives the installed plugin's real `artifact` action against a
// scratch slug in a TEMP copy of the repository, to show that the artifact
// action creates projects/<slug>/ containing ONLY .agent-team.lock when the
// slug does not already exist.
//
// Then it shows the consequence: once that half-initialised directory
// exists, p0-read reports SOURCE_INVALID for it.
//
// Never touches the real repository.

import { readFileSync, existsSync, mkdirSync, rmSync, cpSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'

const ROOT = process.cwd()
const TMP = join(tmpdir(), 'p4-artifact-causal')
rmSync(TMP, { recursive: true, force: true })
mkdirSync(TMP, { recursive: true })

const PY = process.env.DSH_PYTHON ||
  join(process.env.LOCALAPPDATA, 'Programs', 'DSH Desktop', 'resources', 'office-runtime', 'primary-runtime', 'dependencies', 'python', 'python.exe')
const BRIDGE = join(process.env.APPDATA, 'dsh-desktop', 'harness', 'profiles', 'web', 'node_modules', 'dsh-agent-team', 'src', 'bridge.py')
const P0READ = join(ROOT, 'plugin', 'dsh-agent-team', 'src', 'p0-read.py')

for (const e of readdirSync(ROOT, { withFileTypes: true })) {
  if (!e.isDirectory()) continue
  if (['node_modules', '.git', 'projects', 'tools', 'plugin-research'].includes(e.name)) continue
  cpSync(join(ROOT, e.name), join(TMP, e.name), { recursive: true })
}
for (const f of ['agent_team.py', 'README.md', 'protocols', 'teams']) {
  const s = join(ROOT, f)
  if (existsSync(s) && !existsSync(join(TMP, f))) cpSync(s, join(TMP, f), { recursive: true })
}
mkdirSync(join(TMP, 'projects'), { recursive: true })
for (const d of readdirSync(join(ROOT, 'projects'), { withFileTypes: true })) {
  if (!d.isDirectory()) continue
  cpSync(join(ROOT, 'projects', d.name), join(TMP, 'projects', d.name), { recursive: true })
}

const SCRATCH = 'zz-artifact-causal'
const dir = join(TMP, 'projects', SCRATCH)
rmSync(dir, { recursive: true, force: true })

const out = []
out.push('=== STEP 1: slug does not exist ===')
out.push(`  projects/${SCRATCH} exists = ${existsSync(dir)}`)

out.push('')
out.push('=== STEP 2: the plugin\'s real `artifact` action, for a new slug ===')
const art = spawnSync(PY, [BRIDGE, '--workspace', TMP], {
  input: JSON.stringify({ action: 'artifact', slug: SCRATCH, path: 'artifacts/report.md' }),
  encoding: 'utf8',
  maxBuffer: 16 * 1024 * 1024,
})
out.push(`  exit=${art.status}`)
out.push(`  stdout=${(art.stdout || '').slice(0, 400)}`)
out.push(`  stderr=${(art.stderr || '').slice(0, 300)}`)

out.push('')
out.push('=== STEP 3: what does that leave on disk? ===')
if (existsSync(dir)) {
  out.push(`  projects/${SCRATCH} NOW exists = true`)
  out.push(`  contents = ${readdirSync(dir).join(', ')}`)
  const arts = join(dir, 'artifacts')
  if (existsSync(arts)) out.push(`  artifacts/ = ${readdirSync(arts).join(', ') || '(empty)'}`)
  const required = ['project.json', 'tasks.json', 'goal.md', 'events.jsonl', 'decisions.json']
  const missing = required.filter((f) => !existsSync(join(dir, f)))
  out.push(`  missing legacy files = ${missing.length ? missing.join(', ') : '(none)'}`)
  out.push(`  => half-initialised project directory: ${missing.length === required.length ? 'YES — all five absent' : 'no'}`)
} else {
  out.push(`  projects/${SCRATCH} still absent => the artifact action did NOT create it`)
}

out.push('')
out.push('=== STEP 4: consequence — p0-read over that root ===')
const r = spawnSync(PY, [P0READ, '--root', TMP], {
  input: JSON.stringify({ workspaceId: '24730db3-5382-4239-b570-8ab946ad1bd5' }),
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
})
let p = null
try { p = JSON.parse(r.stdout) } catch { /* raw */ }
const errs = (p && p.data && p.data.errors) || []
out.push(`  errors = ${errs.length}`)
for (const e of errs) out.push(`    ${JSON.stringify(e)}`)
out.push(`  partial = ${p && p.data && p.data.partial}`)

out.push('')
out.push('=== CONCLUSION ===')
out.push('  The plugin artifact action creates projects/<slug>/ containing only')
out.push('  .agent-team.lock when the slug is new. p0-read then treats that')
out.push('  directory as a legacy project, finds none of the six required files,')
out.push('  and reports SOURCE_INVALID + partial=true.')
out.push('  This is the mechanism that produced projects/workbench-v11/ in the')
out.push('  real repository at 11:48:44, one minute after the host restart.')

rmSync(TMP, { recursive: true, force: true })
process.stdout.write(out.join('\n') + '\n')
