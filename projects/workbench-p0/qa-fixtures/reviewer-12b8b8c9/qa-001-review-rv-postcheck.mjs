// Reviewer post-check: source/business protection hashes, R3 anchor recompute,
// author evidence integrity, package identity, and legal CLI ledger transition.
import {readFile, stat, readdir} from 'node:fs/promises'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import {rec, sha, shaFile, fileManifest, PLUGIN, PROJECT, ARTIFACTS, WS} from './qa-001-review-rv-support.mjs'

const R = rec('rv-postcheck')
const beforeFile = join(ARTIFACTS, 'qa-001-review-protection-before.json')
const before = JSON.parse(await readFile(beforeFile, 'utf8'))

// 1) plugin product files unchanged since the reviewer baseline (excluding .tgz release artifacts)
const nowManifest = {}
for (const [rel, meta] of Object.entries(await fileManifest(PLUGIN))) {
  if (rel.endsWith('.tgz')) continue
  nowManifest[rel] = meta
}
const beforeMap = Object.fromEntries(before.plugin_files.map(f => [f.path, f]))
const beforeNonTgz = Object.fromEntries(Object.entries(beforeMap).filter(([p]) => !p.endsWith('.tgz')))
const changed = [], added = [], removed = []
for (const p of Object.keys(nowManifest)) {
  if (!beforeNonTgz[p]) added.push(p)
  else if (nowManifest[p].sha256 !== beforeNonTgz[p].sha256 || nowManifest[p].bytes !== beforeNonTgz[p].bytes) changed.push({path: p, before: beforeNonTgz[p].sha256, now: nowManifest[p].sha256})
}
for (const p of Object.keys(beforeNonTgz)) if (!nowManifest[p]) removed.push(p)
R.check('POST.plugin-source-unchanged', changed.length === 0 && added.length === 0 && removed.length === 0, {count: Object.keys(nowManifest).length, changed, added, removed})

// 2) full env product manifest (66 entries incl. release tgz + 2 pre-existing pyc) still exact
const env = JSON.parse(await readFile(join(ARTIFACTS, 'qa-001-env.json'), 'utf8'))
const envManifest = env.env.productManifest
const drift = []
for (const [rel, want] of Object.entries(envManifest)) {
  const abs = join(PLUGIN, rel)
  let got
  try { got = await shaFile(abs) } catch { drift.push({rel, why: 'missing'}); continue }
  const size = (await stat(abs)).size
  if (got !== want.sha256 || size !== want.bytes) drift.push({rel, want: want.sha256, got, wantBytes: want.bytes, size})
}
R.check('POST.env-66-product-manifest-exact', drift.length === 0, {checked: Object.keys(envManifest).length, drift})

// 3) R3 anchor: 37 rows vs current tree (expect 35 exact + README/package.json authorized writes)
const r3 = JSON.parse(await readFile(join(ARTIFACTS, 'model-dispatch-frontend-r3-hashes.json'), 'utf8'))
const rows = Array.isArray(r3.rows) ? r3.rows : null
let matches = 0
const diffs = []
if (rows) {
  for (const row of rows) {
    const p = row.rel ?? row.path ?? row.file
    const want = (row.sha256 ?? row.hash ?? '').toUpperCase()
    let got = null
    try { got = (await shaFile(join(PLUGIN, p))).toUpperCase() } catch {}
    if (got === want) matches++
    else diffs.push({path: p, want, got, bytes: row.bytes ?? null})
  }
}
R.check('POST.r3-37-rows-35-match-2-authorized', !!rows && rows.length === 37 && matches === 35 && diffs.length === 2 && diffs.every(d => ['README.md', 'package.json'].includes(d.path)), {rows: rows?.length ?? null, matches, diffs})
const key3 = {}
for (const f of ['src/client.js', 'lib/client.js', 'test/model-client.test.js']) key3[f] = (await shaFile(join(PLUGIN, f))).toUpperCase()
R.check('POST.r3-key3-exact', key3['src/client.js'] === '4903FB251C33A0D19801029824EC1E6AE7B4BE6D23BCA9B5D5A083AF49BCDFBF' && key3['lib/client.js'] === 'B3651A08119959DD0EC18BA924AD0C7B39057C00192164B81F278737953C414B' && key3['test/model-client.test.js'] === '8AC4170564B772D81F277C5D038B26B0942841B14D061E0547D14CCA8FCB790C', key3)
R.check('POST.package-json-only-files-diff', JSON.stringify(JSON.parse(await readFile(join(PLUGIN, 'package.json'), 'utf8')).files) === JSON.stringify(['src/*.js', 'src/*.py', 'lib/client.js', 'cordis.patch.yml', 'README.md', 'LICENSE']) && JSON.parse(await readFile(join(PLUGIN, 'package.json'), 'utf8')).version === '0.5.1', null)

