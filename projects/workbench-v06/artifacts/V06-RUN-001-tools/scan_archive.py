"""Read-only full-archive token scan for V06-RUN-001 rev.2.

Iterates every text file inside app.asar and reports lines matching a regex.
Never writes to the archive; prints to stdout only.

Usage: python scan_archive.py <regex> [extensions]
"""
import json
import re
import struct
import sys
import time
from pathlib import Path

ARCHIVE = Path(r"C:\Users\Administrator\AppData\Local\Programs\DSH Desktop\resources\app.asar")
TEXT_EXT = (".js", ".cjs", ".mjs", ".ts", ".json", ".yml", ".yaml")
MAX_BYTES = 8 * 1024 * 1024


def walk(tree, parent=""):
    for name, entry in tree.get("files", {}).items():
        path = f"{parent}/{name}" if parent else name
        if "files" in entry:
            yield from walk(entry, path)
        elif "offset" in entry:
            yield path, entry


def main() -> None:
    rx = re.compile(sys.argv[1])
    exts = tuple(sys.argv[2].split(",")) if len(sys.argv) > 2 else TEXT_EXT
    with ARCHIVE.open("rb") as f:
        prefix = f.read(16)
        header_size = struct.unpack("<I", prefix[12:16])[0]
        header = json.loads(f.read(header_size))
        data_start = 8 + struct.unpack("<I", prefix[4:8])[0]
        scanned = skipped = 0
        hits = []
        for path, entry in walk(header):
            if not path.endswith(exts):
                continue
            size = int(entry["size"])
            if size > MAX_BYTES:
                skipped += 1
                continue
            scanned += 1
            f.seek(data_start + int(entry["offset"]))
            text = f.read(size).decode("utf-8", "replace")
            if not rx.search(text):
                continue
            for number, line in enumerate(text.splitlines(), 1):
                if rx.search(line):
                    hits.append((path, number, line.strip()[:240]))
    print(f"# archive={ARCHIVE} at={time.strftime('%Y-%m-%dT%H:%M:%S%z')}")
    print(f"# regex={sys.argv[1]} ext={','.join(exts)} scanned={scanned} skipped_large={skipped}")
    print(f"# files_with_hits={len({h[0] for h in hits})} lines_with_hits={len(hits)}")
    for path, number, line in hits:
        print(f"{path}:{number}: {line}")


if __name__ == "__main__":
    main()
