// THE decisive test for L-2 clause A.
//
// config.workspaceRoot (cordis.patch.yml:1029) = 'D:\技术研发部\agent-team'
// p0-store.py:438  root = Path(root).resolve(strict=True)
// p0-store.py:415  if b['canonicalPath'] != str(root) or b['registryWorkspaceId'] != req['workspaceId']
//
// So clause A compares the stored binding path against str(Path(config.workspaceRoot).resolve()).
// Both are Windows paths. Do they compare EQUAL in Python?
//
// This matters because a Windows path can be spelled with 8.3 short names, different
// case, or a trailing separator. The repo contains CJK characters — the Python
// runtime's filesystem encoding could differ from the string that was written.
//
// Run the EXACT bundled interpreter the host uses.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const PY = 'C:\\Users\\Administrator\\AppData\\Local\\Programs\\DSH Desktop\\resources\\office-runtime\\primary-runtime\\dependencies\\python\\python.exe'
const SCRIPT = join(process.env.TEMP, 'p4-l2-clause-a.py')

const py = `
import json, sqlite3, sys
from pathlib import Path

CONFIG_ROOT = r'D:\\技术研发部\\agent-team'
root = Path(CONFIG_ROOT).resolve(strict=True)
str_root = str(root)

con = sqlite3.connect(r'file:D:/技术研发部/agent-team/.agent-team-workbench-p0/p0.sqlite3?mode=ro&immutable=1', uri=True)
row = con.execute('SELECT canonical_path, record_json, registry_id FROM bindings').fetchone()
stored = row[0]
record = json.loads(row[1])
registry_id = row[2]
req_ws = '24730db3-5382-4239-b570-8ab946ad1bd5'

out = {}
out['str_root'] = str_root
out['root_repr'] = repr(str_root)
out['stored_repr'] = repr(stored)
out['record_canonicalPath_repr'] = repr(record.get('canonicalPath'))
out['clauseA_stored_vs_strroot'] = stored != str_root
out['clauseA_record_vs_strroot'] = record.get('canonicalPath') != str_root
out['clauseB'] = registry_id != req_ws
out['registry_id'] = registry_id
out['guard_fires'] = (stored != str_root) or (record.get('canonicalPath') != str_root) or (registry_id != req_ws)
out['stored_exists'] = Path(stored).exists()
out['root_exists'] = root.exists()
out['samefile'] = os_samefile = (Path(stored).exists() and Path(stored).samefile(root)) if Path(stored).exists() else False
out['codepoints_root'] = ' '.join(f'{ord(c):04x}' for c in str_root[:20])
out['codepoints_stored'] = ' '.join(f'{ord(c):04x}' for c in stored[:20])
out['lengths'] = [len(str_root), len(stored)]
print(json.dumps(out, ensure_ascii=False, indent=1))
`
writeFileSync(SCRIPT, py, 'utf8')

let stdout = ''
try {
  stdout = execFileSync(PY, [SCRIPT], { encoding: 'utf8', timeout: 60000 })
} catch (e) {
  stdout = (e.stdout ?? '') + '\nSTDERR: ' + (e.stderr ?? e.message)
}
writeFileSync(join(process.env.TEMP, 'p4-l2-clause-a.json'), stdout)
process.stdout.write(stdout)
