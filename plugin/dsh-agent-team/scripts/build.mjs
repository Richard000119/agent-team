import { readFile, writeFile, mkdir } from 'node:fs/promises'
const root = new URL('../',import.meta.url)
const source = await readFile(new URL('src/client.js',root),'utf8')
if (!source.includes('export function buildClient')) throw new Error('Missing client factory')
await mkdir(new URL('lib/',root),{recursive:true})
await writeFile(new URL('lib/client.js',root),`window.__ModuleLoader__.load({id:'dsh-agent-team',factory:(require)=>{\n${source.replace('export function buildClient','function buildClient')}\nreturn buildClient(require('react'))\n}})\n`)
console.log('Built dsh-agent-team client')
