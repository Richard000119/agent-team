// Mutation check: does the new signal test actually detect the defect?
//
// A test that passes both before and after the fix proves nothing. This
// reverts the fix (one span at a time) in a TEMPORARY COPY of the plugin and
// requires the signal test to FAIL for every reverted span.
//
// Spans:
//   M1  model-dispatch-api.js drops `signal` from the adapter.dispatch call
//       => the host's signal gate receives undefined and throws TypeError.
//   M2  model-dispatch-api.js drops the `signal` option from the factory
//       => same effect from the other end of the thread.
//
// It never mutates the working tree: the copy lives in the TEMP directory.

import {mkdtempSync, readFileSync, writeFileSync, cpSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, dirname} from 'node:path'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
// This file lives in plugin/dsh-agent-team/test/, so the repo root is three
// levels up and the plugin root is one level up.
const REPO = join(HERE, '..', '..', '..')
const PLUGIN = join(HERE, '..')

const API = 'src/model-dispatch-api.js'

const MUTANTS = [
  {
    id: 'M1',
    file: API,
    from: 'maxDepth:c.maxDepth,signal}',
    to: 'maxDepth:c.maxDepth}',
    note: 'the API stops forwarding the signal to the adapter',
  },
  {
    id: 'M2',
    file: API,
    from: 'dispatchTimeoutMs=30000,signal=null}',
    to: 'dispatchTimeoutMs=30000}',
    note: 'the API stops accepting a signal at all',
  },
]

const run = (cwd) => {
  try {
    const out = execFileSync('node', ['--test', 'test/model-dispatch-signal.test.js'], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return {code: 0, out}
  } catch (e) {
    return {code: e.status ?? 1, out: `${e.stdout ?? ''}${e.stderr ?? ''}`}
  }
}

const out = []
let allKilled = true

// --- baseline: the fixed code must pass -----------------------------------
{
  const r = run(PLUGIN)
  const pass = r.code === 0
  out.push(`BASELINE (fixed code): exit=${r.code} ${pass ? 'PASS' : 'FAIL'}`)
  if (!pass) {
    allKilled = false
    out.push('  the fixed code must pass, otherwise the test is not measuring the fix')
  }
}

for (const m of MUTANTS) {
  const tmp = mkdtempSync(join(tmpdir(), 'mutant-'))
  try {
    cpSync(PLUGIN, tmp, {recursive: true})
    const target = join(tmp, m.file)
    const original = readFileSync(target, 'utf8')
    if (!original.includes(m.from)) {
      out.push(`[SURVIVED-CHECK-FAILED] ${m.id}: the span "${m.from}" was not found in the copy`)
      allKilled = false
      continue
    }
    writeFileSync(target, original.replace(m.from, m.to), 'utf8')

    const r = run(tmp)
    const failed = r.code !== 0
    out.push(`[${failed ? 'KILLED' : 'SURVIVED'}]  ${m.id}: ${m.note}`)
    if (!failed) allKilled = false
  } finally {
    rmSync(tmp, {recursive: true, force: true})
  }
}

out.push('')
out.push(`RESULT: ${allKilled ? 'every mutant killed - the test is load-bearing' : 'SOME MUTANTS SURVIVED - the test does not discriminate'}`)
process.stdout.write(out.join('\n') + '\n')
process.exit(allKilled ? 0 : 1)
