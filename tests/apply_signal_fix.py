"""Apply the AbortSignal threading fix to model-dispatch-api.js.

The host's startActivation consumes `signal` unconditionally
(dsh-subagent lib/index.js materialize(): `inputs.signal.throwIfAborted()`),
so an omitted signal throws TypeError before the child session is created.

This script does exact-string replacements on the raw bytes so that line
endings and the file's compact style are preserved byte-for-byte outside the
two edited spans. It refuses to touch the file if either span is not found
exactly once, so it can never half-apply.
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TARGET = ROOT / "plugin" / "dsh-agent-team" / "src" / "model-dispatch-api.js"

EDITS = [
    # 1. accept the caller's cancellation signal on the API factory
    (
        "export function createModelDispatchApi({store,adapter,authorize,readAuth,resolveContext,resolveDispatchPrompt,now=Date.now,ttlMs=300000,dispatchTimeoutMs=30000}) {",
        "export function createModelDispatchApi({store,adapter,authorize,readAuth,resolveContext,resolveDispatchPrompt,now=Date.now,ttlMs=300000,dispatchTimeoutMs=30000,signal=null}) {",
    ),
    # 2. forward it to the adapter, which forwards it to the host
    (
        "adapter.dispatch({parent:c.parent,cwd:c.cwd,prompt:p.promptText,selection:p.selectionResolved,childId:dispatch.childId,maxDepth:c.maxDepth})",
        "adapter.dispatch({parent:c.parent,cwd:c.cwd,prompt:p.promptText,selection:p.selectionResolved,childId:dispatch.childId,maxDepth:c.maxDepth,signal})",
    ),
]

# Edits already applied to the working tree are skipped rather than failing.
OPTIONAL = {
    EDITS[0][0],
    EDITS[1][0],
}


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
            print(f"ABORT: expected exactly 1 occurrence, found 0 for: {old[:70]}...")
            return 2
        n = data.count(old_b)
        if n != 1:
            print(f"ABORT: expected exactly 1 occurrence, found {n} for: {old[:70]}...")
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
