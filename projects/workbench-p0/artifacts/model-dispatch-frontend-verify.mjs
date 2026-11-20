import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const plugin = join(root, 'plugin/dsh-agent-team')
const artifacts = join(root, 'projects/workbench-p0/artifacts')
const sha256 = buffer => createHash('sha256').update(buffer).digest('hex').toUpperCase()

const baseline = JSON.parse(await readFile(join(artifacts, 'model-dispatch-frontend-baseline-hashes.json'), 'utf8'))
const allowed = new Set(['src/client.js', 'lib/client.js'])
const after = {}
const drift = []
for (const rel of Object.keys(baseline)) {
  const buffer = await readFile(join(plugin, rel))
  after[rel] = { sha256: sha256(buffer), bytes: buffer.length }
  if (after[rel].sha256 !== baseline[rel].sha256) {
    if (!allowed.has(rel)) drift.push({ file: rel, before: baseline[rel].sha256, after: after[rel].sha256 })
  }
}
// The new test file is an allowed addition.
const newTest = await readFile(join(plugin, 'test/model-client.test.js'))
after['test/model-client.test.js'] = { sha256: sha256(newTest), bytes: newTest.length }

const bundle = await readFile(join(plugin, 'lib/client.js'), 'utf8')
const source = await readFile(join(plugin, 'src/client.js'), 'utf8')
const expectedBundle = `window.__ModuleLoader__.load({id:'dsh-agent-team',factory:(require)=>{\n${source.toString('utf8').replace('export function buildClient', 'function buildClient')}\nreturn buildClient(require('react'))\n}})\n`
const bundleMatches = bundle.toString('utf8') === expectedBundle

const report = {
  generated_at: new Date().toISOString(),
  allowed_write_paths: ['plugin/dsh-agent-team/src/client.js', 'plugin/dsh-agent-team/lib/client.js', 'plugin/dsh-agent-team/test/model-client.test.js'],
  protected_zero_drift: drift.length === 0,
  drift,
  bundle_matches_source_transform: bundleMatches,
  before: baseline,
  after,
}
await writeFile(join(artifacts, 'model-dispatch-frontend-hashes.json'), JSON.stringify(report, null, 2) + '\n', 'utf8')
console.log('PROTECTED_ZERO_DRIFT=' + report.protected_zero_drift)
console.log('DRIFT_COUNT=' + drift.length)
for (const row of drift) console.log('DRIFT ' + row.file)
console.log('BUNDLE_MATCHES_SOURCE_TRANSFORM=' + bundleMatches)
console.log('src/client.js BEFORE=' + baseline['src/client.js'].sha256 + ' AFTER=' + after['src/client.js'].sha256)
console.log('lib/client.js BEFORE=' + baseline['lib/client.js'].sha256 + ' AFTER=' + after['lib/client.js'].sha256)
console.log('test/model-client.test.js NEW=' + after['test/model-client.test.js'].sha256)
