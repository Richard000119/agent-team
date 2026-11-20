#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Independent verification of the r3 F-1 fix.

Discipline mirrors the fix: NO hash literal is typed in this script. Probes are
built by reading the artifact files and extracting the identity value with a
regex, so the check is robust to reformatting and can never compare a typed
constant against the file.
"""
import hashlib
import json
import re
from pathlib import Path

ART = Path(r"D:\技术研发部\agent-team\projects\workbench-live-readonly\artifacts")
MD = ART / "LIVE-001-host-inventory.md"
JS = ART / "LIVE-001-evidence.json"
TGZ = Path(
    r"D:\技术研发部\agent-team\projects\workbench-p0\artifacts\release"
    r"\r2-readme-repack\dsh-agent-team-0.5.1.tgz"
)

data = TGZ.read_bytes()
good = hashlib.sha256(data).hexdigest().upper()
bad = good[:48] + "C" + good[49:]
md_t = MD.read_text(encoding="utf-8")
js_t = JS.read_text(encoding="utf-8")
md_lines = md_t.splitlines()
js_lines = js_t.splitlines()

ok = True
print("recomputed good :", good, " idx48=", good[48])
print("derived    bad  :", bad, " idx48=", bad[48])
print()

print("=" * 78)
print("A. the 6 identity fields -- each must equal the recomputed value")
print("=" * 78)
# For each target: find the line by a structural marker, then assert the
# 64-hex value ON that line equals the recomputed value.
def find_line(lines, marker, label):
    hits = [(i + 1, ln) for i, ln in enumerate(lines) if marker in ln]
    if len(hits) != 1:
        print("  FAIL %-34s marker matched %d line(s), expected 1" % (label, len(hits)))
        return None
    return hits[0]


targets = [
    (md_lines, "→ 7BA63D", "md D-1 命令输出块"),
    (md_lines, "| SHA256 | `", "md D-1 身份锚 SHA256 行"),
    (md_lines, "| 1 | 候选包 hash 实算 =", "md §4 结论表 #1"),
    (md_lines, "| C-03 | `Get-FileHash <candidate tgz> -Algorithm SHA256` |", "md §5 C-03 摘录"),
]
for lines, marker, label in targets:
    hit = find_line(lines, marker, label)
    if not hit:
        ok = False
        continue
    lineno, text = hit
    m = re.search(r"[0-9A-F]{64}", text)
    if not m:
        print("  FAIL %-34s L%d: no 64-hex string" % (label, lineno))
        ok = False
        continue
    val = m.group(0)
    same = val == good
    ok &= same
    print("  %s %-34s L%d: idx48=%s  ==recomputed? %s"
          % ("PASS" if same else "FAIL", label, lineno, val[48], same))

# json candidatePackage.sha256 -- via parsed object, then locate its line
obj = json.loads(js_t)
field = obj["candidatePackage"]["sha256"]
same = field == good
ok &= same
loc = [i + 1 for i, ln in enumerate(js_lines) if '"sha256"' in ln and field in ln]
print("  %s %-34s L%s: idx48=%s  ==recomputed? %s"
      % ("PASS" if same else "FAIL", "json candidatePackage.sha256",
         ",".join(map(str, loc)), field[48], same))

# json C-03 note -- locate the C-03 object, then its "note" line
c03_idx = [i for i, ln in enumerate(js_lines) if '"id": "C-03"' in ln]
if len(c03_idx) != 1:
    print("  FAIL %-34s C-03 id matched %d lines" % ("json commandLog C-03 note", len(c03_idx)))
    ok = False
else:
    note_line = None
    for j in range(c03_idx[0], min(c03_idx[0] + 8, len(js_lines))):
        if '"note"' in js_lines[j]:
            note_line = (j + 1, js_lines[j])
            break
    if not note_line:
        print("  FAIL json commandLog C-03 note: note line not found")
        ok = False
    else:
        lineno, text = note_line
        m = re.search(r"[0-9A-F]{64}", text)
        val = m.group(0) if m else ""
        same = val == good
        ok &= same
        print("  %s %-34s L%d: idx48=%s  ==recomputed? %s"
              % ("PASS" if same else "FAIL", "json commandLog C-03 note",
                 lineno, val[48] if val else "?", same))

print()
print("=" * 78)
print("B. full-length wrong value must NOT appear anywhere (expect 0)")
print("=" * 78)
for path, t in ((MD, md_t), (JS, js_t)):
    n = t.count(bad)
    ok &= n == 0
    print("  %s %-32s occurrences = %d" % ("PASS" if n == 0 else "FAIL", path.name, n))

print()
print("=" * 78)
print("C. every 'C47C419' occurrence must be ABBREVIATED (never inside a 64-hex run)")
print("=" * 78)
for path, t in ((MD, md_t), (JS, js_t)):
    total = full = 0
    for m in re.finditer(r"C47C419", t):
        total += 1
        if re.search(r"[0-9A-F]{64}", t[m.start() - 10 : m.end() + 10]):
            full += 1
    ok &= full == 0
    print("  %s %-32s total=%d, inside-64-hex-run=%d"
          % ("PASS" if full == 0 else "FAIL", path.name, total, full))

print()
print("=" * 78)
print("D. the three false statements gone from LIVE PROSE; change-log quotes kept")
print("=" * 78)
md_live = md_t.split("## 8. rev.3 修订说明")[0]
js_localrec = obj["candidatePackage"]["sha256Provenance"]["localRecompute"]
forbidden = [
    (md_live, "与本文档记录值**逐字符相同**", "md L48 (live prose)"),
    (js_localrec, "与本字段逐字符相同", "json localRecompute (field)"),
    (md_live, "原产物记录的 `…C47D419…` 才是正确的", "md §7 F-1 (live prose)"),
]
for text, needle, label in forbidden:
    present = needle in text
    ok &= not present
    print("  %s %-34s absent? %s" % ("PASS" if not present else "FAIL", label, not present))

kept = [
    (js_t, '"md L48: “与本文档记录值逐字符相同” → 改为 r3 事实陈述"', "json change-log entry (kept)"),
    (js_t, '"evidence.json sha256Provenance.localRecompute: “与本字段逐字符相同” → 改为 r3 事实陈述"', "json change-log entry (kept)"),
]
for text, needle, label in kept:
    present = needle in text
    ok &= present
    print("  %s %-34s present? %s" % ("PASS" if present else "FAIL", label, present))

required = [
    (md_live, "r3 起本文档身份字段已写入该实算值", "md L48 replacement"),
    (js_localrec, "r3 已把本字段（以及 md 4 处、json C-03 note 共 6 处）改写为该实算值", "json localRecompute replacement"),
    (md_live, "但未把 D 写回身份字段", "md §7 F-1 replacement"),
]
for text, needle, label in required:
    present = needle in text
    ok &= present
    print("  %s %-34s present? %s" % ("PASS" if present else "FAIL", label, present))

print()
print("=" * 78)
print("E. json parses; sha1/md5/size match recompute")
print("=" * 78)
cp = obj["candidatePackage"]
for name, got, want in [
    ("sha256", cp["sha256"], good),
    ("sha1", cp["sha1"], hashlib.sha1(data).hexdigest().upper()),
    ("md5", cp["md5"], hashlib.md5(data).hexdigest().upper()),
    ("sizeBytes", cp["sizeBytes"], len(data)),
]:
    same = got == want
    ok &= same
    print("  %s %-10s %s" % ("PASS" if same else "FAIL", name, got))
print("  PASS json parses (schemaVersion=%s, revision=%s)" % (obj["schemaVersion"], obj["revision"]))

print()
print("=" * 78)
print("RESULT:", "PASS" if ok else "FAIL")
print("=" * 78)
raise SystemExit(0 if ok else 1)
