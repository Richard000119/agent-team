// Mutation check for the dispatch cancellation fixes.
//
// Two defects are covered:
//
//   D1  The dispatch timeout did not abort the underlying activation.
//       Promise.race settled but adapter.dispatch kept running.
//
//   D2  A cancelled dispatch could still be recorded as `accepted`.
//       The adapter resolves with the pre-reserved childId after the abort,
//       and the childId check alone recorded a delivery that was cancelled.
//
// Mutants are applied to a TEMPORARY COPY. Each mutant must make the tests
// FAIL; a survivor means the test does not discriminate.
//
//   M1  timeout does not abort            -> D1 must catch it
//   M2  the abort guard before `accepted` is removed -> D2 must catch it
//   M3  the composed controller is replaced by the raw caller signal
//       (the pre-fix shape)                -> both must catch it
//   M4  the aborted check is inverted      -> D2 must catch it

import {mkdtempSync, readFileSync, writeFileSync, cpSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, dirname} from 'node:path'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const PLUGIN = join(HERE, '..')
const TARGET_REL = 'src/model-dispatch-api.js'
const TESTS = ['test/model-dispatch-timeout-abort.test.js', 'test/model-dispatch-signal.test.js']

const run = (cwd) => {
  try {
    execFileSync('node', ['--test', ...TESTS], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return {code: 0, out: ''}
  } catch (e) {
    return {code: e.status ?? 1, out: `${e.stdout ?? ''}${e.stderr ?? ''}`}
  }
}

const MUTANTS = [
  {
    id: 'M1',
    from: "timer=setTimeout(()=>{abort(new Error('dispatch timeout'));reject(new Error('unknown'))},dispatchTimeoutMs)",
    to: "timer=setTimeout(()=>{reject(new Error('unknown'))},dispatchTimeoutMs)",
    note: 'the timeout no longer aborts the activation (D1)',
  },
  {
    id: 'M2',
    from: "if(controller.signal.aborted)return {ok:true,data:store.get(dispatch.dispatchId)}\n    ",
    to: "",
    note: 'the cancelled-dispatch guard before `accepted` is removed (D2)',
  },
  {
    id: 'M3',
    from: "signal:controller.signal",
    to: "signal",
    note: 'the composed controller is replaced by the raw caller signal (pre-fix shape)',
  },
  {
    id: 'M4',
    from: "if(controller.signal.aborted)return {ok:true,data:store.get(dispatch.dispatchId)}",
    to: "if(!controller.signal.aborted)return {ok:true,data:store.get(dispatch.dispatchId)}",
    note: 'the aborted check is inverted',
  },
]

const out = []
let allKilled = true

{
  const r = run(PLUGIN)
  out.push(`BASELINE (fixed code): exit=${r.code} ${r.code === 0 ? 'PASS' : 'FAIL'}`)
  if (r.code !== 0) {
    allKilled = false
    out.push('  the fixed code must pass, otherwise the mutation result is meaningless')
  }
}

for (const m of MUTANTS) {
  const tmp = mkdtempSync(join(tmpdir(), 'mutant-dispatch-cancel-'))
  try {
    cpSync(PLUGIN, tmp, {recursive: true})
    const target = join(tmp, TARGET_REL)
    const original = readFileSync(target, 'utf8')
    if (!original.includes(m.from)) {
      out.push(`[SURVIVED-CHECK-FAILED] ${m.id}: span not found in the copy`)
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
out.push(`RESULT: ${allKilled ? 'every mutant killed - the cancellation tests are load-bearing' : 'SOME MUTANTS SURVIVED - the cancellation tests do not discriminate'}`)
process.stdout.write(out.join('\n') + '\n')
process.exit(allKilled ? 0 : 1)
