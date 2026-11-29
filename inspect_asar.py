import json, os, struct
from pathlib import Path
_local_app_data = Path(os.environ.get('LOCALAPPDATA') or Path.home() / 'AppData' / 'Local')
archive=_local_app_data / 'Programs' / 'DSH Desktop' / 'resources' / 'app.asar'
with archive.open('rb') as f:
    prefix=f.read(16)
    size=struct.unpack('<I',prefix[12:16])[0]
    header=json.loads(f.read(size))
    start=8+struct.unpack('<I',prefix[4:8])[0]
    matches=[]
    def walk(tree, parent=''):
        for name, entry in tree.get('files',{}).items():
            path=parent+'/'+name if parent else name
            if 'files' in entry: walk(entry,path)
            elif any(word in path for word in ['desktop-workbenches','dsh-client-connection','api-subagent','api-sessions','dsh-subagent/lib','dsh-session/lib','plugin-manager','dsh-gateway','dsh-client-sessions','dsh-client-workspaces','dsh-remote','dsh-client-ui-conversation','dsh-api','dsh-cli','dsh-workspace','dsh-typert-protocol','@deepseek-ai/dsh/lib','out/main']) and path.endswith(('.js','.ts','.mjs','.json')):
                matches.append((path,entry))
    walk(header)
    out=Path('plugin-research');out.mkdir(exist_ok=True)
    (out/'index.json').write_text(json.dumps([p for p,e in matches],indent=2),encoding='utf-8')
    for p,e in matches:
        if 'offset' not in e:continue
        f.seek(start+int(e['offset'])); data=f.read(e['size'])
        dest=out/p;dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(data)
    print(len(matches),'research files extracted read-only from archive')
