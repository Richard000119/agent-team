// L-2 STEP 2j: PROVE the canonicalPath mismatch is an 8.3 SHORT-NAME artifact.
//
// The trace showed:
//   binding_canonicalPath = 'C:\\Users\\ADMINI~1\\AppData\\Local\\Temp\\p4-l2-exact\\mirror'
//   str(root)             = 'C:\\Users\\Administrator\\AppData\\Local\\Temp\\p4-l2-exact\\mirror'
//   canonical_equal       = false
// => yet the direct bind() on the SAME state SUCCEEDS.
//
// Note the asymmetry: the BINDING was written by MY probe using str(m), while
// execute() computes str(root) where root was resolved by
//     root = Path(root).resolve(strict=True)
// Path.resolve() on Windows can return the SHORT 8.3 form when the path was
// reached through a short-name alias (TEMP resolves to ADMINI~1).
// The binding's stored canonicalPath came from str(m) = the long form.
//
// So the two strings differ ONLY in the 8.3 vs long-name spelling of the SAME
// directory. This is a PATH-SPELLING artifact, not two different directories.
//
// THE DECISIVE TEST (same discipline as the earlier mojibake misjudgment):
//   1. codepoint-by-codepoint comparison of the differing segment
//   2. os.path.samefile(a, b)  -> True means SAME directory on disk
//   3. os.path.realpath both   -> does the kernel canonicalise them equally?
//
// AND THE PRODUCT QUESTION: in the REAL repo, is the recorded canonicalPath
// spelled the same way as Path(root).resolve() produces? The real binding says
// 'D:\\技术研发部\\agent-team' and the host's workspaceRoot is
// 'D:\\技术研发部\\agent-team' -- both long form, no 8.3 involved (the path
// has a non-ASCII segment, so 8.3 short names are not even generated for it).
//
// => We must MEASURE the real case: compare, codepoint by codepoint,
//    (a) the binding's stored canonicalPath
//    (b) str(Path(workspaceRoot).resolve(strict=True))
//    (c) os.path.samefile(a, b)
//    (d) os.path.realpath(a) vs os.path.realpath(b)
//
// MIRROR / READ-ONLY. The real p0.sqlite3 is never written.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, rmSync, mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

const PY = 'C:\\Users\\Administrator\\AppData\\Local\\Programs\\DSH Desktop\\resources\\office-runtime\\primary-runtime\\dependencies\\python\\python.exe'
const REPO = 'D:\\技术研发部\\agent-team'
const REAL_P0 = REPO + '\\.agent-team-workbench-p0\\p0.sqlite3'
const TMP = join(process.env.TEMP, 'p4-l2-pathspell')
const SCRIPT = join(process.env.TEMP, 'p4-l2-pathspell.py')

const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex')
const shaBefore = sha(REAL_P0)

rmSync(TMP, { recursive: true, force: true })
mkdirSync(TMP, { recursive: true })

const py = `
import json, os, sqlite3, sys
from pathlib import Path

REPO = Path(r'${REPO.replace(/\\/g, '\\\\')}')
REAL_P0 = Path(r'${REAL_P0.replace(/\\/g, '\\\\')}')
TMP = Path(r'${TMP.replace(/\\/g, '\\\\')}')
AGENT_TEAM = '24730db3-5382-4239-b570-8ab946ad1bd5'

def cps(s): return ' '.join('%04x' % ord(c) for c in s)

def compare(a, b):
    out = {'a': a, 'b': b, 'equal_str': a == b}
    if a == b: return out
    # locate the first differing index
    i = 0
    while i < min(len(a), len(b)) and a[i] == b[i]: i += 1
    out['first_diff_index'] = i
    out['a_segment'] = a[i:i+20]; out['b_segment'] = b[i:i+20]
    out['a_cps'] = cps(a[i:i+20]); out['b_cps'] = cps(b[i:i+20])
    try:
        out['samefile'] = os.path.samefile(a, b)
    except Exception as e:
        out['samefile_error'] = repr(e)[:120]
    try:
        out['realpath_a'] = os.path.realpath(a)
        out['realpath_b'] = os.path.realpath(b)
        out['realpath_equal'] = out['realpath_a'] == out['realpath_b']
    except Exception as e:
        out['realpath_error'] = repr(e)[:120]
    return out

out = {}

# ---- REAL case: what is stored, and what does resolve() produce? ----
con = sqlite3.connect(str(REAL_P0)); con.row_factory = sqlite3.Row
row = con.execute('SELECT record_json FROM bindings ORDER BY rowid DESC LIMIT 1').fetchone()
b = json.loads(row['record_json']); con.close()
stored = b['canonicalPath']
resolved = str(REPO.resolve(strict=True))
out['REAL'] = compare(stored, resolved)
out['REAL']['stored_is_8_3_form'] = '~' in stored
out['REAL']['resolved_is_8_3_form'] = '~' in resolved
out['REAL']['binding_registryWorkspaceId'] = b['registryWorkspaceId']
out['REAL']['binding_revision'] = b['revision']

# ---- TEMP case: reproduce the short/long mismatch, prove samefile ----
tmproot = TMP/'mirror'
tmproot.mkdir(parents=True, exist_ok=True)
short = os.path.dirname(os.path.dirname(os.path.dirname(str(tmproot))))  # reach TEMP's parent
try:
    short_form = os.path.basename(short)
    long_form = None
    # resolve the short form back to its long name via GetLongPathName equivalent
    import ctypes
    from ctypes import wintypes
    GetLongPathName = ctypes.windll.kernel32.GetLongPathName
    buf = ctypes.create_unicode_buffer(1024)
    GetLongPathName(str(tmproot), buf, 1024)
    long_form = buf.value
    out['TEMP_short_form'] = str(tmproot)
    out['TEMP_long_form'] = long_form
    out['TEMP_compare'] = compare(str(tmproot), long_form)
except Exception as e:
    out['TEMP_error'] = repr(e)[:200]

print(json.dumps(out, ensure_ascii=False, indent=1))
`
writeFileSync(SCRIPT, py, 'utf8')

let stdout = ''
try {
  stdout = execFileSync(PY, [SCRIPT], { encoding: 'utf8', timeout: 120000 })
} catch (e) {
  stdout = (e.stdout ?? '') + '\nSTDERR: ' + (e.stderr ?? e.message)
}
writeFileSync(join(process.env.TEMP, 'p4-l2-pathspell.json'), stdout)

const shaAfter = sha(REAL_P0)
rmSync(TMP, { recursive: true, force: true })

process.stdout.write(stdout)
process.stdout.write('\n=== REAL p0.sqlite3 zero-write proof ===\n')
process.stdout.write(`  sha256 before = ${shaBefore}\n`)
process.stdout.write(`  sha256 after  = ${shaAfter}\n`)
process.stdout.write(`  identical     = ${shaBefore === shaAfter}\n`)
process.stdout.write(`  temp removed  = ${!existsSync(TMP)}\n`)
