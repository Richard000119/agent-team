"""Update the p0-api.test.js broken-group fixture to the D-13 project boundary.

D-13 changed the scan contract: a directory under projects/ WITHOUT a
project.json is not a legacy project and is skipped (p0-read.py L84). The old
fixture created an EMPTY directory and expected partial===true, which now
fails because the directory is correctly ignored.

The test's intent is to prove that a GENUINELY BROKEN project is reported
and redacted. The correct fixture is therefore a project that HAS the
manifest but whose ledger files are missing or corrupt, so the six-file
check passes and the subsequent read fails.

This script performs an exact byte-level replacement of the fixture line and
refuses to half-apply.
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TARGET = ROOT / "plugin" / "dsh-agent-team" / "test" / "p0-api.test.js"

OLD = (
    " await mkdir(join(f.root,'projects','broken-group'));"
    "const badRead=await f.call('p0-read',{},true);"
    "assert.equal(badRead.status,200);"
    "assert.equal(badRead.body.data.partial,true)"
)

NEW = (
    " // D-13 project boundary: a directory without project.json is not a legacy\n"
    " // project and is skipped by the scan (p0-read.py L84). A genuinely broken\n"
    " // project must therefore carry the manifest and fail on its ledger files.\n"
    " const brokenRoot=join(f.root,'projects','broken-group');"
    "await mkdir(brokenRoot,{recursive:true});"
    "await writeFile(join(brokenRoot,'project.json'),'{}');"
    "await writeFile(join(brokenRoot,'tasks.json'),'{');"
    "const badRead=await f.call('p0-read',{},true);"
    "assert.equal(badRead.status,200);"
    "assert.equal(badRead.body.data.partial,true)"
)


def main() -> int:
    data = TARGET.read_bytes()
    original = data
    old_b = OLD.encode("utf-8")
    new_b = NEW.encode("utf-8")

    if old_b not in data:
        if new_b in data:
            print("  already applied")
            return 0
        print("ABORT: the fixture line was not found exactly")
        return 2

    n = data.count(old_b)
    if n != 1:
        print(f"ABORT: expected exactly 1 occurrence, found {n}")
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
