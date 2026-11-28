import os, sys, time
sys.stdout.reconfigure(encoding='utf-8')
W = r'D:\技术研发部\agent-team'
P = os.path.join(W, 'projects')
wn = os.path.join(P, 'workbench-next')

def walk_counts(root):
    """Return (recursive_files, recursive_entries_incl_dirs) for root."""
    nf = 0; ne = 0
    for dirpath, dirs, files in os.walk(root):
        ne += len(dirs) + len(files)
        nf += len(files)
    return nf, ne

print('=== CALIBER MEASUREMENTS (workbench-next) ===')
t0 = time.time()
for label, root in [
    ('workbench-next/artifacts', os.path.join(wn, 'artifacts')),
    ('workbench-next/reports',   os.path.join(wn, 'reports')),
    ('workbench-next (whole)',   wn),
    ('projects/ (whole tree)',   P),
]:
    nf, ne = walk_counts(root)
    direct = len(os.listdir(root)) if os.path.isdir(root) else -1
    print('  %-28s recursive_files=%-8d recursive_entries_incl_dirs=%-8d direct_children=%d' % (label, nf, ne, direct))
print('  elapsed=%.1fs' % (time.time()-t0))

print()
print('=== same numbers for the other slugs the doc cites ===')
for slug in ['workbench-live-readonly', 'workbench-p0', 'workbench-acceptance', 'session-link-review']:
    for kind in ['artifacts', 'reports']:
        root = os.path.join(P, slug, kind)
        if not os.path.isdir(root):
            continue
        nf, ne = walk_counts(root)
        print('  %-24s %-10s recursive_files=%-6d direct_children=%d' % (slug, kind, nf, len(os.listdir(root))))

print()
print('=== live task distribution (verifies doc L39 snapshot claim) ===')
import json
from collections import Counter
tot = Counter(); slugs = sorted(d for d in os.listdir(P) if os.path.isdir(os.path.join(P, d)))
for s in slugs:
    tj = os.path.join(P, s, 'tasks.json')
    if os.path.exists(tj):
        data = json.load(open(tj, encoding='utf-8'))
        for t in data.get('tasks', []):
            tot[t.get('status')] += 1
print('  slug_count=%d task_total=%d %s' % (len(slugs), sum(tot.values()), dict(tot)))

print()
print('=== workspace-overview events.jsonl (doc L58 claims) ===')
ev = os.path.join(P, 'workspace-overview', 'events.jsonl')
lines = [l for l in open(ev, encoding='utf-8').read().splitlines() if l.strip()]
for l in lines:
    print('  %s' % l[:170])
print('  total_events=%d' % len(lines))
