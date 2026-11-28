// The pre-suite baseline snapshot.
//
// WHY THIS IS NOT A TEST FILE
//
// MEASURED (round 12, scripts/diag-order-outside-dir.mjs):
//
//   node:test does NOT order test files by filename globally. Files are
//   grouped by DIRECTORY, and the groups are processed in command-line /
//   discovery order. Measured:
//
//     [ORDER] bbb-order-outside (OUTSIDE dir) module body   <-- ran FIRST
//     [ORDER] bbb-order-outside (OUTSIDE dir) test body
//     [R-5 baseline] fingerprint taken                      <-- baseline SECOND
//     [ORDER] aaa-order-mark (repo dir) module body
//
//   So the earlier "a file that sorts first is evaluated first" assumption
//   holds only WITHIN ONE DIRECTORY, and only when every file is passed the
//   same way. A probe file from another directory, or a file added to the
//   command line out of order, lands wherever its group lands.
//
//   The earlier failure it caused:
//     [ISO-PROBE]   wrote; mtime = 07:11:29.876
//     [R-5 baseline] fingerprint taken, 07:11:32.053
//     marker inside baseline = true      -> guard blind, stayed GREEN
//
// THE FIX
//
// The baseline is captured by the RUNNER (this module), before node:test
// starts at all, and persisted to the filesystem. The guard file (which runs
// last within the suite's directory group) reads it back.
//
// Because the runner captures it, no ordering assumption is needed: the
// snapshot predates every test file's module evaluation.
//
// The runner is invoked as:
//   node test/run-suite.mjs [-- <extra test files>]

import { writeFileSync, mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { randomUUID } from "node:crypto"
import { spawnSync } from 'node:child_process'

const PLUGIN = resolve(fileURLToPath(new URL('..', import.meta.url)))
const REPO_ROOT = resolve(PLUGIN, '..', '..')

// --- the snapshot -----------------------------------------------------------
const SUITE_RUN_ID =
  process.env.SUITE_RUN_ID && process.env.SUITE_RUN_ID.trim()
    ? process.env.SUITE_RUN_ID.trim()
    : randomUUID()

export const BASELINE_SNAPSHOT_PATH = join(
  tmpdir(),
  'p2005-suite-channel',
  SUITE_RUN_ID,
  'repo-tree-baseline.json',
)

/** The suite's own test files, in the order they are handed to node:test. */
// The stage-2 acceptance combination.
//
// MEASURED case counts (one file at a time, TAP reporter):
//
//   test/relation-store.test.js                     35
//   test/legacy-adapters.test.js                    15
//   test/project-identity.test.js                   16
//   test/acceptance-v2.test.js                      16
//   test/acceptance-v2-guard.test.js                 6   (the R-12 Windows
//                                                       subpath regressions)
//   test/aaa-acceptance-v2-guard-baseline.test.js    1
//   test/zzz-acceptance-v2-guard-final.test.js       2
//   ---------------------------------------------------------------
//   total                                           89
//
// The user's cited figure was 84, which was the four stage-2 files (82)
// plus the two guard cases that existed before this round (the baseline
// capture and the R-5 assertion). This round ADDED: the R-12 regression
// file (6 cases) and the explicit baseline assertion (1 case), so the
// current combination is larger by construction.
//
// The runner exists because the R-5 guard needs a baseline captured BEFORE
// node:test starts — see the note above main().
const SUITE_FILES = [
  'test/aaa-acceptance-v2-guard-baseline.test.js',
  'test/relation-store.test.js',
  'test/legacy-adapters.test.js',
  'test/project-identity.test.js',
  'test/acceptance-v2.test.js',
  'test/acceptance-v2-guard.test.js',
  'test/zzz-acceptance-v2-guard-final.test.js',
]

async function main() {
  process.env.SUITE_RUN_ID = SUITE_RUN_ID
  const { treeFingerprint } = await import('./acceptance-v2-fixtures.mjs')

  const extra = []
  const sepIdx = process.argv.indexOf('--')
  if (sepIdx >= 0) extra.push(...process.argv.slice(sepIdx + 1))

  // --- capture the baseline BEFORE node:test starts -------------------------
  const before = treeFingerprint(REPO_ROOT)
  mkdirSync(join(tmpdir(), 'p2005-suite-channel', SUITE_RUN_ID), { recursive: true })
  writeFileSync(
    BASELINE_SNAPSHOT_PATH,
    JSON.stringify({ at: new Date().toISOString(), entries: [...before.entries()] }),
    'utf8',
  )
  console.log(
    `[R-5 baseline] ${new Date().toISOString()}  fingerprint taken by the RUNNER, ${before.size} files`,
  )

  // --- run the suite --------------------------------------------------------
  // stdio: 'pipe' (not 'inherit') so the caller can parse the TAP summary.
  //
  // MEASURED: with 'inherit' the child's stdout went straight to the
  // terminal and the parent received NOTHING to parse, so every counter
  // derived from the output read 0 — including the check that the guard
  // went RED.
  const files = process.argv.includes('--all') ? ['test/*.test.js'] : SUITE_FILES
  const concurrency = process.env.TEAM_TEST_CONCURRENCY || (process.argv.includes('--all') ? '4' : '1')
  const res = spawnSync(
    process.execPath,
    ['--test', `--test-concurrency=${concurrency}`, ...files, ...extra],
    {
      cwd: PLUGIN,
      encoding: 'utf8',
      // MEASURED (Captain 2026-11-24 21:21, reports/p4-run-suite-maxbuffer-probe.mjs):
      // this suite's stdout is ~2.1 MB (the P2-005 write-audit dump dominates),
      // which is 2x Node's documented 1 MiB spawnSync default. Without an
      // explicit cap the child's output is TRUNCATED, the TAP summary block is
      // cut off, and every counter the runner derives from it reads 0 — so the
      // runner reports failure even when all 91 tests pass.
      //   child stdout+stderr = 2 401 111 bytes (all 43 files) / 2 108 286 bytes
      //   (this runner's 7-file subset)  => 2.29x / 2.01x the 1 MiB default.
      maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, SUITE_RUN_ID, R5_BASELINE_PATH: BASELINE_SNAPSHOT_PATH },
    },
  )

  // Preserve the transcript for the human reader, and hand the same text
  // back to the caller through stdout.
  const transcript = (res.stdout || '') + (res.stderr || '')
  process.stdout.write(transcript)

  process.exit(res.status ?? 1)
}

await main()
