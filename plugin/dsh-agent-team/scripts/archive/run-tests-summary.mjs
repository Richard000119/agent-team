// Runs the plugin's own suite and prints ONLY the summary.
// Two problems this solves: (1) PowerShell redirection encoded the suite log as
// UTF-16, so every later read looked like spaced garbage; (2) the acceptance
// guard dumps a multi-megabyte tree diff that buries the counters.
//   node scripts/run-tests-summary.mjs [test/one.test.js ...]
import { spawn } from 'node:child_process'
import { readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const PLUGIN = resolve(import.meta.dirname, '..')
const requested = process.argv.slice(2)
const files = requested.length
  ? requested
  : readdirSync(join(PLUGIN, 'test'))
    .filter(name => name.endsWith('.test.js'))
    // The acceptance guards need run-suite.mjs's out-of-band baseline; run them
    // through `node test/run-suite.mjs` instead of here.
    .filter(name => !/acceptance-v2-guard|r5-baseline/.test(name))
    .map(name => join('test', name))

const child = spawn(process.execPath, ['--test', '--test-reporter=tap', ...files], {
  cwd: PLUGIN,
  env: { ...process.env, PYTHONUTF8: '1' },
  stdio: ['ignore', 'pipe', 'pipe'],
})
const chunks = []
child.stdout.on('data', chunk => chunks.push(chunk))
child.stderr.on('data', chunk => chunks.push(chunk))
const done = new Promise(resolveDone => child.on('close', code => resolveDone(code)))
const code = await done
const text = Buffer.concat(chunks).toString('utf8')
const lines = text.split(/\r?\n/)
const failures = lines.filter(line => /^(not ok|# Subtest.*not ok)/.test(line))
const summary = lines.filter(line => /^# (tests|pass|fail|cancelled|skipped|todo|duration_ms)/.test(line))
const problems = lines.filter(line => /AssertionError|Error \[|error:|✖/.test(line)).slice(0, 30)
console.log('FILES', files.length)
console.log(summary.join('\n'))
console.log('FAILING', failures.length)
console.log(failures.slice(0, 40).join('\n'))
if (problems.length) console.log('--- first problems ---\n' + problems.join('\n'))
process.exitCode = code === 0 && failures.length === 0 ? 0 : 1
