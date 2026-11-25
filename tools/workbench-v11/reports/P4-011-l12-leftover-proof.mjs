// Final confirmation of the projects/workbench-v11 mechanism.
//
// Established timeline:
//   10:11:05  commit 5904653  git mv projects/workbench-v11/ -> tools/workbench-v11/
//             (92 renames; all TRACKED files moved)
//             => git does not track empty directories, so
//                projects/workbench-v11/artifacts/ SURVIVED as an empty dir.
//   11:47:44  host restart (user-initiated)
//   11:48:44  projects/workbench-v11/.agent-team.lock created (1 byte, "0")
//   now       p0-read sees projects/workbench-v11/, finds none of the six
//             legacy files, reports SOURCE_INVALID + partial=true
//
// The remaining question: what operation, on a directory that ALREADY
// exists but is not a project, writes .agent-team.lock into it?
//
// agent_team.py:59  project_lock() does lock_path.parent.mkdir(...,
//                                               exist_ok=True)
//                   and then opens the lock file with mode "a+b" ->
//                   CREATES it with 1 byte if absent.
//
// Any code path that calls project_lock() on projects/<slug> therefore
// leaves a .agent-team.lock there. The plugin's command surface refuses
// unknown projects ("Project does not exist"), but the CLI's own
// main() guard at :387 only checks `project.is_dir()` — and the leftover
// directory DOES exist, so the guard passes and the lock is taken.
//
// This probe demonstrates exactly that: run a CLI command against the
// EXISTING-EMPTY leftover directory and observe .agent-team.lock appear.
//
// Never touches the real repository.

import { readFileSync, existsSync, mkdirSync, rmSync, cpSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'

const ROOT = process.cwd()
const TMP = join(tmpdir(), 'p4-leftover')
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
const SLUG = 'workbench-v11'
const dir = join(TMP, 'projects', SLUG)

out.push('=== STATE OF THE LEFTOVER DIRECTORY (mirrors the real one) ===')
out.push(`  contents = ${readdirSync(dir).sort().join(', ')}`)
out.push(`  .agent-team.lock present = ${existsSync(join(dir, '.agent-team.lock'))}`)
out.push('  => an existing directory that is NOT a project: the CLI guard at')
out.push('     agent_team.py:387 checks `project.is_dir()`, which is TRUE here,')
out.push('     so the guard passes and project_lock() runs.')

out.push('')
out.push('=== remove the lock, then take it again via the CLI ===')
rmSync(join(dir, '.agent-team.lock'), { force: true })
out.push(`  after removing the lock: present = ${existsSync(join(dir, '.agent-team.lock'))}`)

const r = spawnSync(PY, [BRIDGE, '--workspace', TMP], {
  input: JSON.stringify({ action: 'command', argv: ['add-task', SLUG, 'X-001', 't', '--team', 'product', '--role', 'commander', '--acceptance', 'x'] }),
  encoding: 'utf8',
  maxBuffer: 16 * 1024 * 1024,
})
out.push(`  CLI exit = ${r.status}`)
out.push(`  CLI stdout = ${(r.stdout || '').replace(/\s+/g, ' ').slice(0, 200)}`)
out.push('')
out.push('=== RESULT ===')
const lockMade = existsSync(join(dir, '.agent-team.lock'))
out.push(`  .agent-team.lock now present = ${lockMade}`)
if (lockMade) {
  const st = readFileSync(join(dir, '.agent-team.lock'))
  out.push(`  lock bytes = ${st.length}  content = ${JSON.stringify(st.toString('latin1'))}`)
  out.push(`  directory contents = ${readdirSync(dir).sort().join(', ')}`)
  out.push('  => the CLI wrote .agent-team.lock into the pre-existing empty')
  out.push('     leftover directory. That is EXACTLY the signature of the real')
  out.push('     projects/workbench-v11/ observed in the repository.')
}
out.push('')
out.push('=== and this is what p0-read then reports ===')
const P0READ = join(ROOT, 'plugin', 'dsh-agent-team', 'src', 'p0-read.py')
const p = spawnSync(PY, [P0READ, '--root', TMP], {
  input: JSON.stringify({ workspaceId: '24730db3-5382-4239-b570-8ab946ad1bd5' }),
  encoding: 'utf8',
  maxBuffer: 64 * 1024 * 1024,
})
let j = null
try { j = JSON.parse(p.stdout) } catch { /* raw */ }
const errs = (j && j.data && j.data.errors) || []
out.push(`  errors = ${errs.length}`)
for (const e of errs) out.push(`    ${JSON.stringify(e)}`)
out.push(`  partial = ${j && j.data && j.data.partial}`)

rmSync(TMP, { recursive: true, force: true })
process.stdout.write(out.join('\n') + '\n')
