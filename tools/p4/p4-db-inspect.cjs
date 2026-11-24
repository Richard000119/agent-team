const { DatabaseSync } = require('node:sqlite')
const db = new DatabaseSync(process.argv[2], { readOnly: true })
for (const t of ['assignment', 'attempt', 'submission', 'review', 'mission_task', 'plan_reference']) {
  try { console.log(t, '=>', db.prepare('SELECT COUNT(*) AS n FROM ' + t).get().n) }
  catch (e) { console.log(t, 'ERR', e.message) }
}
try { console.log('user_version=', db.prepare('PRAGMA user_version').get().user_version) } catch (e) { console.log('uv ERR', e.message) }
try { console.log('journal_mode=', db.prepare('PRAGMA journal_mode').get().journal_mode) } catch (e) { console.log('jm ERR', e.message) }
db.close()
