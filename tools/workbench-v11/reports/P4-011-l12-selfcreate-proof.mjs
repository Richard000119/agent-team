// PROVE the causal chain: a read CREATES the directory it later fails on.
//
// agent_team.py:59   lock_path.parent.mkdir(parents=True, exist_ok=True)
// p0-read.py:68      for entry in projects.iterdir()      -> sees the new dir
// p0-read.py:74      safe(root,'projects/'+slug+'/project.json')  -> missing
// p0-read.py:85      errors.append({'code':'SOURCE_INVALID', ...})
//
// The reader therefore manufactures the very directory that makes it report
// SOURCE_INVALID on the next call. This probe demonstrates the transition on
// a scratch directory:
//
//   step 1: a directory with NO legacy files does not exist yet
//   step 2: run the reader -> does the directory appear?
//   step 3: run the reader again -> is SOURCE_INVALID now reported for it?
//
// READ-ONLY against the real repository; the demonstration runs entirely in
// a %TEMP% scratch root.

import { readFileSync, existsSync, mkdirSync, rmSync, cpSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'

const ROOT = process.cwd()
const TMP = join(tmpdir(), 'p4-selfcreate')
rmSync(TMP, { recursive: true, force: true })
mkdirSync(TMP, { recursive: true })

const PY = process.env.DSH_PYTHON ||
  join(process.env.LOCALAPPDATA, 'Programs', 'DSH Desktop', 'resources', 'office-runtime', 'primary-runtime', 'dependencies', 'python', 'python.exe')
const SCRIPT = join(ROOT, 'plugin', 'dsh-agent-team', 'src', 'p0-read.py')

const out = []

// Build a scratch root that mirrors the real one but has NO workbench-v11.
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
  if (d.name === 'workbench-v11') continue
  cpSync(join(ROOT, 'projects', d.name), join(TMP, 'projects', d.name), { recursive: true })
}

const readOnce = (label) => {
  const r = spawnSync(PY, [SCRIPT, '--root', TMP], {
    input: JSON.stringify({ workspaceId: '24730db3-5382-4239-b570-8ab946ad1bd5' }),
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  let p = null
  try { p = JSON.parse(r.stdout) } catch { /* raw */ }
  const data = p && p.data
  const errs = (data && data.errors) || []
  out.push(`${label}:`)
  out.push(`  errors = ${errs.length}`)
  for (const e of errs) out.push(`    ${JSON.stringify(e)}`)
  out.push(`  partial = ${data && data.partial}`)
  const dir = join(TMP, 'projects', 'workbench-v11')
  out.push(`  projects/workbench-v11 exists NOW = ${existsSync(dir)}`)
  if (existsSync(dir)) {
    out.push(`    contents = ${readdirSync(dir).join(', ')}`)
  }
  return errs
}

out.push('=== step 1: fresh scratch root, workbench-v11 absent ===')
const probe = join(TMP, 'projects', 'workbench-v11')
out.push(`  before any read: projects/workbench-v11 exists = ${existsSync(probe)}`)
out.push('')

out.push('=== step 2: FIRST read ===')
readOnce('  first read')

out.push('')
out.push('=== step 3: SECOND read (the directory now exists) ===')
readOnce('  second read')

out.push('')
out.push('=== CONCLUSION ===')
out.push('  If the first read created the directory and the second read')
out.push('  reports SOURCE_INVALID for it, then the reader is self-poisoning:')
out.push('  a read creates the condition it later reports as an error.')
out.push('')
out.push(`  scratch root = ${TMP}`)

rmSync(TMP, { recursive: true, force: true })
process.stdout.write(out.join('\n') + '\n')
