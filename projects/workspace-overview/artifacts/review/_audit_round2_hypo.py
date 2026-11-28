import os, sys
sys.stdout.reconfigure(encoding='utf-8')
W = r'D:\技术研发部\agent-team'
P = os.path.join(W, 'projects')
wn = os.path.join(P, 'workbench-next')
art = os.path.join(wn, 'artifacts')

def rf(root):
    n = 0
    for dp, d, f in os.walk(root):
        n += len(f)
    return n

print('=== Hypothesis tests for the executor numbers 7386 / 9102 / 10125 / 14084 ===')
print('  MEASURED (this reviewer, reproducible):')
print('    workbench-next/artifacts  recursive_files      = %d' % rf(art))
print('    workbench-next/reports    recursive_files      = %d' % rf(os.path.join(wn, 'reports')))
print('    workbench-next (whole)    recursive_files      = %d' % rf(wn))
print('    projects/ (whole tree)    recursive_files      = %d' % rf(P))
print()

print('=== Test: does 25306 - 7386 = 17920 point at a single excluded subtree? ===')
for name in sorted(os.listdir(art)):
    full = os.path.join(art, name)
    if os.path.isdir(full):
        n = rf(full)
        if n > 5000:
            print('    %-20s files=%d   (25306-%d = %d)  <-- EXCLUDED-WOULD-GIVE-7386? %s'
                  % (name, n, n, 25306 - n, 'YES' if 25306 - n == 7386 else 'no'))
print()

print('=== Test: maybe the executor walked with followlinks=False and a pruned dir ===')
# Hypothesis: 7386 == artifacts recursive files EXCLUDING WB-NEXT-014 and WB-NEXT-011
excl = ['WB-NEXT-014', 'WB-NEXT-011']
tot = 0
for name in sorted(os.listdir(art)):
    if name in excl:
        continue
    full = os.path.join(art, name)
    tot += rf(full) if os.path.isdir(full) else 1
print('    artifacts rf excluding %s = %d' % (excl, tot))

# Hypothesis: 7386 == artifacts rf counting only *.md
md = 0
allf = 0
exts = {}
for dp, d, f in os.walk(art):
    for x in f:
        allf += 1
        e = os.path.splitext(x)[1].lower() or '<none>'
        exts[e] = exts.get(e, 0) + 1
        if e == '.md':
            md += 1
print('    artifacts *.md only          = %d' % md)
print('    artifacts all files          = %d' % allf)
print('    top extensions: %s' % sorted(exts.items(), key=lambda kv: -kv[1])[:8])
print()

print('=== Test: 14084 / 10125 -- maybe measured on a subset of projects/ ? ===')
tot_all = 0
rows = []
for s in sorted(d for d in os.listdir(P) if os.path.isdir(os.path.join(P, d))):
    n = rf(os.path.join(P, s))
    tot_all += n
    rows.append((n, s))
print('    sum over all 16 project dirs  = %d  (matches projects/ tree rf=%d)' % (tot_all, rf(P)))
rows.sort(reverse=True)
print('    top 5: %s' % [(s, n) for n, s in rows[:5]])
print('    excluding workbench-next: %d' % (tot_all - dict((s, n) for n, s in rows)['workbench-next']))
print()

print('=== Test: 10125 == workbench-next/artifacts of a single candidate rc dir? ===')
for name in sorted(os.listdir(art)):
    full = os.path.join(art, name)
    if os.path.isdir(full):
        n = rf(full)
        if 9000 < n < 11000:
            print('    %-24s files=%d  <== MATCHES 10125' % (name, n))
print('    (no per-dir match means 10125 is not a single artifact subtree)')
