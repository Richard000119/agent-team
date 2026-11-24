import { readFileSync } from 'node:fs'

const f = 'projects/workbench-v10/artifacts/P2-005-acceptance.md'
const lines = readFileSync(f, 'utf8').split(/\r?\n/)
const targets = [136, 629, 775]
for (const n of targets) {
  console.log(`--- around line ${n} ---`)
  for (let i = n - 3; i <= n + 2; i += 1) {
    if (i >= 1 && i <= lines.length) console.log(String(i).padStart(4), '|', lines[i - 1])
  }
  console.log()
}
