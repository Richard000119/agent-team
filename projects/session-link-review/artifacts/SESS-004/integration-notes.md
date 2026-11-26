# Message API v1 — SESS-005/006 integration

Consume the existing stack only:

```js
const store = createCommandMessageStore({root})
const delivery = createSessionDelivery({lookup, timeoutMs: 30000})
const messages = createCommandMessageService({store, delivery, roots})
// All roots methods are called with their receiver. Do not spread transport args into auth.
await messages.send(auth, {requestId, targetBindingId, expectedRevision, body, conversationId?, kind?}, {signal})
await messages.reply(auth, {requestId, replyToMessageId, body}, {signal})
await messages.inspect(auth, {messageId?, conversationId?, limit?}, {signal})
await messages.reconcile(auth, {messageId}, {signal})
```

The `?` notation above describes optional fields; remove it in executable JavaScript. Auth follows the frozen roots contract: backend-created session {kind,sessionId,cwd,originalCwd}, or owner {kind:'owner',sourceBindingId}. HTTP owner is an explicit human on-behalf action, never a model session principal. Session roots perform fresh header/root/archive/workspace/model validation. Messages additionally check the returned source session/binding against Auth and reject senderSessionId/callerSessionId/senderRole/actor/sourceBindingId in input.

Binding.role=slot from 003 is consumed. The existing overall/project matrix is retained: overall→project and project→overall; project→project denied, same-session delivery denied. No implicit root creation/binding. Model-required endpoints cannot send/receive. These checks do not confer tracker ledger write permission.

Compatibility: exported factory/renderMessage/DELIVERY/REVIEW names remain, and message output retains threadId/replyTo/idempotencyKey/content/deliveryStatus/reviewStatus plus sender/recipient fields. Canonical fields are conversationId/replyToMessageId/requestId/body/deliveryState/responseState/executionState/source/target/actor. `reply` kind is now explicit and never requests another reply. Statuses emitted for new records: reserved→dispatching→accepted/rejected/unknown. Legacy created maps to reserved; legacy failed conservatively maps to **unknown** in deliveryState, because old failure status/codes do not by themselves prove prompt was never called. Until positive reconciliation, deliveryStatus/failureCode/failureMessage keep their original values; UI must use canonical deliveryState. Opening either v1 or already-upgraded v2 saves one durable legacy-delivery-unverified event per failed message, preserving original receipt and reason before reconciliation can clear failure fields. Existing attempts/events/body/route/fingerprint/review remain unchanged. Missing evidence remains unknown; matching admission can become accepted without prompting again. Old single-object callerSessionId APIs are intentionally **denied with IDENTITY_REQUIRED**, even if old role resolvers are supplied. `list/get/review` remain callable with separate Auth/input; no insecure overload is provided. Update callers instead of forwarding JSON identity. Message review is independent of all task ledgers.

SQLite remains `.agent-team-command-messages/messages.sqlite3`, schema v2; the v1 migration is serialized, additive, and preserves bodies/route/review/history. Old fingerprints are not reinterpreted under the new canonical scheme; uncertain legacy replay will conflict rather than deliver again. Legacy route snapshots lacking binding IDs cannot be replied to (`LEGACY_ROUTE_UNVERIFIED`). Readable history remains available within participant scope.

Idempotency is scoped by senderSessionId+requestId. Store fingerprint includes kind, content, full canonical source/target snapshot (binding ID, workspace/session, revision/role), replyTo and caller-supplied conversation ID. Same-key replays return the original record, never invoke delivery. For in-flight reserved/dispatching records, replay reports unknown in the returned view while leaving the active dispatch CAS intact. Opening a database does not reclaim another process's work. Explicit reconcile durably changes interrupted reserved/dispatching records to unknown, then reads admission evidence. A missing event or inspect error keeps unknown. Reconcile never invokes prompt and never invents an attempt. There is no automatic resend API, including for rejected records; a deliberate new request requires a new requestId.

Delivery uses a real composed AbortSignal with a timer and cleaned-up listener. Already aborted/unavailable host is rejected before prompt. Cancellation, timeout, ordinary exception, or nonaccepted host response after invoking prompt is unknown. Host may continue admission after timeout; do not show unknown as cancelled/not received. Host requestId is the stable messageId, not the external idempotency key. Exactly-once is not claimed.

Default reconcile reader cold-inspects the pinned target using sessionController.inspect, verifies meta.id, and accepts only matching user/message source.rpcId or agent/inbox/spliced inserted[].source.rpcId. It persists event type/seq and admission separately from attempts. `readEvidence({sessionId,requestId,signal})` can be injected by the trusted integration if page-based evidence is needed. It must return {sessionId,requestId,accepted:true,seq,type} only for proven admission. It is not a JSON/body-supplied capability.

Execution remains unknown in this stage: admission does not set claimed/running/ended. 005 may integrate the existing command-outcome observer for live execution, but must persist genuine attribution before showing execution progress; missing historical claimed events must stay unknown. No turn/end inference is implemented here.

The reply record and original responseState=replied are one transaction **before return delivery**, even if its target is subsequently stale or return prompt fails. Review accepted/rejected remains unchanged. Rebinding never redirects the reply to a new session. Original target binding+revision must still identify the reply sender; old source routing is revalidated before return delivery.

Limits are persisted transactionally: body 30000 chars, conversation max 8 messages/hops, per sender 30 new messages/minute. Replays consume no extra slot. Reply has no implicit send/ack echo.

Fresh source/target checks occur after reservation and before dispatch. Two different SQLite stores do not provide an atomic binding+message lease: a rebind after final validation may still admit to the pinned old session. No rerouting occurs. 005 owns any common short dispatch lease and entry-point serialization; if not implemented, expose this limitation and do not claim atomic revocation.

Close the message store on plugin disposal; tools and event subscribers remain 005 ownership. This task has not changed index/client/package, installed or restarted anything, or called a business model. Full regression/build and real tool/HTTP integration are SESS-007; actual DSH behavior is SESS-008.
