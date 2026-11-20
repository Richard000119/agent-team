# BACK-002 R1 — export diagnostic projection

Read independent review `reports/back-002-review.md` R1 and verified probe output. Original assignee BACK-002-developer-api-worker actually restarted task from blocked. Narrow changes only src/p0-api.js and own test/p0-api.test.js plus own report/evidence. index unchanged and frozen for independent reviewer c6ed; no ownership handover.

## Fix

[p0-api.js](../../../plugin/dsh-agent-team/src/p0-api.js) adds exportDocument immediately before validate. Successful export now strictly parses store-generated data (filename/mime/content/sha256) and fixed `{draft,previewPayload}` document schema; draft keys and source metadata keys are exact. Unsupported structure/invalid JSON fails503 STORAGE_UNAVAILABLE with generic notice, no original content or exception. It projects only explicitly addressed draft.source, draft.errors, draft.validationErrors, then shared canonicalize reserializes. data.sha256 is newly computed SHA256 of actual UTF8 content. Filename/mime/draft payloadHash/preview payload/hash semantics do not change.

The fixed schema has no nested diagnostic slots under confirmation/history/preview; these are immutable business snapshots. payload, legacy,正文, previewPayload, resolvedReferences, confirmation, effectiveConfirmation and confirmationHistory are explicitly treated as opaque business values by the ordinary response projection too, preventing a user's `errors` key from being recursively treated as a diagnostic. Export bypasses generic recursive projection after its own known-slot projection. No global regex replacement or removal of business fields.

## Regression

[test/p0-api.test.js](../../../plugin/dsh-agent-team/test/p0-api.test.js) exercises real isolated fixture SQLite/full four-task plan with fixture confirmation and history. Background payload text deliberately contains Windows paths and serialized `errors` business object; legacy metadata has an actual nested errors object with Windows path and WinError business text. Read preserves legacy object exactly; save/get/export parsed payload deep equality and preview full equality/canonical confirmation/history preservation asserted. Then a fresh empty projects/broken-group produces a real OS missing-file error in a neighboring group. Read/save/get/export all return200. Export content is parsed; its draft diagnostic array equals read/get projected diagnostic arrays, retains safe SOURCE_INVALID and projects/broken-group scope with generic message. Checked known diagnostic message cannot contain drive path/WinError/project.json. Tests do not rely on raw nested JSON includes(root). Whole draft equals get except observedAt, because independently sampled reads have different sampling times. Actual UTF8 content SHA256, shared canonical form, draft payloadHash and preserved Windows/business errors text all asserted. Malformed JSON, extra root schema, incomplete draft schema mocks all fail503 without content/raw error.

## Evidence

Required command from plugin/dsh-agent-team:

```
node --test test/p0-adapter.test.js test/p0-contract.test.js test/p0-store.test.js test/p0-api.test.js test/p0-host.test.js
```

[backend-api-r1-tests-utf8.txt](backend-api-r1-tests-utf8.txt): exit0, **16 pass / 0 fail / 0 skip**, 25655.6999ms. Workspace index direct import+test-only Schema stub still outputs prior index hash and zero control calls. No real production authority/host/GUI/build/deploy validated.

Failure history retained: [attempt1](backend-api-r1-attempt1.txt) exit1, 1pass1fail: whole draft equality initially compared fresh observedAt values from distinct read samples; changed only test to assert observedAt format and compare rest exactly. [attempt2](backend-api-r1-attempt2.txt) exit0 2pass; final suite includes added fail-closed schema regression and legacy errors object. No product or shared source edit to hide a test failure.

Protected before/after [before](backend-api-r1-before.json), [after](backend-api-r1-after.json): same five BACK001 sources, index, five shared JSON and manifest; Compare-Object output empty, all12 hashes equal. Manifest unchanged F5BCA69CCBDD913CC4C6D5E2982C653B7547E41BB8192D7D2DF2331560A9DF57; index unchanged 8686F34DA625185875BF28FA16BED4D3A7498EB6A8AA10C147D14127876C5B46. No generator, Reviewer report/script change, build/server/GUI/paid invocation/deployment.

Final SHA256:

- p0-api.js: 467D94E1F7D5557C5E365B73A113291B08EC0F15729164C2F203B0C88C917E18
- p0-api.test.js: B62C321244FC609910AA331CB2A06F19524DA3E8E3FC5EBAC8C0C9B96522EF8F
- backend-api-r1-tests-utf8.txt: F46B188E6AB236499BDE2DBAEEEB6CFA4549BE76DB79D2563605E3AD83105A1D

Pending independent R1 re-review. Original reject and previous green evidence retained as history, no self-approval. Prior documented real-host/Schema/GUI/production authority/ACL/disk hardware/full old regression limitations remain.
