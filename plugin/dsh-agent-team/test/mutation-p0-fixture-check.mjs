// Mutation check for the p0-api broken-group fixture.
//
// The fixture was changed so that `broken-group` carries a project.json and a
// corrupt tasks.json. The test asserts partial===true and that the error
// scope is 'projects/broken-group'.
//
// This reverts the fixture one change at a time in a TEMPORARY COPY and
// requires the test to FAIL for each revert. If a revert still passes, the
// test is not actually measuring what it claims.
//
// Mutants:
//   M1  remove the manifest  -> the directory is not a project -> skipped ->
//       partial must become false (this is the ORIGINAL D-13 consequence and
//       is exactly why the old fixture broke)
//   M2  remove the corrupt ledger -> the project is intact -> partial false
//   M3  revert to the empty-directory fixture (the pre-fix form)

import {mkdtempSync, readFileSync, writeFileSync, cpSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join, dirname} from 'node:path'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const PLUGIN = join(HERE, '..')
const TARGET_REL = 'test/p0-api.test.js'

const run = (cwd) => {
  try {
    execFileSync('node', ['--test', TARGET_REL], {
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
    from: "await writeFile(join(brokenRoot,'project.json'),'{}');",
    to: '',
    note: 'the manifest is removed -> not a project -> the scan skips it',
  },
  {
    id: 'M2',
    from: "await writeFile(join(brokenRoot,'tasks.json'),'{');",
    to: '',
    note: 'the corrupt ledger is removed -> the project is intact -> no error',
  },
  {
    id: 'M3',
    from: "const brokenRoot=join(f.root,'projects','broken-group');await mkdir(brokenRoot,{recursive:true});await writeFile(join(brokenRoot,'project.json'),'{}');await writeFile(join(brokenRoot,'tasks.json'),'{');",
    to: "await mkdir(join(f.root,'projects','broken-group'));",
    note: 'revert to the pre-fix empty-directory fixture',
  },
]

const out = []
let allKilled = true

{
  const r = run(PLUGIN)
  out.push(`BASELINE (fixed fixture): exit=${r.code} ${r.code === 0 ? 'PASS' : 'FAIL'}`)
  if (r.code !== 0) {
    allKilled = false
    out.push('  the fixed fixture must pass, otherwise the mutation result is meaningless')
  }
}

for (const m of MUTANTS) {
  const tmp = mkdtempSync(join(tmpdir(), 'mutant-p0-'))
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
out.push(`RESULT: ${allKilled ? 'every mutant killed - the fixture test is load-bearing' : 'SOME MUTANTS SURVIVED - the fixture test does not discriminate'}`)
process.stdout.write(out.join('\n') + '\n')
process.exit(allKilled ? 0 : 1)
