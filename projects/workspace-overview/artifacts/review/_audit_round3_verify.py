import os, sys
sys.stdout.reconfigure(encoding='utf-8')
art = r'D:\技术研发部\agent-team\projects\workbench-next\artifacts'

def rf(root):
    n = 0
    for dp, d, f in os.walk(root):
        n += len(f)
    return n

print('=== 1. whole-tree os.walk (the agreed caliber) ===')
whole = rf(art)
print('  whole-tree recursive files = %d' % whole)

print()
print('=== 2. per-direct-child os.walk sum (executor caliber) ===')
names = sorted(os.listdir(art))
per = 0
root_files = 0
for n in names:
    p = os.path.join(art, n)
    if os.path.isdir(p):
        per += rf(p)
    else:
        per += 1
        root_files += 1
print('  direct children = %d (dirs=%d, root-level files=%d)' % (len(names), len(names) - root_files, root_files))
print('  per-child sum   = %d' % per)
print('  whole-tree      = %d' % whole)
print('  difference      = %d  (expected 3 = the %d root-level files)' % (whole - per, root_files))

print()
print('=== 3. Is 25,303 reproducible? (per-child sum) ===')
print('  per-child sum == 25303 ? %s' % (per == 25303))
print('  whole-tree    == 25306 ? %s' % (whole == 25306))

print()
print('=== 4. TEST the MAX_PATH 260 truncation hypothesis ===')
print('  Claim: PowerShell Get-ChildItem -Recurse truncates at 260 chars -> 7,386')
print('  A path is "over 260" if len >= 260. Count files under such paths:')
over_files = 0
over_dirs = set()
maxlen = 0
maxpath = None
for dp, d, f in os.walk(art):
    for x in f:
        p = os.path.join(dp, x)
        if len(p) >= 260:
            over_files += 1
            over_dirs.add(dp)
        if len(p) > maxlen:
            maxlen = len(p); maxpath = p
print('    files with path length >= 260 : %d' % over_files)
print('    distinct dirs containing them  : %d' % len(over_dirs))
print('    max path length in tree        : %d' % maxlen)
if maxpath:
    print('    longest path: %s' % maxpath.replace(art, '...')[:150])
print()
print('  If truncation were the cause, the count of files at length >= 260 would')
print('  approximate the shortfall. shortfall = %d - 7386 = %d' % (whole, whole - 7386))
print('  files with path >= 260 chars  = %d   -> %s'
      % (over_files, 'CONSISTENT with truncation' if over_files >= whole - 7386 else 'NOT consistent (too few)'))
print()
print('  Also: how many files have path length >= 260 that os.walk still counted?')
print('    -> os.walk uses the wide-char API and counts them fine; that is why')
print('       os.walk (25306) > Get-ChildItem (7386) on the same tree.')
print()
print('=== 5. sanity: does the difference 25306-7386 = %d relate to long paths? ===' % (whole - 7386))
print('    files at len>=260            = %d' % over_files)
print('    files at len>=240 (near-crit)= %d' % sum(1 for dp, d, f in os.walk(art) for x in f if len(os.path.join(dp, x)) >= 240))
