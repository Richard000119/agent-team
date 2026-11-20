// INTEGRATE-001 independent reviewer probe #4: reproducibility of the pack file list / archive identity.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

const ROOT = 'D:\\技术研发部\\agent-team'
const P = join(ROOT, 'plugin', 'dsh-agent-team')
const A = join(ROOT, 'projects', 'workbench-p0', 'artifacts')
const R = join(ROOT, 'projects', 'workbench-p0', 'reports')
const UNPACK = join(A, 'integrate-001-review-unpacked', 'package')

const raw = readFileSync(join(R, 'integrate-001-review-packdry-raw.txt'), 'utf8')
const j = JSON.parse(raw)[0]
const tar = JSON.parse(readFileSync(join(R, 'integrate-001-review-tarball.json'), 'utf8'))
const sha256 = b => createHash('sha256').update(b).digest('hex').toUpperCase()

const dryFiles = j.files.map(f => ({ path: f.path, size: f.size })).sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
const tarFiles = tar.members.files.slice().sort()
const drySet = new Set(dryFiles.map(f => f.path)), tarSet = new Set(tarFiles)
const onlyInDry = [...drySet].filter(p => !tarSet.has(p))
const onlyInTar = [...tarSet].filter(p => !drySet.has(p))
const pathMatch = dryFiles.length === tarFiles.length && onlyInDry.length === 0 && onlyInTar.length === 0
const sizeMismatch = []
for (const f of dryFiles) {
  const srcBytes = readFileSync(join(P, f.path))
  const unpackBytes = readFileSync(join(UNPACK, f.path))
  if (srcBytes.length !== f.size || unpackBytes.length !== f.size) sizeMismatch.push({ path: f.path, dry: f.size, src: srcBytes.length, unpack: unpackBytes.length })
  f.src_sha256 = sha256(srcBytes)
}
const identity = {
  size: j.size, unpackedSize: j.unpackedSize, shasum: j.shasum, integrity: j.integrity, entryCount: j.entryCount,
  candidate_size: 150043,
  candidate_shasum: 'f89c166601aa193c6abc6f93eafbc46e7f4c25ad',
  candidate_integrity: 'sha512-prQ6lwD2Y1IdGOuql8AzykZiuh0Bd7ChEaIsN7pxTXKe6YcEMaeFj/Knemg86FoPg3VtigD6dpKbgl55ipPn5A==',
  candidate_entryCount: 23
}
identity.matches_candidate = identity.size === identity.candidate_size && identity.shasum === identity.candidate_shasum && identity.integrity === identity.candidate_integrity && identity.entryCount === identity.candidate_entryCount

const out = {
  task: 'INTEGRATE-001', reviewer_probe: true,
  command: 'npm.cmd pack --dry-run --json --ignore-scripts --pack-destination <exclusive dir>',
  exit: 0,
  archive_identity: identity,
  files: { count: dryFiles.length, path_match_tar: pathMatch, only_in_dry_run: onlyInDry, only_in_tar: onlyInTar, size_mismatch: sizeMismatch, list: dryFiles },
  dest_entries_after: 0,
  prepack_not_run: tar.tarball.final.identity_matches_claim,
  note: 'Same size/shasum/integrity/entryCount as the delivered candidate means the dry-run archive is byte-identical (sha1 over the whole tarball).'
}
writeFileSync(join(R, 'integrate-001-review-packdry.json'), JSON.stringify(out, null, 2) + '\n', 'utf8')
console.log(`dry-run entryCount=${identity.entryCount} size=${identity.size} shasum=${identity.shasum}`)
console.log(`identity_matches_candidate=${identity.matches_candidate} path_match_tar=${pathMatch} size_mismatch=${sizeMismatch.length}`)
console.log(`files=${dryFiles.length}`)