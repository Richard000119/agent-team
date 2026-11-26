# SESS-006 independent UI review

Reviewer: `codex-ui-independent-review`; 2026-11-25 Asia/Shanghai. Latest verdict: **APPROVE after lifecycle revision** (see final section). Original rejection and exact reproduction evidence are retained below as history. This review owns UI, generated bundle and packaged usage documentation only. Backend/store constructor review is assigned independently to the SESS-005 reviewer. No source, bundle, global task board, installation or running DSH state was changed by this reviewer.

## Blocking findings

### P2 — Completed message intent is never retired, so a later identical message silently replays the earlier message

`plugin/dsh-agent-team/src/client.js:1438-1442,1500-1510`: `intent('message', ...)` caches one ID by payload signature, but successful receipt clears only pending/body/reply state. It never retires that cached intent. In the same mounted panel, send A→B with body `请汇报进展`, wait for a successful receipt, then type the same body and explicitly send again. Both HTTP calls carry exactly the same requestId. The actual message service (`command-message-service.js:95-97`) returns the first message with `replayed:true` and never dispatches a second message. UI displays an ordinary saved-message notice instead of telling the owner that this separate new submission did not reach the recipient. The same issue affects repeated identical replies.

Independent component probe output:

```text
separate successful submissions requestIds:
["1489df4d-28e4-4cd4-89cd-97c19985d3d4","1489df4d-28e4-4cd4-89cd-97c19985d3d4"]
AssertionError: a new explicit successful submission must not replay an earlier message
```

Fix: define a submission lifetime. Keep one requestId for double click and unresolved retries; retire it after a confirmed terminal receipt so the next independent deliberate submission gets a new ID. Preserve the synchronous flight guard. Add a regression with an idempotent fake service asserting two separate successful identical submissions create/deliver two messages, while a double click creates one.

### P2 — Ambiguous message request identity is lost on reload, allowing duplicate dispatch under a new ID

`plugin/dsh-agent-team/src/client.js:1363-1368,1499-1507`: pendingMessage and message intent IDs live only in React state/ref. `rememberWork` persists ensure/bind handles only. After POST has been dispatched and the response is lost, the current view correctly blocks sending. Reload/remount loses both the uncertainty and requestId. Selecting the same source and target and re-entering the same body enables send and allocates a different ID. If the first call was admitted, the backend cannot deduplicate the second call. Automatic message reads neither restore an unresolved request handle nor connect a newly typed draft to it. This violates the requested persistent request identity / unknown-only-reconciliation behavior.

Independent component probe output (same localStorage map across remount):

```text
reload: send disabled= false storage= []
ambiguous original / reload requestIds:
91330875-c543-4d47-9d05-e9ea9659c03b
1a5cc1af-bdf1-47f7-8af0-511dbeae9f2d
AssertionError: unresolved request identity must survive reload or resend must stay blocked
```

Fix: persist the unresolved submission handle before dispatch (including stable ID and sufficient source/route/draft identity), scoped to workspace/source; restore it on remount and source/workspace return, and require read/reconcile resolution rather than replacing it with a fresh ID. Account for localStorage write failures explicitly. Retire resolved handles without retaining a completed payload forever as in the first finding. Add receipt-lost + remount and source/workspace-away-and-return regressions with a fake backend that stores the original accepted message before throwing the transport error.

## Reproduction method

Both probes execute the submitted real component using the existing test harness, without editing production or test files. From `plugin/dsh-agent-team/test`, use Node's `spawnSync(process.execPath,['--input-type=module'], {input: prefix + probes, encoding:'utf8'})`, where `prefix` is `readFileSync('session-collaboration-client.test.js','utf8').split("test('entry discovers")[0]`. Append these tests:

```js
test('separate successful identical messages', async t => {
  const h = harness(t); await h.settle();
  h.input('人工代发来源', 'a'); await h.settle();
  h.input('消息目标', 'b'); h.input('消息正文', '请汇报进展');
  h.submit('人工代发消息'); await h.settle();
  h.input('消息正文', '请汇报进展');
  h.submit('人工代发消息'); await h.settle();
  const ids = h.action('command-message-send').map(c => c.input.requestId);
  assert.notEqual(ids[0], ids[1]);
});
test('ambiguous receipt survives remount', async t => {
  const storage = new Map();
  const h = harness(t, {storage, intercept: async input => {
    if (input?.action === 'command-message-send') throw Error('receipt lost');
  }});
  await h.settle(); h.input('人工代发来源', 'a'); await h.settle();
  h.input('消息目标', 'b'); h.input('消息正文', 'uncertain');
  h.submit('人工代发消息'); await h.settle();
  const first = h.action('command-message-send')[0].input.requestId;
  const next = harness(t, {storage}); await next.settle();
  next.input('人工代发来源', 'a'); await next.settle();
  next.input('消息目标', 'b'); next.input('消息正文', 'uncertain');
  // Current implementation incorrectly enables this and generates a fresh ID.
  next.submit('人工代发消息'); await next.settle();
  assert.equal(next.action('command-message-send')[0].input.requestId, first);
});
```

