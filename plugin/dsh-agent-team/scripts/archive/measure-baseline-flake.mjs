// Measures whether the acceptance-flake pattern is pre-existing: swaps the four
// files this change touches back to HEAD, runs the plugin suite N times, then
// restores the working copies and verifies their sha256.
//   node scripts/measure-baseline-flake.mjs [rounds]
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const PLUGIN = resolve(import.meta.dirname, '..')
const REPO = resolve(PLUGIN, '..', '..')
const files = ['src/workspace-lifecycle.js', 'src/dispatch-form.js', 'src/client.js', 'lib/client.js']
const rounds = Number(process.argv[2] || 3)
const backup = join(tmpdir(), 'at-baseline-swap')
const sha = file => createHash('sha256').update(readFileSync(file)).digest('hex')
const rel = file => join(PLUGIN, file)

mkdirSync(backup, { recursive: true })
const mine = new Map()
for (const file of files) {
  copyFileSync(rel(file), join(backup, file.replace(/[/\\]/g, '__')))
  mine.set(file, sha(rel(file)))
}
try {
  execFileSync('git', ['checkout', '--', ...files.map(f => join('plugin/dsh-agent-team', f))], { cwd: REPO })
  for (const file of files) if (sha(rel(file)) === mine.get(file)) throw new Error('swap did not change ' + file)
  const results = []
  for (let round = 1; round <= rounds; round += 1) {
    let output = ''
    try {
      output = execFileSync(process.execPath, ['scripts/run-tests-summary.mjs'], { cwd: PLUGIN, encoding: 'utf8' })
    } catch (error) { output = String(error.stdout || '') }
    const summary = output.split(/\r?\n/).filter(line => /^# (tests|pass|fail)|^not ok|^FAILING/.test(line))
    results.push(`round ${round}: ` + summary.join(' | '))
  }
  console.log(results.join('\n'))
} finally {
  for (const file of files) copyFileSync(join(backup, file.replace(/[/\\]/g, '__')), rel(file))
  for (const file of files) if (sha(rel(file)) !== mine.get(file)) throw new Error('restore mismatch ' + file)
  rmSync(backup, { recursive: true, force: true })
  console.log('working copies restored and verified')
}
