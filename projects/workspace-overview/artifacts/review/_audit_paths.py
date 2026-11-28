import os, json, sys
sys.stdout.reconfigure(encoding='utf-8')
W = r'D:\技术研发部\agent-team'
P = os.path.join(W, 'projects')

print('=== 1. workspace-overview task status row 16 ===')
tj = json.load(open(os.path.join(P, 'workspace-overview', 'tasks.json'), encoding='utf-8'))
for t in tj['tasks']:
    print('  id=%s status=%s assignee=%s updated=%s' % (t.get('id'), t.get('status'), t.get('assignee'), t.get('updated_at')))

print()
print('=== 2. events.jsonl last line per slug (all 16) ===')
for s in sorted(os.listdir(P)):
    d = os.path.join(P, s)
    if not os.path.isdir(d):
        continue
    ev = os.path.join(d, 'events.jsonl')
    if os.path.exists(ev):
        lines = [l for l in open(ev, encoding='utf-8').read().splitlines() if l.strip()]
        print('  %-24s lines=%-4d last=%s' % (s, len(lines), lines[-1][:190] if lines else 'EMPTY'))
    else:
        print('  %-24s NO events.jsonl' % s)

print()
print('=== 3. path existence spot-checks (>=6 projects) ===')
paths = [
 r'session-link-review\reports\final.md',
 r'session-link-review\artifacts\SESS-008\qa\acceptance-report.md',
 r'session-link-review\artifacts\会话协作使用手册.md',
 r'session-link-review\artifacts\DECISION.md',
 r'team-smoke\reports\final.md',
 r'team-smoke\artifacts\acceptance.md',
 r'team-smoke\artifacts\review.md',
 r'todo-api\artifacts',
 r'todo-api\reports',
 r'ui-004\artifacts\UI-004\design.md',
 r'ui-004\artifacts\UI-004-IMPL\review.md',
 r'workbench-acceptance\artifacts\implementation.md',
 r'workbench-acceptance\reports\current-progress.md',
 r'workbench-acceptance\reports\what-to-do-now.md',
 r'workbench-acceptance\reports\WB-ACCEPT-002-review.md',
 r'workbench-install-052\artifacts\install-record.md',
 r'workbench-install-052\artifacts\post-restart-verification.md',
 r'workbench-install-052\artifacts\backup-20261123',
 r'workbench-live-readonly\reports\final.md',
 r'workbench-live-readonly\reports\root-directive-defects.md',
 r'workbench-live-readonly\artifacts\LIVE-001-evidence.json',
 r'workbench-next\reports\remaining-work\commander-supervision.md',
 r'workbench-next\reports\engineering.md',
 r'workbench-next\artifacts\WB-NEXT-016',
 r'workbench-p0\reports\final.md',
 r'workbench-p0\artifacts\p0-architecture.md',
 r'workbench-p0\artifacts\qa-001-summary.json',
 r'workbench-upgrade\reports\final.md',
 r'workbench-upgrade\artifacts\requirements.md',
 r'workbench-upgrade\artifacts\data-model.md',
 r'workbench-upgrade\artifacts\interaction.md',
 r'workbench-upgrade\artifacts\migration-and-trial.md',
 r'workbench-upgrade\artifacts\prototype.html',
 r'workbench-v06\reports\final.md',
 r'workbench-v06\artifacts\V06-CAP-001-evidence.json',
 r'workbench-v06\artifacts\V06-RUN-001-host-run-capability.md',
 r'workbench-v07\reports\final.md',
 r'workbench-v07\artifacts\V07-PKG-001-release-checklist.md',
 r'workbench-v07\artifacts\release',
 r'workbench-v08\reports\final.md',
 r'workbench-v08\artifacts\V08-ORG-001-implementation.md',
 r'workbench-v08\artifacts\V08-ORG-002-hardening.md',
 r'workbench-v08\artifacts\V08-ORG-003-dispatch.md',
 r'workbench-v09\reports\final.md',
 r'workbench-v09\reports\V09-AUDIT-001-acceptance-summary.md',
 r'workbench-v10\reports\final.md',
 r'workbench-v10\artifacts\P2-002-mapping.md',
 r'workbench-v10\artifacts\P2-003-store.md',
 r'workbench-v10\artifacts\P2-004-adapters.md',
 r'workbench-v10\artifacts\P2-005-acceptance.md',
 r'workbench-v10\artifacts\stage2-candidate-2026-11-24T09-50-07-365Z',
 r'workspace-overview\artifacts\WORKSPACE-OVERVIEW.md',
 r'workspace-overview\artifacts\collect\state.json',
 r'workspace-overview\artifacts\collect\state-summary.txt',
 r'workspace-overview\artifacts\collect\_collect_state.py',
 r'workspace-overview\artifacts\collect\_summarize.py',
]
bad = []
for rel in paths:
    full = os.path.join(P, rel)
    ok = os.path.exists(full)
    if not ok:
        bad.append(rel)
    print('  %-5s %s' % ('OK' if ok else 'MISS', rel))
print()
print('MISSING_COUNT', len(bad))
for b in bad:
    print('  MISSING:', b)

print()
print('=== 4. reports/ and artifacts/ file counts per slug ===')
for s in sorted(os.listdir(P)):
    d = os.path.join(P, s)
    if not os.path.isdir(d):
        continue
    rp = os.path.join(d, 'reports')
    ap = os.path.join(d, 'artifacts')
    rc = sum(len(fs) for _, _, fs in os.walk(rp)) if os.path.isdir(rp) else 'NODIR'
    ac = sum(len(fs) for _, _, fs in os.walk(ap)) if os.path.isdir(ap) else 'NODIR'
    print('  %-24s reports=%-5s artifacts=%s' % (s, rc, ac))
