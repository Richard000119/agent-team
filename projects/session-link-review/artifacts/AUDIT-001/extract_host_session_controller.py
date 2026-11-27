#!/usr/bin/env python3
"""AUDIT-001: read-only extract of @deepseek-ai/dsh-api-session-controller from app.asar.

Purpose: verify the REAL host API surface (create / inspect / selectModel / prompt)
that plugin/dsh-agent-team/src/session-root-adapter.js and session-delivery.js
depend on. Read-only against the installed archive; writes only into the
project artifacts folder.
"""
import json
import os
import struct
import sys
from pathlib import Path

ARCHIVE = Path(r"C:\Users\Administrator\AppData\Local\Programs\DSH Desktop\resources\app.asar")
OUT = Path(r"D:\技术研发部\agent-team\projects\session-link-review\artifacts\AUDIT-001\host-session-controller")

PREFIX = "node_modules/@deepseek-ai/dsh-api-session-controller"


def load_header(fh):
    prefix = fh.read(16)
    header_size = struct.unpack("<I", prefix[12:16])[0]
    header = json.loads(fh.read(header_size))
    base = 8 + struct.unpack("<I", prefix[4:8])[0]
    return header, base


def walk(tree, parent=""):
    for name, entry in tree.get("files", {}).items():
        path = parent + "/" + name if parent else name
        if "files" in entry:
            yield from walk(entry, path)
        else:
            yield path, entry


def main():
    if not ARCHIVE.is_file():
        print(f"ARCHIVE_MISSING: {ARCHIVE}")
        return 2
    with ARCHIVE.open("rb") as fh:
        header, base = load_header(fh)
        found = []
        for path, entry in walk(header):
            if path.startswith(PREFIX) and "offset" in entry:
                found.append((path, entry))
        print(f"matched {len(found)} entries under {PREFIX}")
        written = []
        for path, entry in found:
            fh.seek(base + int(entry["offset"]))
            data = fh.read(entry["size"])
            dest = OUT / path[len("node_modules/@deepseek-ai/dsh-api-session-controller"):].lstrip("/")
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
            written.append((path, len(data)))
        for p, n in sorted(written):
            print(f"  {p}  ({n} bytes)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
