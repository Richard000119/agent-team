import {writeFile,mkdir,readFile} from 'node:fs/promises'
import {clientBundle} from './client-bundle.mjs'
const patch = await readFile(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
if (/^\s*(?:workspaceRoot|python)\s*:/m.test(patch)) {
  throw new Error('Set workspaceRoot and python in the local DSH plugin configuration. The bundle patch must keep portable defaults.')
}
await mkdir(new URL('../lib/',import.meta.url),{recursive:true})
await writeFile(new URL('../lib/client.js',import.meta.url),clientBundle())
console.log('Built dsh-agent-team client')
