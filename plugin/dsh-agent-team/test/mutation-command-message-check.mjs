// Mutate disposable source/test copies; baseline must pass and spans must match.
import {mkdtempSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
const plugin = fileURLToPath(new URL('..', import.meta.url))
const files = ['test/command-message-service.test.js', 'test/command-message-store.test.js', 'test/session-delivery.test.js', 'test/command-message-legacy.test.js']
const mutants = [
  ['direction', 'command-message-service.js', "if (sender.role === ROLES.PROJECT && target.role === ROLES.PROJECT)", 'if (false)'],
  ['source identity', 'command-message-service.js', "if (auth.kind === 'session' && binding.sessionId !== auth.sessionId)", 'if (false)'],
  ['body identity', 'command-message-service.js', "['senderSessionId', 'callerSessionId', 'senderRole', 'actor', 'sourceBindingId'].includes(key)", 'false'],
  ['idempotency conflict', 'command-message-store.js', 'if (existing.fingerprint !== fingerprint)', 'if (false)'],
  ['target fingerprint', 'command-message-store.js', '    target,\n    kind,', '    target: null,\n    kind,'],
  ['reply fingerprint', 'command-message-store.js', '    replyTo, threadId, source,', '    replyTo: null, threadId: null, source,'],
  ['dispatch CAS', 'command-message-store.js', "if (!['created', 'reserved'].includes(row.delivery_status)) return null", 'if (false) return null'],
  ['durable response', 'command-message-store.js', 'if (previous) markRepliedInternal(previous.messageId, messageId)', 'if (false) markRepliedInternal(previous.messageId, messageId)'],
  ['manual review', 'command-message-store.js', "CASE WHEN review_status IN ('accepted','rejected') THEN review_status ELSE 'replied' END", "'replied'"],
  ['honest delivery result', 'command-message-service.js', 'status: result.status,', "status: 'accepted',"],
  ['fresh endpoint', 'command-message-service.js', 'if (!sameEndpoint(freshSource, message.source) || !sameEndpoint(freshTarget, message.target))', 'if (false)'],
  ['hop bound', 'command-message-store.js', 'if (hop > maxHop)', 'if (false)'],
  ['rate bound', 'command-message-store.js', 'if (recent >= rateLimit)', 'if (false)'],
  ['legacy failure uncertainty', 'command-message-store.js', "row.delivery_status === 'failed' ? 'unknown'", "row.delivery_status === 'failed' ? 'rejected'"],
  ['legacy receipt preservation', 'command-message-store.js', "SELECT * FROM messages WHERE delivery_status='failed'", 'SELECT * FROM messages WHERE 0'],
]
function run(cwd) {
  const result = spawnSync(process.execPath, ['--test', ...files], {cwd, encoding: 'utf8', timeout: 30000, maxBuffer: 4 * 1024 * 1024})
  if (result.error || result.signal) throw Error(`test runner failed: ${result.error ?? result.signal}`)
  return result
}
const baseline = run(plugin)
console.log(`BASELINE exit=${baseline.status}`)
if (baseline.status !== 0) { process.stdout.write(baseline.stdout + baseline.stderr); process.exit(1) }
let success = true
for (const [name, file, from, to] of mutants) {
  const root = mkdtempSync(join(tmpdir(), 'cmd-msg-mutation-'))
  try {
    mkdirSync(join(root, 'src')); mkdirSync(join(root, 'test'))
    for (const path of ['package.json', ...files,
      'src/command-message-service.js', 'src/command-message-store.js', 'src/session-delivery.js',
      'src/model-dispatch-adapter.js', 'src/p0-contract.js',
      'test/command-message-fixtures.mjs', 'test/command-message-v1.sql']) copyFileSync(join(plugin, path), join(root, path))
    const path = join(root, 'src', file)
    const source = readFileSync(path, 'utf8')
    if (source.split(from).length !== 2) throw Error(`SPAN_MISSING_OR_AMBIGUOUS: ${name}`)
    writeFileSync(path, source.replace(from, to))
    const syntax = spawnSync(process.execPath, ['--check', path], {encoding: 'utf8'})
    if (syntax.status !== 0) throw Error(`invalid mutation syntax: ${name}`)
    const result = run(root)
    const killed = result.status !== 0 && /AssertionError/.test(result.stdout + result.stderr)
    console.log(`${killed ? 'KILLED' : 'SURVIVED'} ${name}: exit=${result.status}`)
    if (!killed) success = false
  } finally { rmSync(root, {recursive: true, force: true}) }
}
process.exit(success ? 0 : 1)
