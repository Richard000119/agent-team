import os, sys, time, json
sys.stdout.reconfigure(encoding='utf-8')
W = r'D:\技术研发部\agent-team'
P = os.path.join(W, 'projects')
art = os.path.join(P, 'workbench-next', 'artifacts')

def rf(root):
    n = 0
    for dp, d, f in os.walk(root):
        n += len(f)
    return n

print('=== Is the tree still GROWING? (two samples, 6s apart) ===')
a1 = rf(art)
print('  sample1 workbench-next/artifacts recursive_files = %d  @ %s' % (a1, time.strftime('%H:%M:%S')))
time.sleep(6)
a2 = rf(art)
print('  sample2 workbench-next/artifacts recursive_files = %d  @ %s' % (a2, time.strftime('%H:%M:%S')))
print('  delta over 6s = %+d' % (a2 - a1))

print()
print('=== Newest files in workbench-next/artifacts (by mtime, top 15) ===')
items = []
for dp, d, f in os.walk(art):
    for x in f:
        p = os.path.join(dp, x)
        try:
            items.append((os.path.getmtime(p), p))
        except OSError:
            pass
items.sort(reverse=True)
for mt, p in items[:15]:
    print('  %s  %s' % (time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(mt)), p.replace(art, '...')[:110]))

print()
print('=== Files modified in the last 30 minutes (in-flight writes) ===')
now = time.time()
recent = [(mt, p) for mt, p in items if now - mt < 1800]
print('  count_last_30min = %d' % len(recent))
for mt, p in recent[:10]:
    print('    %s %s' % (time.strftime('%H:%M:%S', time.localtime(mt)), p.replace(art, '...')[:100]))

print()
print('=== Direct children of artifacts: count dirs vs files (56 total) ===')
names = sorted(os.listdir(art))
dirs = [n for n in names if os.path.isdir(os.path.join(art, n))]
files = [n for n in names if not os.path.isdir(os.path.join(art, n))]
print('  direct children=%d  dirs=%d  files=%d' % (len(names), len(dirs), len(files)))

print()
print('=== KEY: could 7386 be the count at an EARLIER moment? ===')
print('  Now = %d. For 7386 to have been correct earlier, %d files would have to have' % (a1, a1 - 7386))
print('  appeared since. Growth in workbench-next (WB-NEXT-016 in_progress) is plausible.')
print('  Evidence: newest file mtimes above; any file newer than the executor snapshot')
print('  would have been absent from their count.')
cut = now - 1800
newer = [p for mt, p in items if mt > cut]
print('  files modified in last 30 min = %d  -> if >%d, their count was taken before those existed' % (len(newer), a1 - 7386))