The probes inspect the actual outgoing IDs. The first probe combines this with the real service's independently read replay branch; the harness itself currently creates a new message unconditionally and therefore masks the service-side replay consequence. The second probe establishes the identity-loss path, without claiming that a real DSH call was performed.

## Passed checks and evidence

- Read AGENTS.md, README.md, protocols/agent-rules.md, SESS-002 host-contract and SESS-005 integration-notes; checked SESS-006 task was `review` before decision.
- Independently ran `node --test test/session-collaboration-client.test.js`: **18/18 passed**, zero failures/skips. Harness executes `buildClient`, actual `SessionCollaboration`, hooks, form handlers and asynchronous HTTP behavior in a VM; it is not merely source string matching. Extra review probes: **0/2 passed**, expected failure exposing the findings above.
- Existing/new payloads are separated; existing preserves model and does not create fallback. New requires explicit provider/model and acknowledged global-default side effect. Changing model clears acknowledgment. Creation and binding are distinct operations.
- Binding discovery is persistent and owner source starts unselected. HTTP envelope uses contractVersion=1 and dedicated owner route. sourceBindingId is labeled owner-on-behalf; no forged actor/sender/caller fields are emitted by this UI.
- Binding expectedRevision is sent for CAS; source refresh clears stale source, target snapshots disable stale sends. Replies reference the original message and target eligibility is filtered by role/session/model readiness.
- Delivery/execution/response are independently displayed; accepted is admission only, execution unknown stays unobserved. Unknown receipt in the current mounted view offers read/reconcile without automatic resend. Generation/source checks prevent late responses from contaminating a newly selected workspace/source in covered cases.
- Ordinary-session UI is separate from tracker guards. Native labels/forms/buttons, disabled state, aria labels, status/alert messaging provide basic keyboard and labeling support. No real browser or DSH GUI accessibility/visual validation was performed.
- Generated bundle is byte-for-byte the output of the original build transformation. Read-only reconstruction comparison returned `true`; no rebuild mutation was needed. SHA256 source `83876f627a3564436ab4edf1567edf0560a6d17eb2818267850e4f37bc21e840`; bundle `8380b888e42959c0da61bfca8f80d3e571beac7097b7641d2041fcb09f7fda16`; script `c32f6103ac4749a682f215b44c7f051c133f3f2f928c11ebd6279ef885f20865`. All match the SESS-006 manifest.
- README candidate paragraph and packaged `docs/session-collaboration.md` disclose explicit model/global-default effects, owner-on-behalf versus tool identity, unknown and non-atomic rebinding boundaries, candidate-not-installed/not-DSH-accepted status. `package.json` includes `docs/*.md`; final tarball verification belongs to SESS-007.
- Full regression was deliberately not repeated; SESS-007 owns it. Two-store resource fix is separately reviewed with SESS-005, not approved by this UI report.

## Handoff

Return SESS-006 to its author for the two message-submission lifecycle fixes and corresponding component regressions. Regenerate lib/client.js with the original build script and update evidence. Resubmit SESS-006 for independent UI review before SESS-007 proceeds. No change to `.Codex/tasks/board.json` by this reviewer; Commander owns synchronization and scheduling. Real host/GUI and business-model acceptance remains SESS-008.

## Narrow follow-up: same root cause also affects explicit new roots and repeat replies

At Commander's request, executed two additional real-component probes using exactly the same in-memory harness-prefix method above. Both failed the assertion that separate completed submissions must use distinct IDs (0/2 pass). No implementation changes or additional task transitions were made.

1. **New root, same configuration:** select 新建普通会话; provider=`p`, model=`m`; acknowledge side effect; submit 创建并选择明确模型 and wait for successful created receipt. Then explicitly click 核对已有会话 → 新建普通会话, acknowledge the model side effect again, and submit 创建并选择明确模型 a second time. The UI offers no separate reset/new-operation control. Both `session-root-ensure` requests use operationId `18919e08-6594-42d1-8363-714cab4968b0`. Because the real root service replays a non-reserved existing operation (`session-root-service.js:126`), this returns the first session instead of creating the explicitly requested second session. `intent('ensure', input)` at client.js:1451 shares the same indefinitely cached signature mechanism.
2. **Reply, same body/original:** send `请汇报` from a→b; switch source to b; choose 关联回复, submit `仍在进行`, and wait for success. Choose 关联回复 on that original request again, re-enter `仍在进行`, and explicitly submit 人工发送关联回复. Both `command-message-reply` calls use requestId `5ee8f773-590a-4e1c-95ef-26870515ef36`, so the service replays the prior reply rather than persisting/delivering this independent second reply. The real service's common reply/send create replay branch is the same one cited in finding 1.

Probe additions (after harness prefix):

