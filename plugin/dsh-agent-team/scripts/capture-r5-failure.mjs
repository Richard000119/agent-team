// Capture the EXACT failure text when a real repository write happens.
//
// The previous verification showed '全树指纹 变化明细 =
// ["projects\\workbench-v10\\.r5-final-probe.marker"]' — so the guard DID
// detect the change — but the check that went red was not obviously the
// tree comparison. This captures the real assertion messages so the
// verdict is based on evidence, not on which regex happened to match.
import { spawnSync } from 'node:child_process'
import { writeFileSync, rmSync, existsSync, readdirSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const PLUGIN = resolve(fileURLToPath(new URL('..', import.meta.url)))
const REPO_ROOT = resolve(PLUGIN, '..', '..')
const NODE = process.execPath
const PYTHON =
  process.env.TEAM_TEST_PYTHON ||
  join(process.env.LOCALAPPDATA || '', 'Programs', 'DSH Desktop', 'resources', 'office-runtime', 'primary-runtime', 'dependencies', 'python', 'python.exe')

const TMP = join(tmpdir(), 'r5-capture-' + Date.now())
const PROBE_DIR = join(TMP, 'test')
mkdirSync(PROBE_DIR, { recursive: true })
const PROBE_PATH = join(PROBE_DIR, 'r5-capture-probe.test.js')
const MARKER = join(REPO_ROOT, 'projects', 'workbench-v10', '.r5-capture-probe.marker')

writeFileSync(
  PROBE_PATH,
  `import test from 'node:test'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
const REPO_ROOT = process.env.R5_PROBE_REPO_ROOT
test('R-5 capture probe', () => {
  const target = join(REPO_ROOT, 'projects', 'workbench-v10', '.r5-capture-probe.marker')
  mkdirSync(join(REPO_ROOT, 'projects', 'workbench-v10'), { recursive: true })
  writeFileSync(target, 'x\\n', 'utf8')
})
`,
  'utf8',
)

let out = ''
try {
  const res = spawnSync(NODE, ['test/run-suite.mjs', '--', PROBE_PATH], {
    cwd: PLUGIN,
    encoding: 'utf8',
    env: {
      ...process.env,
      TEAM_TEST_PYTHON: PYTHON,
      PYTHONUTF8: '1',
      SUITE_RUN_ID: 'r5-capture-1',
      R5_PROBE_REPO_ROOT: REPO_ROOT,
    },
  })
  out = (res.stdout || '') + (res.stderr || '')
} finally {
  rmSync(PROBE_PATH, { force: true })
  rmSync(TMP, { recursive: true, force: true })
  if (existsSync(MARKER)) rmSync(MARKER, { force: true })
}

console.log('=== FAILING TESTS ===')
const lines = out.split('\n')
const start = lines.findIndex((l) => /failing tests/.test(l))
for (let i = start >= 0 ? start : 0; i < Math.min(lines.length, (start >= 0 ? start : 0) + 60); i += 1) {
  console.log(lines[i])
}

console.log('')
console.log('=== ASSERTION MESSAGES ===')
for (const l of lines) {
  if (/AssertionError|全树指纹 新增|全树指纹 变化明细|必须覆盖全部|写入审计必须/.test(l)) console.log('  ' + l.trim())
}
