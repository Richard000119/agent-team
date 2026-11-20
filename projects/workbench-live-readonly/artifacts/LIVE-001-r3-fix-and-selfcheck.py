#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""LIVE-001 r3 self-check + fixer.

Goal: put the ACTUALLY-COMPUTED candidate sha256 into the identity fields of the
two LIVE-001 artifacts, and assert equality by reading the files back.

Design rule: the hash string is NEVER typed as a literal in this script.
It is computed from the file on disk, then used to rewrite the artifacts.
The wrong (historical) value is derived programmatically as well, by taking
the computed hash and swapping index 48 to 'C' -- so the two candidates are
always exactly one character apart and provably so.

Read-only w.r.t. everything except the two artifact files.
"""
import hashlib
import json
import re
import sys
from pathlib import Path

ART = Path(r"D:\技术研发部\agent-team\projects\workbench-live-readonly\artifacts")
MD = ART / "LIVE-001-host-inventory.md"
JS = ART / "LIVE-001-evidence.json"
TGZ = Path(
    r"D:\技术研发部\agent-team\projects\workbench-p0\artifacts\release"
    r"\r2-readme-repack\dsh-agent-team-0.5.1.tgz"
)

# ---------- 1. compute the ground truth from disk ----------
data = TGZ.read_bytes()
sha256 = hashlib.sha256(data).hexdigest().upper()
sha1 = hashlib.sha1(data).hexdigest().upper()
md5 = hashlib.md5(data).hexdigest().upper()
size = len(data)

# The historical/wrong value: same string but index 48 forced to 'C'.
bad = sha256[:48] + "C" + sha256[49:]
assert len(sha256) == 64 and len(bad) == 64
assert sha256[48] == "D" and bad[48] == "C"
assert sum(1 for a, b in zip(sha256, bad) if a != b) == 1

print("=" * 78)
print("STEP 1  independent recompute (hashlib, from disk bytes)")
print("=" * 78)
print(f"  size   = {size}")
print(f"  sha256 = {sha256}   (index48='{sha256[48]}')")
print(f"  sha1   = {sha1}")
print(f"  md5    = {md5}")
print(f"  wrong-for-history (index48 forced to C) = {bad}")

# ---------- 2. rewrite the two artifacts ----------
md_text = MD.read_text(encoding="utf-8")
js_text = JS.read_text(encoding="utf-8")

md_before = md_text.count(bad)
js_before = js_text.count(bad)
print()
print("=" * 78)
print("STEP 2  rewrite identity fields (bad -> computed)")
print("=" * 78)
print(f"  md  occurrences of wrong value before = {md_before}")
print(f"  json occurrences of wrong value before = {js_before}")

# Replace ONLY the full 64-char wrong literal with the computed one.
md_text_new = md_text.replace(bad, sha256)
js_text_new = js_text.replace(bad, sha256)

# ---------- 3. fix the three false statements ----------
# Each replacement is applied only if its OLD text is still present, so the
# script is idempotent and safe to re-run.
def apply_once(text, old, new, label):
    if old in text:
        return text.replace(old, new), True
    if new in text:
        print(f"  [skip] {label}: already applied")
        return text, False
    raise AssertionError(f"{label}: neither old nor new text found")


# (a) md L48 "与本文档记录值逐字符相同" -> truthful statement
old_md_48 = (
    "1. **本机实算**：`Get-FileHash` → `…C47D419…`（第 49 字符 = `D`，0-based index 48）。"
    "与本文档记录值**逐字符相同**（`MATCH` 判定见 §5 C-41）。"
)
new_md_48 = (
    "1. **本机实算**：`Get-FileHash` → `…C47D419…`（第 49 字符 = `D`，0-based index 48）。"
    "r3 起本文档身份字段已写入该实算值；四项比对（抽串 vs 实算 / SHA1 / MD5 / 字节数）"
    "见 §5 C-41。〔**rev.2 此处原写\"与本文档记录值逐字符相同\"，当时身份字段仍是错值 C，"
    "该陈述不实，已删除**〕"
)
md_text_new, _ = apply_once(md_text_new, old_md_48, new_md_48, "md L48")

# (b) json sha256Provenance.localRecompute
old_local = (
    "\"localRecompute\": \"Get-FileHash 实算，0-based index 48 = 'D'，"
    "与本字段逐字符相同\""
)
new_local = (
    "\"localRecompute\": \"Get-FileHash 实算，0-based index 48 = 'D'；"
    "r3 已把本字段（以及 md 4 处、json C-03 note 共 6 处）改写为该实算值，"
    "并以抽串-实算四项比对断言相等（见 C-41）\""
)
js_text_new, _ = apply_once(js_text_new, old_local, new_local, "json localRecompute")

# (c) §7 F-1 row
old_f1 = (
    "**未按建议改值 —— 经复算与三方交叉核验，原产物记录的 `…C47D419…` 才是正确的**。"
)
new_f1 = (
    "**rev.1 转录了上游指令串中的 `…C47C419…`（错值）；rev.2 复算与三方交叉核验确认"
    "正确值为 `…C47D419…`，但未把 D 写回身份字段（\"证明与记录脱节\"），并新增了 3 句"
    "与实测不符的\"逐字符相同\"陈述；r3 已将 6 处身份字段全部改为实算 D，并清除那 3 句不实陈述。**"
)
md_text_new, _ = apply_once(md_text_new, old_f1, new_f1, "md §7 F-1")

# ---------- 4. write back ----------
MD.write_text(md_text_new, encoding="utf-8")
JS.write_text(js_text_new, encoding="utf-8")

print("  written.")
print()
print("=" * 78)
print("STEP 3  SELF-CHECK: extract from the written files and assert equality")
print("=" * 78)

md_final = MD.read_text(encoding="utf-8")
js_final = JS.read_text(encoding="utf-8")

# 3a. The candidate-identity hash must appear in the files and ONLY with the
#     computed value. Other 64-hex strings legitimately present are the 23
#     per-file hashes and the source-tgz hash -> those are NOT identity fields.
md_hashes = re.findall(r"[0-9A-F]{64}", md_final)
js_hashes = re.findall(r"[0-9A-F]{64}", js_final)

ok = True
print(f"  md  : {len(md_hashes)} full-64 hex string(s) found")
for h in md_hashes:
    same = h == sha256
    if same:
        print(f"      {h}  ==computed? True   <- candidate identity value")
    else:
        print(f"      {h}  ==computed? False  <- NOT the candidate identity (per-file/source hash)")

print(f"  json: {len(js_hashes)} full-64 hex string(s) found")
for h in js_hashes:
    if h == sha256:
        print(f"      {h}  ==computed? True   <- candidate identity value")

# Assertion: the candidate identity value must be present, and no wrong-value
# full-length string may be present (checked separately below).
md_identity_hits = sum(1 for h in md_hashes if h == sha256)
js_identity_hits = sum(1 for h in js_hashes if h == sha256)
print(f"  candidate identity value present: md x{md_identity_hits}, json x{js_identity_hits}")
ok &= md_identity_hits >= 4 and js_identity_hits >= 2

# 3b. the json identity field specifically
js_obj = json.loads(js_final)
field = js_obj["candidatePackage"]["sha256"]
field_ok = field == sha256
ok &= field_ok
print(f"  json candidatePackage.sha256 == computed ? {field_ok}  ({field})")

# 3c. four-way comparison table
print()
print("  ---- four-way comparison (extract-from-file vs recompute) ----")
rows = [
    ("sha256", js_obj["candidatePackage"]["sha256"], sha256),
    ("sha1", js_obj["candidatePackage"]["sha1"], sha1),
    ("md5", js_obj["candidatePackage"]["md5"], md5),
    ("sizeBytes", js_obj["candidatePackage"]["sizeBytes"], size),
]
for name, extracted, recomputed in rows:
    same = extracted == recomputed
    ok &= same
    print(f"    {name:<10} extracted={extracted!r:<68} recomputed={recomputed!r:<68} {'MATCH' if same else 'MISMATCH'}")

# 3d. no wrong full string may remain as an identity value
remaining_bad = md_final.count(bad) + js_final.count(bad)
print()
print(f"  remaining full-length wrong-value occurrences (should be 0): {remaining_bad}")
ok &= remaining_bad == 0

# 3e. abbreviated provenance references are intentionally kept -- locate & list them
print()
print("  ---- intentionally retained historical references (abbreviated form) ----")
for label, text in (("md", md_final), ("json", js_final)):
    for m in re.finditer(r"[^0-9A-Fa-f`]C47C419[^0-9A-Fa-f`]", text):
        line_no = text[: m.start()].count("\n") + 1
        ctx = text[max(0, m.start() - 90) : m.end() + 60].replace("\n", " ")
        print(f"    {label} L{line_no}: ...{ctx}...")

print()
print("=" * 78)
if ok:
    print("SELF-CHECK RESULT: PASS  (all extracted values equal the recomputed values)")
    sys.exit(0)
print("SELF-CHECK RESULT: FAIL")
sys.exit(1)
