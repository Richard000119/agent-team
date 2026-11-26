# SESS-005 HTTP/tool integration v1 (for SESS-006)

Transport: POST `/api/agent-team/session-link` (owner-only exact Fetch route); the same actions are also accepted by existing POST `/api/agent-team` before tracker-specific guards. Both invoke one runtime and the same roots/messages instances. GET dedicated endpoint returns `{ok:true,data:{capabilities}}`; existing GET metadata adds `sessionLink: capabilities`. No DB is created by capability GET alone.

All POST JSON: `{contractVersion:1,action,...input,sourceBindingId?}`. Unknown fields/actions, missing/wrong version, body Auth/sender/caller/actor/role fields are rejected. `sourceBindingId` is an explicit owner-on-behalf route selection, never an authenticated model session. The backend strips transport fields before calling services. Responses: `{ok:true,data}` or `{ok:false,error:{code,message},status}` with matching HTTP error status. `ok:true` does not imply execution: inspect `data.operation.state` or `data.message.deliveryState`.

| action | input after transport fields | data |
|---|---|---|
| session-root-ensure | operationId,workspaceId,mode,sessionId?,title?,agentPreset?,modelPolicy,selection? | {operation,sessionId,replayed} |
| session-root-bind | operationId,workspaceId,slot,sessionId,expectedRevision | {binding,replayed} |
| session-root-inspect | operationId?,bindingId? | {operation?,binding?,bindings?}; empty input discovers all owner-visible bindings |
| command-message-send | requestId,targetBindingId,expectedRevision,body,conversationId?,kind? | {message,replayed} |
| command-message-reply | requestId,replyToMessageId,body | {message,replayed} |
| command-message-inspect | messageId?,conversationId?,limit? | {items} |
| command-message-reconcile | messageId | {message}; cold evidence only, never resend |

Owner messages require sourceBindingId. Root management/discovery does not. Existing roots: modelPolicy preserve, explicit sessionId, no creation fallback. New roots: modelPolicy explicit, selection {provider,model,reasoningEffort?}; selectModel changes host global default in background. ensure does not bind; bind is a separate action/operationId. Only owner appoints overall-commander; overall is optional. Roles/slot exactly overall-commander/project-commander. CAS uses expectedRevision=0 for initial bind, actual positive revision for replacement/send.

Example discovery: `{contractVersion:1,action:'session-root-inspect'}`. Then send `{contractVersion:1,action:'command-message-send',sourceBindingId:overall.bindingId,requestId:'operator-unique-id',targetBindingId:project.bindingId,expectedRevision:project.revision,body:'请汇报阻塞项'}`. This is human owner-on-behalf, distinct from a tool call.

Capabilities structure (stable v1):

```js
{
 contractVersion:1,
 roots:{available,inspect,create,bind,reason},
 messages:{available,send,reply,inspect,reconcile,reason},
 tools:{available,registered,names,reason},
 model:{explicitSelection,changesHostDefault:true},
 delivery:{atomicRevocation:false,executionTracking:false,executionDefault:'unknown',acceptedMeans:'admitted'}
}
```

Booleans report actual loaded host method/registration availability, not real DSH acceptance. Missing helper/tools/current-working-directory disable tools explicitly; HTTP may remain usable. Missing create or model selection disables new creation while existing inspect/bind may remain available. No model/catalog call is used as a probe. Service errors return structured unavailable (503); old plugin routes remain loaded. Store initialization errors are isolated to this feature. `registered` counts actual successful tool registry registrations; registration is rolled back on partial failure.

Model availability additionally requires loaded llm.resolveCallConfig and agentDefaultModel.currentSelection methods (method presence only, no invocation); missing model services disable new creation/send/reply while cold inspect/bind/read remain usable. Roots and message databases initialize separately on first use. A message storage failure disables messages without disabling root discovery. Tools register once at plugin initialization; absent optional tools/helper/current-directory is reported unavailable until plugin reload. Native host JSON-schema validation may report ToolArgsError before the business execute wrapper; valid-shaped business calls return the documented envelope.

UI must show atomicRevocation:false boundary: rebinding does not atomically revoke a message already validated for its fixed old endpoint. No cross-store lease implemented or claimed. Messages remain executionState unknown; accepted means admitted only. Missing claimed events are not reconstructed from turn/end. This integration adds no outcome subscriber for messages; it leaves unknown truthful, so there is no extra message subscription to clean up. Existing legacy outcome subscriptions remain independent.

Tools: session_root_ensure/bind/inspect and command_message_send/reply/inspect/reconcile. Their args contain service input only, never Auth/sourceBindingId/contractVersion/action. Backend reads exec.agent.id, exact session header, and workingDirectory.get(session); verifies current live Agent identity when available, registered workspace membership/root/archive/path, then calls the same services. No title/role/body identity is trusted. Missing/invalid execution context fails closed. All tool output is the same envelope rendered as JSON text. Helper is dynamically imported from optional `@deepseek-ai/dsh-tools`, never replaced by a production shim.

Ownership: 005 owns index.js/package.json/new tools+runtime modules and integration tests. 006 owns client.js/generated lib/client.js/docs; no shared index edits. Candidate version is 0.5.8-session-link.1 (coordinator decision); package and GET metadata match. No install/pack/restart/model calls in this task.

Package files whitelist now includes docs/*.md for SESS-006's packaged guide. Test-only host compiler uses the archived SESS-002 schema.js/json-schema.js with ancillary dependency stubs; production always dynamically resolves installed @deepseek-ai/dsh-tools. Constructor handle leak findings in the existing root/message stores are separately recorded in cross-module-findings.md; the explicitly authorized root correction and still separately owned message correction are detailed below.

Expanded ownership correction: Commander authorized 005 to fix only root-store constructor cleanup; PRAGMA now falls within its try/catch, guarded rollback/close/rethrow. For 006/original004 message fix, exact no-model probe is `node projects/session-link-review/artifacts/SESS-005/store-constructor-leak-probe.mjs`; script runs both stores in child processes. Keep original invalid DB bytes; do not delete/recreate user DB. Constructor errors before BEGIN need a guarded rollback before close. New root regression is test/session-link-store-lifecycle.test.js. No other root API or message implementation change by 005.
