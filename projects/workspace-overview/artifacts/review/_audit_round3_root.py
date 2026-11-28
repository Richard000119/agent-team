import os, sys, subprocess, json
sys.stdout.reconfigure(encoding='utf-8')
art = r'D:\技术研发部\agent-team\projects\workbench-next\artifacts'

print('=== Real cause: WHICH directories does PowerShell fail to descend into? ===')
ps = r'''
$art = "D:\技术研发部\agent-team\projects\workbench-next\artifacts"
$seen = @{}
Get-ChildItem -LiteralPath $art -Recurse -Force -ErrorAction SilentlyContinue | ForEach-Object {
  if ($_.PSIsContainer) { $seen["DIR:" + $_.FullName] = 1 } else { $seen["FILE:" + $_.FullName] = 1 }
}
($seen.Keys) -join "`n"
'''
out = subprocess.run(['powershell', '-NoProfile', '-Command', ps], capture_output=True, text=True, encoding='utf-8', errors='replace')
lines = [l for l in out.stdout.splitlines() if l.strip()]
ps_seen = set()
for l in lines:
    ps_seen.add(os.path.normcase(l))

py_dirs = []
for dp, d, f in os.walk(art):
    py_dirs.append(os.path.normcase(dp))
py_dirset = set(py_dirs)
ps_dirs = {x[4:] for x in ps_seen if x.startswith('DIR:')}

print('  python dirs=%d  powershell dirs=%d' % (len(py_dirset), len(ps_dirs)))
not_descended = py_dirset - ps_dirs
print('  python dirs PowerShell did NOT list = %d' % len(not_descended))

# The boundary: which dirs ARE seen, and their max depth/length
def depth(p):
    return p.count(os.sep)
ps_sorted = sorted(ps_dirs, key=lambda p: (depth(p), len(p)))
print('  deepest powershell-seen dir depth = %d' % max((depth(p) for p in ps_dirs), default=-1))
print('  max depth in python tree         = %d' % max((depth(p) for p in py_dirset), default=-1))

print()
print('  === Sample of a dir PowerShell DID see vs one it did NOT ===')
if ps_dirs:
    s = max(ps_dirs, key=lambda p: (depth(p), len(p)))
    print('    SEEN    len=%-4d depth=%-3d %s' % (len(s), depth(s), s.replace(art, '...')[:110]))
if not_descended:
    n = min(not_descended, key=lambda p: (depth(p), len(p)))
    print('    NOTSEEN len=%-4d depth=%-3d %s' % (len(n), depth(n), n.replace(art, '...')[:110]))

print()
print('  === Are the un-descended dirs SYMLINKS / reparse points? ===')
import stat
cnt = 0
for p in sorted(not_descended, key=lambda p: (depth(p), len(p)))[:6]:
    try:
        st = os.lstat(p)
        islink = os.path.islink(p)
        print('    %-70s islink=%s mode=%o' % (p.replace(art, '...')[:70], islink, st.st_mode))
        cnt += 1
    except OSError as e:
        print('    ERR %s' % e)

print()
print('  === Check: how many py dirs are symlinks/reparse points at all? ===')
links = 0
for dp, d, f in os.walk(art):
    for x in d:
        p = os.path.join(dp, x)
        try:
            if os.path.islink(p):
                links += 1
        except OSError:
            pass
print('    symlink dirs found by os.walk (followlinks default False) = %d' % links)

print()
print('  === Decisive test: does PowerShell see fewer because it stops at a FAILED dir? ===')
print('  Re-run PS with -ErrorAction Continue and capture the error stream ===')
ps2 = r'''
$art = "D:\技术研发部\agent-team\projects\workbench-next\artifacts"
$e = @()
Get-ChildItem -LiteralPath $art -Recurse -Force -ErrorVariable +e -ErrorAction SilentlyContinue | Out-Null
$e | ForEach-Object { $_.ToString() } | Select-Object -First 6
'''
o2 = subprocess.run(['powershell', '-NoProfile', '-Command', ps2], capture_output=True, text=True, encoding='utf-8', errors='replace')
print('  PS error stream (first lines):')
for l in o2.stdout.splitlines()[:8]:
    print('    %s' % l[:190])
if not o2.stdout.strip():
    print('    (empty)')
