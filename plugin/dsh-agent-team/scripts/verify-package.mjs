// 打包后自检：逐文件把 tgz 解包内容与工作树比对（sha256），并打印包内文件数/大小。
//   node scripts/verify-package.mjs <tgz 绝对路径>
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'

const PLUGIN = resolve(import.meta.dirname, '..')
const tgz = process.argv[2] ? resolve(process.argv[2]) : null
if (!tgz) { console.error('usage: node scripts/verify-package.mjs <tgz>'); process.exit(2) }

const sha = file => createHash('sha256').update(readFileSync(file)).digest('hex')
const walk = (dir, out = []) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else out.push(full)
  }
  return out
}

const tgzSha = sha(tgz)
const work = mkdtempSync(join(tmpdir(), 'pkg-verify-'))
try {
  execFileSync('tar', ['-xzf', tgz, '-C', work], { stdio: 'pipe' })
  const extractedRoot = join(work, 'package')
  const files = walk(extractedRoot)
  const missing = [], differ = []
  for (const file of files) {
    const rel = relative(extractedRoot, file).replaceAll('\\', '/')
    let source
    try { source = join(PLUGIN, rel); statSync(source) } catch { missing.push(rel); continue }
    if (sha(file) !== sha(source)) differ.push(rel)
  }
  console.log('tgz            :', tgz)
  console.log('tgz sha256     :', tgzSha)
  console.log('tgz bytes      :', statSync(tgz).size)
  console.log('files in tgz   :', files.length)
  console.log('not in source  :', missing.length ? missing.join(', ') : '(none)')
  console.log('hash mismatches:', differ.length ? differ.join(', ') : '(none)')
  const pkg = JSON.parse(readFileSync(join(extractedRoot, 'package.json'), 'utf8'))
  console.log('package name/ver:', pkg.name + '@' + pkg.version)
  const mustShip = [
    'lib/client.js',
    'src/index.js',
    'src/client.js',
    'src/sqlite-helper.js',
    'src/poll-scheduler.js',
    'src/bridge-runner.js',
    'src/background-sweeps.js',
    'src/auto-decision.js',
    'src/ledger-sync-wake.js',
    'src/collab-handlers.js',
    'src/batch-service.js',
    'src/batch-read-models.js',
    'src/org-model.js',
    'src/org-profiles.js',
    'src/org-binding-form.js',
    'src/dispatch-form.js',
    'src/batch-board-panel.js',
    'src/p0-workbench-panel.js',
    'src/model-dispatch-panel.js',
    'src/recovery-center-panel.js',
    'src/member-topology.js',
    'src/topology-panel.js',
    'src/task-tree.js',
    'src/task-dispatch-auth.js',
    'src/workspace-lifecycle.js',
    'src/bridge.py',
    'src/p0-read.py',
    'src/p0-store.py',
    'cordis.patch.yml',
    'templates/tracker/agent_team.py',
    'templates/tracker/teams/teams.yaml',
    'docs/upgrade-rollback.md',
  ]
  const absent = mustShip.filter(rel => !files.some(file => relative(extractedRoot, file).replaceAll('\\', '/') === rel))
  console.log('required files  :', absent.length ? 'MISSING ' + absent.join(', ') : 'all present')
  if (missing.length || differ.length || absent.length) process.exitCode = 1
} finally {
  rmSync(work, { recursive: true, force: true })
}
