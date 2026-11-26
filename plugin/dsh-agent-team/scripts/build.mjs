import {writeFile,mkdir} from 'node:fs/promises'
import {clientBundle} from './client-bundle.mjs'
await mkdir(new URL('../lib/',import.meta.url),{recursive:true})
await writeFile(new URL('../lib/client.js',import.meta.url),clientBundle())
console.log('Built dsh-agent-team client')