// 4) package identity re-check after all review work
const FINAL = join(PROJECT, 'artifacts', 'release', 'r2-readme-repack', 'dsh-agent-team-0.5.1.tgz')
const finalSha = (await shaFile(FINAL)).toUpperCase()
R.check('POST.package-identity-still-unique', (await stat(FINAL)).size === 150043 && finalSha === '7BA63D5797DC213EA13581D272B6C72F2DAA8F4C82CEAC47D4195DBD56A57BC4', {size: (await stat(FINAL)).size, sha: finalSha})

// 5) author QA evidence files unchanged (compare to the hashes the author recorded in summary.json)
const summary = JSON.parse(await readFile(join(ARTIFACTS, 'qa-001-summary.json'), 'utf8'))
const evDrift = []
for (const [name, meta] of Object.entries(summary.artifacts)) {
  const p = join(ARTIFACTS, name)
  try {
    const got = await shaFile(p)
    const size = (await stat(p)).size
    if (got !== meta.sha256 || size !== meta.bytes) evDrift.push({name, want: meta.sha256, got, wantBytes: meta.bytes, size})
  } catch { evDrift.push({name, why: 'missing'}) }
}
R.check('POST.author-evidence-unchanged', evDrift.length === 0, {checked: Object.keys(summary.artifacts).length, evDrift})
const repMeta = await stat(join(PROJECT, 'reports', 'qa-001-integration-report.md'))
R.check('POST.author-report-present', repMeta.size > 20000, repMeta.size)

// 6) legal CLI ledger transition: QA-001 review (not tampered), 8 completed tasks + history intact
const tasks = JSON.parse(await readFile(join(PROJECT, 'tasks.json'), 'utf8'))
const qa = tasks.tasks.find(t => t.id === 'QA-001')
const others = tasks.tasks.filter(t => t.id !== 'QA-001')
R.check('POST.ledger-QA-in-review', qa.status === 'review' && qa.review === null && qa.review_history.length === 0 && qa.assignee === 'QA-001-test-engineer-21c9d69a-05d4-45e1-a765-350a1ac1ed81', {status: qa.status, review: qa.review, history: qa.review_history.length, assignee: qa.assignee})
R.check('POST.ledger-other-8-approved', others.length === 8 && others.every(t => t.status === 'completed' && t.review?.approved === true), others.map(t => [t.id, t.status, t.review?.approved]))
R.check('POST.ledger-QA-13-artifacts-exist', qa.artifacts.length === 13 && (await Promise.all(qa.artifacts.map(async a => { try { await stat(join(PROJECT, a)); return true } catch { return false } }))).every(Boolean), qa.artifacts.length)
R.check('POST.ledger-updated-at-submit', tasks.updated_at === '2026-11-20T16:46:20+08:00', tasks.updated_at)
const eventsText = await readFile(join(PROJECT, 'events.jsonl'), 'utf8')
const events = eventsText.trim().split('\n').filter(Boolean).map(l => JSON.parse(l))
const qaEvents = events.filter(e => e.task_id === 'QA-001')
R.check('POST.events-QA-start-then-submit-no-review', qaEvents.length >= 2 && qaEvents.some(e => e.type === 'task.started') && qaEvents.at(-1).type === 'task.submitted' && qaEvents.at(-1).task_id === 'QA-001' && !qaEvents.some(e => e.type === 'task.reviewed'), qaEvents.map(e => e.type))
const ledgerNow = await shaFile(join(PROJECT, 'tasks.json'))
const eventsNow = await shaFile(join(PROJECT, 'events.jsonl'))
R.check('POST.ledger-hash-moved-from-env-snapshot-is-cli', ledgerNow !== env.env.ledgerSha256 && eventsNow !== env.env.eventsSha256, {envLedger: env.env.ledgerSha256, nowLedger: ledgerNow, envEvents: env.env.eventsSha256, nowEvents: eventsNow})

// 7) the reviewer-only paths exist and the author's report path was not overwritten by me
let reviewReportExists = false
try { await stat(join(PROJECT, 'reports', 'qa-001-review.md')); reviewReportExists = true } catch {}
R.check('POST.review-report-not-yet-written', reviewReportExists === false, reviewReportExists)
R.check('POST.declared-superseded-package-intact', (await shaFile(join(PROJECT, 'artifacts', 'release', 'dsh-agent-team-0.5.1.tgz'))).toUpperCase() === 'F04EA69778841C71B8BDB6312DAA08848E293AE194DF20535424A859814CE683', null)

const s = await R.save()
process.exitCode = s.fail ? 1 : 0