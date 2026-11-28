import os, sys
sys.stdout.reconfigure(encoding='utf-8')
W = r'D:\技术研发部\agent-team'
P = os.path.join(W, 'projects')
wn = os.path.join(P, 'workbench-next')

def rf(root):
    n = 0
    for dp, d, f in os.walk(root):
        n += len(f)
    return n

def red(root):
    n = 0
    for dp, d, f in os.walk(root):
        n += len(d) + len(f)
    return n

print('=== Search for what caliber yields 7386 / 9102 / 10125 / 14084 ===')
art = os.path.join(wn, 'artifacts')
cands = {
    'artifacts recursive_files': rf(art),
    'artifacts recursive_entries_incl_dirs': red(art),
    'workbench-next whole recursive_files': rf(wn),
    'projects/ whole recursive_files': rf(P),
}
for k, v in cands.items():
    print('  %-45s = %d' % (k, v))
print('  TARGETS: 7386 (artifacts rf), 9102 (artifacts rf+dirs), 10125 (proj rf), 14084 (projects/ tree rf)')

print()
print('=== per-direct-child breakdown of workbench-next/artifacts ===')
rows = []
for name in sorted(os.listdir(art)):
    full = os.path.join(art, name)
    if os.path.isdir(full):
        rows.append((rf(full), red(full), name, 'DIR'))
    else:
        rows.append((1, 1, name, 'FILE'))
for f, e, n, k in sorted(rows, reverse=True):
    print('  %-10s files=%-8d entries=%-8d %s' % (k, f, e, n))

print()
print('=== cumulative sums (looking for a natural cutoff == 7386 / 9102) ===')
cum = 0; cumE = 0
for f, e, n, k in sorted(rows, reverse=True):
    cum += f; cumE += e
    print('  cum_files=%-8d cum_entries=%-8d  (+ %s %s)' % (cum, cumE, k, n[:50]))

print()
print('=== workbench-next/reports breakdown ===')
rep = os.path.join(wn, 'reports')
for name in sorted(os.listdir(rep)):
    full = os.path.join(rep, name)
    if os.path.isdir(full):
        print('  DIR  %-40s files=%-8d entries=%d' % (name, rf(full), red(full)))
    else:
        print('  FILE %-40s files=1' % name)

print()
print('=== workbench-next/artifacts subdir file types (sample WB-NEXT-016) ===')
w16 = os.path.join(art, 'WB-NEXT-016')
if os.path.isdir(w16):
    print('  WB-NEXT-016 files=%d entries=%d' % (rf(w16), red(w16)))
    subs = sorted(os.listdir(w16))
    print('  children=%d' % len(subs))
    for s in subs[:12]:
        p = os.path.join(w16, s)
        print('    %-46s %s files=%d' % (s[:46], 'DIR ' if os.path.isdir(p) else 'FILE', rf(p) if os.path.isdir(p) else 1))
