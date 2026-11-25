// Was the workbench-v11 SOURCE_INVALID caused by the L-2 write, by the
// restart, or is it structural?
//
// p0-read.py:68 iterates EVERY directory under projects/ and p0-read.py:74
// requires all six legacy files per directory. projects/workbench-v11/ holds
// only artifacts/ and .agent-team.lock — it was never a legacy-CLI project.
//
// To separate "caused by the write / restart" from "structural", this probe
// runs the SAME p0 read logic against:
//   A) the live repository          (13 project dirs, incl. workbench-v11)
//   B) a TEMP copy with workbench-v11 REMOVED (12 dirs)
//   C) the pre-write backup of p0.sqlite3 paired with a TEMP copy that has
//      no workbench-v11 directory
//
// If A and B both report the error gone in B, the error is caused purely by
// the presence of that one directory and has nothing to do with the write.
//
// READ-ONLY against the repository: the TEMP copies are made under %TEMP%.

import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'

const ROOT = process.cwd()
const TMP = join(tmpdir(), 'p4-i8-isolation')
rmSync(TMP, { recursive: true, force: true })
mkdirSync(TMP, { recursive: true })

const out = []
const run = (label, root) => {
  const py = process.env.DSH_PYTHON || 'python'
  const script = join(ROOT, 'plugin', 'dsh-agent-team', 'src', 'p0-read.py')
  const r = spawnSync(py, [script, '--root', root], {
    input: JSON.stringify({ workspaceId: '24730db3-5382-4239-b570-8ab946ad1bd5' }),
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  let parsed = null
  try { parsed = JSON.parse(r.stdout) } catch { /* raw */ }
  const data = parsed && parsed.data
  if (!data) {
    out.push(`${label}: FAILED to run (exit ${r.status})`)
    out.push(`  stderr: ${(r.stderr || '').slice(0, 300)}`)
    return null
  }
  const errs = data.errors || []
  out.push(`${label}:`)
  out.push(`  missions returned   = ${(data.missions || []).length}`)
  out.push(`  errors              = ${errs.length}`)
  for (const e of errs) out.push(`    ${JSON.stringify(e)}`)
  out.push(`  partial             = ${data.partial}`)
  out.push(`  registered          = ${(data.missions || []).filter((m) => m.identityStatus === 'registered').length}`)
  return { errs, partial: data.partial, n: (data.missions || []).length }
}

// A) live repo
run('A) LIVE repository (13 project dirs)', ROOT)

// The p0 reader imports the legacy tracker (agent_team.py) from the root it
// is given, so every TEMP copy must contain it or the read cannot run at
// all. This was the reason the first isolation attempt produced exit 2 with
// an empty stderr — a missing-input defect of the probe, not a product
// signal.
const copyCommon = (dest) => {
  for (const e of readdirSync(ROOT, { withFileTypes: true })) {
    if (!e.isDirectory()) continue
    if (['node_modules', '.git', 'projects', 'tools', 'plugin-research'].includes(e.name)) continue
    cpSync(join(ROOT, e.name), join(dest, e.name), { recursive: true })
  }
  for (const f of ['agent_team.py', 'README.md', 'protocols', 'teams']) {
    const src = join(ROOT, f)
    if (!existsSync(src)) continue
    if (existsSync(join(dest, f))) continue
    cpSync(src, join(dest, f), { recursive: true })
  }
}

const copyProjects = (dest, skip) => {
  mkdirSync(join(dest, 'projects'), { recursive: true })
  for (const d of readdirSync(join(ROOT, 'projects'), { withFileTypes: true })) {
    if (!d.isDirectory()) continue
    if (skip.includes(d.name)) continue
    cpSync(join(ROOT, 'projects', d.name), join(dest, 'projects', d.name), { recursive: true })
  }
}

// B) TEMP copy WITHOUT workbench-v11
const bRoot = join(TMP, 'B')
mkdirSync(bRoot, { recursive: true })
copyCommon(bRoot)
copyProjects(bRoot, ['workbench-v11'])
run('B) TEMP copy WITHOUT projects/workbench-v11 (12 dirs)', bRoot)

// C) TEMP copy with workbench-v11 but WITHOUT the p0 store directory
const cRoot = join(TMP, 'C')
mkdirSync(cRoot, { recursive: true })
copyCommon(cRoot)
copyProjects(cRoot, [])
rmSync(join(cRoot, '.agent-team-workbench-p0'), { recursive: true, force: true })
run('C) TEMP copy WITH workbench-v11, no .agent-team-workbench-p0', cRoot)

// D) TEMP copy with the PRE-WRITE p0 backup and 12 dirs
const dRoot = join(TMP, 'D')
mkdirSync(dRoot, { recursive: true })
copyCommon(dRoot)
copyProjects(dRoot, ['workbench-v11'])
const backup = join(tmpdir(), 'p4-l2-authpkg', 'backup', 'p0.sqlite3.pre-l2-bind')
if (existsSync(backup)) {
  rmSync(join(dRoot, '.agent-team-workbench-p0'), { recursive: true, force: true })
  mkdirSync(join(dRoot, '.agent-team-workbench-p0'), { recursive: true })
  cpSync(backup, join(dRoot, '.agent-team-workbench-p0', 'p0.sqlite3'))
  out.push(`(D uses the PRE-WRITE p0 backup: ${backup})`)
  run('D) PRE-WRITE p0 + 12 dirs (no workbench-v11)', dRoot)
} else {
  out.push('(D skipped: pre-write backup not found)')
}

rmSync(TMP, { recursive: true, force: true })
process.stdout.write(out.join('\n') + '\n')
