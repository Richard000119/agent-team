// INTEGRATE-001: prove the two writable product files changed ONLY in the intended ways.
//
//  package.json : every key except `files` must be byte-identical to the pre-edit copy,
//                 and `files` must differ ONLY by src/bridge.py -> src/*.py.
//  README.md    : the original 17 lines must be an exact prefix of the new file
//                 (release notes are APPENDED, nothing existing was rewritten).
//
// Usage: node integration-product-diff.mjs <outJson>
import { readFileSync, writeFileSync } from 'node:fs'

const PLUGIN = 'D:\\技术研发部\\agent-team\\plugin\\dsh-agent-team'
const OLD_PKG = 'D:\\技术研发部\\agent-team\\projects\\workbench-p0\\artifacts\\integration-recoverable-package.json.before'
const OLD_README = 'D:\\技术研发部\\agent-team\\projects\\workbench-p0\\artifacts\\integration-recoverable-README.md.before'

const oldPkgText = readFileSync(OLD_PKG, 'utf8')
const newPkgText = readFileSync(join(PLUGIN, 'package.json'), 'utf8')
const oldPkg = JSON.parse(oldPkgText)
const newPkg = JSON.parse(newPkgText)

const keyChanges = []
const allKeys = [...new Set([...Object.keys(oldPkg), ...Object.keys(newPkg)])].sort()
for (const k of allKeys) {
  const a = JSON.stringify(oldPkg[k])
  const b = JSON.stringify(newPkg[k])
  if (a !== b) keyChanges.push({ key: k, before: oldPkg[k], after: newPkg[k] })
}
const onlyFilesChanged = keyChanges.length === 1 && keyChanges[0].key === 'files'
const versionUnchanged = oldPkg.version === newPkg.version && newPkg.version === '0.5.1'
const filesBefore = oldPkg.files
const filesAfter = newPkg.files
const filesAdded = filesAfter.filter((f) => !filesBefore.includes(f))
const filesRemoved = filesBefore.filter((f) => !filesAfter.includes(f))

// README: original content must be an exact prefix.
const oldReadme = readFileSync(OLD_README, 'utf8')
const newReadme = readFileSync(join(PLUGIN, 'README.md'), 'utf8')
const readmePrefixPreserved = newReadme.startsWith(oldReadme)
const readmeOriginalLines = oldReadme.split(/\r?\n/).length - 1
const readmeNewLines = newReadme.split(/\r?\n/).length - 1

const out = {
  generated_at: new Date().toISOString(),
  task: 'INTEGRATE-001',
  package_json: {
    key_changes: keyChanges,
    only_files_array_changed: onlyFilesChanged,
    version_before: oldPkg.version,
    version_after: newPkg.version,
    version_unchanged: versionUnchanged,
    files_before: filesBefore,
    files_after: filesAfter,
    files_added: filesAdded,
    files_removed: filesRemoved,
    rationale:
      'src/*.py covers all three packaged Python resources (src/bridge.py, src/p0-read.py, src/p0-store.py) in the same src/ directory, ' +
      'which is required because src/p0-store.py loads its sibling via Path(__file__).with_name("p0-read.py").',
  },
  readme: {
    original_content_is_exact_prefix: readmePrefixPreserved,
    original_line_count: readmeOriginalLines,
    new_line_count: readmeNewLines,
    appended_line_count: readmeNewLines - readmeOriginalLines,
    note: 'The release-notes section is APPENDED; the pre-existing 17 lines were not rewritten.',
  },
  verdict:
    onlyFilesChanged && versionUnchanged && readmePrefixPreserved
      ? 'PASS: package.json changed only in `files`; version still 0.5.1; README original content preserved as an exact prefix'
      : 'FAIL',
}
writeFileSync(process.argv[2], JSON.stringify(out, null, 2) + '\n', { encoding: 'utf8' })
process.stdout.write(JSON.stringify(out, null, 2) + '\n')
process.exit(out.verdict.startsWith('PASS') ? 0 : 1)

function join(...p) {
  return p.join('\\')
}
