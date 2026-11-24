// P2-008 test runner: runs a command and writes its raw output OUTSIDE the
// repository (system temp), so that the run does not pollute the real
// workspace and does not trip the __r5_guard__ zero-write check.
//
// Usage: node p2-008-run.mjs <outFileName> <cwd> <cmd> [args...]
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'

const [outName, cwd, cmd, ...rest] = process.argv.slice(2)
if (!outName || !cwd || !cmd) {
  console.error('usage: node p2-008-run.mjs <outName> <cwd> <cmd> [args...]')
  process.exit(2)
}

const scratch = mkdtempSync(join(tmpdir(), 'p2008-out-'))
const outAbs = join(scratch, outName)

const r = spawnSync(cmd, rest, { cwd: resolve(cwd), stdio: ['ignore', 'pipe', 'pipe'], timeout: 1800000, maxBuffer: 256 * 1024 * 1024 })
const stdout = r.stdout ? r.stdout.toString('utf8') : ''
const stderr = r.stderr ? r.stderr.toString('utf8') : ''
writeFileSync(outAbs, stdout + (stderr ? `\n--- STDERR ---\n${stderr}` : ''), 'utf8')

// Mirror the output to a path the caller can read, WITHOUT going through a
// PowerShell pipe (which mangles UTF-8 and can hang).
const mirror = process.env.P2_008_OUT
if (mirror) {
  writeFileSync(resolve(mirror), stdout + (stderr ? `\n--- STDERR ---\n${stderr}` : ''), 'utf8')
}

const summary = (stdout.match(/^.*(?:tests|pass|fail|skipped) \d+.*$/gm) || []).join(' | ')
console.log('exitCode =', r.status)
console.log('summary  =', summary)
console.log('outFile  =', outAbs)
process.exit(typeof r.status === 'number' ? r.status : 1)
