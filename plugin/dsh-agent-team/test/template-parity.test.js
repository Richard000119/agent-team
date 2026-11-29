// Guard: the packaged tracker templates shipped inside plugin/dsh-agent-team/templates/tracker/
// must exist and stay byte-identical (SHA256) to the monorepo root CLI files when running in
// the monorepo, so updates to agent_team.py or teams/teams.yaml never drift silently.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const sha256 = path => createHash('sha256').update(readFileSync(path)).digest('hex')

const PAIRS = [
  ['agent_team.py', '../../../agent_team.py', '../templates/tracker/agent_team.py'],
  ['teams/teams.yaml', '../../../teams/teams.yaml', '../templates/tracker/teams/teams.yaml'],
]

test('packaged tracker templates exist and match monorepo root copies byte-for-byte', () => {
  for (const [label, rootRel, tplRel] of PAIRS) {
    const tplPath = fileURLToPath(new URL(tplRel, import.meta.url))
    assert.equal(existsSync(tplPath), true, `missing packaged template: ${label}`)
    const rootPath = fileURLToPath(new URL(rootRel, import.meta.url))
    if (existsSync(rootPath)) {
      assert.equal(
        sha256(tplPath),
        sha256(rootPath),
        `${label} drifted between monorepo root and plugin/dsh-agent-team/templates/tracker/`,
      )
    }
  }
})
