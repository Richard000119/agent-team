"""Read-only source/build/package checks; writes only SESS-007 reports."""
import hashlib
import json
import subprocess
import sys
import tarfile
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath

REPO = Path(__file__).resolve().parents[4]
OUT = Path(__file__).resolve().parent
PLUGIN = REPO / 'plugin/dsh-agent-team'

def digest(data):
    return hashlib.sha256(data).hexdigest()

def save(name, value):
    (OUT / name).write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

def sources():
    files = [p for p in PLUGIN.rglob('*') if p.is_file() and 'node_modules' not in p.relative_to(PLUGIN).parts]
    files += [REPO / 'agent_team.py'] + list((REPO / 'tests').glob('*.py'))
    return sorted(p for p in set(files) if '__pycache__' not in p.parts and p.suffix != '.pyc')

if sys.argv[1] == 'baseline':
    entries = [{'file': p.relative_to(REPO).as_posix(), 'size': p.stat().st_size, 'sha256': digest(p.read_bytes())} for p in sources()]
    save('source-manifest.json', {'at': datetime.now(timezone.utc).isoformat(), 'scope': 'all plugin files excluding node_modules/cache plus tracker and Python tests; preexisting changes included as sampled input', 'files': entries})
    (OUT / 'git-status-before.txt').write_bytes(subprocess.check_output(['git', 'status', '--short'], cwd=REPO))
    (OUT / 'git-head.txt').write_bytes(subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=REPO))
    print(f'baseline files={len(entries)}')
elif sys.argv[1] == 'checks':
    baseline = json.loads((OUT / 'source-manifest.json').read_text(encoding='utf-8'))
    changed = [r['file'] for r in baseline['files'] if not (REPO/r['file']).is_file() or digest((REPO/r['file']).read_bytes()) != r['sha256']]
    added = sorted(set(p.relative_to(REPO).as_posix() for p in sources()) - set(r['file'] for r in baseline['files']))
    assert not changed and not added, {'changed': changed, 'added': added}
    source = (PLUGIN/'src/client.js').read_bytes().decode('utf-8')
    assert 'export function buildClient' in source
    expected = ("window.__ModuleLoader__.load({id:'dsh-agent-team',factory:(require)=>{\n" + source.replace('export function buildClient','function buildClient',1) + "\nreturn buildClient(require('react'))\n}})\n").encode('utf-8')
    actual = (PLUGIN/'lib/client.js').read_bytes()
    assert expected == actual, 'lib/client.js differs from scripts/build.mjs transform'
    js = [p for p in sources() if p.suffix in ('.js','.mjs')]
    for p in js:
        result = subprocess.run(['node','--check',str(p)],capture_output=True)
        assert result.returncode == 0, (str(p),result.stderr.decode('utf-8',errors='replace'))
    py = [p for p in sources() if p.suffix == '.py']
    for p in py:
        compile(p.read_bytes(), str(p), 'exec')
    pkg = json.loads((PLUGIN/'package.json').read_text(encoding='utf-8'))
    assert pkg['version'] == '0.5.8-session-link.1'
    assert "const version='" + pkg['version'] + "'" in (PLUGIN/'src/index.js').read_text(encoding='utf-8')
    save('static-checks.json', {'baselineUnchanged': True, 'buildBytesMatch': True, 'buildSha256': digest(actual), 'javascriptSyntaxFiles': len(js), 'pythonMemoryCompileFiles': len(py), 'version': pkg['version']})
    print(f'baseline unchanged; build byte match; JS syntax={len(js)}; Python memory compile={len(py)}; version={pkg["version"]}')
elif sys.argv[1] == 'pack':
    archive = Path(sys.argv[2]).resolve()
    assert archive.parent == (REPO/'projects/session-link-review/artifacts/candidate').resolve(), 'unexpected archive location'
    baseline = {r['file']: r for r in json.loads((OUT/'source-manifest.json').read_text(encoding='utf-8'))['files']}
    manifest = []
    seen = set()
    allowed_single = {'package.json','cordis.patch.yml','README.md','LICENSE','lib/client.js'}
    with tarfile.open(archive,'r:gz') as tar:
        for item in tar.getmembers():
            path = PurePosixPath(item.name)
            assert not path.is_absolute() and '..' not in path.parts and path.parts[0] == 'package', item.name
            assert item.isfile(), f'non-file entry: {item.name}'
            rel = PurePosixPath(*path.parts[1:])
            name = str(rel)
            assert name not in seen, f'duplicate: {name}'
            seen.add(name)
            allow = name in allowed_single or (len(rel.parts)==2 and rel.parts[0]=='src' and rel.suffix in ('.js','.py')) or (len(rel.parts)==2 and rel.parts[0]=='docs' and rel.suffix=='.md')
            assert allow, f'not whitelisted: {name}'
            data = tar.extractfile(item).read()
            original = PLUGIN.joinpath(*rel.parts)
            assert original.is_file() and not original.is_symlink(), name
            assert data == original.read_bytes(), f'archive/source mismatch: {name}'
            assert digest(data) == baseline[original.relative_to(REPO).as_posix()]['sha256'], f'archive/baseline mismatch: {name}'
            manifest.append({'file': name,'size': len(data),'sha256': digest(data)})
    required = {'src/session-root-adapter.js','src/session-root-store.js','src/session-root-service.js','src/session-delivery.js','src/command-message-store.js','src/command-message-service.js','src/session-link-tools.js','src/session-link-runtime.js','src/index.js','lib/client.js','package.json','README.md','LICENSE','cordis.patch.yml'}
    required |= {p.relative_to(PLUGIN).as_posix() for p in (PLUGIN/'src').glob('*.py')}
    required |= {p.relative_to(PLUGIN).as_posix() for p in (PLUGIN/'docs').glob('*.md')}
    assert required <= seen, f'missing: {required-seen}'
    expected_files = allowed_single | {p.relative_to(PLUGIN).as_posix() for p in (PLUGIN/'src').iterdir() if p.suffix in ('.js','.py')} | {p.relative_to(PLUGIN).as_posix() for p in (PLUGIN/'docs').glob('*.md')}
    assert seen == expected_files, {'missing':sorted(expected_files-seen),'extra':sorted(seen-expected_files)}
    record = {'archive':str(archive),'sha256':digest(archive.read_bytes()),'size':archive.stat().st_size,'version':'0.5.8-session-link.1','files':sorted(manifest,key=lambda r:r['file']),'allFilesMatchSource':True,'whitelistVerified':True,'extractedOrExecuted':False}
    save('pack-manifest.json',record)
    print(f'package verified: {len(manifest)} files, {record["size"]} bytes, SHA256 {record["sha256"]}')
else:
    raise SystemExit('unknown mode')
