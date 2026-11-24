// Probe: check the new fixture helpers in isolation (ASCII-only, no Chinese).
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const REPO = resolve(process.cwd())
const F = pathToFileURL(join(REPO, 'plugin', 'dsh-agent-team', 'test', 'acceptance-v2-fixtures.mjs')).href

console.log('importing fixtures...')
const m = await import(F)
console.log('fixtures imported OK')

const t0 = Date.now()
const prefixes = m.suiteWritableRepoPrefixes()
console.log('suiteWritableRepoPrefixes took', Date.now() - t0, 'ms; count =', prefixes.length)
console.log(JSON.stringify(prefixes, null, 2))

const t1 = Date.now()
const fp = m.treeFingerprint(REPO)
console.log('treeFingerprint took', Date.now() - t1, 'ms; size =', fp.size)

const t2 = Date.now()
const snap = m.snapshotLedgers({ root: REPO })
console.log('snapshotLedgers took', Date.now() - t2, 'ms; dirs =', snap.projectDirs.length, 'files =', Object.keys(snap.files).length)

const t3 = Date.now()
const stable = m.stableSnapshotLedgers({ root: REPO, maxAttempts: 3 })
console.log('stableSnapshotLedgers took', Date.now() - t3, 'ms; attempts =', stable.attempts)

console.log('ALL PROBES DONE')
