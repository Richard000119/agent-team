# DSH Agent Team MVP — workspace instructions

When the user asks to run or continue a project team in this workspace, the main DSH session acts as Commander. Read README.md and protocols/agent-rules.md first. This file defines an operating convention; it does not create background agents by itself.

## Entry point

On Windows use `.\team.cmd` (PowerShell) or `team.cmd` (cmd). It locates DSH's bundled Python. Do not rely on the system `python` alias. On other systems use `python3 agent_team.py` with Python >= 3.10.

## Commander execution

1. For a new request, choose a short lowercase slug and create the project with `create-project "<user goal>" --slug <slug>`.
2. Read `prompt commander <slug>`, `protocols/agent-rules.md`, and `teams/teams.yaml`.
3. Create concrete tasks using `add-task <slug> <ID> "<title>" --team <team> --role <role> --acceptance "<criterion>|<criterion>" [--depends-on <ID>,<ID>]`. Dependencies must exist first. Do not use seed-demo for arbitrary goals; it is specifically the Todo API template.
4. Use `ready <slug>` to select eligible tasks, group by team, and use the DSH `subagent` tool to create Team Leads. Each Lead receives the generated `prompt team-lead` output, task IDs, inputs, acceptance criteria and artifact paths. The current runtime has a one-level child depth limit (verified by the team-smoke run). Therefore Commander creates all actual Lead, Worker and Reviewer sessions as direct children. A Lead writes a delegation brief and sends it to Commander; Commander launches the worker and routes its result back to Lead. Do not ask a Lead to create grandchildren in this installation or impersonate members in prose.
5. Commander creates members with `prompt worker` and separate reviewers with `prompt reviewer` based on the Lead's brief. Workers claim tasks themselves; do not claim them twice. Reviewer audits evidence and uses `review-task`. The hierarchy is organizational, while execution sessions are flat under Commander.
6. Keep a mapping of team/role to actual DSH session IDs in each team report. A task assignee should be a unique stable role/session label. Reuse direct child sessions with `send_message` where useful. Cross-team communication is routed through Commander.
7. CLI project locks serialize state updates; they do not isolate source file edits. Assign distinct artifact paths, and serialize conflicting source changes. Give workers only necessary context.
8. Rejected work returns to blocked, then is re-started for correction. Save test output and review evidence. On input issues use `block-task` and report to Commander.
9. Team Leads use `report`; Commander checks files, runs relevant verification and calls `finish-project` only when every task passed review. Summarize real evidence and remaining limits to the user.

## Scope and limits

Agent roles and CLI names are conventions, not authenticated identities or tool-level permissions. Shared workspace Agents can edit files directly. Do not describe this MVP as a security boundary, durable scheduler, autonomous service, or installed DSH GUI extension. DSH must remain executing to perform orchestration; after interruption, inspect ledger and reports before continuing. Do not silently reclaim an in-progress task if its previous worker may still be alive. Investigate that session first.

Do not edit the installed DSH application archive for this project. Do not request API keys. No model keys are required by this tracker: all inference uses the current DSH session's configured model.
