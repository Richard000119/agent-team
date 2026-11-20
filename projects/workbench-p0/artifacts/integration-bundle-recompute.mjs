// INTEGRATE-001: in-memory recomputation of the client bundle transform.
//
// The transform is the one declared by scripts/build.mjs (READ ONLY - the build
// is NOT executed):
//   lib/client.js === "window.__ModuleLoader__.load({id:'dsh-agent-team',factory:(require)=>{\n"
//                    + source.replace('export function buildClient','function buildClient')
//                    + "\nreturn buildClient(require('react'))\n}})\n"
//
// This script only computes the string in memory and compares it byte-for-byte
// with the packaged lib/client.js. It never writes lib/client.js.
//
// Usage: node integration-bundle-recompute.mjs <outJson>
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const PLUGIN = 'D:\\技术研发部\\agent-team\\plugin\\dsh-agent-team'
const UNPACKED = (process.argv[3] ||
  'D:\\技术研发部\\agent-team\\projects\\workbench-p0\\artifacts\\release\\unpacked-0.5.1\\package')
const sha256 = (b) => createHash('sha256').update(b).digest('hex').toUpperCase()

function transform(source) {
  return `window.__ModuleLoader__.load({id:'dsh-agent-team',factory:(require)=>{\n${source.replace(
    'export function buildClient',
    'function buildClient',
  )}\nreturn buildClient(require('react'))\n}})\n`
}

const out = {
  generated_at: new Date().toISOString(),
  task: 'INTEGRATE-001',
  method: 'in-memory recomputation of the scripts/build.mjs wrapper transform; build NOT executed',
  transform_source: 'scripts/build.mjs (read-only reference)',
  targets: {},
  verdict: 'FAIL',
}

let allOk = true
for (const [label, base] of [['plugin_working_tree', PLUGIN], ['unpacked_release_copy', UNPACKED]]) {
  const srcBuf = readFileSync(`${base}\\src\\client.js`, 'utf8')
  const libBuf = readFileSync(`${base}\\lib\\client.js`)
  const expected = transform(srcBuf)
  const expectedBuf = Buffer.from(expected, 'utf8')
  const exact = expectedBuf.equals(libBuf)
  if (!exact) allOk = false
  const factoryOccurrences = (libBuf.toString('utf8').match(/factory:\(require\)=>\{/g) || []).length
  out.targets[label] = {
    base,
    src_client_js_bytes: srcBuf.length,
    src_client_js_sha256: sha256(srcBuf),
    lib_client_js_bytes: libBuf.length,
    lib_client_js_sha256: sha256(libBuf),
    recomputed_bytes: expectedBuf.length,
    recomputed_sha256: sha256(expectedBuf),
    byte_identical_to_packaged_lib: exact,
    factory_occurrences_in_packaged_lib: factoryOccurrences,
    factory_occurrences_expected: 1,
    export_function_buildClient_removed_in_recompute:
      !expected.includes('export function buildClient') && expected.includes('function buildClient'),
  }
}

// Cross-check: the packaged lib in the tarball must equal the plugin tree lib.
const a = readFileSync(`${PLUGIN}\\lib\\client.js`)
const b = readFileSync(`${UNPACKED}\\lib\\client.js`)
out.cross_check = {
  plugin_lib_equals_unpacked_lib: a.equals(b),
  sha256: sha256(a),
}
if (!out.cross_check.plugin_lib_equals_unpacked_lib) allOk = false

out.verdict = allOk
  ? 'PASS: lib/client.js is byte-identical to the in-memory recomputation of wrapper(src/client.js) in BOTH the working tree and the packaged copy'
  : 'FAIL: bundle does not match the in-memory recomputed transform'
writeFileSync(process.argv[2], JSON.stringify(out, null, 2) + '\n', { encoding: 'utf8' })
process.stdout.write(JSON.stringify(out, null, 2) + '\n')
process.exit(allOk ? 0 : 1)
