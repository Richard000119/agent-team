import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const LINT = fileURLToPath(new URL('../scripts/lint.mjs', import.meta.url))

test('static linter reports zero issues across src/ and active scripts/', () => {
  const res = spawnSync(process.execPath, [LINT], { encoding: 'utf8' })
  assert.equal(res.status, 0, `${res.stdout || ''}\n${res.stderr || ''}`)
  assert.match(res.stdout, /Lint passed: 0 issues/)
})
