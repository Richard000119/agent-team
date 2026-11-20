// MODEL-002 M2-R1 resumed independent review: hash / protection verification (read-only).
// Writes only projects/workbench-p0/reports/model-002-m2r1-resumed-integrity.json
import {readFileSync, writeFileSync, statSync} from 'node:fs'
import {join} from 'node:path'
import {createHash} from 'node:crypto'

const ROOT = process.cwd()
const P = (...p) => join(ROOT, ...p)
const sha = p => createHash('sha256').update(readFileSync(p)).digest('hex')
const readJson = p => JSON.parse(readFileSync(p, 'utf8'))

const m2r1 = readJson(P('projects/workbench-p0/artifacts/model-dispatch-m2r1-hashes.json'))
const r2 = readJson(P('projects/workbench-p0/artifacts/model-dispatch-r2-hashes.json'))
const prot = readJson(P('projects/workbench-p0/artifacts/model-dispatch-m2r1-protection.json'))
const scopeV2 = readJson(P('projects/workbench-p0/artifacts/model-dispatch-protection-current-v2.json'))

const candidates = {}
for (const [rel, expected] of Object.entries(m2r1)) {
  const path = P('plugin/dsh-agent-team', rel)
  const actual = sha(path)
  candidates[rel] = {expected, actual, match: actual === expected, bytes: statSync(path).size}
}
const candAllMatch = Object.values(candidates).every(c => c.match)

// 27-item protection: before == after == current?
const protItems = {}
for (const rel of Object.keys(prot.before)) {
  const actual = sha(P(rel))
  protItems[rel] = {before: prot.before[rel], after: prot.after[rel], actual, beforeMatch: prot.before[rel] === actual, afterMatch: prot.after[rel] === actual}
}
const protAllMatch = Object.values(protItems).every(x => x.beforeMatch && x.afterMatch)
const protKeySetsEqual = JSON.stringify(Object.keys(prot.before)) === JSON.stringify(Object.keys(prot.after))

// Only the three authorized files may differ from the previously reviewed/frozen R2 hashes.
const r2Diff = {}
for (const [rel, expected] of Object.entries(r2)) {
  const actual = sha(P('plugin/dsh-agent-team', rel))
  if (actual !== expected) r2Diff[rel] = {r2: expected, actual}
}

// Five fixtures + manifest against the frozen v2 scope document values.
const frozenFixtures = {
  'plugin/dsh-agent-team/test/fixtures/p0-contract/incomplete.json': '0cdf7de52a55231db93febb5d5b056a66fb90727e6acaf3b4200efb2a41733de',
  'plugin/dsh-agent-team/test/fixtures/p0-contract/valid-plan.json': '5c037380ca8b41aaeddc1e3b2bf21fe3d0070c6b1e58ec1e6c64095701fcf15e',
  'plugin/dsh-agent-team/test/fixtures/p0-contract/canonical-golden.json': '5e688906fb5daf64203bb6efd91651e93cf287e01cbaa48851ce9988fe1a8ec5',
  'plugin/dsh-agent-team/test/fixtures/p0-contract/errors.json': '34055fee1cfea7db73969051d715c0da23ab504eb5d4b7e4320923ba5fa6edae',
  'plugin/dsh-agent-team/test/fixtures/p0-contract/snapshot.json': '23e82b9c716becb5f9eed1af9370f3863dc52c46a8365aae79751aea160bcd9a',
  'plugin/dsh-agent-team/test/fixtures/p0-contract/manifest.json': 'f5bca69ccbdd913cc4c6d5e2982c653b7547e41bb8192d7d2df2331560a9df57'
}
const fixtures = {}
for (const [rel, expected] of Object.entries(frozenFixtures)) {
  const actual = sha(P(rel))
  fixtures[rel] = {expected, actual, match: actual === expected}
}
// Contract hash (the reviewed MODEL-001 v2 contract must be unchanged).
const contractHash = sha(P('projects/workbench-p0/artifacts/model-dispatch-capability.md'))
const contractExpected = 'ac0b286bd94b38b4c0fe1c146b2c16aed663868704384276ca5a175b81cb7d0e'

const result = {
  sampledAtUtc: new Date().toISOString(),
  role: 'independent resumed reviewer for MODEL-002 M2-R1',
  candidates,
  candidateHashesAllMatchSubmitted: candAllMatch,
  protection: {items: protItems, beforeEqualsAfterKeySets: protKeySetsEqual, allBeforeAfterCurrentMatch: protAllMatch, itemCount: Object.keys(protItems).length, unchangedClaim: prot.unchanged},
  r2OnlyThreeAuthorizedFilesDiffer: r2Diff,
  fixtures,
  contract: {path: 'projects/workbench-p0/artifacts/model-dispatch-capability.md', actual: contractHash, expected: contractExpected, match: contractHash === contractExpected},
  scopeNote: 'Protection 27 items exclude the three authorized changed files (src/model-dispatch-adapter.js, test/model-dispatch.test.js, test/model-dispatch-api.test.js). It does not cover production SQLite bytes, package/README/reports, or test helpers; see model-dispatch-protection-scope-r2.md.'
}
writeFileSync(P('projects/workbench-p0/reports/model-002-m2r1-resumed-integrity.json'), JSON.stringify(result, null, 2) + '\n', 'utf8')
console.log('candidates_match=' + candAllMatch + ' protection_match=' + protAllMatch + ' r2_diff=' + Object.keys(r2Diff).join(',') + ' fixtures_match=' + Object.values(fixtures).every(f => f.match) + ' contract_match=' + (contractHash === contractExpected))