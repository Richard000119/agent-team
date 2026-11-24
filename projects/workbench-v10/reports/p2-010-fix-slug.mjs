import { readFileSync, writeFileSync } from 'node:fs'

const f = 'plugin/dsh-agent-team/test/acceptance-v2.test.js'
let t = readFileSync(f, 'utf8')

const reps = [
  [
    "const victim = join(tmpRoot, 'projects', '${FIXTURE_SLUG_A}', 'tasks.json')",
    'const victim = join(tmpRoot, \'projects\', FIXTURE_SLUG_A, \'tasks.json\')',
  ],
  [
    "record('T2-01', '变异体 文件', 'projects/${FIXTURE_SLUG_A}/tasks.json')",
    "record('T2-01', '变异体 文件', `projects/${FIXTURE_SLUG_A}/tasks.json`)",
  ],
  [
    "assert.equal(mutDiff.diffs[0].file, 'projects/${FIXTURE_SLUG_A}/tasks.json')",
    'assert.equal(mutDiff.diffs[0].file, `projects/${FIXTURE_SLUG_A}/tasks.json`)',
  ],
]

for (const [a, b] of reps) {
  if (!t.includes(a)) {
    console.log('NOT FOUND:', a)
    continue
  }
  t = t.split(a).join(b)
  console.log('ok:', b.slice(0, 70))
}
writeFileSync(f, t, 'utf8')
console.log('done')
