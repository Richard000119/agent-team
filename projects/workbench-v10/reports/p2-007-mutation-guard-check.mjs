// Mutation check for the R-5 guard (state dimension): prove the whole-tree
// fingerprint comparison actually DETECTS a write into the real workspace.
//
// Approach: reuse the exact same fixture functions the guard uses, but inject a
// real write into REPO_ROOT between the "before" and "after" fingerprints, and
// assert the comparison reports it. If the comparison were a tautology (always
// diffCount = 0), the injected write would go undetected.
//
// We then delete the injected file so the workspace is left clean.
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const REPO_ROOT = resolve(process.cwd())
const FIXTURES = pathToFileURL(
  join(REPO_ROOT, 'plugin', 'dsh-agent-team', 'test', 'acceptance-v2-fixtures.mjs'),
).href

const { treeFingerprint, diffTreeFingerprints } = await import(FIXTURES)

const PROBE_REL = join('projects', 'workbench-v10', 'reports', 'p2-005-mutation-probe.txt')
const PROBE_ABS = join(REPO_ROOT, PROBE_REL)

const before = treeFingerprint(REPO_ROOT)
console.log('=== before fingerprint file count:', before.size)

// 注入一次真实写入（模拟「套件偷偷改了真实工作区」）
writeFileSync(PROBE_ABS, 'mutation probe\n', 'utf8')

const after = treeFingerprint(REPO_ROOT)
const diff = diffTreeFingerprints(before, after)
console.log('=== after fingerprint file count:', after.size)
console.log('=== added:', JSON.stringify(diff.added))
console.log('=== changed:', JSON.stringify(diff.changed))
console.log('=== removed:', JSON.stringify(diff.removed))

const detected = diff.added.includes(PROBE_REL) || diff.changed.includes(PROBE_REL)
console.log('=== 守卫检出注入的写入:', detected, '(期望 true)')
console.log('=== 差异中不属于探针的其它项（并发写入，属另一会话）:', JSON.stringify(
  [...diff.added, ...diff.changed, ...diff.removed].filter((p) => p !== PROBE_REL),
))

// 清理
rmSync(PROBE_ABS, { force: true })
const final = treeFingerprint(REPO_ROOT)
const finalDiff = diffTreeFingerprints(before, final)
const probeStillThere = finalDiff.added.includes(PROBE_REL) || finalDiff.changed.includes(PROBE_REL)
console.log('=== 清理后探针已消失:', !probeStillThere, '(期望 true)')

process.exit(detected && !probeStillThere ? 0 : 1)
