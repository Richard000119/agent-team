# Task Result Contract

Every worker submission must be backed by a project artifact and include:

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
- `review`: submitted and awaiting independent review
- `completed`: acceptance criteria checked and approved
- `cancelled`: explicitly stopped by Commander

A task is not complete because an agent says it is complete. The ledger must be `completed`, required artifacts must exist, and review evidence must be recorded where review is required.
