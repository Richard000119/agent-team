import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join, relative } from 'node:path'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const plugin = join(root, 'plugin/dsh-agent-team')
const artifacts = join(root, 'projects/workbench-p0/artifacts')

const sha256 = buffer => createHash('sha256').update(buffer).digest('hex').toUpperCase()

// Seven reviewed candidates from MODEL-002 (six remain untouched) plus index.
const candidates = [
  'src/model-dispatch-adapter.js',
  'src/model-dispatch-store.js',
  'src/model-dispatch-api.js',
  'test/model-dispatch.test.js',
  'test/model-dispatch-store.test.js',
  'test/model-dispatch-api.test.js',
  'src/index.js',
]
const extraProtected = [
  'src/client.js',
  'lib/client.js',
  'test/p0-client.test.js',
  'test/client.test.js',
  'test/manager-client.test.js',
  'test/console-navigation.test.js',
  'src/p0-store.py',
  'src/p0-read.py',
  'src/bridge.py',
  'src/p0-api.js',
  'src/p0-adapter.js',
  'src/p0-store.js',
  'src/p0-contract.js',
  'src/core.js',
  'src/overview.js',
  'src/management.js',
  'src/manager-store.js',
  'src/observe.js',
  'src/attention.js',
  'test/fixtures/p0-contract/manifest.json',
  'test/fixtures/p0-contract/valid-plan.json',
  'test/fixtures/p0-contract/snapshot.json',
  'test/fixtures/p0-contract/canonical-golden.json',
  'test/fixtures/p0-contract/errors.json',
  'test/fixtures/p0-contract/incomplete.json',
  'package.json',
  'README.md',
  'cordis.patch.yml',
  'scripts/build.mjs',
]

const snapshot = async () => {
  const out = {}
  for (const rel of [...candidates, ...extraProtected]) {
    const buffer = await readFile(join(plugin, rel))
    out[rel] = { sha256: sha256(buffer), bytes: buffer.length }
  }
  return out
}

const before = await snapshot()
await writeFile(join(artifacts, 'model-dispatch-frontend-baseline-hashes.json'), JSON.stringify(before, null, 2) + '\n', 'utf8')
// Recoverable copies of the two files this task is allowed to change.
await writeFile(join(artifacts, 'model-dispatch-frontend-recoverable-src-client.js'), await readFile(join(plugin, 'src/client.js')), 'utf8')
await writeFile(join(artifacts, 'model-dispatch-frontend-recoverable-lib-client.js'), await readFile(join(plugin, 'lib/client.js')), 'utf8')
console.log(JSON.stringify(before, null, 2))
