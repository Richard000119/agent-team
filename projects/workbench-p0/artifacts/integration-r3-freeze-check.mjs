// INTEGRATE-001: independent byte-for-byte comparison of the CURRENT plugin tree
// against the R3 frozen manifest (artifacts/model-dispatch-frontend-r3-hashes.json).
// Read-only. Does not rebuild anything.
import { readFileSync } from 'node:fs'

const before = JSON.parse(
  readFileSync('D:\\技术研发部\\agent-team\\projects\\workbench-p0\\artifacts\\integration-protection-before.json', 'utf8'),
)
const r3 = JSON.parse(
  readFileSync('D:\\技术研发部\\agent-team\\projects\\workbench-p0\\artifacts\\model-dispatch-frontend-r3-hashes.json', 'utf8'),
)

const map = new Map(r3.rows.map((x) => [x.rel, x]))
let ok = 0
const bad = []
const notInR3 = []

for (const x of before.rows) {
  const e = map.get(x.rel)
  if (!e) {
    notInR3.push(x.rel)
    continue
  }
  if (e.sha256 === x.sha256 && e.bytes === x.bytes) ok++
  else bad.push({ rel: x.rel, cur: x.sha256, curBytes: x.bytes, r3: e.sha256, r3Bytes: e.bytes })
}

// The three R3-frozen files the root named explicitly.
const CRITICAL = {
  'src/client.js': '4903FB251C33A0D19801029824EC1E6AE7B4BE6D23BCA9B5D5A083AF49BCDFBF',
  'lib/client.js': 'B3651A08119959DD0EC18BA924AD0C7B39057C00192164B81F278737953C414B',
  'test/model-client.test.js': '8AC4170564B772D81F277C5D038B26B0942841B14D061E0547D14CCA8FCB790C',
}
const criticalResult = {}
for (const [rel, want] of Object.entries(CRITICAL)) {
  const cur = before.rows.find((r) => r.rel === rel)
  criticalResult[rel] = {
    expected_sha256: want,
    actual_sha256: cur ? cur.sha256 : null,
    actual_bytes: cur ? cur.bytes : null,
    exact_match: !!cur && cur.sha256 === want,
  }
}

const allCriticalMatch = Object.values(criticalResult).every((v) => v.exact_match)

const out = {
  generated_at: new Date().toISOString(),
  task: 'INTEGRATE-001',
  r3_manifest: 'artifacts/model-dispatch-frontend-r3-hashes.json',
  r3_manifest_generated_at: r3.generated_at,
  r3_manifest_rows: r3.rows.length,
  current_protection_rows: before.rows.length,
  exact_match_count: ok,
  mismatches: bad,
  current_files_not_listed_in_r3_manifest: notInR3,
  critical_three: criticalResult,
  all_critical_match: allCriticalMatch,
  verdict: allCriticalMatch && bad.length === 0
    ? 'PASS: current tree is byte-identical to the R3 frozen manifest on every tracked file'
    : 'FAIL: tree drift detected',
}
process.stdout.write(JSON.stringify(out, null, 2) + '\n')
