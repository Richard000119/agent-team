import sqlite3, os, json, sys
repo, out_path = sys.argv[1], sys.argv[2]
p = os.path.join(repo, '.agent-team-workbench-p0', 'p0.sqlite3')
uri = 'file:' + os.path.abspath(p).replace('\\', '/') + '?mode=ro&immutable=1'
c = sqlite3.connect(uri, uri=True)
out = {}
for t in ['bindings', 'identities', 'confirmations', 'drafts', 'references_store', 'confirmation_events', 'draft_versions', 'requests']:
    cur = c.execute('select * from ' + t)
    cols = [d[0] for d in cur.description]
    rows = [list(r) for r in cur.fetchall()]
    out[t] = {'columns': cols, 'rows': rows, 'rowCount': len(rows)}
with open(out_path, 'w', encoding='utf-8') as f:
    json.dump(out, f, sort_keys=True, ensure_ascii=False)
c.close()
