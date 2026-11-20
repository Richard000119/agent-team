// INTEGRATE-001 independent reviewer probe #2: tarball identity / member list / unpack compare.
import { readFileSync, readdirSync, existsSync, statSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, relative, sep } from 'node:path'

const ROOT = 'D:\\技术研发部\\agent-team'
const P = join(ROOT, 'plugin', 'dsh-agent-team')
const A = join(ROOT, 'projects', 'workbench-p0', 'artifacts')
const R = join(ROOT, 'projects', 'workbench-p0', 'reports')
const UNPACK = join(A, 'integrate-001-review-unpacked', 'package')
const sha256 = b => createHash('sha256').update(b).digest('hex').toUpperCase()
const sha1 = b => createHash('sha1').update(b).digest('hex')
const integ = b => 'sha512-' + createHash('sha512').update(b).digest('base64')

function walk(dir, base = dir) {
  const out = []
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    const abs = join(dir, d.name)
    if (d.isDirectory()) out.push(...walk(abs, base))
    else if (d.isFile()) out.push(relative(base, abs).split(sep).join('/'))
  }
  return out
}

const tgzFinal = join(A, 'release', 'r2-readme-repack', 'dsh-agent-team-0.5.1.tgz')
const tgzOld = join(A, 'release', 'dsh-agent-team-0.5.1.tgz')
const bFinal = readFileSync(tgzFinal), bOld = readFileSync(tgzOld)
const tarListBuf = readFileSync(join(R, 'integrate-001-review-tarlist.txt'))
const tarListText = (tarListBuf[0] === 0xFF && tarListBuf[1] === 0xFE)
  ? tarListBuf.subarray(2).toString('utf16le')
  : tarListBuf.toString('utf8').replace(/^\uFEFF/, '')
const members = tarListText
  .split(/\r?\n/)
  .map(s => s.replace(/\r$/, '').trim())
  .filter(Boolean)

