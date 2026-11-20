// V07-CMD-002 independent review probe (READ-ONLY).
// Reads the plugin source, the delivered bundle and read-only git diffs; writes nothing.
// It does NOT run scripts/build.mjs and never touches src/lib/test.
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const plugin = new URL('../../../plugin/dsh-agent-team/', import.meta.url)
const repo = fileURLToPath(new URL('../../../', import.meta.url))
const read = async name => readFile(new URL(name, plugin), 'utf8')
const sha = text => createHash('sha256').update(text, 'utf8').digest('hex')
const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).replace(/\r\n/g, '\n')
const line = value => console.log(value)

const src = await read('src/client.js')
const lib = await read('lib/client.js')
const backend = await read('src/command-outcome.js')
const testFile = await read('test/command-outcome-client.test.js')

line('=== 1. build reproducibility (same transform as scripts/build.mjs, computed in memory) ===')
const expected = `window.__ModuleLoader__.load({id:'dsh-agent-team',factory:(require)=>{\n${src.replace('export function buildClient', 'function buildClient')}\nreturn buildClient(require('react'))\n}})\n`
line(`src bytes=${Buffer.byteLength(src)} sha256=${sha(src)}`)
line(`lib bytes=${Buffer.byteLength(lib)} sha256=${sha(lib)}`)
line(`rebuilt bytes=${Buffer.byteLength(expected)} sha256=${sha(expected)}`)
line(`byte-equal=${expected === lib}`)
line(`lib-transform-only=${lib === expected}`)

line('\n=== 2. backend contract actually read by the client (src/command-outcome.js) ===')
const block = (text, marker) => {
  const start = text.indexOf(marker)
  if (start < 0) return ''
  let depth = 0, i = text.indexOf('{', start)
  for (let j = i; j < text.length; j++) {
    if (text[j] === '{') depth++
    else if (text[j] === '}') { depth--; if (depth === 0) return text.slice(i + 1, j) }
  }
  return ''
}
const bodyAfter = (text, marker) => {
  const start = text.indexOf(marker)
  if (start < 0) return ''
  const i = text.indexOf(') {', start)
  if (i < 0) return ''
  let depth = 0
  for (let j = text.indexOf('{', i); j < text.length; j++) {
    if (text[j] === '{') depth++
    else if (text[j] === '}') { depth--; if (depth === 0) return text.slice(text.indexOf('{', i) + 1, j) }
  }
  return ''
}
const outcomeBlock = block(backend, 'export const OUTCOME = Object.freeze')
const backendOutcomes = [...outcomeBlock.matchAll(/:\s*'([a-z-]+)'/g)].map(m => m[1])
const reasonBlock = block(backend, 'export const REASON_OUTCOME = Object.freeze')
const backendReasonKinds = [...reasonBlock.matchAll(/^\s*'?([a-zA-Z0-9-]+)'?\s*:/gm)].map(m => m[1])
const derivedReasons = [...new Set([
  ...[...backend.matchAll(/reason:\s*'([a-z-]+)'/g)].map(m => m[1]),
  ...[...backend.matchAll(/reason:\s*record\.messageId\s*\?\s*'([a-z-]+)'\s*:\s*'([a-z-]+)'/g)].flatMap(m => [m[1], m[2]]),
])]
const describeFields = bodyAfter(backend, 'function describe(')
line(`backend OUTCOME values: ${backendOutcomes.join(', ')}`)
line(`backend REASON_OUTCOME kinds: ${backendReasonKinds.join(', ')}`)
line(`backend deriveOutcome reason literals: ${derivedReasons.join(', ')}`)
line(`describe() exposes outcome: ${/outcome:\s*derived\.outcome/.test(describeFields)}`)
line(`describe() exposes reason: ${/reason:\s*derived\.reason/.test(describeFields)}`)
line(`describe() exposes evidence.reasonKind: ${/reasonKind:\s*record\.reasonKind/.test(describeFields)}`)
line(`describe() exposes times.claimedAt/settledAt: ${/claimedAt:\s*record\.claimedAt/.test(describeFields) && /settledAt:\s*record\.settledAt/.test(describeFields)}`)
line(`describe() exposes state: ${/state:\s*record\.state/.test(describeFields)}`)
line(`describe() returns null for a missing record: ${/if \(!record\) return null/.test(describeFields)}`)
const index = await read('src/index.js')
line(`commands[] row carries commandId: ${/commandId:\s*command\.id/.test(index)}`)
line(`commands[] row carries resolved: ${/resolved:\s*outcomes\.describe/.test(index)}`)
line(`top-level subscription: ${/subscription:\s*outcomes\.subscription\(\)/.test(index)}`)
line(`top-level stats: ${/stats:\s*outcomes\.stats\(\)/.test(index)}`)
line(`command-outcome capability advertised: ${/'command-outcome'/.test(index)}`)
line(`limit clamped 1..100: ${/Math\.min\(Math\.max\(Number\.isInteger\(body\.limit\)/.test(index)}`)

