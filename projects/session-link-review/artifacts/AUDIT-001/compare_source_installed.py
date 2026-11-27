#!/usr/bin/env python3
"""AUDIT-001: compare workspace plugin source vs installed host plugin, byte-level."""
import hashlib
import json
import os
import sys

WS = r"D:\技术研发部\agent-team\plugin\dsh-agent-team"
INST = os.path.expandvars(r"%APPDATA%\dsh-desktop\harness\profiles\web\node_modules\dsh-agent-team")
OUT = r"D:\技术研发部\agent-team\projects\session-link-review\artifacts\AUDIT-001\source-vs-installed.json"

RUNTIME_DIRS = ("src", "lib", "templates", "docs")
RUNTIME_FILES = ("package.json", "cordis.patch.yml", "README.md", "LICENSE")


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 16), b""):
            h.update(chunk)
    return h.hexdigest()


def collect(root):
    out = {}
    for d in RUNTIME_DIRS:
        base = os.path.join(root, d)
        if not os.path.isdir(base):
            continue
        for dirpath, _dirnames, filenames in os.walk(base):
            for fn in filenames:
                p = os.path.join(dirpath, fn)
                rel = os.path.relpath(p, root).replace("\\", "/")
                out[rel] = p
    for fn in RUNTIME_FILES:
        p = os.path.join(root, fn)
        if os.path.isfile(p):
            out[fn] = p
    return out


def main():
    ws = collect(WS)
    inst = collect(INST)
    rows = []
    for rel in sorted(set(ws) | set(inst)):
        in_ws, in_inst = rel in ws, rel in inst
        wh = sha256(ws[rel]) if in_ws else None
        ih = sha256(inst[rel]) if in_inst else None
        if in_ws and in_inst:
            state = "identical" if wh == ih else "differs"
        elif in_ws:
            state = "worktree-only"
        else:
            state = "installed-only"
        rows.append({
            "file": rel,
            "state": state,
            "worktree_sha256": wh,
            "installed_sha256": ih,
            "worktree_bytes": os.path.getsize(ws[rel]) if in_ws else None,
            "installed_bytes": os.path.getsize(inst[rel]) if in_inst else None,
        })

    summary = {
        "worktree_root": WS,
        "installed_root": INST,
        "worktree_runtime_files": len(ws),
        "installed_runtime_files": len(inst),
        "identical": sum(1 for r in rows if r["state"] == "identical"),
        "differs": sum(1 for r in rows if r["state"] == "differs"),
        "worktree_only": sum(1 for r in rows if r["state"] == "worktree-only"),
        "installed_only": sum(1 for r in rows if r["state"] == "installed-only"),
    }
    result = {"summary": summary, "files": rows}
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(result, fh, ensure_ascii=False, indent=2)

    print(json.dumps(summary, ensure_ascii=False, indent=2))
    print("\n--- NOT identical ---")
    for r in rows:
        if r["state"] != "identical":
            print(f"[{r['state']:14}] {r['file']}  ws={r['worktree_bytes']} inst={r['installed_bytes']}")


if __name__ == "__main__":
    main()
