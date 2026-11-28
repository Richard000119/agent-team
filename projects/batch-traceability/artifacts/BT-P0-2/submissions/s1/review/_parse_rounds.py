import re, io, sys, os, json
sys.stdout.reconfigure(encoding='utf-8')
log = r'D:\技术研发部\agent-team\projects\batch-traceability\artifacts\BT-P0-2\submissions\s1\review\batch-tests-3rounds.log'
raw = open(log, encoding='utf-8', errors='replace').read()

rounds = re.split(r'===== ROUND (\d+) =====', raw)
# rounds = ['', '1', body1, '2', body2, '3', body3]
summary = []
for i in range(1, len(rounds), 2):
    n = rounds[i]; body = rounds[i+1]
    def g(pat):
        m = re.search(pat, body)
        return m.group(1) if m else None
    tests = g(r'#\s*tests\s+(\d+)')
    p = g(r'#\s*pass\s+(\d+)')
    f = g(r'#\s*fail\s+(\d+)')
    sk = g(r'#\s*skipped\s+(\d+)')
    c = g(r'#\s*cancelled\s+(\d+)')
    dur = g(r'#\s*duration_ms\s+([\d.]+)')
    summary.append(dict(round=int(n), tests=int(tests) if tests else None, passed=int(p) if p else None,
                        failed=int(f) if f else None, skipped=int(sk) if sk else None,
                        cancelled=int(c) if c else None, duration_ms=dur))
    print('ROUND %s: tests=%s pass=%s fail=%s skipped=%s cancelled=%s' % (n, tests, p, f, sk, c))

print()
print('=== consistency across rounds ===')
sigs = {(s['tests'], s['passed'], s['failed']) for s in summary}
print('  distinct (tests,pass,fail) signatures = %d -> %s' % (len(sigs), sigs))
print('  STABLE (all rounds identical) = %s' % (len(sigs) == 1))

print()
print('=== failing test names per round ===')
for i in range(1, len(rounds), 2):
    n = rounds[i]; body = rounds[i+1]
    fails = re.findall(r'not ok \d+ - (.+)', body)
    print('  ROUND %s failures (%d):' % (n, len(fails)))
    for x in fails:
        print('      - %s' % x.strip())

print()
print('=== non-ASCII sanity: was the log mojibake or real UTF-8? ===')
m = re.search(r'not ok \d+ - ([^\n]+)', raw)
if m:
    print('  sample failure name repr: %r' % m.group(1)[:120])
