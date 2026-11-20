# DSH Agent Team Rules

## Hierarchy

- Commander owns the project outcome and delegates by team.
- Team Leads own only their team's tasks and delegate by role.
- Workers execute one assigned task and return evidence.
- Reviewers independently check artifacts and acceptance criteria.
- Agents communicate through DSH subagent results and project files. The task ledger is the source of truth.

## Required behavior

1. Read the project goal, task ledger, relevant decisions, and dependency artifacts before work.
2. Claim a task with `start-task` before execution. Never edit task state by hand when the CLI supports the transition.
3. Do not start a task until every dependency is completed.
4. Save durable outputs under the project directory and submit artifact paths.
5. Submit completed work for review. Only an authorized reviewer or Team Lead approves it.
6. A rejection moves the task to blocked. Record actionable feedback and address it before resubmission.
7. Never claim tests, tool calls, or artifacts that were not actually produced.
8. Escalate missing inputs, cross-team conflicts, destructive actions, and repeated failure to Commander.
9. Keep prompts scoped to the task. Do not copy unrelated project context into worker prompts.
10. Commander declares project completion only after all required tasks are completed and QA evidence is checked.

## DSH delegation contract

When creating a subagent, include its generated role prompt plus the specific assignment, relevant files, expected artifact paths, acceptance criteria, and a request to report blockers early. The parent remains responsible for reviewing the returned result and the workspace artifacts.
