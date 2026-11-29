"""Guard the API against recording `accepted` for a cancelled dispatch.

Second defect found while fixing the timeout-abort gap.

    The adapter is handed an AbortSignal. When the dispatch is cancelled
    (client disconnect or internal timeout), the host call ends. But the
    adapter can still RESOLVE with the pre-reserved childId - that is exactly
    what a host that observes the abort and returns a receipt does. The API
    then checked only `result.childId === dispatch.childId` and wrote
    `accepted`.

    So a cancelled dispatch was recorded as `accepted`: the ledger claimed a
    delivery that was explicitly cancelled.

Fix: before writing `accepted`, check that the composed signal was not
aborted. An aborted dispatch keeps its `unknown` status.

This script performs an exact byte-level replacement, refuses to half-apply,
and does not change the file's line endings.
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TARGET = ROOT / "plugin" / "dsh-agent-team" / "src" / "model-dispatch-api.js"

OLD = """    if(result?.childId!==dispatch.childId)throw new Error('child mismatch')
    return {ok:true,data:store.update(dispatch.dispatchId,{status:'accepted'})}
"""

NEW = """    if(result?.childId!==dispatch.childId)throw new Error('child mismatch')
    // A cancelled dispatch must never be recorded as `accepted`. The adapter
    // may still resolve with the pre-reserved childId after the abort (that is
    // what a host that observes the cancellation and returns a receipt does),
    // and the childId check alone would then record a delivery that was
    // explicitly cancelled.
    if(controller.signal.aborted)return {ok:true,data:store.get(dispatch.dispatchId)}
    return {ok:true,data:store.update(dispatch.dispatchId,{status:'accepted'})}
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
        print("ABORT: the accepted-write block was not found exactly")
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
