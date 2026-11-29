"""Apply the index.js half of the AbortSignal fix.

The model-dispatch route must hand the API a REAL AbortSignal: the host's
startActivation calls `signal.throwIfAborted()` unconditionally, so an
undefined signal throws TypeError before the child session is created.

This route builds an AbortController per request, forwards its signal into
createModelDispatchApi({... signal}), and aborts it when the client request
is aborted so a disconnected caller cancels the pending activation.

Byte-level exact replacement; refuses to half-apply.
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TARGET = ROOT / "plugin" / "dsh-agent-team" / "src" / "index.js"

EDITS = [
    # 1. build a per-request AbortController and wire it to the request's
    #    abort event, right after the body has been read.
    (
        "      try{body=await readBody(request)}catch(error){return rejected(error.status===413?'BODY_TOO_LARGE':'INVALID_JSON',error.status===413?413:400)}",
        "      try{body=await readBody(request)}catch(error){return rejected(error.status===413?'BODY_TOO_LARGE':'INVALID_JSON',error.status===413?413:400)}\n"
        "      // The host's startActivation consumes `signal` unconditionally\n"
        "      // (dsh-subagent materialize(): `inputs.signal.throwIfAborted()`), so an\n"
        "      // undefined signal throws TypeError before the child session exists.\n"
        "      // Forward a real signal, and cancel the pending activation when the\n"
        "      // client disconnects.\n"
        "      const dispatchAbort=new AbortController()\n"
        "      request.signal?.addEventListener('abort',()=>dispatchAbort.abort(request.signal.reason),{once:true})",
    ),
    # 2. pass the signal into the API factory
    (
        "        const api=createModelDispatchApi({store:modelStore,adapter,readAuth,resolveContext:context,resolveDispatchPrompt:async input=>createCliPromptResolver({python:config.python,root:config.workspaceRoot,workspaceId:input.taskRef?.workspaceId})(input)})",
        "        const api=createModelDispatchApi({store:modelStore,adapter,readAuth,resolveContext:context,resolveDispatchPrompt:async input=>createCliPromptResolver({python:config.python,root:config.workspaceRoot,workspaceId:input.taskRef?.workspaceId})(input),signal:dispatchAbort.signal})",
    ),
]


def main() -> int:
    data = TARGET.read_bytes()
    original = data
    applied = 0
    for old, new in EDITS:
        old_b = old.encode("utf-8")
        new_b = new.encode("utf-8")
        if old_b not in data:
            if new_b in data:
                print(f"  already applied: {old[:60]}...")
                continue
            print(f"ABORT: span not found: {old[:80]}...")
            return 2
        n = data.count(old_b)
        if n != 1:
            print(f"ABORT: expected exactly 1 occurrence, found {n} for: {old[:80]}...")
            return 2
        data = data.replace(old_b, new_b)
        applied += 1

    crlf_before = original.count(b"\r\n")
    crlf_after = data.count(b"\r\n")
    print(f"  CRLF before={crlf_before} after={crlf_after}")
    if crlf_before != crlf_after:
        print("ABORT: the edit would change line endings")
        return 2

    TARGET.write_bytes(data)
    print(f"  applied {applied} edit(s); wrote {TARGET.relative_to(ROOT)} ({len(original)} -> {len(data)} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
