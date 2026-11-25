// Why does p0-read report SOURCE_INVALID for projects/workbench-v11?
//
// After the host restart, post-write-verify item 8 flipped from PASS to FAIL:
//
//   errors: [{scope:'projects/workbench-v11', code:'SOURCE_INVALID',
//             message:"[WinError 2] ... 'projects\\workbench-v11\\project.json'"}]
//   partial: true, registered: 12, unregistered: [], task_identities: 48
//
// Facts already established:
//   - projects/workbench-v11/ contains ONLY artifacts/ and .agent-team.lock
//   - it has NO project.json, and git has NEVER tracked one there
//   - all 12 registered projects DO have project.json
//
// So: is workbench-v11 a registered p0 project whose source is genuinely
// missing (a real defect), or did the restart make the read scope wider so
// that it now scans a working directory that was never a p0 project
// (a scope/registration artefact)?
//
// This probe reads the p0 registry directly and lists every registered
// project + its recorded source path, then compares against the 13
// directories actually present under projects/.
//
// READ-ONLY.

import { DatabaseSync } from 'node:sqlite'
import { readdirSync, existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

const ROOT = process.cwd()
const P0 = join(ROOT, '.agent-team-workbench-p0', 'p0.sqlite3')

const out = []
const db = new DatabaseSync(P0, { readOnly: true })

out.push('=== p0 tables ===')
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all()
out.push('  ' + tables.map((t) => t.name).join(', '))

out.push('')
out.push('=== bindings ===')
for (const r of db.prepare('SELECT * FROM bindings').all()) {
  const v = { ...r }
  if (v.record_json) {
    try {
      const j = JSON.parse(v.record_json)
      v.record_json = JSON.stringify({
        registryWorkspaceId: j.registryWorkspaceId,
        workspaceKey: j.workspaceKey,
        canonicalPath: j.canonicalPath,
        sourcePath: j.sourcePath,
        projectSlug: j.projectSlug,
        slug: j.slug,
        projectId: j.projectId,
      })
    } catch { /* keep raw */ }
  }
  out.push('  ' + JSON.stringify(v))
}

out.push('')
out.push('=== identities: distinct locator/kind, with counts ===')
for (const r of db.prepare('SELECT locator, kind, COUNT(*) AS n FROM identities GROUP BY locator, kind ORDER BY locator').all()) {
  out.push(`  ${JSON.stringify(r)}`)
}

out.push('')
out.push('=== projects/ directories on disk vs registered locators ===')
const dirs = readdirSync(join(ROOT, 'projects'), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name)
const registered = new Set(
  db.prepare('SELECT DISTINCT locator FROM identities').all().map((r) => String(r.locator).replace(/^projects[\\/]/, '').replace(/[\\/]$/, '')),
)
out.push(`  on disk (${dirs.length}): ${dirs.join(', ')}`)
out.push(`  registered locators (${registered.size}): ${[...registered].join(', ')}`)
out.push('')
for (const d of dirs) {
  const pj = join(ROOT, 'projects', d, 'project.json')
  const has = existsSync(pj)
  const isReg = registered.has(d)
  const mark = isReg && !has ? '  <== REGISTERED BUT NO project.json' : (isReg ? '  (registered, source present)' : '  (not a registered p0 project)')
  out.push(`  ${d.padEnd(26)} registered=${String(isReg).padEnd(5)} project.json=${String(has).padEnd(5)}${mark}`)
}

out.push('')
out.push('=== the single binding row ===')
for (const r of db.prepare('SELECT workspace_key, project_id, registry_id, canonical_path, revision, aliases_json FROM bindings').all()) {
  out.push('  ' + JSON.stringify(r))
}

out.push('')
out.push('=== p0.sqlite3 identity ===')
const b = readFileSync(P0)
out.push(`  sha256 = ${createHash('sha256').update(b).digest('hex')}`)
out.push(`  bytes  = ${b.length}`)

db.close()
process.stdout.write(out.join('\n') + '\n')
