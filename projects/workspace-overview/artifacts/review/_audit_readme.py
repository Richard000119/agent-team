import os, sys, re
sys.stdout.reconfigure(encoding='utf-8')
W = r'D:\技术研发部\agent-team'
def rd(rel):
    p = os.path.join(W, rel)
    return open(p, encoding='utf-8').read().splitlines()

print('=== Appendix self-check table claims vs reality ===')
claims = [
    ('protocols/agent-rules.md', 26),
    ('protocols/task-status.md', 25),
    ('AGENTS.md', 25),
    ('README.md', 291),
    ('team.cmd', 22),
    ('agent_team.py', 538),
    ('团队指挥台缺陷清单-0.6.0-cockpit.3.md', 506),
]
for rel, claimed in claims:
    L = rd(rel)
    ne = sum(1 for l in L if l.strip())
    flag = 'OK' if len(L) == claimed else 'MISMATCH'
    print('  %-45s claimed=%-4d actual_total=%-4d nonempty=%-4d %s' % (rel, claimed, len(L), ne, flag))

print()
print('=== agent_team.py subcommand count from build_parser ===')
L = rd('agent_team.py')
seg = '\n'.join(L[496:513])
subs = re.findall(r'sub\.add_parser\("([^"]+)"\)', seg)
print('  subcommands(%d): %s' % (len(subs), ', '.join(subs)))

print()
print('=== README.md cited lines ===')
R = rd('README.md')
def show(label, a, b):
    print('  -- %s (lines %d-%d) --' % (label, a, b))
    for i in range(a-1, min(b, len(R))):
        print('    %4d| %s' % (i+1, R[i]))
show('README 4', 4, 4)
show('README 6-11', 6, 11)
show('README 13', 13, 13)
show('README 17-27', 17, 27)
show('README 135', 135, 135)
show('README 141', 141, 141)
show('README 148', 148, 148)
show('README 209-216', 209, 216)
show('README 237-240', 237, 240)
show('README 262-280', 262, 280)

print()
print('=== protocols/task-status.md 16-25 ===')
T = rd(r'protocols\task-status.md')
for i in range(15, min(25, len(T))):
    print('  %4d| %s' % (i+1, T[i]))

print()
print('=== protocols/agent-rules.md:3-9, 14, 22 ===')
A = rd(r'protocols\agent-rules.md')
for i in range(2, 9):
    print('  %4d| %s' % (i+1, A[i]))
for ln in (14, 22):
    print('  %4d| %s' % (ln, A[ln-1]))
