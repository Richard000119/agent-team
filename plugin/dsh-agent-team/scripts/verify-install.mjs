// 安装后自检：把已安装目录与工作树逐文件比对（sha256），确认装进去的就是打包前的内容。
//   node scripts/verify-install.mjs "<已安装的 dsh-agent-team 目录>"
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, relative, resolve } from 'node:path'

const PLUGIN = resolve(import.meta.dirname, '..')
const installed = process.argv[2]
if (!installed) { console.error('usage: node scripts/verify-install.mjs <installed dir>'); process.exit(2) }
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
const files = walk(installed)
const missing = [], differ = []
for (const file of files) {
  const rel = relative(installed, file).replaceAll('\\', '/')
  let source
  try { source = join(PLUGIN, rel); statSync(source) } catch { missing.push(rel); continue }
  if (sha(file) !== sha(source)) differ.push(rel)
}
const pkg = JSON.parse(readFileSync(join(installed, 'package.json'), 'utf8'))
console.log('installed   :', installed)
console.log('name@version:', pkg.name + '@' + pkg.version)
console.log('files       :', files.length)
console.log('not in source:', missing.length ? missing.join(', ') : '(none)')
console.log('hash mismatch:', differ.length ? differ.join(', ') : '(none)')
const required = ['lib/client.js', 'src/index.js', 'src/client.js', 'src/org-binding-form.js', 'src/dispatch-form.js', 'src/task-dispatch-auth.js', 'src/workspace-lifecycle.js', 'cordis.patch.yml', 'templates/tracker/agent_team.py']
const absent = required.filter(rel => !files.some(file => relative(installed, file).replaceAll('\\', '/') === rel))
console.log('required    :', absent.length ? 'MISSING ' + absent.join(', ') : 'all present')
if (missing.length || differ.length || absent.length) process.exitCode = 1
