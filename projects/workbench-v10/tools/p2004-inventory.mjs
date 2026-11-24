// P2-004 evidence script: run the read-only adapters against the REAL workspace stores and
// print the data-authority increment + before/after fingerprint. Adds no files to the repo
// beyond itself and changes nothing on disk.
//
// Run: node projects/workbench-v10/tools/p2004-inventory.mjs [--json]
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createLegacyAdapters } from '../../../plugin/dsh-agent-team/src/legacy-adapters.js'

const here = fileURLToPath(import.meta.url)
const root = resolve(here, '../../../..')
const json = process.argv.includes('--json')

const mapping = JSON.parse(readFileSync(resolve(root, 'projects/workbench-v10/mappings.json'), 'utf8'))
const decisionSources = [
  { path: resolve(root, 'agent_team.py'), text: readFileSync(resolve(root, 'agent_team.py'), 'utf8') },
  { path: resolve(root, 'plugin/dsh-agent-team/src/manager-store.js'), text: readFileSync(resolve(root, 'plugin/dsh-agent-team/src/manager-store.js'), 'utf8') },
  { path: resolve(root, 'plugin/dsh-agent-team/src/attention.js'), text: readFileSync(resolve(root, 'plugin/dsh-agent-team/src/attention.js'), 'utf8') },
]

const adapters = createLegacyAdapters({ root, mapping, decisionSources, })
const before = adapters.fingerprint()
const rows = adapters.inventory()
const audit = adapters.auditDecisions()
const p0 = adapters.sqlite.p0.verifyReadOnly()
const dispatch = adapters.sqlite.dispatch.verifyReadOnly()
let p0Counts = null
let dispatchCounts = null
try {
  p0Counts = adapters.sqlite.p0.counts()
} catch (err) {
  p0Counts = { error: err.code }
}
try {
  dispatchCounts = adapters.sqlite.dispatch.counts()
} catch (err) {
  dispatchCounts = { error: err.code }
}
const workspaceProbe = adapters.projectIdForWorkspace('2d1c6e40-0000-4000-8000-000000000000')
const after = adapters.fingerprint()

const result = {
  root,
  mappingId: mapping.mappingId,
  knownWorkspaces: adapters.knownWorkspaces(),
  workspaceProbe,
  authorityTable: rows,
  decisionsAudit: { projects: audit.projects, withFile: audit.withFile, nonEmpty: audit.nonEmpty, emptyFiles: audit.emptyFiles, corrupt: audit.corrupt, writerHits: audit.writerHits, evidence: audit.evidence },
  sqlite: {
    p0: {
      opened: p0.opened,
      uri: p0.uri,
      journalMode: p0.journalMode,
      userVersion: p0.userVersion,
      tables: p0.tables,
      writeProbeAccepted: p0.writeProbeAccepted,
      writeProbeError: p0.writeProbeError,
      sha256Before: p0.sha256,
      sha256After: p0.afterSha256,
      unchangedDuringVerify: p0.unchanged,
      counts: p0Counts,
    },
    dispatch: {
      opened: dispatch.opened,
      uri: dispatch.uri,
      journalMode: dispatch.journalMode,
      userVersion: dispatch.userVersion,
      tables: dispatch.tables,
      writeProbeAccepted: dispatch.writeProbeAccepted,
      writeProbeError: dispatch.writeProbeError,
      sha256Before: dispatch.sha256,
      sha256After: dispatch.afterSha256,
      unchangedDuringVerify: dispatch.unchanged,
      counts: dispatchCounts,
    },
  },
  fingerprint: { before, after, identical: JSON.stringify(before) === JSON.stringify(after) },
}

if (json) {
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`)
} else {
  console.log(`workspace: ${root}`)
  console.log(`mappingId: ${result.mappingId}  knownWorkspaces: ${result.knownWorkspaces.length}`)
  console.log(`workspace probe -> ${JSON.stringify(result.workspaceProbe)}`)
  console.log('')
  for (const r of rows) {
    console.log(`${r.id} ${r.store.padEnd(10)} status=${String(r.status).padEnd(12)} exists=${String(r.exists).padEnd(5)} bytes=${String(r.bytes).padEnd(8)} data=${JSON.stringify(r.data)} reason=${r.reasonCode}`)
    console.log(`      writer  = ${r.writer}`)
    console.log(`      authority = ${r.authority}`)
  }
  console.log('')
  console.log(`decisions audit: projects=${audit.projects} withFile=${audit.withFile} emptyFiles=${audit.emptyFiles} nonEmpty=${audit.nonEmpty} corrupt=${audit.corrupt}`)
  for (const h of audit.writerHits) console.log(`  writer-ref ${h.file}:${h.line}  ${h.text}`)
  console.log('')
  console.log(`p0      : opened=${p0.opened} journal=${p0.journalMode} probeAccepted=${p0.writeProbeAccepted} sha256=${p0.sha256}`)
  console.log(`dispatch: opened=${dispatch.opened} journal=${dispatch.journalMode} probeAccepted=${dispatch.writeProbeAccepted} sha256=${dispatch.sha256}`)
  console.log(`fingerprint identical before/after: ${result.fingerprint.identical}`)
}
process.exitCode = result.fingerprint.identical ? 0 : 1