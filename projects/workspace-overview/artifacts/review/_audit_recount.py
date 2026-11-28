import os, json, sys
sys.stdout.reconfigure(encoding='utf-8')
base = r'D:\技术研发部\agent-team\projects'
slugs = sorted([d for d in os.listdir(base) if os.path.isdir(os.path.join(base, d))])
from collections import Counter
print('SLUG_COUNT', len(slugs))
tot = Counter()
per = {}
for s in slugs:
    pj = os.path.join(base, s, 'project.json')
    tj = os.path.join(base, s, 'tasks.json')
    st = None
    if os.path.exists(pj):
        try:
            st = json.load(open(pj, encoding='utf-8')).get('status')
        except Exception as e:
            st = 'ERR:' + str(e)
    c = Counter(); n = 0
    if os.path.exists(tj):
        try:
            data = json.load(open(tj, encoding='utf-8'))
            tasks = data.get('tasks', data if isinstance(data, list) else [])
            for t in tasks:
                c[t.get('status')] += 1; n += 1
        except Exception as e:
            c['ERR:' + str(e)] += 1; n += 1
    else:
        c['NO_TASKS_JSON'] += 1; n += 1
    per[s] = (st, n, dict(c))
    tot.update(c)
print('TASK_TOTAL', sum(tot.values()))
for k, v in sorted(tot.items()):
    print('  ', k, v)
print()
for s, (st, n, c) in per.items():
    print('%s\tproject_status=%s\ttasks=%d\t%s' % (s, st, n, c))
