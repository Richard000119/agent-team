import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
const root = fileURLToPath(new URL('../../../', import.meta.url))
const plugin = join(root, 'plugin/dsh-agent-team')
const artifacts = join(root, 'projects/workbench-p0/artifacts')
const sha256 = b => createHash('sha256').update(b).digest('hex').toUpperCase()
const v1 = JSON.parse(await readFile(join(artifacts, 'model-dispatch-frontend-hashes.json'), 'utf8'))
const files = Object.keys(v1.after)
const before = {}
for (const rel of files) {
  const buf = await readFile(join(plugin, rel))
  before[rel] = { sha256: sha256(buf), bytes: buf.length }
}
await writeFile(join(artifacts, 'model-dispatch-frontend-r1-baseline-hashes.json'), JSON.stringify(before, null, 2) + '\n', 'utf8')
console.log('R1_BASELINE_FILES=' + files.length)
console.log('src/client.js=' + before['src/client.js'].sha256)
console.log('lib/client.js=' + before['lib/client.js'].sha256)
console.log('test/model-client.test.js=' + before['test/model-client.test.js'].sha256)