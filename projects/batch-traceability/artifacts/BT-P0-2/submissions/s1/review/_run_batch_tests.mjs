// Runs the batch test glob N times with the TAP reporter, capturing RAW stdout bytes per round.
// Avoids PowerShell encoding mangling of TAP markers and of non-ASCII paths.
import { spawn } from 'node:child_process'
import { writeFileSync, readdirSync } from 'node:fs'

const CWD = 'D:\\技术研发部\\agent-team\\plugin\\dsh-agent-team'
const OUT = 'D:\\技术研发部\\agent-team\\projects\\batch-traceability\\artifacts\\BT-P0-2\\submissions\\s1\\review'
const ROUNDS = Number(process.argv[2] || 3)

const files = readdirSync(`${CWD}\\test`).filter(f => f.startsWith('batch-') && f.endsWith('.test.js')).sort()
console.log('test files matched by "test/batch-*.test.js":')
for (const f of files) console.log('   -', f)

function run(cmd, args) {
  return new Promise(resolve => {
    const p = spawn(cmd, args, { cwd: CWD, shell: false })
    const chunks = []
    p.stdout.on('data', d => chunks.push(d))
    p.stderr.on('data', d => chunks.push(d))
    p.on('close', code => resolve({ code, out: Buffer.concat(chunks) }))
  })
}

const summary = []
for (let i = 1; i <= ROUNDS; i++) {
  const t0 = Date.now()
  const { code, out } = await run('node', ['--test', '--test-reporter=tap', ...files.map(f => `test/${f}`)])
  const ms = Date.now() - t0
  const text = out.toString('utf8')
  writeFileSync(`${OUT}\\batch-tests-round${i}.tap`, out)
  const g = p => { const m = text.match(new RegExp('^#\\s*' + p + '\\s+(\\d+)\\s*$', 'm')); return m ? Number(m[1]) : null }
  const rec = {
    round: i,
    exitCode: code,
    tests: g('tests'), pass: g('pass'), fail: g('fail'),
    skipped: g('skipped'), cancelled: g('cancelled'), todo: g('todo'),
    durationMs: ms,
    failures: [...text.matchAll(/^not ok \d+ - (.+)$/gm)].map(m => m[1].trim()),
  }
  summary.push(rec)
  console.log(`\n===== ROUND ${i} ===== exit=${code} tests=${rec.tests} pass=${rec.pass} fail=${rec.fail} skipped=${rec.skipped} wall=${ms}ms`)
  for (const f of rec.failures) console.log('   FAIL:', f)
}

writeFileSync(`${OUT}\\batch-tests-3rounds-summary.json`, JSON.stringify(summary, null, 2), 'utf8')
const sigs = new Set(summary.map(s => `${s.tests}/${s.pass}/${s.fail}`))
console.log('\n=== 3-round stability ===')
console.log('  signatures:', [...sigs].join(' , '))
console.log('  STABLE =', sigs.size === 1)
console.log('  summary -> batch-tests-3rounds-summary.json')
