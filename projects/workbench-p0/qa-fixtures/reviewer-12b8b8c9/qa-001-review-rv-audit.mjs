// Final protection audit: plugin non-tgz files vs the reviewer pre-session baseline.
import {readFile, readdir} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {PLUGIN, ARTIFACTS} from './qa-001-review-rv-support.mjs'

const sha = async p => createHash('sha256').update(await readFile(p)).digest('hex')
const before = JSON.parse(await readFile(join(ARTIFACTS, 'qa-001-review-protection-before.json'), 'utf8'))
const tracked = Object.fromEntries(before.plugin_files.filter(f => !f.path.endsWith('.tgz')).map(f => [f.path, f]))
const now = {}
async function walk(d, base) {
  for (const e of await readdir(d, {withFileTypes: true})) {
    const p = join(d, e.name)
    if (e.isDirectory()) { await walk(p, base); continue }
    const rel = p.slice(base.length + 1).split('\\').join('/')
    if (rel.endsWith('.tgz')) continue
    now[rel] = await sha(p)
  }
}
await walk(PLUGIN, PLUGIN)
const changed = [], added = [], removed = []
for (const [rel, h] of Object.entries(now)) {
  if (!tracked[rel]) added.push(rel)
  else if (h !== tracked[rel].sha256) changed.push(rel)
}
for (const rel of Object.keys(tracked)) if (!(rel in now)) removed.push(rel)
console.log(JSON.stringify({tracked: Object.keys(tracked).length, changed, added, removed, ok: !changed.length && !added.length && !removed.length}))
process.exitCode = changed.length || added.length || removed.length ? 1 : 0