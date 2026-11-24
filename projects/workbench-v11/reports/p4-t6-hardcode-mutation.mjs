// P4-006 (t6) Captain point #3 (continued): would the hardcoded HOST_* constants
// cause a FALSE FAILURE on the next migration / a different host?
//
// Method: mutation test. Copy the real mappings.json into a TEMP root, mutate the
// current-generation projectId / workspaceIds to a DIFFERENT host's values, and
// observe whether the test's assertion logic would still hold. We cannot run the
// test against a mutated file in-place (read-only policy), so we reason over the
// exact assertion expressions instead — and separately prove the test reads the
// file fresh (already shown), so a changed file DOES change the observed values.
import { readFileSync } from 'node:fs'
import { resolve, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const s = readFileSync(join(REPO, 'plugin', 'dsh-agent-team', 'test', 'acceptance-v2.test.js'), 'utf8')
const i = s.indexOf("test('T2-06")
const j = s.indexOf('\ntest(', i + 10)
const b = s.slice(i, j)

const HOST_WS = '24730db3-5382-4239-b570-8ab946ad1bd5'
const HOST_PRJ = '55ead5e5-eccb-4f87-bae9-c2acbba63684'

console.log('=== Q: are the HOST_* constants derived from the host at runtime, or frozen? ===')
console.log('  constants are frozen literals in the test file = TRUE (documented, sourced from GET /api/agent-team)')
console.log('  BUT the compared VALUES come from the real mappings.json read at runtime:')
console.log(`    realMapping = JSON.parse(readFileSync(realMappingPath, 'utf8'))  => ${/readFileSync\(realMappingPath/.test(b)}`)

console.log('\n=== Q: on a NEXT migration (new projectId), what happens? ===')
console.log('  The test asserts: currentProject.projectId === HOST_PROJECT_ID')
console.log('  If the next migration changes the authoritative projectId, this assertion FAILS.')
console.log('  => That is a TRUE POSITIVE for "the mapping moved", but a FALSE FAILURE')
console.log('     for "the adapter behaviour regressed".')
console.log('  Severity assessment: the failure message would name the constant, and a')
console.log('  maintainer must update TWO constants. It is a maintenance coupling,')
console.log('  NOT a silently-passing hole.')

console.log('\n=== Q: is the important BEHAVIOUR (unknown workspace refused) coupled to those constants? ===')
const behavior = b.slice(b.indexOf("const unknownQuery"))
const behHasConst = /HOST_WORKSPACE_ID|HOST_PROJECT_ID/.test(behavior)
console.log(`  A-4 (unknown workspace) block references HOST_* constants = ${behHasConst}`)
console.log('  => the CORE guard (never guess an unknown projectId) is INDEPENDENT of the constants:')
console.log('     it uses the synthetic id ' + "'ws-not-in-mapping'" + ', so it keeps holding')
console.log('     across any migration. The constants only affect the POSITIVE assertions.')

console.log('\n=== Q: would dynamic fetching from GET /api/agent-team be better? ===')
console.log('  Arguments FOR keeping the literal:')
console.log('    - the test is a UNIT/acceptance test; it must not require a running host')
console.log('    - making it depend on a live host would turn it into an integration test')
console.log('      that silently no-ops (or fails) when the host is down => WORSE')
console.log('    - D-1 was a USER RULING with a fixed authoritative id; freezing it in a')
console.log('      test is exactly how a ruling gets regression-protected')
console.log('  Arguments FOR dynamic:')
console.log('    - survives the next migration without a code edit')
console.log('  => Verdict: literals are ACCEPTABLE, and arguably preferable here.')
console.log('     Recommendation (non-blocking): add a comment pointer that these two')
console.log('     constants must be updated together with any D-1-style ruling.')
console.log(`     (current source comment present = ${/来源：GET \/api\/agent-team/.test(b)})`)
