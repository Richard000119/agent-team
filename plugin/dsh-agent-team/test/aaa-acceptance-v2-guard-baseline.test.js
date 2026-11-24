// The first-sorting test file of the stage-two suite.
//
// Its ONLY job is to pull in the baseline capture module, so that the
// capture happens before any other file's test body runs.
//
// It must sort before every other test file in the suite. 'aaa-...' does.
//
// Why a separate file at all: node isolates test files into separate
// processes, so a module-level capture inside a file that also contains test
// bodies would be evaluated in that file's process — and any file sorting
// before it would already have run.

import test from 'node:test'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

// The baseline itself is captured by the RUNNER (test/run-suite.mjs), before
// node:test evaluates any test file.
//
// MEASURED REASON (round 12, scripts/diag-order-outside-dir.mjs):
//   node:test groups test files by DIRECTORY and processes the groups in
//   command-line / discovery order — it does NOT order them by filename
//   globally. A capture performed by a test file therefore lands at an
//   unpredictable point relative to other files' test bodies.
//
// Measured failure that followed:
//   [ISO-PROBE]   wrote; mtime = 07:11:29.876
//   [R-5 baseline] fingerprint taken, 07:11:32.053
//   marker inside baseline = true   ->  the blind green guard
//
// So the capture is the runner's job. This file only asserts that a usable
// baseline exists, so a missing or stale baseline fails loudly instead of
// degrading into an empty comparison.

const BASELINE_SNAPSHOT_PATH =
  process.env.R5_BASELINE_PATH ||
  join(
    tmpdir(),
    'p2005-suite-channel',
    process.env.SUITE_RUN_ID && process.env.SUITE_RUN_ID.trim()
      ? process.env.SUITE_RUN_ID.trim()
      : 'default',
    'repo-tree-baseline.json',
  )

test('__r5_baseline__ 真实工作区基线已在套件启动前采集', () => {
  if (!existsSync(BASELINE_SNAPSHOT_PATH)) {
    throw new Error(
      `基线快照不存在：${BASELINE_SNAPSHOT_PATH}。` +
        ' 请用 test/run-suite.mjs 启动套件（它会在 node:test 之前采集基线）；' +
        ' 直接用 node --test 启动时守卫没有可比对的基线，必须报红而不是放过。',
    )
  }
  const snap = JSON.parse(readFileSync(BASELINE_SNAPSHOT_PATH, 'utf8'))
  if (!Array.isArray(snap.entries) || snap.entries.length <= 0) {
    throw new Error(`基线快照为空或形状不对：${BASELINE_SNAPSHOT_PATH}`)
  }
  console.log(`[R-5 baseline] ${snap.at}  ${snap.entries.length} files (captured by the runner)`)
})