```js
test('successful new then same-config new', async t => {
  const h = harness(t); await h.settle();
  h.click('新建普通会话'); h.input('提供商', 'p'); h.input('模型', 'm');
  h.check('后台修改全局默认模型', true);
  h.submit('创建并选择明确模型'); await h.settle();
  h.click('核对已有会话'); h.click('新建普通会话');
  h.check('后台修改全局默认模型', true);
  h.submit('创建并选择明确模型'); await h.settle();
  const ids = h.action('session-root-ensure').map(c => c.input.operationId);
  assert.notEqual(ids[0], ids[1]);
});
test('successful reply then same-body reply', async t => {
  const h = harness(t); await h.settle();
  h.input('人工代发来源', 'a'); await h.settle();
  h.input('消息目标', 'b'); h.input('消息正文', '请汇报');
  h.submit('人工代发消息'); await h.settle();
  h.input('人工代发来源', 'b'); await h.settle();
  h.click('关联回复'); h.input('消息正文', '仍在进行');
  h.submit('人工发送关联回复'); await h.settle();
  h.click('关联回复'); h.input('消息正文', '仍在进行');
  h.submit('人工发送关联回复'); await h.settle();
  const ids = h.action('command-message-reply').map(c => c.input.requestId);
  assert.notEqual(ids[0], ids[1]);
});
```

Include these within the existing completed-intent lifecycle correction and regression scope; no broad UI redesign is requested. An explicit start-new-operation control after a confirmed completed root is acceptable, provided unknown operations still cannot be replaced silently and the UI distinguishes retry from a deliberate new operation.

## Revision re-review — approved

The CLI ledger shows SESS-006 resubmitted as `review` at 2026-11-25 15:23:04 +08:00. Independently re-read the revised component, behavior harness, implementation evidence and packaged guide, then performed the following narrow verification:

- `node --test test/session-collaboration-client.test.js`: **29/29 pass**, zero fail/skip. The fake backend now short-circuits replayed message/root IDs and exposes actual message/session counts, so independent submissions are no longer accidentally masked by an always-create fixture.
- Independently re-executed the original reviewer scenarios via the existing in-memory harness-prefix approach: **4/4 pass**, zero fail/skip. Two identical deliberate successful sends use two IDs and create two messages despite double submits; receipt-lost remount restores the original requestId/body and disables fresh dispatch; switching existing→new and deliberately submitting the same model configuration creates a second session under a fresh operationId; two explicit same-body replies to the same original have two IDs and three total messages including the original.
- Verified the implementation allocates fresh IDs inside the synchronous flight guard, rather than caching IDs by payload forever. Same in-flight clicks still cause one POST. Unknown root ensure/bind handles keep their original operation ID and prohibit another implicit submission.
- Verified message handle is saved and read back **before POST** with original workspace/source/target snapshots, revision, requestId and complete payload. A global source-keyed journal prevents choosing the same binding in another workspace from bypassing uncertainty. Remount/source/workspace return restores it; matching accepted/rejected receipts retire it. Unknown, missing inspect-window evidence, corrupt journal, failed pre-dispatch writes and failed retirement remain blocked. Tests include the backend saving before losing a response, rather than only throwing before any message exists.
- Source/workspace late-response UI guards remain in place, while late message receipts can update only the original handle. No automatic resend or clear-unknown shortcut was added. Guide explicitly describes localStorage containing pending body text, finite inspection windows, storage errors and the need for manual evidence if records are cleared. This is a local recovery index, not a cross-browser transaction lock.
- Read-only reconstruction of original build-script output exactly equals `lib/client.js`. Current SHA256: source `fc94a16f3bef6a22c68ae35b7afab02ff28816f40d0462f72f4ca241968a71f2`; bundle `1d32b8c709dcbaec7cb92ff88034c030d5d8640a9ced60aaa043d792f216126c`; original script unchanged `c32f6103ac4749a682f215b44c7f051c133f3f2f928c11ebd6279ef885f20865`. These match the refreshed build/output manifests. Guide SHA256 `cb160b8059aea4db4059ce18b095ea21d53553868433bcedf9d1ffbdcef6a1f8` and README `e84b394a74c07d9df45dad14a061a257272129be9c51a680565284091b04e448` match output-manifest as well.
- Read author `frontend-regression.log`: **93/93 pass**, zero fail/skip. This larger related suite was not redundantly re-run by the reviewer; the 29 component tests and 4 original scenarios above were independently executed.
- SESS-005 is independently approved/completed. Its review explicitly verifies both root/message constructor resource fixes with 10/10 targeted tests and the original two-store handle-release probe. This UI approval relies on that assigned independent backend review for the supplemental message-store change and does not claim a duplicate backend audit.

Both original P2 findings and the same-root-cause new/reply examples are **closed**. No new blocking issue was found within this narrow re-review. Approve SESS-006 via CLI as `codex-ui-independent-review`; Commander synchronizes its own board and proceeds to SESS-007 unified regression/package checks. Candidate remains uninstalled and without real DSH GUI/model/tool acceptance; SESS-008 owns that evidence.
