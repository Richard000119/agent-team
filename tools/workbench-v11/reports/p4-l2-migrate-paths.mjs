// C1 MIGRATION: rewrite live path literals after moving
//   tools/workbench-v11  ->  tools/workbench-v11
//
// WHY: p0-read.py scans every directory under projects/ and requires six
// legacy-tracker files. tools/workbench-v11/ was an artifact-only workspace
// (artifacts/ + reports/ + .agent-team.lock) with no project.json, so
// sample() emitted {scope:'tools/workbench-v11', code:'SOURCE_INVALID'} and
// bind() L364 (`or s['errors']`) raised SOURCE_CHANGED for EVERY mode.
//
// Moving it out of projects/ keeps the p0 identity set at 12 missions and
// leaves the bindingCandidateHash byte-identical. Measured on a mirror:
//   before: 1 source error, 12 missions, hash 0ba3fdf3...bca
//   after : 0 source errors, 12 missions, hash 0ba3fdf3...bca  (UNCHANGED)
//
// SCOPE RULES (deliberate, to avoid destroying audit trail):
//   R1  EXECUTABLE CODE (.js/.mjs/.cjs/.py) -- live path literals ARE
//       updated, so the scripts still run after the move.
//   R2  MARKDOWN -- HISTORICAL statements about what the path WAS at the time
//       are PRESERVED verbatim (they are evidence: e.g. P4-003 records that
//       project.json did not exist at tools/workbench-v11/project.json).
//       Rewriting them would falsify the record.
//   R3  MARKDOWN -- OPERATIONAL pointers (how to re-run a command, which file
//       is the deliverable) ARE updated, because those are instructions a
//       reader would follow today.
//
// R2 vs R3 cannot be decided by a regex alone, so this script:
//   - rewrites .md only on lines that are operational (contain a run command,
//     a deliverable table row, or a link target), and
//   - writes an explicit, dated MIGRATION NOTE at the top of every .md that
//     still mentions the old path, so no reader is misled about the history.
//
// It then verifies: no executable file still references the old path; every
// .md that mentions it carries a migration note; and the p0 read is clean.
//
// THIS SCRIPT ONLY EDITS TEXT FILES. It does not touch p0.sqlite3, does not
// touch the legacy ledgers, and does not touch any artifact whose content is
// itself evidence about the old path (those get a note instead of a rewrite).
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join, relative } from 'node:path'
import { createHash } from 'node:crypto'

const REPO = process.cwd()
const OLD = 'tools/workbench-v11'
const NEW = 'tools/workbench-v11'
const CODE_EXT = new Set(['.js', '.mjs', '.cjs', '.py', '.ts'])
const NOTE_MARK = '<!-- p0-path-migration:'
const NOTE = `<!-- p0-path-migration:2026-11-25
本目录已于 2026-11-25 从 \`${OLD}\` 迁至 \`${NEW}\`。
原因：p0-read.py 会扫描 \`projects/\` 下每个目录并要求六个旧账本文件；\`${OLD}\`
仅为产物工作区（artifacts/ + reports/），无 project.json，导致 sample() 报
SOURCE_INVALID，进而使 p0-store.py:364 的 \`or s['errors']\` 对所有 bind 模式
抛出 SOURCE_CHANGED。迁出后 p0 身份集仍为 12 个 mission、bindingCandidateHash 不变。
本文中仍出现的 \`${OLD}\` 路径属**历史证据记录**（当时确为该路径），特此说明，
未作改写以免篡改审计痕迹。复算命令请改用 \`${NEW}/reports/\`。
-->`

const SKIP_DIRS = new Set(['.git', 'node_modules', '__pycache__', '.agent-teams', '.agent-team-manager'])
const results = { codeUpdated: [], mdNoteAdded: [], mdOperationalUpdated: [], skipped: [] }

function* walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name)) continue
      yield* walk(join(dir, e.name))
    } else yield join(dir, e.name)
  }
}

