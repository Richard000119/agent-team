import {mkdtempSync,mkdirSync,readFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {createCommandMessageStore} from '../../../../plugin/dsh-agent-team/src/command-message-store.js'

const root=mkdtempSync(join(tmpdir(),'messages-independent-review-'))
const directory=join(root,'.agent-team-command-messages');mkdirSync(directory)
const db=new DatabaseSync(join(directory,'messages.sqlite3'))
db.exec(readFileSync(new URL('../../../../plugin/dsh-agent-team/test/command-message-v1.sql',import.meta.url),'utf8'))
db.prepare('INSERT INTO messages VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(
  'old-abort','thread',null,'key','old-hash','overall-commander','wa','sa',
  'project-commander','wb','sb','{}','request','body','failed','pending',
  '2026-01-01T00:00:00.000Z',null,'DELIVERY_ABORTED','cancelled after host invocation')
db.close()
let store
try {
  store=createCommandMessageStore({root})
  const message=store.get('old-abort')
  console.log('migrated:',message.deliveryState,message.failureCode)
  console.log('recover:',store.recover(message.messageId).deliveryState)
} finally {store?.close();rmSync(root,{recursive:true,force:true})}