line('\n=== 3. client outcome enums and reason map vs backend ===')
const badgesBlock = block(src, 'const OUTCOME_BADGES = Object.freeze')
const reasonTextBlock = block(src, 'const OUTCOME_REASON_TEXT = Object.freeze')
const badgeEntries = [...badgesBlock.matchAll(/^\s*'?([a-zA-Z0-9-]+)'?\s*:\s*\[\s*'([^']+)'\s*,\s*'([^']+)'\s*\]/gm)].map(m => ({ key: m[1], label: m[2], cls: m[3] }))
const clientReasonKeys = [...reasonTextBlock.matchAll(/^\s*'?([a-zA-Z0-9-]+)'?\s*:\s*'/gm)].map(m => m[1])
line(`client OUTCOME_BADGES: ${badgeEntries.map(b => `${b.key}=${b.label}`).join(', ')}`)
line(`client OUTCOME_REASON_TEXT keys: ${clientReasonKeys.join(', ')}`)
const verdictLabels = Object.fromEntries(badgeEntries.map(b => [b.key, b.label]))
line(`backend outcomes without a client badge: ${backendOutcomes.filter(k => !verdictLabels[k]).join(', ') || '(none)'}`)
line(`client badges not produced by backend: ${Object.keys(verdictLabels).filter(k => !backendOutcomes.includes(k)).join(', ') || '(none)'}`)
const requiredReasons = derivedReasons.filter(reason => reason !== 'not-registered')
line(`backend reason literals without client explanation: ${requiredReasons.filter(k => !clientReasonKeys.includes(k)).join(', ') || '(none)'}`)
line(`client reason keys not produced by backend deriveOutcome/REASON_OUTCOME: ${clientReasonKeys.filter(k => !requiredReasons.includes(k) && !backendReasonKinds.includes(k)).join(', ') || '(none)'}`)
line(`'not-registered' is the deriveOutcome base for a null record and is unreachable via describe(): ${!clientReasonKeys.includes('not-registered')}`)
line(`every non-succeeded badge label avoids 成功: ${badgeEntries.filter(b => b.key !== 'succeeded').every(b => !b.label.includes('成功'))}`)
line(`truncated badge label=截断 class=${verdictLabels.truncated === '截断'}`)
line(`unknown badge label=未验证 class=${verdictLabels.unknown === '未验证'}`)

line('\n=== 4. outcome rendering never upgrades unknown/truncated; ledger stays separate ===')
line(`ledger wording kept: ${src.includes('账本口径：Outcome 未核实（unverified）')}`)
line(`ledger readout still uses command.outcome.note: ${/command\.outcome\?\.note/.test(src)}`)
line(`accepted wording kept: ${src.includes('已接收（不代表完成）')}`)
line(`runtime line labelled separately: ${src.includes('运行时观测：${runtime.reasonText}')}`)
line(`unknown reason codes are backend literals: ${['awaiting-claim', 'delivered-not-claimed', 'claim-timeout', 'claimed-without-terminal-event', 'subscription-unavailable'].every(k => src.includes(`'${k}'`))}`)
const outcomeKeyLine = src.match(/const outcomeKey = [^\n]+/)?.[0] || ''
line(`outcomeKey source: ${outcomeKeyLine.trim()}`)
line(`client invents no verdict from unknown: outcomeKey falls back to 'unknown': ${/:\s*'unknown'\s*$/.test(outcomeKeyLine)}`)
line(`fields consumed from resolved: ${['outcome', 'reason', 'basis', 'reasonMapped', 'turn', 'state'].map(f => `${f}=${src.includes(`observed?.${f}`) || src.includes(`observed.${f}`)}`).join(' ')}`)
line(`evidence.reasonKind consumed: ${/observed\?\.evidence\?\.reasonKind/.test(src)}`)
line(`times.claimedAt/settledAt consumed: ${/observed\?\.times\?\.claimedAt/.test(src) && /observed\?\.times\?\.settledAt/.test(src)}`)
line(`subscription.available/reason consumed: ${/subscription\?\.available === false/.test(src) && /subscription\.reason/.test(src)}`)
const addedPending = diffLinesForPending()
function diffLinesForPending() {
  const d = git('diff', '81e4d13', '--', 'plugin/dsh-agent-team/src/client.js')
  return d.split('\n').filter(text => text.startsWith('+') && !text.startsWith('+++') && /pending/.test(text))
}
line(`added lines mentioning pending: ${addedPending.length}`)
for (const text of addedPending) line(`  ${text.trim()}`)
line(`unknown never inferred as pending: ${!/\?\s*'pending'/.test(src) && !/derivePending|inferPending/.test(src)}`)

line('\n=== 5. degradation paths (code, untested ones flagged) ===')
line(`capability gate before any request: ${/capabilities\?\.includes\('command-outcome'\)/.test(src)}`)
line(`per-workspace Promise.all with individual catch: ${/Promise\.all\(workspaceIds\.map\(workspaceId => api\(/.test(src)}`)
line(`all-read failure branch: ${/if \(!responses\.length\)/.test(src)}`)
line(`partial failure keeps >=1 response: ${/failures\.length \? failures\.join/.test(src)}`)
line(`max 8 workspaces slice: ${/\.slice\(0, 8\)/.test(src)}`)
line(`limit 100: ${/limit: 100/.test(src)}`)
line(`subscription.available === false banner: ${/subscription\.available === false/.test(src)}`)
line(`banner says "这不代表命令没有执行": ${src.includes('这不代表命令没有执行')}`)
line(`no runtime record wording: ${src.includes('未观测到运行时记录')}`)
line(`error banner never claims success: ${src.includes('不推断成功或完成')}`)

line('\n=== 6. polling / abort ===')
const diff = git('diff', '81e4d13', '--', 'plugin/dsh-agent-team/src/client.js')
const addedLines = diff.split('\n').filter(text => text.startsWith('+') && !text.startsWith('+++'))
line(`added lines containing setInterval: ${addedLines.filter(text => /setInterval/.test(text)).length}`)
line(`added lines containing setTimeout: ${addedLines.filter(text => /setTimeout/.test(text)).length}`)
line(`interval registrations in file: ${(src.match(/setInterval\(/g) || []).length}`)
line(`intervals asserted by new test: ${/assert\.deepEqual\(ui\.intervals\.map\(entry => entry\.ms\), \[5000\]\)/.test(testFile)}`)
const visibility = src.match(/const visibility = .*$/m)?.[0] || ''
line(`visibility handler aborts outcomeFlight: ${/visibility = .*outcomeFlight/.test(src)}`)
line(`visibility handler text: ${visibility.trim()}`)
line(`unmount cleanup aborts outcomeFlight: ${/alive\.current = false; flight\.current\?\.abort\(\); outcomeFlight\.current\?\.abort\(\)/.test(src)}`)
line(`new read aborts previous outcome flight: ${/outcomeFlight\.current\?\.abort\(\)\n\s*const controller/.test(src)}`)
line(`stale aborted responses are dropped before setState: ${/if \(!alive\.current \|\| controller\.signal\.aborted\) return/.test(src)}`)
line(`test covers hidden/visibility abort: ${/visibilitychange|document\.hidden/.test(testFile)}`)

line('\n=== 7. model route provenance ===')
const routeFn = block(src, 'function memberRoute(')
line(`memberRoute reads member.route: ${/member\?\.route/.test(routeFn)}`)
line(`memberRoute references root/parent/agentData: ${/root|parent|agentData|siblings/.test(routeFn)}`)
line(`missing route renders 未观测: ${/return h\('span', null, '未观测'\)/.test(routeFn)}`)
line(`provider/model trimmed: ${/typeof route\.provider === 'string'/.test(routeFn) && /typeof route\.model === 'string'/.test(routeFn)}`)
line(`route rendered per member: ${/memberRoute\(member\)/.test(src)}`)
line(`backend getAgents returns own route: ${/route:\s*agentRoute\(row\.id\)/.test(index)}`)
line(`backend never falls back to parent route: ${/yields null/.test(index) && !/agentRoute\([^)]*parent/.test(index)}`)

line('\n=== 8. scope (read-only git) ===')
line(`git diff --name-status 81e4d13 -- plugin/dsh-agent-team:\n${git('diff', '--name-status', '81e4d13', '--', 'plugin/dsh-agent-team')}`)
line(`git diff --numstat 81e4d13 -- plugin/dsh-agent-team:\n${git('diff', '--numstat', '81e4d13', '--', 'plugin/dsh-agent-team')}`)
line(`git diff 81e4d13 -- plugin/dsh-agent-team/test (must be empty): ${JSON.stringify(git('diff', '81e4d13', '--', 'plugin/dsh-agent-team/test'))}`)
const serverFiles = ['src/index.js', 'src/command-outcome.js', 'src/evidence-index.js', 'src/management.js', 'src/overview.js', 'src/core.js', 'src/manager-store.js', 'package.json', 'scripts/build.mjs', 'cordis.patch.yml', 'README.md'].map(name => `plugin/dsh-agent-team/${name}`)
line(`server/other files diff (must be empty): ${JSON.stringify(git('diff', '--name-only', '81e4d13', '--', ...serverFiles))}`)
line(`src/ files diff except client.js (must be empty): ${JSON.stringify(git('diff', '--name-only', '81e4d13', '--', 'plugin/dsh-agent-team/src').split('\n').filter(path => path && path !== 'plugin/dsh-agent-team/src/client.js'))}`)
line(`manager-store ledger outcome status untouched: ${/status:\s*'unverified'/.test(await read('src/manager-store.js'))}`)
line(`new test is untracked (existing tests untouched):\n${git('status', '--porcelain', '--', 'plugin/dsh-agent-team')}`)
line(`new test cases declared: ${(testFile.match(/^test\(/gm) || []).length}`)

line('\n=== 9. honest-boundary claims in author artifacts ===')
line(`implementation artifact claims byte-equal true: ${/byte-equal: true/.test(await readFile(new URL('../../../projects/workbench-v07/artifacts/V07-CMD-002-implementation.md', import.meta.url), 'utf8'))}`)
