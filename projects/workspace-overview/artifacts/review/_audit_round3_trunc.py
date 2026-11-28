import os, sys, subprocess, json
sys.stdout.reconfigure(encoding='utf-8')
art = r'D:\技术研发部\agent-team\projects\workbench-next\artifacts'

print('=== Correlate: dirs PowerShell could not reach vs path depth/length ===')
ps = r'''
$art = "D:\技术研发部\agent-team\projects\workbench-next\artifacts"
$all = Get-ChildItem -LiteralPath $art -Recurse -Force -ErrorAction SilentlyContinue
$all | ForEach-Object { $_.FullName } | ConvertTo-Json -Compress
'''
out = subprocess.run(['powershell', '-NoProfile', '-Command', ps], capture_output=True, text=True, encoding='utf-8', errors='replace')
try:
    names = json.loads(out.stdout)
    if isinstance(names, str):
        names = [names]
except Exception as e:
    names = None
    print('  (could not parse PS output: %s)' % e)

if names:
    ps_set = set(os.path.normcase(n) for n in names)
    print('  PowerShell total entries = %d' % len(ps_set))

    py_entries = set()
    for dp, d, f in os.walk(art):
        for x in f:
            py_entries.add(os.path.normcase(os.path.join(dp, x)))
        for x in d:
            py_entries.add(os.path.normcase(os.path.join(dp, x)))
    print('  Python os.walk total entries (files+dirs) = %d' % len(py_entries))

    missing = py_entries - ps_set
    print('  entries Python sees but PowerShell does NOT = %d' % len(missing))

    lens = sorted(len(p) for p in missing)
    if lens:
        print('  missing-path length: min=%d max=%d median=%d' % (lens[0], lens[-1], lens[len(lens)//2]))
        print('  ALL missing have len >= 260 ? %s' % all(l >= 260 for l in lens))
        below = [l for l in lens if l < 260]
        print('  missing entries with len < 260 = %d' % len(below))
        print()
        print('  sample missing (longest first):')
        for p in sorted(missing, key=len, reverse=True)[:3]:
            print('    len=%d  %s' % (len(p), p.replace(art, '...')[:120]))
        print('  sample missing (shortest first):')
        for p in sorted(missing, key=len)[:3]:
            print('    len=%d  %s' % (len(p), p.replace(art, '...')[:120]))

    print()
    present_lens = sorted(len(p) for p in (ps_set & py_entries))
    print('  entries BOTH see: count=%d  max_len=%d' % (len(present_lens), present_lens[-1] if present_lens else -1))
    print('  => PowerShell cut-off appears at len ~ %d' % (present_lens[-1] if present_lens else -1))
