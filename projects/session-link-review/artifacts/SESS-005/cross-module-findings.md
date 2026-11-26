# Cross-module finding for Commander routing

Confirmed during SESS-005 fault integration, 2026-11-25. Affects both `src/command-message-store.js` (004 ownership) and `src/session-root-store.js` (003 ownership). 005 did not edit either implementation.

Both constructors allocate `new DatabaseSync(file)` and execute PRAGMA before entering their cleanup try/catch. Invalid SQLite bytes make PRAGMA throw. The constructor never returns its handle, so runtime cannot close it; on Windows the file remains EBUSY until process exits. This is narrower than normal schema-version rejection, which already closes its handle and is covered by the green 005 feature-isolation test.

Reproduce without DSH/models: `node projects/session-link-review/artifacts/SESS-005/store-constructor-leak-probe.mjs`. Probe uses isolated temp directories and child processes; parent cleanup happens after child exits, so no escaped temp leak remains. Current raw `store-constructor-leak-probe.log`:

```
command-message-store.js
constructor: ERR_SQLITE_ERROR
handle retained: EBUSY
session-root-store.js
constructor: ERR_SQLITE_ERROR
handle retained: EBUSY
```

Requested routed correction: encompass every statement after DatabaseSync creation in exception-safe close logic, including PRAGMA/BEGIN. Guard ROLLBACK because BEGIN may never have succeeded; always close the allocated handle. Preserve successful transactions/schema/records. Add corrupted-file constructor test verifying byte preservation and handle release on Windows. This is a lifecycle edge needing owner correction before final stable-candidate QA; it is not justification to modify other modules from 005.

005 itself isolates initialization errors as STORAGE_UNAVAILABLE and retains legacy routes/root capability when message storage alone fails. That does not release a handle hidden inside the throwing constructor and is not claimed as a fix for this finding.

Coordinator subsequently explicitly expanded 005 ownership to the narrow root-store constructor fix. Root PRAGMA initialization is now inside its existing exception-safe try/catch; guarded ROLLBACK then close then rethrow covers failure before BEGIN as well. New session-link-store-lifecycle.test.js checks invalid DB bytes and unsupported schema, byte preservation and immediate rename (Windows retained handles make this fail). Message-store remains assigned to 006/original004 author; probe path above is their precise reproducible input. Do not treat the earlier log as evidence about the updated root implementation.
