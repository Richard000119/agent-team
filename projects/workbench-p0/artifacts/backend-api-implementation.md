# BACK-002 API / host candidate implementation

## Identity and reviewed inputs

Worker session `00aeeb5b-ac24-4f62-87e2-d3c08415d10a`, stable assignee `BACK-002-developer-api-worker`, directly routed through Commander `session-20913093-3207-435d-bc7b-8d84f13fde04`. Actual worker prompt and start-task executed. Read ledger: BACK-001 independently approved at 12:39:42+08:00; BACK-002 pending before start. Read frozen ARCH HTTP/root/identity/store/authority/verification contract and BACK review49–70. BACK-001 and v2 input remain read-only. No implementation-library repairs, generator invocation, UUID fixture edit, build, server, deployment, GUI or actual host control.

## Owned changes

- [p0-api.js](../../../plugin/dsh-agent-team/src/p0-api.js): separate 11-action facade `createP0Api({resolveAuthorizedWorkspace,readSources,store,confirmAuthority:null}).handle(body) → {status,body}`. Strict action keys/required scope; bootstrap read/bind only; UUID, safe revision, UTF16/business payload/array/body limits; preserves business payload strings. Rejects `_authority`, actor, execute and all extra request fields. Unknown `p0-` action never falls through old command/control.
- [index.js](../../../plugin/dsh-agent-team/src/index.js): adds imports and factory immediately at apply; uses production p0Store default authority=null. P0 POST dispatch is immediately after bounded JSON parsing and before old branches. Authorization delegates existing registry+realpath configured-root check on every request. GET retains old capabilities and adds p0-contract-v1 plus contractVersion1/read/drafts/confirm=false/execute=false/modelActual=unknown. No HTTP/config flag can inject confirm authority.
- [API tests](../../../plugin/dsh-agent-team/test/p0-api.test.js), [workspace host tests](../../../plugin/dsh-agent-team/test/p0-host.test.js), [test-only Schema stub](../../../plugin/dsh-agent-team/test/p0-support/schema-stub.js). No package installation/profile entry substitution.

### Index handover seam

Only new p0 imports, factory/capability fields, bounded-JSON error envelope and `action.startsWith('p0-')` dispatcher were added. Existing overview/context/attention/agents/bridge/control code remains. Index remains exclusively assigned to this worker until independent review and project-command handover. Future integrator should preserve this pre-old-branch dispatch and production constructor with **no confirmAuthority**. The test hook only resolves `@deepseek-ai/schemastery`; `import('../src/index.js')` is the actual workspace candidate and outputs URL/hash. It does not prove real host/Schemastery integration.

## Boundaries and HTTP safety

- `resolveAuthorizedWorkspace` throws on registry root mismatch. No request path selects Python root. Different registered root/unknown root yields403. Authorization/internal exceptions are projected to generic messages without raw exception/credentials.
- Fields errors are JSON-pointer projected; code allowlist pattern, generic messages and optional safe cycle row IDs. Current revision only retained after root authorization and not identity/scope conflict. Request-get also verifies returned draft mission/generation (or same workspace binding) before returning original result; if original response lacks identity, it checks stored draft under caller scope first. It does not expose another mission request revision.
- Reader source/error projection removes arbitrary error message/scope, retains safe code and approved relative locator; canonicalPath becomes null and pathAliases empty. Source dictionaries have explicit metadata fields; source diagnostics cannot expose raw disk paths. Legacy/payload/raw source **business content** remains exact by contract; intentionally authored legacy text may itself contain sensitive values and is not a redacted-data product. This safety claim concerns server diagnostics/host paths, not arbitrary user-authored documents.
- Reference locator selection is restricted to sources listed by current mission read snapshot, teams config, seven manual fields or current draft inline background. No arbitrary project-file browsing exposed; store retains revalidation/path constraints. Freeze validates candidate selection again rather than trusting a handcrafted candidate.
- Default factory rejects freeze/confirm503. Tests inject fixture resolver into both facade and store constructors; resolver is never HTTP-controlled. Facade never writes actor/_authority. Successful confirmations are local-only/not-executed, not authenticated production authority. GET capability remains conservative false even in isolated injected facade; production has no probe.
- Same request ID replay/conflict and unknown outcome handling delegate persistent store. API does not auto retry, create a new ID, rebuild damaged SQLite or report unknown as success. Returned notice says local/未执行. Original request result query is supported.
- API module has no command/prompt/startActivation/ensureSession/selectModel calls. Host test installs throwing spies for session/subagent controls, verifies zero calls across P0 actions and default blocked confirmation; existing old context entry still works. No actual host session APIs were exercised.