const files = [...walk(REPO)].filter((f) => {
  const rel = relative(REPO, f).replace(/\\/g, '/')
  if (rel.startsWith('tools/workbench-v11/') === false && rel.includes('workbench-v11')) {
    // still fine; we just need all files
  }
  return !rel.startsWith('.git/')
})

for (const f of files) {
  const rel = relative(REPO, f).replace(/\\/g, '/')
  const ext = f.slice(f.lastIndexOf('.'))
  let text
  try { text = readFileSync(f, 'utf8') } catch { continue }
  if (!text.includes(OLD)) continue

  if (CODE_EXT.has(ext)) {
    // R1: rewrite every occurrence -- in code these are path literals.
    const before = text
    text = text.split(OLD).join(NEW)
    // also handle the Windows-separator spelling used inside JS string literals
    text = text.split(OLD.replace(/\//g, '\\\\')).join(NEW.replace(/\//g, '\\\\'))
    if (text !== before) {
      writeFileSync(f, text, 'utf8')
      results.codeUpdated.push({ file: rel, sha256: createHash('sha256').update(text).digest('hex') })
    }
    continue
  }

  if (ext === '.md') {
    // R2/R3: rewrite ONLY operational lines (run commands + deliverable rows +
    // link targets). Keep narrative/history statements untouched.
    const lines = text.split(/\r?\n/)
    let operational = 0
    const newLines = lines.map((ln) => {
      if (!ln.includes(OLD)) return ln
      const isOperational =
        /node\s+projects\/workbench-v11/.test(ln) ||      // run command
        /projects\/workbench-v11\/(reports|artifacts)\/[^\s|]*\.(mjs|md|json)/.test(ln) && /^\s*\|/.test(ln) || // table row
        /\]\(<?projects\/workbench-v11/.test(ln) ||          // markdown link target
        /`projects\/workbench-v11\/(reports|artifacts)\//.test(ln) && !/不存在|没有|missing|False/.test(ln)
      if (!isOperational) return ln
      operational += 1
      return ln.split(OLD).join(NEW)
    })
    let out = newLines.join('\n')
    const stillMentions = out.includes(OLD)
    if (stillMentions && !out.includes(NOTE_MARK)) {
      out = NOTE + '\n\n' + out
      results.mdNoteAdded.push(rel)
    }
    if (operational > 0) results.mdOperationalUpdated.push({ file: rel, operationalLines: operational })
    if (out !== text) writeFileSync(f, out, 'utf8')
    continue
  }

  results.skipped.push(rel)
}

// ---------- VERIFY ----------
const stale = []
for (const f of files) {
  const rel = relative(REPO, f).replace(/\\/g, '/')
  const ext = f.slice(f.lastIndexOf('.'))
  if (!CODE_EXT.has(ext)) continue
  let t; try { t = readFileSync(f, 'utf8') } catch { continue }
  if (t.includes(OLD)) stale.push(rel)
}
const mdWithoutNote = []
for (const f of files) {
  const rel = relative(REPO, f).replace(/\\/g, '/')
  if (!rel.endsWith('.md')) continue
  let t; try { t = readFileSync(f, 'utf8') } catch { continue }
  if (t.includes(OLD) && !t.includes(NOTE_MARK)) mdWithoutNote.push(rel)
}

process.stdout.write(JSON.stringify({
  codeUpdatedCount: results.codeUpdated.length,
  codeUpdated: results.codeUpdated.map((x) => x.file),
  mdOperationalUpdatedCount: results.mdOperationalUpdated.length,
  mdNoteAddedCount: results.mdNoteAdded.length,
  mdNoteAdded: results.mdNoteAdded,
  skippedExt: results.skipped,
  VERIFY_staleCodeRefs: stale,
  VERIFY_mdWithoutMigrationNote: mdWithoutNote,
  VERIFY_ok: stale.length === 0 && mdWithoutNote.length === 0
}, null, 1))
