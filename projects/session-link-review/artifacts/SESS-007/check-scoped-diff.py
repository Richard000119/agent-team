import json
import subprocess
from pathlib import Path

repo = Path(__file__).resolve().parents[4]
out = Path(__file__).resolve().parent
tracked = ['plugin/dsh-agent-team/src/index.js','plugin/dsh-agent-team/src/client.js','plugin/dsh-agent-team/lib/client.js','plugin/dsh-agent-team/package.json','plugin/dsh-agent-team/README.md','plugin/dsh-agent-team/test/evidence-index.test.js','plugin/dsh-agent-team/test/model-dispatch-api.test.js','tests/test_plugin_bridge.py']
result = subprocess.run(['git','diff','--check','--',*tracked],cwd=repo,capture_output=True)
assert result.returncode == 0, result.stdout + result.stderr
new = subprocess.check_output(['git','ls-files','--others','--exclude-standard','--','plugin/dsh-agent-team/src','plugin/dsh-agent-team/test','plugin/dsh-agent-team/docs'],cwd=repo).decode().splitlines()
checks = []
for name in new:
    result = subprocess.run(['git','diff','--no-index','--check','--','/dev/null',name],cwd=repo,capture_output=True)
    # --no-index implies --exit-code: new content gives 1 even without warnings.
    assert result.returncode in (0,1) and not result.stdout and not result.stderr, (name,result.returncode,result.stdout,result.stderr)
    checks.append({'file':name,'exit':result.returncode,'whitespaceDiagnostics':False})
(out/'diff-check-details.json').write_text(json.dumps({'trackedExit':0,'trackedScope':tracked,'untracked':checks},ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(f'tracked scoped check passed; {len(checks)} untracked scoped files have no whitespace diagnostics')
