"""Restore LF line endings on files edited in place.

The repo declares `* -text` with `core.autocrlf=false` in .gitattributes,
with the explicit note that bytes and hashes in evidence files are audit
anchors and must not be EOL-normalised. The editing tool used for this
change wrote CRLF into files that were LF-only in HEAD, which rewrites every
byte of the file and would silently change the recorded hashes.

This script converts CRLF -> LF for the named files and reports the byte
counts before and after so the change is auditable.
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def counts(data: bytes):
    crlf = sum(1 for i in range(len(data) - 1) if data[i] == 13 and data[i + 1] == 10)
    lf = sum(1 for b in data if b == 10)
    return crlf, lf


def main() -> int:
    changed = 0
    for relative in sys.argv[1:]:
        path = ROOT / relative
        data = path.read_bytes()
        before = counts(data)
        if b"\r\n" not in data:
            print(f"  {relative}: already LF-only (no change)")
            continue
        fixed = data.replace(b"\r\n", b"\n")
        path.write_bytes(fixed)
        after = counts(fixed)
        print(f"  {relative}: {before[0]} CRLF -> {after[0]} CRLF; bytes {len(data)} -> {len(fixed)}")
        changed += 1
    print(f"converted {changed} file(s) to LF")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
