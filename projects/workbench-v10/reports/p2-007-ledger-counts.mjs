// P2-005-R1 报告用：程序化统计纳入比对的账本文件清单与数量。
// 目的：报告里的「纳入比对的文件数」必须由程序算出，不得硬编码。
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

const REPO_ROOT = resolve(process.cwd())
const LEDGER_FILES = ['project.json', 'tasks.json', 'goal.md', 'events.jsonl']

const projectsDir = join(REPO_ROOT, 'projects')
const dirs = readdirSync(projectsDir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && !d.name.startsWith('.'))
  .map((d) => d.name)
  .sort()

let totalFiles = 0
let totalBytes = 0
let totalEvents = 0
const perProject = []
for (const dir of dirs) {
  const files = []
  for (const name of LEDGER_FILES) {
    const abs = join(projectsDir, dir, name)
    let st = null
    try { st = statSync(abs) } catch { /* missing */ }
    if (st && st.isFile()) {
      files.push(name)
      totalFiles += 1
      totalBytes += st.size
      if (name === 'events.jsonl') {
        const raw = st.size === 0 ? '' : readFileSync(abs, 'utf8')
        totalEvents += raw.split('\n').filter((l) => l.trim()).length
      }
    }
  }
  perProject.push({ project: dir, files: files.length, names: files.join(',') })
}

console.log(JSON.stringify({
  projects: dirs.length,
  files: totalFiles,
  bytes: totalBytes,
  eventLines: totalEvents,
  perProject,
}, null, 2))
