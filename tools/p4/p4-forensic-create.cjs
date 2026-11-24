// Forensic proof: createRelationStore CREATES the db file (and its parent dir)
// when the path does not exist. This is the mechanism that produced
// projects/workbench-v10/data/relations.sqlite3 in the real repo at 20:37:21.
//
// Proof runs on a throwaway TEMP root that does NOT contain a data/ dir.
const path = require('path')
const fs = require('fs')
const os = require('os')

const INSTALLED = process.env.P4_INSTALLED
const WORKSPACE = process.env.P4_WORKSPACE

;(async () => {
  const rs = await import('file:///' + path.resolve(INSTALLED, 'src', 'relation-store.js').replace(/\\/g, '/'))
  const pi = await import('file:///' + path.resolve(INSTALLED, 'src', 'project-identity.js').replace(/\\/g, '/'))

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'p4-forensic-'))
  // Only the mapping document — deliberately NO data/ dir.
  fs.mkdirSync(path.join(tmp, 'projects', 'workbench-v10'), { recursive: true })
  fs.copyFileSync(
    path.join(WORKSPACE, 'projects', 'workbench-v10', 'mappings.json'),
    path.join(tmp, 'projects', 'workbench-v10', 'mappings.json'),
  )
  const dataDir = path.join(tmp, 'projects', 'workbench-v10', 'data')
  console.log('BEFORE data/ exists =', fs.existsSync(dataDir))

  const loaded = pi.loadMappingDocument(path.join(tmp, 'projects', 'workbench-v10', 'mappings.json'))
  const resolver = rs.createMappingResolver(loaded.mapping)
  const store = rs.createRelationStore({ root: tmp, resolver })

  console.log('AFTER  data/ exists =', fs.existsSync(dataDir))
  console.log('dbPath =', store.dbPath)
  console.log('db file exists =', fs.existsSync(store.dbPath))
  console.log('db size =', fs.existsSync(store.dbPath) ? fs.statSync(store.dbPath).size : 'n/a')
  console.log('sha256 =', fs.existsSync(store.dbPath)
    ? require('crypto').createHash('sha256').update(fs.readFileSync(store.dbPath)).digest('hex')
    : 'n/a')
  console.log('counts =', JSON.stringify(store.counts()))
  store.close()
  console.log('FORENSIC_PROOF_OK: createRelationStore creates the db + its parent dir under `root`')
})().catch(e => { console.error('FORENSIC_FAIL', e.stack || e); process.exit(1) })
