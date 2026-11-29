import {createHash} from 'node:crypto'
import {existsSync} from 'node:fs'
import {writeFile,mkdir,readFile} from 'node:fs/promises'
import {clientBundle} from './client-bundle.mjs'

const patch = await readFile(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
if (/^\s*(?:workspaceRoot|python)\s*:/m.test(patch)) {
  throw new Error('Set workspaceRoot and python in the local DSH plugin configuration. The bundle patch must keep portable defaults.')
}

// When building inside the monorepo, fail fast if the packaged tracker templates drifted from root CLI files.
const templatePairs = [
  [new URL('../../../agent_team.py', import.meta.url), new URL('../templates/tracker/agent_team.py', import.meta.url), 'agent_team.py'],
  [new URL('../../../teams/teams.yaml', import.meta.url), new URL('../templates/tracker/teams/teams.yaml', import.meta.url), 'teams/teams.yaml'],
]
for (const [rootUrl, tplUrl, label] of templatePairs) {
  if (!existsSync(rootUrl)) continue
  const [rootBytes, tplBytes] = await Promise.all([readFile(rootUrl), readFile(tplUrl)])
  const rootHash = createHash('sha256').update(rootBytes).digest('hex')
  const tplHash = createHash('sha256').update(tplBytes).digest('hex')
  if (rootHash !== tplHash) {
    throw new Error(`Tracker template drift detected for ${label}: root (${rootHash.slice(0, 12)}) !== templates/tracker (${tplHash.slice(0, 12)}). Sync templates/tracker/ before building.`)
  }
}

await mkdir(new URL('../lib/',import.meta.url),{recursive:true})
await writeFile(new URL('../lib/client.js',import.meta.url),clientBundle())
console.log('Built dsh-agent-team client')
