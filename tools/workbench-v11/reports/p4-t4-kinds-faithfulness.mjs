// P4-004 (attempt 2) independent check: is host-readonly-store's KINDS exactly
// the WRITE store's KINDS? And does the read-only store's rejection of
// 'mission_task' match the WRITE store's behaviour (faithfulness, not divergence)?
import { pathToFileURL } from 'node:url'
import { join, resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const SRC = join(REPO, 'plugin', 'dsh-agent-team', 'src')
const rel = await import(pathToFileURL(join(SRC, 'relation-store.js')).href)
const hostro = await import(pathToFileURL(join(SRC, 'host-readonly-store.js')).href)

console.log(`write store KINDS    = ${JSON.stringify(rel.KINDS)}`)
console.log(`readonly store KINDS = ${JSON.stringify(hostro.KINDS)}`)
const same = JSON.stringify([...rel.KINDS].sort()) === JSON.stringify([...hostro.KINDS].sort())
console.log(`KINDS identical (as sets) = ${same}`)
console.log(`readonly KINDS is subset of write KINDS = ${hostro.KINDS.every(k => rel.KINDS.includes(k))}`)
console.log(`'mission_task' in write KINDS = ${rel.KINDS.includes('mission_task')} (expected false: it is a link table)`)
console.log(`stage-3 contract: relation.mission_task(mission_id,task_id) = relation KEY only, not a listable object`)
