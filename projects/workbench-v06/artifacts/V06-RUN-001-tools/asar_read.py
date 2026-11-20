"""Read-only DSH app.asar inspector for V06-RUN-001.

Never writes to the archive. Extraction writes byte-identical copies plus a
sha256 manifest, so every citation can be re-verified.

Usage:
  python asar_read.py list <regex>            # list matching internal paths
  python asar_read.py extract <outdir> <prefix> [<prefix> ...]
"""
import hashlib
import json
import os
import re
import struct
import sys
import time
from pathlib import Path

ARCHIVE = Path(r"C:\Users\Administrator\AppData\Local\Programs\DSH Desktop\resources\app.asar")


def open_header(archive: Path):
    with archive.open("rb") as f:
        prefix = f.read(16)
        header_size = struct.unpack("<I", prefix[12:16])[0]
        header = json.loads(f.read(header_size))
        data_start = 8 + struct.unpack("<I", prefix[4:8])[0]
    return header, data_start


def walk(tree, parent=""):
    for name, entry in tree.get("files", {}).items():
        path = f"{parent}/{name}" if parent else name
        if "files" in entry:
            yield from walk(entry, path)
        elif "offset" in entry:
            yield path, entry


def cmd_list(header, pattern):
    rx = re.compile(pattern, re.IGNORECASE)
    rows = [(p, e) for p, e in walk(header) if rx.search(p)]
    print(f"# archive={ARCHIVE} files_matched={len(rows)} at={now()}")
    for p, e in rows:
        print(f"{int(e['size']):>10}  {p}")


def cmd_extract(header, data_start, outdir, prefixes):
    out = Path(outdir)
    out.mkdir(parents=True, exist_ok=True)
    manifest = {"archive": str(ARCHIVE), "archiveBytes": ARCHIVE.stat().st_size,
                "readAt": now(), "files": []}
    matched = [(p, e) for p, e in walk(header) if any(p == pre or p.startswith(pre + "/") for pre in prefixes)]
    with ARCHIVE.open("rb") as f:
        for p, e in matched:
            f.seek(data_start + int(e["offset"]))
            data = f.read(int(e["size"]))
            dest = out / p
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
            manifest["files"].append({"path": p, "bytes": len(data),
                                      "sha256": hashlib.sha256(data).hexdigest()})
    manifest["count"] = len(manifest["files"])
    (out / "_extract-manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"# extracted={manifest['count']} -> {out} at={now()}")


def now():
    return time.strftime("%Y-%m-%dT%H:%M:%S%z")


def main():
    header, data_start = open_header(ARCHIVE)
    if sys.argv[1] == "list":
        cmd_list(header, sys.argv[2])
    elif sys.argv[1] == "extract":
        cmd_extract(header, data_start, sys.argv[2], sys.argv[3:])
    else:
        raise SystemExit("unknown command")


if __name__ == "__main__":
    main()
