// Child fixture: real independent SQLite process, fake admission only.
import {appendFileSync} from 'node:fs'
import {join} from 'node:path'
import {createCommandMessageStore} from '../src/command-message-store.js'
import {createCommandMessageService} from '../src/command-message-service.js'
import {fakeRoots, auth, request} from './command-message-fixtures.mjs'
const [root, mode, key = 'shared'] = process.argv.slice(2)
const store = createCommandMessageStore({root, rateLimit: mode === 'rate' ? 1 : 30})
if (mode === 'reserved-crash') store.beginDispatch = () => process.exit(24)
const service = createCommandMessageService({store, roots: fakeRoots(), delivery: {async deliver(input) {
  appendFileSync(join(root, 'host-calls.log'), input.requestId + '\n')
  if (mode === 'admitted-crash') process.exit(23)
  await new Promise(resolve => setTimeout(resolve, 40))
  return {status: 'accepted', accepted: true}
}}})
process.send({ready: true})
process.once('message', async () => {
  try { process.send({result: await service.send(auth('sa'), request(key))}) }
  catch (error) { process.send({error: error.code ?? error.message}) }
  finally { store.close(); process.disconnect() }
})
