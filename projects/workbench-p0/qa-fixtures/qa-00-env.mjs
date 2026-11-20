// Environment and product-integrity snapshot for QA-001: proves the QA run did not change
// candidate product files, records interpreter/versions/timezone and ledger identity.
import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {record, shaFile, fileManifest, PLUGIN, PROJECT, WORKSPACE, ARTIFACTS, PYTHON} from './qa-support.mjs'

const R = record('env')
const manifest = JSON.parse(await readFile(join(ARTIFACTS, 'integration-manifest.json'), 'utf8'))
const anchor = Object.fromEntries(manifest.packaged_files.map(f => [f.path, f.sha256.toUpperCase()]))
const pm = await fileManifest(PLUGIN, {ignore: ['.tgz']})
const drift = Object.keys(anchor).filter(p => !pm[p] || pm[p].sha256.toUpperCase() !== anchor[p])
R.check('ENV.packaged-23-sources-match-manifest', drift.length === 0 && Object.keys(anchor).length === 23, {drift, checked: Object.keys(anchor).length})
const maxMtime = Object.values(pm).reduce((m, f) => Math.max(m, Date.parse(f.mtime)), 0)
const sessionStart = Date.parse('2026-11-20T16:26:00+08:00')
R.check('ENV.no-product-file-mtime-after-session-start', maxMtime < sessionStart, {maxMtime: new Date(maxMtime).toISOString(), sessionStart: new Date(sessionStart).toISOString(), files: Object.entries(pm).filter(([, f]) => Date.parse(f.mtime) >= sessionStart).map(([p]) => p)})
const critical = {
  'README.md': '81EE111FC477144A6DA9D43DAFC84EEF8E46544EBDCAA146EFD417815BD8A55F',
  'package.json': '34F9786EAE18B0AFBFBE6988E677FB17E892D8C6D6C64F1FB754907752672C08',
  'src/client.js': '4903FB251C33A0D19801029824EC1E6AE7B4BE6D23BCA9B5D5A083AF49BCDFBF',
  'lib/client.js': 'B3651A08119959DD0EC18BA924AD0C7B39057C00192164B81F278737953C414B',
  'test/model-client.test.js': '8AC4170564B772D81F277C5D038B26B0942841B14D061E0547D14CCA8FCB790C',
  'src/index.js': '5970ED5085D018A89EDBD795F1F8D21935CFFA5D1476BBC20017D8C4C9AA842A',
  'src/p0-store.py': '0B9C45E1E98C03FFD9761CE2668F96B667D26D2E4ED605564B73050A2804A00C'
}
const critBad = Object.entries(critical).filter(([p, h]) => pm[p]?.sha256.toUpperCase() !== h).map(([p]) => p)
R.check('ENV.critical-anchors-match-intended', critBad.length === 0, {bad: critBad})
const py = spawnSync(PYTHON, ['-c', 'import sys,sqlite3;print(sys.version.split()[0]);print(sqlite3.sqlite_version)'], {encoding: 'utf8'})
const ledger = JSON.parse(await readFile(join(PROJECT, 'tasks.json'), 'utf8'))
const qa = ledger.tasks.find(t => t.id === 'QA-001')
const env = {
  at: new Date().toISOString(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  cwd: process.cwd(), workspace: WORKSPACE, project: PROJECT,
  sessionId: process.env.DSH_SESSION_ID ?? null, assignee: qa.assignee, qaStatus: qa.status,
  node: process.version, platform: process.platform, pythonPath: PYTHON, python: py.stdout.trim().split(/\r?\n/),
  tarballFinal: {path: 'projects/workbench-p0/artifacts/release/r2-readme-repack/dsh-agent-team-0.5.1.tgz', sha256: (await shaFile(join(PROJECT, 'artifacts', 'release', 'r2-readme-repack', 'dsh-agent-team-0.5.1.tgz'))).toUpperCase()},
  tarballSuperseded: {path: 'projects/workbench-p0/artifacts/release/dsh-agent-team-0.5.1.tgz', sha256: (await shaFile(join(PROJECT, 'artifacts', 'release', 'dsh-agent-team-0.5.1.tgz'))).toUpperCase()},
  productFileCount: Object.keys(pm).length,
  productManifest: pm,
  ledgerSha256: await shaFile(join(PROJECT, 'tasks.json')),
  eventsSha256: await shaFile(join(PROJECT, 'events.jsonl')),
  taskStatus: ledger.tasks.map(t => ({id: t.id, status: t.status, approved: t.review?.approved ?? null})),
  modelRouteDeclaration: {provider: 'qwen-token-plan-cn', model: 'deepseek-v4.1-flash', effort: 'high', source: 'session instruction only; no header/request readback'},
  actualModelEvidence: 'unknown (session tool schema exposes no provider/model readback)'
}
R.check('ENV.qa-assignee-is-real-session', typeof qa.assignee === 'string' && qa.assignee === 'QA-001-test-engineer-21c9d69a-05d4-45e1-a765-350a1ac1ed81' && qa.assignee.includes(process.env.DSH_SESSION_ID ?? 'x'), {assignee: qa.assignee, session: process.env.DSH_SESSION_ID})
R.check('ENV.qa-in-progress', qa.status === 'in_progress', qa.status)
R.check('ENV.other-tasks-completed', ledger.tasks.filter(t => t.id !== 'QA-001').every(t => t.status === 'completed' && t.review?.approved === true), ledger.tasks.filter(t => t.id !== 'QA-001').map(t => [t.id, t.status, t.review?.approved]))
const rec = R.summary()
await import('node:fs/promises').then(async fs => {
  await fs.writeFile(join(ARTIFACTS, 'qa-001-env.json'), JSON.stringify({rec, env}, null, 2) + '\n', 'utf8')
})
console.log('EVIDENCE ' + join(ARTIFACTS, 'qa-001-env.json'))
process.exitCode = rec.fail ? 1 : 0