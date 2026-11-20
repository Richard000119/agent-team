// Generate the consolidated QA-001 review summary from my own evidence files.
import {readFile, readdir, stat, writeFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {ARTIFACTS} from './qa-001-review-rv-support.mjs'

const sha = async p => createHash('sha256').update(await readFile(p)).digest('hex')
const suites = ['q01-q09-q10', 'q02-q07', 'q03-q04-q05', 'q08', 'q11', 'q12', 'postcheck']
const checks = {}
let total = 0, fail = 0
for (const s of suites) {
  const j = JSON.parse(await readFile(join(ARTIFACTS, `qa-001-review-rv-${s}.json`), 'utf8'))
  checks[s] = {pass: j.pass, fail: j.fail, total: j.total, pid: j.pid, at: j.at}
  total += j.total
  fail += j.fail
}
const files = {}
for (const f of (await readdir(ARTIFACTS)).filter(n => n.startsWith('qa-001-review-')).sort()) {
  files[f] = {bytes: (await stat(join(ARTIFACTS, f))).size, sha256: await sha(join(ARTIFACTS, f))}
}
const out = {
  reviewer_session: '12b8b8c9-89d7-47fa-abe1-92c338e81465',
  reviewer_label: 'QA-001-reviewer-12b8b8c9-89d7-47fa-abe1-92c338e81465',
  verdict: 'APPROVE',
  scope: 'candidate source + unique candidate package + this Q01-Q12/model evidence only; NOT full P0/install/GUI/HTTP/Host Schema/deploy/real owner/supplier',
  at: '2026-11-20T16:58:59+08:00',
  checks,
  totalChecks: total,
  totalFail: fail,
  tests: {
    p0_5files: {tests: 16, pass: 16, fail: 0, skip: 0, exit: 0},
    model_4files: {tests: 51, pass: 51, fail: 0, skip: 0, exit: 0},
    full_suite: {tests: 97, pass: 97, fail: 0, skip: 0, exit: 0, composition: '92 workspace/candidate + 5 old-profile host.test.js'},
    host_l4: {tests: 5, pass: 5, fail: 0, skip: 0, exit: 0, note: 'DSH_PROFILE_DIR branch, L4 not candidate'}
  },
  package: {
    path: 'projects/workbench-p0/artifacts/release/r2-readme-repack/dsh-agent-team-0.5.1.tgz',
    bytes: 150043,
    sha256: '7BA63D5797DC213EA13581D272B6C72F2DAA8F4C82CEAC47D4195DBD56A57BC4',
    members: 23,
    superseded: {bytes: 146792, sha256: 'F04EA69778841C71B8BDB6312DAA08848E293AE194DF20535424A859814CE683'}
  },
  r3: {
    rows: 37,
    current_matches: 35,
    current_diffs: ['README.md', 'package.json'],
    key3: {
      'src/client.js': '4903FB251C33A0D19801029824EC1E6AE7B4BE6D23BCA9B5D5A083AF49BCDFBF',
      'lib/client.js': 'B3651A08119959DD0EC18BA924AD0C7B39057C00192164B81F278737953C414B',
      'test/model-client.test.js': '8AC4170564B772D81F277C5D038B26B0942841B14D061E0547D14CCA8FCB790C'
    }
  },
  protection: {
    plugin_non_tgz_changed: 0,
    plugin_non_tgz_added: 0,
    plugin_non_tgz_removed: 0,
    env66_drift: 0,
    author_evidence_unchanged: 20,
    author_report_bytes: 29263,
    final_package_unchanged: true,
    active_ledger_change: 'legal CLI submit then review-task (QA-001 review -> completed)'
  },
  findings: [
    {id: 'F-QA-1', severity: 'non-blocking', summary: 'QA report says host.test.js has 4 tests / old-profile 1 / 97=96+1; actual 5 tests and 97=92 candidate + 5 old-profile. Underlying 16/51/97 pass verified independently.'}
  ],
  upstream_carried: ['F1 missing integration-r3-freeze-check.json', 'F2 37/37 is pre-write snapshot (final 35/37+2 authorized)', 'F3 log unauthorized_changed=undefined cosmetic', 'F4 README read-only wording vs mode=rw'],
  notRun: ['real GUI/browser', 'real HTTP', 'real Host Schema', 'install/deploy/server', 'real owner/non-owner', 'real subagent creation', 'real model/supplier execution', 'paid probe', 'real disk full', 'real ACL denial', 'power loss'],
  notReRun: ['Q06', 'MODEL 26-item author suite (evidence reviewed; 4-file 51/51 run)'],
  evidenceFiles: files
}
await writeFile(join(ARTIFACTS, 'qa-001-review-summary.json'), JSON.stringify(out, null, 2) + '\n', 'utf8')
console.log('written qa-001-review-summary.json', 'checks', total, 'fail', fail)