const forbidden = [
  { id: 'test-dir', re: /(^|\/)test\// },
  { id: 'node_modules', re: /(^|\/)node_modules\// },
  { id: 'projects-dir', re: /(^|\/)projects\// },
  { id: 'reports-dir', re: /(^|\/)reports\// },
  { id: 'artifacts-dir', re: /(^|\/)artifacts\// },
  { id: 'probe-mjs', re: /\.mjs$/i },
  { id: 'pycache', re: /(^|\/)__pycache__\// },
  { id: 'pyc', re: /\.pyc$/i },
  { id: 'tgz', re: /\.tgz$/i },
  { id: 'scripts-dir', re: /(^|\/)scripts\// },
  { id: 'map', re: /\.map$/i }
]
const exclusionHits = forbidden.map(f => ({ id: f.id, hits: members.filter(m => f.re.test(m)) })).filter(x => x.hits.length)
const notUnderPackage = members.filter(m => !m.startsWith('package/'))
const memberFiles = members.map(m => m.replace(/^package\//, ''))

const unpackedFiles = walk(UNPACK).sort()
const comparisons = []
for (const rel of unpackedFiles) {
  const ub = readFileSync(join(UNPACK, rel))
  const srcAbs = join(P, rel)
  const srcExists = existsSync(srcAbs)
  const sb = srcExists ? readFileSync(srcAbs) : null
  comparisons.push({
    rel, unpacked_bytes: ub.length, unpacked_sha256: sha256(ub),
    source_exists: srcExists, source_bytes: sb?.length ?? null, source_sha256: sb ? sha256(sb) : null,
    identical: srcExists && sb.length === ub.length && Buffer.compare(sb, ub) === 0
  })
}
const mismatches = comparisons.filter(c => !c.identical)

// Are the tarball's package.json / README the CURRENT product files?
const pkgNow = readFileSync(join(P, 'package.json')), readmeNow = readFileSync(join(P, 'README.md'))
const pkgIn = readFileSync(join(UNPACK, 'package.json')), readmeIn = readFileSync(join(UNPACK, 'README.md'))

// Source files deliberately not packed (sanity: what stayed out)
const srcAll = walk(P)
const packedSet = new Set(memberFiles)
const sourceNotPacked = srcAll.filter(f => !packedSet.has(f) && !/(^|\/)__pycache__\//.test(f) && !/\.tgz$/.test(f) && !f.startsWith('node_modules/')).sort()

const out = {
  task: 'INTEGRATE-001',
  reviewer_probe: true,
  tarball: {
    final: {
      path: tgzFinal, bytes: bFinal.length, sha256: sha256(bFinal), npm_shasum: sha1(bFinal), integrity: integ(bFinal),
      expected_bytes: 150043,
      expected_sha256: '7BA63D5797DC213EA13581D272B6C72F2DAA8F4C82CEAC47D4195DBD56A57BC4',
      expected_shasum: 'f89c166601aa193c6abc6f93eafbc46e7f4c25ad',
      expected_integrity: 'sha512-prQ6lwD2Y1IdGOuql8AzykZiuh0Bd7ChEaIsN7pxTXKe6YcEMaeFj/Knemg86FoPg3VtigD6dpKbgl55ipPn5A==',
      identity_matches_claim: bFinal.length === 150043 && sha256(bFinal) === '7BA63D5797DC213EA13581D272B6C72F2DAA8F4C82CEAC47D4195DBD56A57BC4' && sha1(bFinal) === 'f89c166601aa193c6abc6f93eafbc46e7f4c25ad' && integ(bFinal) === 'sha512-prQ6lwD2Y1IdGOuql8AzykZiuh0Bd7ChEaIsN7pxTXKe6YcEMaeFj/Knemg86FoPg3VtigD6dpKbgl55ipPn5A=='
    },
    superseded_first_pack: {
      path: tgzOld, bytes: bOld.length, sha256: sha256(bOld),
      expected_bytes: 146792,
      expected_sha256: 'F04EA69778841C71B8BDB6312DAA08848E293AE194DF20535424A859814CE683',
      identity_matches_claim: bOld.length === 146792 && sha256(bOld) === 'F04EA69778841C71B8BDB6312DAA08848E293AE194DF20535424A859814CE683',
      distinct_from_final: sha256(bOld) !== sha256(bFinal)
    }
  },
  members: {
    count: members.length, files: memberFiles, all_under_package: notUnderPackage.length === 0, not_under_package: notUnderPackage,
    sorted_unique: new Set(memberFiles).size === memberFiles.length,
    exclusion_hits: exclusionHits,
    exclusion_clean: exclusionHits.length === 0,
    python_trio_same_dir: ['src/bridge.py','src/p0-read.py','src/p0-store.py'].every(p => memberFiles.includes(p)),
    js_count: memberFiles.filter(f => /^src\/.*\.js$/.test(f)).length
  },
  unpack: {
    dir: UNPACK, file_count: unpackedFiles.length,
    file_list_matches_tar_list: unpackedFiles.join(',') === memberFiles.slice().sort().join(','),
    identical_count: comparisons.length - mismatches.length,
    mismatches,
    package_json_matches_current: pkgIn.equals(pkgNow),
    readme_matches_current: readmeIn.equals(readmeNow),
    no_pyc_or_pycache: !unpackedFiles.some(f => /\.pyc$/i.test(f) || /__pycache__/.test(f))
  },
  source_not_packed: sourceNotPacked,
  source_inventory: { total_files: srcAll.length }
}
writeFileSync(join(R, 'integrate-001-review-tarball.json'), JSON.stringify(out, null, 2) + '\n', 'utf8')

console.log('== tarball identity ==')
console.log(`final bytes=${bFinal.length} sha256=${sha256(bFinal)} shasum=${sha1(bFinal)} match=${out.tarball.final.identity_matches_claim}`)
console.log(`old   bytes=${bOld.length} sha256=${sha256(bOld)} match=${out.tarball.superseded_first_pack.identity_matches_claim} distinct=${out.tarball.superseded_first_pack.distinct_from_final}`)
console.log('== members ==')
console.log(`count=${members.length} all_under_package=${out.members.all_under_package} exclusion_clean=${out.members.exclusion_clean} js=${out.members.js_count} python_trio=${out.members.python_trio_same_dir}`)
if (exclusionHits.length) console.log('HITS ' + JSON.stringify(exclusionHits))
console.log('== unpack compare ==')
console.log(`files=${unpackedFiles.length} list_matches=${out.unpack.file_list_matches_tar_list} identical=${out.unpack.identical_count}/${comparisons.length} pkg=${out.unpack.package_json_matches_current} readme=${out.unpack.readme_matches_current} no_pyc=${out.unpack.no_pyc_or_pycache}`)
if (mismatches.length) console.log('MISMATCH ' + JSON.stringify(mismatches))
console.log('== source files not packed ==')
console.log(sourceNotPacked.join('\n'))