## Executed verification and evidence

Workdir `plugin/dsh-agent-team`, Node24.17.0, bundled Python via existing fixture helper:

```
node --test test/p0-api.test.js test/p0-host.test.js
node --test test/p0-adapter.test.js test/p0-contract.test.js test/p0-store.test.js test/p0-api.test.js test/p0-host.test.js
```

Final five-suite result: **15 pass / 0 fail / 0 skip, exit0, 25159.8118ms**. Full UTF8 output: [backend-api-tests-utf8.txt](backend-api-tests-utf8.txt). Source URL/hash evidence appears in output; all five owned files hashed in [backend-api-source-hashes.json](backend-api-source-hashes.json).

API positive chain uses real new isolated SQLite: read→bind extend→incomplete save→preview/freeze inline background and compat responsibilities→four-task Chinese/full-field save→get→validate→fixture confirm→request-get→export→cancel. Eleven actions all exercised; full payload deep equality, replay and request ID different payload conflict asserted. Full BACK-001 suite independently exercises actual multiprocess/crash/recovery mechanisms; API itself does not add crash hooks.

Negative coverage: unknown/internal actor fields, wrong UUID, foreign registered root, foreign workspace key, stale revision with authorized currentRevision,404 unknown draft/request, >1MB body, supplementary Unicode UTF16 overflow, source traversal403, corrupted temp source partial+generic error, damaged temp DB503, production confirm503, fixture successful confirm, simulated storage-result-unknown stays503 and diagnostic/path sanitized. Host test covers direct workspace routing, GET capabilities, p0 unknown command rejection, malformed JSON envelope, zero control spies and old context regression.

Development failures preserved in session logs: first API extend used bootstrap null workspaceKey on already bound root→409; corrected **test request** to bound scope. Later corruption test expected currentRevision after deliberate broken legacy input→null (identity incomplete); moved CAS assertion before corruption and restored isolated temp input for subsequent404 checks. Neither failure required modifying reviewed backend/fixture. Final suite pass is after all owned edits.

## Frozen v2 input evidence

[before](backend-api-input-before.json) and [after](backend-api-input-after.json) hash JSON contain five shared JSON plus manifest, generated with UTF8 output. Compare-Object emitted no differences. Manifest remained `F5BCA69CCBDD913CC4C6D5E2982C653B7547E41BB8192D7D2DF2331560A9DF57`. No generator run, no replacement values, no shared BACK modules/helper/test edits. Test operations write only fresh OS temp fixture roots plus owned evidence. v2 is incident rebaseline, not original fixture recovery.

## Not claimed / remaining gates

No real installed host, Schema implementation, GUI, production confirm, model change, prompt delivery, old all-tests regression, build or deployment acceptance. Host test only exercises one legacy context read and preserves old code, not all legacy operational mutations; those require QA/integration. Actual unknown COMMIT recovery is verified in BACK-001 store suite; API unknown mapping is a controlled mock. Real filesystem permission/disk hardware failures and root ACL are not tested. Default production authority unavailable is intentional. Independent Reviewer must audit HTTP projection, source locator policy, same-mission request-get, malformed-body behavior and constructor seam before approval.

Task submission is for independent review only, not self-approval or project completion.
