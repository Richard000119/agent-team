// Aggregate QA-001 evidence: per-suite pass/fail, parsed test summaries, artifact hashes,
// probe-script manifest and environment. Writes artifacts/qa-001-summary.json only.
import {readFile, writeFile, readdir} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'

const PROJECT = 'D:/技术研发部/agent-team/projects/workbench-p0'
const ART = join(PROJECT, 'artifacts')
const QA = join(PROJECT, 'qa-fixtures')
const sha = b => createHash('sha256').update(b).digest('hex')

const suites = {}
for (const name of ['q01-q10', 'q02-q07-q09', 'q03-q06', 'q08', 'q11', 'q12', 'model']) {
  const p = join(ART, `qa-001-${name}.json`)
  const j = JSON.parse(await readFile(p, 'utf8'))
  suites[name] = {pass: j.pass, fail: j.fail, total: j.total, at: j.at, pid: j.pid, failing: j.checks.filter(c => !c.ok).map(c => c.id)}
}
const env = JSON.parse(await readFile(join(ART, 'qa-001-env.json'), 'utf8'))

const tests = {}
for (const [key, file, cmd] of [
  ['p0-5files', 'qa-001-tests-p0-5files-utf8.txt', 'node --test test/p0-adapter.test.js test/p0-contract.test.js test/p0-store.test.js test/p0-api.test.js test/p0-host.test.js'],
  ['model-4files', 'qa-001-tests-model-4files-utf8.txt', 'node --test test/model-dispatch.test.js test/model-dispatch-store.test.js test/model-dispatch-api.test.js test/model-client.test.js'],
  ['full-suite', 'qa-001-tests-full-suite-utf8.txt', 'node --test test/*.test.js']
]) {
  const raw = await readFile(join(ART, file), 'utf8')
  const num = re => { const m = raw.match(re); return m ? Number(m[1]) : null }
  const exit = num(/^EXIT=(-?\d+)$/m)
  tests[key] = {
    command: cmd, cwd: 'D:/技术研发部/agent-team/plugin/dsh-agent-team', log: 'artifacts/' + file, logSha256: sha(Buffer.from(raw, 'utf8')),
    exit, tests: num(/^ℹ tests (\d+)/m), pass: num(/^ℹ pass (\d+)/m), fail: num(/^ℹ fail (\d+)/m), skipped: num(/^ℹ skipped (\d+)/m), cancelled: num(/^ℹ cancelled (\d+)/m), durationMs: num(/^ℹ duration_ms ([\d.]+)/m)
  }
}

const artifacts = {}
for (const f of (await readdir(ART)).filter(f => f.startsWith('qa-001-')).sort()) {
  const raw = await readFile(join(ART, f))
  artifacts[f] = {bytes: raw.length, sha256: sha(raw)}
}
const scripts = {}
for (const f of (await readdir(QA)).filter(f => /\.(mjs|py)$/.test(f)).sort()) {
  const raw = await readFile(join(QA, f))
  scripts[f] = {bytes: raw.length, sha256: sha(raw)}
}

const totalChecks = Object.values(suites).reduce((n, s) => n + s.total, 0)
const totalFail = Object.values(suites).reduce((n, s) => n + s.fail, 0)
const out = {
  generatedAt: new Date().toISOString(),
  task: 'QA-001', project: 'workbench-p0',
  session: env.env.sessionId, assignee: env.env.assignee,
  environment: {node: env.env.node, pythonPath: env.env.pythonPath, python: env.env.python, timeZone: env.env.timeZone, platform: env.env.platform},
  candidate: env.env.tarballFinal,
  superseded: env.env.tarballSuperseded,
  suites, totalChecks, totalFail,
  tests, artifacts, scripts,
  boundaries: {
    gui: 'not-run', http: 'not-run', hostSchema: 'not-run', deployment: 'not-run', install: 'not-run',
    runtimeDispatchAccepted: 'not-run', supplierExecution: 'unknown', actualModel: 'unknown',
    realDiskFull: 'not-run', realAclDenial: 'not-run', realPaidProbe: 'not-run'
  }
}
await writeFile(join(ART, 'qa-001-summary.json'), JSON.stringify(out, null, 2) + '\n', 'utf8')
console.log(JSON.stringify({totalChecks, totalFail, suites: Object.fromEntries(Object.entries(suites).map(([k, v]) => [k, `${v.pass}/${v.total}`])), tests: Object.fromEntries(Object.entries(tests).map(([k, v]) => [k, `${v.pass}/${v.tests} exit=${v.exit} skip=${v.skipped}`]))}, null, 2))
process.exitCode = totalFail === 0 && Object.values(tests).every(t => t.exit === 0 && t.fail === 0) ? 0 : 1