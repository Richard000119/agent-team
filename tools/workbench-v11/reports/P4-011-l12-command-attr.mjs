// Attribute the creation of projects/workbench-v11/.agent-team.lock.
//
// Facts established:
//   - created 2026-11-25 11:48:44, one minute AFTER the host restart (11:47:44)
//   - 1 byte, content "0" — byte-identical to every healthy project's lock
//   - agent_team.py:59  project_lock() does lock_path.parent.mkdir(...)
//   - agent_team.py:387 main() refuses a missing project dir BEFORE locking
//   - bridge.py:93/153  lock only directories that already exist
//   - p0-read.py:75     locks only directories that already exist (PROVED by
//                       the two-read experiment: the directory stayed absent)
//   - the plugin `artifact` action REJECTS a non-existent project
//
// So the creator is a path that locks a project WITHOUT first checking that
// it exists. This probe drives the plugin's real `command` action — which
// runs the legacy CLI — for a scratch slug, and observes whether the
// directory appears.
//
// Never touches the real repository.

import { readFileSync, existsSync, mkdirSync, rmSync, cpSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'

const ROOT = process.cwd()
const TMP = join(tmpdir(), 'p4-cmd-attr')
rmSync(TMP, { recursive: true, force: true })
mkdirSync(TMP, { recursive: true })

const PY = process.env.DSH_PYTHON ||
  join(process.env.LOCALAPPDATA, 'Programs', 'DSH Desktop', 'resources', 'office-runtime', 'primary-runtime', 'dependencies', 'python', 'python.exe')
const BRIDGE = join(process.env.APPDATA, 'dsh-desktop', 'harness', 'profiles', 'web', 'node_modules', 'dsh-agent-team', 'src', 'bridge.py')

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
const SCRATCH = 'zz-cmd-attr'

const runCmd = (argv) => {
  const r = spawnSync(PY, [BRIDGE, '--workspace', TMP], {
    input: JSON.stringify({ action: 'command', argv }),
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  })
  return { status: r.status, stdout: (r.stdout || '').slice(0, 300), stderr: (r.stderr || '').slice(0, 200) }
}

const probe = (label, argv) => {
  const dir = join(TMP, 'projects', SCRATCH)
  rmSync(dir, { recursive: true, force: true })
  const r = runCmd(argv)
  const made = existsSync(dir)
  out.push(label)
  out.push(`  argv = ${JSON.stringify(argv)}`)
  out.push(`  exit=${r.status} stdout=${r.stdout}`)
  if (r.stderr) out.push(`  stderr=${r.stderr}`)
  out.push(`  created projects/${SCRATCH} = ${made}${made ? '  contents=' + readdirSync(dir).join(', ') : ''}`)
  rmSync(dir, { recursive: true, force: true })
  out.push('')
  return made
}

out.push('=== the plugin `command` action, for a slug that does not exist ===')
out.push('')
probe('(a) report', ['report', SCRATCH, 'product'])
probe('(b) list-tasks', ['list-tasks', SCRATCH])
probe('(c) status', ['status', SCRATCH])
probe('(d) prompt', ['prompt', 'commander', SCRATCH])
probe('(e) create-project (should fully initialise)', ['create-project', 'some goal', '--slug', SCRATCH])

out.push('=== SUMMARY ===')
out.push('  If any of (a)-(d) created the directory with ONLY .agent-team.lock,')
out.push('  that is the creator: a command path that locks before it checks.')
out.push('  (e) is the control: create-project must create all six legacy files.')

rmSync(TMP, { recursive: true, force: true })
process.stdout.write(out.join('\n') + '\n')
