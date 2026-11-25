// Test EVERY allowed plugin command against a slug that does not exist.
//
// bridge.py:24  COMMANDS = {create-project, add-task, block-task,
//                            review-task, finish-project}
//
// Each of these reaches agent_team.py:main(), which at :387 refuses a
// missing project dir BEFORE taking the lock. But the guard is
//   if not project.is_dir(): raise ValueError(f"项目不存在: {args.slug}")
// and the CLI's own `create-project` path is exempt from it (:383).
//
// The real repository's projects/workbench-v11/ has ONLY .agent-team.lock.
// Something created it without the five other legacy files. This probe runs
// each allowed command against a scratch slug and records whether the
// directory is created and with what contents.
//
// Never touches the real repository.

import { readFileSync, existsSync, mkdirSync, rmSync, cpSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'

const ROOT = process.cwd()
const TMP = join(tmpdir(), 'p4-allcmd')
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
const SCRATCH = 'zz-allcmd'

const probe = (label, argv) => {
  const dir = join(TMP, 'projects', SCRATCH)
  rmSync(dir, { recursive: true, force: true })
  const r = spawnSync(PY, [BRIDGE, '--workspace', TMP], {
    input: JSON.stringify({ action: 'command', argv }),
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  })
  const made = existsSync(dir)
  const contents = made ? readdirSync(dir).sort().join(', ') : '(absent)'
  out.push(label)
  out.push(`  argv        = ${JSON.stringify(argv)}`)
  out.push(`  exit        = ${r.status}`)
  out.push(`  stdout      = ${(r.stdout || '').replace(/\s+/g, ' ').slice(0, 220)}`)
  out.push(`  created    = ${made}`)
  out.push(`  contents   = ${contents}`)
  const required = ['project.json', 'tasks.json', 'goal.md', 'events.jsonl', 'decisions.json']
  if (made) {
    const missing = required.filter((f) => !existsSync(join(dir, f)))
    out.push(`  missing    = ${missing.length ? missing.join(', ') : '(none — fully initialised)'}`)
    if (missing.length === required.length) {
      out.push(`  *** HALF-INITIALISED DIRECTORY CREATED — this is the mechanism ***`)
    }
  }
  out.push('')
  rmSync(dir, { recursive: true, force: true })
  return { made, contents }
}

out.push('=== every allowed plugin command, against a slug that does not exist ===')
out.push('')
probe('(1) add-task', ['add-task', SCRATCH, 'X-001', 'a title', '--team', 'product', '--role', 'commander', '--acceptance', 'x'])
probe('(2) block-task', ['block-task', SCRATCH, 'X-001', 'why'])
probe('(3) review-task', ['review-task', SCRATCH, 'X-001', 'approved'])
probe('(4) finish-project', ['finish-project', SCRATCH, 'summary'])
probe('(5) create-project', ['create-project', 'a goal', '--slug', SCRATCH])

out.push('=== CONCLUSION ===')
out.push('  A HALF-INITIALISED projects/<slug>/ (only .agent-team.lock) is the')
out.push('  signature that produced the real projects/workbench-v11/ directory.')

rmSync(TMP, { recursive: true, force: true })
process.stdout.write(out.join('\n') + '\n')
