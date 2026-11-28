# Task Result Contract

Every worker submission must be backed by a project artifact and include. Review evidence must refer to the exact current submission/artifact revision; a later change invalidates approval:

```json
{
  "status": "submitted_for_review",
  "summary": "What changed",
  "artifacts": ["artifacts/example.md"],
  "validation": ["Commands actually run and their outcomes"],
  "risks": [],
  "blockers": []
}
```

Allowed task states:

- `pending`: waiting for dependencies or assignment
- `in_progress`: owned by a worker
- `blocked`: needs correction or external input
- `review`: submitted and awaiting review by a designated reviewer distinct from the submitter
- `completed`: acceptance criteria checked and approved
- `cancelled`: explicitly stopped by Commander

A task is not complete because an agent says it is complete or a dispatch receipt exists. The ledger must be `completed`, required artifacts must exist, and independent review evidence must be recorded where review is required. Team Lead status alone does not authorize approval; the reviewer must not have contributed to the submitted revision.
