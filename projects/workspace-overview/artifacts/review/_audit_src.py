import os, sys, re, json
sys.stdout.reconfigure(encoding='utf-8')
W = r'D:\技术研发部\agent-team'

def read_lines(rel):
    p = os.path.join(W, rel)
    if not os.path.exists(p):
        return None
    return open(p, encoding='utf-8').read().splitlines()

print('=== A. line counts of cited files ===')
for rel in ['AGENTS.md', 'README.md', 'team.cmd', 'agent_team.py',
            r'protocols\agent-rules.md', r'protocols\task-status.md',
            r'团队指挥台缺陷清单-0.6.0-cockpit.3.md']:
    L = read_lines(rel)
    if L is None:
        print('  %-45s MISSING' % rel); continue
    nonempty = sum(1 for l in L if l.strip())
    print('  %-45s total=%-4d nonempty=%d' % (rel, len(L), nonempty))

print()
print('=== B. agent_team.py:55-105 (project_lock) ===')
L = read_lines('agent_team.py')
for i in range(54, min(105, len(L))):
    print('  %4d| %s' % (i+1, L[i]))

print()
print('=== C. agent_team.py:119-126 (artifact_path) ===')
for i in range(118, min(127, len(L))):
    print('  %4d| %s' % (i+1, L[i]))

print()
print('=== D. agent_team.py:366-474 (cmd_* task functions) ===')
for i in range(365, min(474, len(L))):
    print('  %4d| %s' % (i+1, L[i]))

print()
print('=== E. agent_team.py:474-538 (finish-project, prompt, main, lock wrap) ===')
for i in range(473, min(538, len(L))):
    print('  %4d| %s' % (i+1, L[i]))

print()
print('=== F. agent_team.py:1-54 (header, VALID_STATUSES) ===')
for i in range(0, min(54, len(L))):
    print('  %4d| %s' % (i+1, L[i]))
