import os, sys, json
sys.stdout.reconfigure(encoding='utf-8')
W = r'D:\技术研发部\agent-team'
P = os.path.join(W, 'projects')

print('=== A. doc claims about artifact/report counts vs reality ===')
# Doc claims (from WORKSPACE-OVERVIEW.md section 2, "关键产物" column):
claims = [
    ('workbench-live-readonly', 'artifacts 共 42 项', 42, 'artifacts'),
    ('workbench-next', '共 56 项 artifacts', 56, 'artifacts'),
    ('workbench-p0', 'artifacts 161 项 / reports 136 份', 161, 'artifacts'),
    ('workbench-p0', 'reports 136 份', 136, 'reports'),
]
def top_entries(d):
    # count immediate child entries (dirs+files) -> what the collect script counted
    return len(os.listdir(d)) if os.path.isdir(d) else -1
def top_files(d):
    return sum(len(fs) for _, _, fs in os.walk(d)) if os.path.isdir(d) else -1

for slug, label, expect, kind in claims:
    d = os.path.join(P, slug, kind)
    e = top_entries(d)
    f = top_files(d)
    print('  %-24s %-28s claimed=%-5d immediate_entries=%-6d recursive_files=%-6d' % (slug, label, expect, e, f))

print()
print('=== B. workbench-acceptance reports count claim (13 份) ===')
d = os.path.join(P, 'workbench-acceptance', 'reports')
print('  immediate_entries=%d recursive_files=%d' % (top_entries(d), top_files(d)))

print()
print('=== C. session-link-review artifacts entries (collect said 31 entries) ===')
d = os.path.join(P, 'session-link-review', 'artifacts')
print('  immediate_entries=%d recursive_files=%d' % (top_entries(d), top_files(d)))

print()
print('=== D. .agent-team.lock presence per project ===')
locks = []
for s in sorted(os.listdir(P)):
    lp = os.path.join(P, s, '.agent-team.lock')
    locks.append((s, os.path.exists(lp)))
for s, ok in locks:
    print('  %-24s lock=%s' % (s, ok))
print('  total with lock: %d / %d' % (sum(1 for _, o in locks if o), len(locks)))

print()
print('=== E. root-level .agent-team-* dirs (doc 3.2) ===')
for d in sorted(os.listdir(W)):
    if d.startswith('.agent-team'):
        full = os.path.join(W, d)
        if os.path.isdir(full):
            print('  DIR  %-34s entries=%s' % (d, os.listdir(full)))
        else:
            print('  FILE %-34s size=%d' % (d, os.path.getsize(full)))

print()
print('=== F. workspace-overview reports dir (doc claims 0 files) ===')
d = os.path.join(P, 'workspace-overview', 'reports')
print('  exists=%s immediate_entries=%s recursive_files=%s' % (os.path.isdir(d), top_entries(d), top_files(d)))
for s in ['todo-api', 'ui-004', 'workbench-install-052']:
    d = os.path.join(P, s, 'reports')
    print('  %-24s reports exists=%s files=%s' % (s, os.path.isdir(d), top_files(d)))
    d2 = os.path.join(P, s, 'artifacts')
    print('  %-24s artifacts exists=%s files=%s' % (s, os.path.isdir(d2), top_files(d2)))

print()
print('=== G. session-link-review goal.md first line (doc row1 goal) ===')
g = os.path.join(P, 'session-link-review', 'goal.md')
print('  exists=%s' % os.path.exists(g))
if os.path.exists(g):
    print('  first non-empty: %s' % [l for l in open(g, encoding='utf-8').read().splitlines() if l.strip()][:2])

print()
print('=== H. ui-004 task ids/statuses (doc row 4) ===')
tj = json.load(open(os.path.join(P, 'ui-004', 'tasks.json'), encoding='utf-8'))
for t in tj['tasks']:
    print('  %-14s %-12s assignee=%s' % (t['id'], t['status'], t.get('assignee')))

print()
print('=== I. workbench-next task ids/statuses (doc row 8) ===')
tj = json.load(open(os.path.join(P, 'workbench-next', 'tasks.json'), encoding='utf-8'))
from collections import Counter
c = Counter(t['status'] for t in tj['tasks'])
print('  total=%d %s' % (len(tj['tasks']), dict(c)))
for t in tj['tasks']:
    if t['status'] != 'completed':
        print('    %-16s %-12s assignee=%s' % (t['id'], t['status'], t.get('assignee')))
