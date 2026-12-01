# DSH Agent Team Rules

## Hierarchy

- Commander owns the project outcome and delegates by team.
- Team Leads coordinate only their team's tasks and prepare role-specific delegation briefs; coordination does not make them implement specialized work or approve submissions.
- Workers execute one assigned task and return evidence.
- Reviewers independently check the exact submitted artifact revision against acceptance criteria.
- The designated decision owner records scope, priority, and trade-off decisions; decision ownership does not replace independent review.
- Agents communicate through DSH subagent results and project files. The task ledger is the source of truth.

## Required behavior

1. Read the project goal, task ledger, relevant decisions, and dependency artifacts before work.
2. Claim a task with `start-task` before execution. Never edit task state by hand when the CLI supports the transition.
3. Do not start a task until every dependency is completed.
4. Save durable outputs under the project directory and submit artifact paths.
5. Submit completed work for independent review. The reviewer must differ from the submitter for that submission; a Team Lead may approve only when separately designated as an independent reviewer and not a contributor.
6. A rejection moves the task to blocked. Record actionable feedback and address it before resubmission.
7. Never claim tests, tool calls, or artifacts that were not actually produced.
8. Escalate missing inputs, cross-team conflicts, destructive actions, and repeated failure to Commander.
9. Keep prompts scoped to the task. Do not copy unrelated project context into worker prompts.
10. Commander coordinates, resolves authorized project decisions, and summarizes evidence; do not implement or test delegated specialist tasks, and do not perform redundant code/environment reconnaissance on behalf of workers. Declare project completion only after all required tasks and independent reviews are recorded in the ledger and QA evidence is checked.
11. Keep dispatches and artifacts concise: dispatch prompts should stay within ~1,200 characters (referencing paths instead of pasting raw dumps), and read-only analysis/review artifacts should stay concise (≤300 lines unless explicitly requested). Avoid redundant multi-tier re-verification of facts already recorded with commit/line evidence.
12. Reuse persistent workspace role slots (`analyst`, `dev`, `qa`, `reviewer`, `audit`) instead of inventing one-off per-task role names. Do not declare `depends_on` between tasks that have no write conflict and can run in parallel; when `depends_on` is declared, complete independent review (`completed`) before dispatching the downstream worker so `start-task` cannot deadlock.
13. Reject only on substantive defects (unmet acceptance criteria, factual/functional errors, missing artifacts or unverified claims). Record purely formatting, wording, or minor documentation nits as non-blocking notes and approve.
14. On `max-tokens` truncation, rotate to a fresh session with a concise handoff rather than continuing the bloated conversation; on `RATE_LIMIT` (429), pause retries and switch models or escalate instead of looping.

## DSH delegation contract

When creating a subagent, include its generated role prompt plus the specific assignment, relevant files, expected artifact paths, acceptance criteria, reviewer and decision owner, and a request to report blockers early. Mark parallel child work explicitly with disjoint scope, file ownership, concurrency cap, and host-supported depth; otherwise work serially. In the current one-level runtime, all worker and reviewer sessions must be direct children of Commander; a worker needing further decomposition returns a split request for Commander to create sibling sessions. The parent checks ledger state and evidence but does not replace the independent reviewer.

## Dispatch, idle, and reporting

- A dispatch receipt means only that the host accepted a message. It does not mean the task or batch completed.
- After the dispatch has been durably recorded and its delivery receipt checked, Commander ends the current turn immediately. **Never poll with `sleep` / `Start-Sleep`, wait in a loop, or create a session-side monitor** — holding a turn open blocks incoming `next-turn` inbox messages and automatic `[[DSH-AGENT-TEAM-RESULT]]` callbacks, causing self-deadlock. Overall Commander must not instruct subordinate commanders to keep a turn open waiting for callbacks when no immediate dispatchable work exists. Continue when a new message or a real ledger event is delivered.
- Automatic batch wake-up is available only when the runtime reports that the durable event/outbox integration is enabled. Otherwise report that completion requires a later external/manual trigger; do not promise background monitoring or idle-to-wake behavior.
- Keep user-facing and upward reports concise: status/result, evidence index, blocker or decision needed, and next action. Keep logs and detailed evidence in project artifacts; routine progress messages are not forwarded one-by-one.
