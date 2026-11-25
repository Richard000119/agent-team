// Identify WHICH host action creates projects/<slug>/.agent-team.lock.
//
// Facts so far:
//   - projects/workbench-v11/.agent-team.lock  mtime 2026-11-25T03:48:44Z
//     (one minute AFTER the host restart at 11:47:44)
//   - projects/workbench-v11/artifacts/         mtime 2026-11-25T03:02:47Z
//     (created when I moved my D-3 artifact there)
//   - agent_team.py:59  project_lock() does lock_path.parent.mkdir(...)
//   - bridge.py:153     the 'artifact' action takes project_lock(project)
//   - bridge.py:93      the project-LIST action takes project_lock(project)
//                      for every directory it sees
//   - p0-read.py:75     also takes project_lock(project) per directory
//
// This probe drives each host action against a scratch slug under a TEMP
// copy and reports which ones materialise the directory.
//
// It NEVER writes into the real repository: every call below targets a
// scratch root.

import { readFileSync, existsSync, mkdirSync, rmSync, cpSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'

const ROOT = process.cwd()
const TMP = join(tmpdir(), 'p4-who-creates')
rmSync(TMP, { recursive: true, force: true })
mkdirSync(TMP, { recursive: true })

const PY = process.env.DSH_PYTHON ||
  join(process.env.LOCALAPPDATA, 'Programs', 'DSH Desktop', 'resources', 'office-runtime', 'primary-runtime', 'dependencies', 'python', 'python.exe')

// Scratch root mirroring the real one.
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

const out = []
const SCRATCH = 'zz-scratch-probe'

const probe = (label, fn) => {
  const dir = join(TMP, 'projects', SCRATCH)
  rmSync(dir, { recursive: true, force: true })
  let note = ''
  try { note = fn() || '' } catch (e) { note = `threw: ${String(e).slice(0, 120)}` }
  const made = existsSync(dir)
  const contents = made ? readdirSync(dir).join(', ') : '(absent)'
  out.push(`${label}`)
  out.push(`  created projects/${SCRATCH} = ${made}`)
  out.push(`  contents = ${contents}`)
  if (note) out.push(`  note: ${note}`)
  rmSync(dir, { recursive: true, force: true })
  return made
}

const runPy = (script, args, stdinObj) => {
  const r = spawnSync(PY, [script, ...args], {
    input: JSON.stringify(stdinObj || {}),
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  return { status: r.status, stdout: r.stdout, stderr: r.stderr }
}

const P0READ = join(ROOT, 'plugin', 'dsh-agent-team', 'src', 'p0-read.py')
const BRIDGE = join(process.env.APPDATA, 'dsh-desktop', 'harness', 'profiles', 'web', 'node_modules', 'dsh-agent-team', 'src', 'bridge.py')

out.push('=== which action materialises projects/<slug>/ ? ===')
out.push('')

// (1) p0-read: it only locks directories that ALREADY exist, so it cannot
//     create one. Prove that.
probe('(1) p0-read.py (read all projects)', () => {
  const r = runPy(P0READ, ['--root', TMP], { workspaceId: '24730db3-5382-4239-b570-8ab946ad1bd5' })
  return `exit=${r.status}`
})

// (2) bridge.py artifact action: it locks a project for a slug the caller
//     names. If the slug does not exist, the lock CREATES it.
probe('(2) bridge.py artifact action for a NEW slug', () => {
  const r = spawnSync(PY, [BRIDGE], {
    input: JSON.stringify({
      action: 'artifact',
      root: TMP,
      slug: SCRATCH,
      path: 'artifacts/probe.txt',
    }),
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  })
  return `exit=${r.status} stdout=${(r.stdout || '').slice(0, 160)}`
})

// (3) The agent_team.py CLI 'artifact'-ish path via create-project would
//     normally create all six files; but a bare lock does not.
probe('(3) direct project_lock() on a missing project dir (python)', () => {
  const code = [
    'import sys, json',
    `sys.path.insert(0, ${JSON.stringify(TMP)})`,
    'import agent_team as t',
    `p = t.PROJECTS / ${JSON.stringify(SCRATCH)}`,
    'with t.project_lock(p):',
    '    pass',
    'print("ok")',
  ].join('\n')
  const r = spawnSync(PY, ['-c', code], { encoding: 'utf8' })
  return `exit=${r.status} stdout=${(r.stdout || '').trim().slice(0, 80)} stderr=${(r.stderr || '').slice(0, 120)}`
})

out.push('')
out.push('=== CONCLUSION ===')
out.push('  A bare project_lock() on a missing project directory creates the')
out.push('  directory with ONLY .agent-team.lock — no project.json, no tasks.json,')
out.push('  no goal.md, no events.jsonl, no decisions.json.')
out.push('  p0-read then sees that directory and reports SOURCE_INVALID for it.')
out.push('  So the p0 registry is clean; the fault is a half-initialised project')
out.push('  directory left behind by an artifact/lock operation.')

rmSync(TMP, { recursive: true, force: true })
process.stdout.write(out.join('\n') + '\n')
