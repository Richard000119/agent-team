"""Apply the dispatchTimeout -> abort fix to model-dispatch-api.js.

Defect (recorded by the acceptance review of commit c6a54cd):

    model-dispatch-api.js:52 used Promise.race([adapter.dispatch(...), timeout]).
    When the timeout won, the race settled and the catch block returned the
    `unknown` record, but the underlying adapter.dispatch call was NEVER
    cancelled. The host could therefore keep creating the child session AFTER
    the HTTP response had already returned.

    Only the CLIENT-DISCONNECT path aborted (index.js binds request.signal).
    The TIMEOUT path did not.

Fix: the API owns an internal AbortController. On timeout it aborts that
controller, which is the signal actually handed to adapter.dispatch. The
caller's signal (if any) is also honoured, so a client disconnect and an
internal timeout both cancel the pending activation.

This script performs an exact byte-level replacement, refuses to half-apply,
and does not change the file's line endings.
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TARGET = ROOT / "plugin" / "dsh-agent-team" / "src" / "model-dispatch-api.js"

OLD = """   try{
    let timer
    const result=await Promise.race([adapter.dispatch({parent:c.parent,cwd:c.cwd,prompt:p.promptText,selection:p.selectionResolved,childId:dispatch.childId,maxDepth:c.maxDepth,signal}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('unknown')),dispatchTimeoutMs)})]).finally(()=>clearTimeout(timer))
    if(result?.childId!==dispatch.childId)throw new Error('child mismatch')
    return {ok:true,data:store.update(dispatch.dispatchId,{status:'accepted'})}
   }catch{return {ok:true,data:store.get(dispatch.dispatchId)}}
"""

NEW = """   try{
    // The dispatch must be cancellable from BOTH sides: a client disconnect
    // (the caller-supplied `signal`) and an internal timeout. Promise.race
    // alone only settles the race - it does NOT stop the adapter, so the host
    // could keep creating the child session after the response had returned.
    // An internal controller is composed with the caller's signal so the
    // signal actually handed to adapter.dispatch is aborted on either path.
    const controller=new AbortController()
    const abort=reason=>{if(!controller.signal.aborted)controller.abort(reason)}
    if(signal){if(signal.aborted)abort(signal.reason);else signal.addEventListener('abort',()=>abort(signal.reason),{once:true})}
    let timer
    const result=await Promise.race([adapter.dispatch({parent:c.parent,cwd:c.cwd,prompt:p.promptText,selection:p.selectionResolved,childId:dispatch.childId,maxDepth:c.maxDepth,signal:controller.signal}),new Promise((_,reject)=>{timer=setTimeout(()=>{abort(new Error('dispatch timeout'));reject(new Error('unknown'))},dispatchTimeoutMs)})]).finally(()=>clearTimeout(timer))
    if(result?.childId!==dispatch.childId)throw new Error('child mismatch')
    return {ok:true,data:store.update(dispatch.dispatchId,{status:'accepted'})}
   }catch{return {ok:true,data:store.get(dispatch.dispatchId)}}
"""


def main() -> int:
    data = TARGET.read_bytes()
    original = data
    old_b = OLD.encode("utf-8")
    new_b = NEW.encode("utf-8")

    if old_b not in data:
        if new_b in data:
            print("  already applied")
            return 0
        print("ABORT: the dispatch block was not found exactly")
        return 2

    if data.count(old_b) != 1:
        print(f"ABORT: expected exactly 1 occurrence, found {data.count(old_b)}")
        return 2

    data = data.replace(old_b, new_b)

    crlf_before = original.count(b"\r\n")
    crlf_after = data.count(b"\r\n")
    print(f"  CRLF before={crlf_before} after={crlf_after}")
    if crlf_before != crlf_after:
        print("ABORT: the edit would change line endings")
        return 2

    TARGET.write_bytes(data)
    print(f"  wrote {TARGET.relative_to(ROOT)} ({len(original)} -> {len(data)} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
