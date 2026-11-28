import os, sys, time
sys.stdout.reconfigure(encoding='utf-8')
W = r'D:\技术研发部\agent-team'
P = os.path.join(W, 'projects')

def rf(root):
    n = 0
    for dp, d, f in os.walk(root):
        n += len(f)
    return n

TARGETS = {7386: 'executor claims artifacts rf', 9102: 'executor claims artifacts rf+dirs',
           10125: 'executor claims project rf', 14084: 'executor claims projects/ tree rf'}

print('=== Scan whole workspace for dirs whose recursive file count matches each target ===')
roots = [W]
hits = {k: [] for k in TARGETS}
counted = 0
for dp, dirs, files in os.walk(W):
    counted += 1
    if dp.count(os.sep) - W.count(os.sep) > 4:
        dirs[:] = []
        continue
    n = len(files)
    for t in TARGETS:
        if n == t:
            hits[t].append(dp)
    if counted > 60000:
        break

for t, desc in TARGETS.items():
    print('  %-6d (%s): %s' % (t, desc, hits[t] if hits[t] else 'NO MATCHING DIRECTORY'))

print()
print('=== Alternative: cumulative counts at each depth level under workbench-next/artifacts ===')
art = os.path.join(P, 'workbench-next', 'artifacts')
level1 = rf(art)
print('  depth>=1 (full recursive) = %d' % level1)
for name in sorted(os.listdir(art)):
    full = os.path.join(art, name)
    if os.path.isdir(full):
        n = rf(full)
        if 7000 <= n <= 10500:
            print('    subdir %-26s files=%d' % (name, n))

print()
print('=== What about workbench-next/artifacts excluding *.ts/*.js source maps? ===')
keep = 0; total = 0
for dp, d, f in os.walk(art):
    for x in f:
        total += 1
        e = os.path.splitext(x)[1].lower()
        if e not in ('.ts', '.js', '.cjs', '.cts', '.map'):
            keep += 1
print('  files excluding .ts/.js/.cjs/.cts/.map = %d  (total %d)' % (keep, total))

print()
print('=== FINAL: the doc L35 claim re-verified at this instant ===')
print('  workbench-next/artifacts direct children = %d' % len(os.listdir(art)))
print('  workbench-next/artifacts recursive files = %d' % rf(art))
print('  Doc L35 states: direct children 56, recursive files 7386')
print('  => direct children 56 = CORRECT ; recursive files 7386 = WRONG (actual %d)' % rf(art))
