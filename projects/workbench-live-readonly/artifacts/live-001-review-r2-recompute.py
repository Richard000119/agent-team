#!/usr/bin/env python3
# Reviewer r2 independent recomputation (read-only).
# No extraction to disk: tar members are hashed in memory.
import hashlib
import json
import os
import pathlib
import re
import tarfile

ROOT = pathlib.Path(r"D:\技术研发部\agent-team")
CAND = ROOT / "projects/workbench-p0/artifacts/release/r2-readme-repack/dsh-agent-team-0.5.1.tgz"
SRC = ROOT / "plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz"
INST = pathlib.Path(r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\profiles\web\node_modules\dsh-agent-team")
ART_MD = ROOT / "projects/workbench-live-readonly/artifacts/LIVE-001-host-inventory.md"
ART_JSON = ROOT / "projects/workbench-live-readonly/artifacts/LIVE-001-evidence.json"


def file_hashes(p):
    h = {"bytes": p.stat().st_size}
    for algo in ("sha256", "sha1", "md5"):
        d = hashlib.new(algo)
        with open(p, "rb") as f:
            for chunk in iter(lambda: f.read(1 << 20), b""):
                d.update(chunk)
        h[algo] = d.hexdigest().upper()
    return h


def tar_members(p):
    out = {}
    with tarfile.open(p, "r:gz") as tf:
        members = tf.getmembers()
        for m in members:
            if not m.isfile():
                continue
            rel = m.name.split("package/", 1)[1] if "package/" in m.name else m.name
            d = hashlib.sha256()
            f = tf.extractfile(m)
            for chunk in iter(lambda: f.read(1 << 20), b""):
                d.update(chunk)
            out[rel] = {"bytes": m.size, "sha256": d.hexdigest().upper()}
    return out, len(members)


def inst_hashes(root):
    out = {}
    for p in sorted(root.rglob("*")):
        if p.is_file():
            rel = str(p.relative_to(root)).replace("\\", "/")
            out[rel] = {"bytes": p.stat().st_size, "sha256": hashlib.sha256(p.read_bytes()).hexdigest().upper()}
    return out


def scan_hash_strings(path):
    txt = path.read_text(encoding="utf-8")
    hits = []
    for i, line in enumerate(txt.splitlines(), 1):
        for m in re.finditer(r"7BA63D57[0-9A-Fa-f]{56}", line):
            s = m.group(0).upper()
            hits.append({"line": i, "index48": s[48], "value": s})
    return hits, txt.count("C47C419"), txt.count("C47D419")


md_hits, md_c, md_d = scan_hash_strings(ART_MD)
js_hits, js_c, js_d = scan_hash_strings(ART_JSON)
author = json.loads(ART_JSON.read_text(encoding="utf-8"))
cand = file_hashes(CAND)
src = file_hashes(SRC)
cand_members, cand_member_count = tar_members(CAND)
inst = inst_hashes(INST)

same = sorted(set(cand_members) & set(inst) - {k for k in set(cand_members) & set(inst) if cand_members[k]["sha256"] != inst[k]["sha256"]})
diff = sorted(k for k in set(cand_members) & set(inst) if cand_members[k]["sha256"] != inst[k]["sha256"])
only_c = sorted(set(cand_members) - set(inst))
only_i = sorted(set(inst) - set(cand_members))

filehash_claim = author.get("candidatePackage", {}).get("fileHashes", {})
claim_match = sum(1 for k, v in filehash_claim.items() if cand_members.get(k, {}).get("sha256") == v)

result = {
    "schemaVersion": 1,
    "reviewer": "LIVE-001-reviewer-f0e2914f-c636-40b0-a8bc-36f63bf6f8d9",
    "reviewedTask": "LIVE-001",
    "reviewRound": "r2",
    "reviewerSessionId": os.environ.get("DSH_SESSION_ID"),
    "readOnly": True,
    "method": "python hashlib + tarfile in-memory; no extraction to disk; no plugin/config/asar writes",
    "candidate": {"path": str(CAND), **cand, "tarMemberCount": cand_member_count, "fileCount": len(cand_members)},
    "installedSourceTgz": {"path": str(SRC), **src},
    "installed": {"path": str(INST), "fileCount": len(inst)},
    "setCompare": {
        "identical": same,
        "different": diff,
        "candidateOnly": only_c,
        "installedOnly": only_i,
        "identicalCount": len(same),
        "differentCount": len(diff),
        "candidateOnlyCount": len(only_c),
        "installedOnlyCount": len(only_i),
        "netNew": len(only_c),
    },
    "artifactScan": {
        "md": {"hashStringHits": md_hits, "C47C419Count": md_c, "C47D419Count": md_d},
        "evidenceJson": {"hashStringHits": js_hits, "C47C419Count": js_c, "C47D419Count": js_d},
    },
    "authorEvidence": {
        "revision": author.get("revision"),
        "candidatePackageSha256": author.get("candidatePackage", {}).get("sha256"),
        "candidateFileCount": author.get("candidateVsInstalledDiff", {}).get("candidateFileCount"),
        "tarEntryCount": author.get("candidatePackage", {}).get("tarEntryCount"),
        "notObservedCount": len(author.get("notObserved", [])),
        "fileHashesClaimCount": len(filehash_claim),
        "fileHashesMatchingMyRecompute": claim_match,
        "sha256ProvenanceNote": author.get("candidatePackage", {}).get("sha256Provenance", {}).get("note"),
        "sha256ProvenanceLocalRecompute": author.get("candidatePackage", {}).get("sha256Provenance", {}).get("localRecompute"),
    },
    "findings": [
        {"id": "F1-R2", "severity": "major", "field": "LIVE-001-host-inventory.md L32/L41/L335/L366, LIVE-001-evidence.json candidatePackage.sha256 (L41) and commandLog C-03 note (L594)", "summary": "recorded sha256 still ends C47C419 (index 48 = C); actual = C47D419 (index 48 = D)", "status": "unresolved"},
        {"id": "F1-R2-b", "severity": "major", "field": "inventory L48 and evidence sha256Provenance.localRecompute; section 7 F-1 self-report", "summary": "artifact claims the recorded value matches recomputation and that the original already held D; both statements are false as written", "status": "unresolved"},
        {"id": "F2-R2", "severity": "none", "summary": "counts corrected to 23 files / 23 tar members / net +9, independently confirmed", "status": "resolved"},
        {"id": "F3-R2", "severity": "none", "summary": "project.json attribution withdrawn; A-4 rewritten as SQLite baseline; p0-store.py code claims verified", "status": "resolved"},
    ],
    "note": "Generated by reviewer for round r2. No author artifacts modified.",
}
out = ROOT / "projects/workbench-live-readonly/artifacts/live-001-review-r2-verification.json"
out.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
print("wrote", out, out.stat().st_size)
print("cand sha256", cand["sha256"])
print("tarMembers", cand_member_count, "files", len(cand_members), "installed", len(inst))
print("same/diff/onlyC/onlyI", len(same), len(diff), len(only_c), len(only_i))
print("md idx48", [h["index48"] for h in md_hits], "json idx48", [h["index48"] for h in js_hits])
print("claim match", claim_match, "/", len(filehash_claim))