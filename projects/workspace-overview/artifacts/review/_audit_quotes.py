import os, sys, re
sys.stdout.reconfigure(encoding='utf-8')
W = r'D:\技术研发部\agent-team'
def rd(rel):
    p = os.path.join(W, rel)
    if not os.path.exists(p):
        return None
    return open(p, encoding='utf-8').read()

def find(rel, needle, label=''):
    t = rd(rel)
    if t is None:
        print('  [MISSING FILE] %s' % rel); return
    lines = t.splitlines()
    hits = [(i+1, l.strip()) for i, l in enumerate(lines) if needle in l]
    print('  [%s] %s  <- needle=%r' % ('HIT' if hits else 'NOHIT', rel, needle))
    for n, l in hits[:4]:
        print('      L%d: %s' % (n, l[:250]))
    if not hits:
        print('      (no matching line)')

print('=== 5.1 defect list section headings / D-01,D-02,D-06 ===')
dl = '团队指挥台缺陷清单-0.6.0-cockpit.3.md'
t = rd(dl)
print('  header lines 1-14:')
for i, l in enumerate(t.splitlines()[:14], 1):
    print('    %4d| %s' % (i, l))
print()
for n in ['## 六', '## 八', '未取证', 'P0', 'P1', 'P2', 'P3']:
    hits = [(i+1, l.strip()) for i, l in enumerate(t.splitlines()) if n in l]
    print('  %-8s hits: %s' % (n, [(n2, l2[:80]) for n2, l2 in hits[:3]]))
print()
find(dl, 'D-01')
find(dl, 'D-02')
find(dl, 'D-06')

print()
print('=== 5.3 session-link-review final.md ===')
f = rd(r'projects\session-link-review\reports\final.md')
if f is None:
    print('  MISSING')
else:
    for i, l in enumerate(f.splitlines(), 1):
        s = l.strip()
        if any(k in s for k in ['未核实', '双向闭环', '06:10:58', '14:10:58', '757080', '16 次', '16次', 'AC4', '冻结', '重跑']):
            print('    %4d| %s' % (i, s[:260]))

print()
print('=== 5.4 workbench-acceptance current-progress.md ===')
f = rd(r'projects\workbench-acceptance\reports\current-progress.md')
if f:
    for i, l in enumerate(f.splitlines(), 1):
        s = l.strip()
        if any(k in s for k in ['48 个任务', '39', '2.6%', '阶段']):
            print('    %4d| %s' % (i, s[:260]))

print()
print('=== 5.4 what-to-do-now.md ===')
f = rd(r'projects\workbench-acceptance\reports\what-to-do-now.md')
if f:
    for i, l in enumerate(f.splitlines(), 1):
        s = l.strip()
        if any(k in s for k in ['浏览器', 'management.json', 'tasks.json', 'archived', '业务验收', 'model', '模型分派']):
            print('    %4d| %s' % (i, s[:240]))

print()
print('=== 5.5 workbench-install-052 block_reason ===')
import json
tj = json.load(open(os.path.join(W, r'projects\workbench-install-052\tasks.json'), encoding='utf-8'))
for t2 in tj['tasks']:
    if t2['id'] == 'V08-INSTALL-002':
        print('    status=%s' % t2['status'])
        print('    block_reason=%s' % (t2.get('block_reason') or '')[:400])
for t2 in tj['tasks']:
    print('    %-18s %s' % (t2['id'], t2['status']))

print()
print('=== 5.6 workbench-next engineering.md / commander-supervision.md ===')
f = rd(r'projects\workbench-next\reports\engineering.md')
if f:
    for i, l in enumerate(f.splitlines(), 1):
        s = l.strip()
        if 'active' in s and ('workbench-next' in s or '仍' in s):
            print('    [eng] %4d| %s' % (i, s[:240]))
f = rd(r'projects\workbench-next\reports\remaining-work\commander-supervision.md')
if f:
    for i, l in enumerate(f.splitlines(), 1):
        s = l.strip()
        if any(k in s for k in ['Escape', '016', 'EPERM', 'rmSync', 'TMP']):
            print('    [cmd] %4d| %s' % (i, s[:240]))

print()
print('=== 5.7 README section 8/9 ===')
R = rd('README.md').splitlines()
print('  lines 241-291:')
for i in range(240, min(291, len(R))):
    print('    %4d| %s' % (i+1, R[i][:230]))
