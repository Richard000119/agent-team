#!/usr/bin/env python3
# Reviewer r3 independent recomputation and artifact audit (read-only).
# No writes except the JSON report next to this script; no extraction to disk.
import hashlib
import json
import pathlib
import re
import tarfile

ROOT = pathlib.Path(r"D:\技术研发部\agent-team")
CAND = ROOT / "projects/workbench-p0/artifacts/release/r2-readme-repack/dsh-agent-team-0.5.1.tgz"
INST = pathlib.Path(r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\profiles\web\node_modules\dsh-agent-team")
MD = ROOT / "projects/workbench-live-readonly/artifacts/LIVE-001-host-inventory.md"
JS = ROOT / "projects/workbench-live-readonly/artifacts/LIVE-001-evidence.json"
WRONG = "7BA63D5797DC213EA13581D272B6C72F2DAA8F4C82CEAC47C4195DBD56A57BC4"
RIGHT = "7BA63D5797DC213EA13581D272B6C72F2DAA8F4C82CEAC47D4195DBD56A57BC4"


def digests(p):
    out = {"bytes": p.stat().st_size}
    for algo in ("sha256", "sha1", "md5"):
        d = hashlib.new(algo)
        with open(p, "rb") as f:
            for chunk in iter(lambda: f.read(1 << 20), b""):
                d.update(chunk)
        out[algo] = d.hexdigest().upper()
    return out


def hex_runs(txt):
    return re.findall(r"[0-9A-Fa-f]{40,}", txt)


def identity_locations(lines, markers):
    found = {}
    for label, marker in markers:
        hits = [(i + 1, ln) for i, ln in enumerate(lines) if marker in ln]
        if len(hits) != 1:
            found[label] = {"line": None, "error": f"marker matched {len(hits)} lines"}
            continue
        lineno, text = hits[0]
        m = re.search(r"[0-9A-Fa-f]{64}", text)
        found[label] = {"line": lineno, "value": m.group(0).upper() if m else None}
    return found


cand = digests(CAND)
md = MD.read_text(encoding="utf-8")
js = JS.read_text(encoding="utf-8")
md_lines = md.splitlines()
js_lines = js.splitlines()
author = json.loads(js)

with tarfile.open(CAND, "r:gz") as tf:
    members = {m.name.split("package/", 1)[1] if "package/" in m.name else m.name: m for m in tf.getmembers() if m.isfile()}
    file_hashes = {}
    for rel, m in members.items():
        f = tf.extractfile(m)
        file_hashes[rel] = hashlib.sha256(f.read()).hexdigest().upper()

inst = {}
for p in sorted(INST.rglob("*")):
    if p.is_file():
        inst[str(p.relative_to(INST)).replace("\\", "/")] = hashlib.sha256(p.read_bytes()).hexdigest().upper()

same = sorted(k for k in set(members) & set(inst) if file_hashes[k] == inst[k])
diff = sorted(k for k in set(members) & set(inst) if file_hashes[k] != inst[k])
only_c = sorted(set(members) - set(inst))
only_i = sorted(set(inst) - set(members))
claim = author["candidatePackage"]["fileHashes"]
claim_match = sum(1 for k, v in claim.items() if file_hashes.get(k) == v)

md_markers = [
    ("md D-1 command output", "→ 7BA63D"),
    ("md D-1 triple table SHA256", "| SHA256 | `"),
    ("md section4 table #1", "| 1 | 候选包 hash 实算 ="),
    ("md C-03 row", "| C-03 | `Get-FileHash <candidate tgz> -Algorithm SHA256` |"),
]
md_ident = identity_locations(md_lines, md_markers)
js_ident = {
    "json candidatePackage.sha256": {"line": next(i + 1 for i, ln in enumerate(js_lines) if '"sha256": "' + author["candidatePackage"]["sha256"] in ln), "value": author["candidatePackage"]["sha256"]},
    "json C-03 note": {"line": None, "value": None},
}
c03 = next(x for x in author["commandLog"] if x["id"] == "C-03")
m = re.search(r"[0-9A-Fa-f]{64}", c03["note"])
js_ident["json C-03 note"] = {"line": js_lines.index(next(ln for ln in js_lines if '"id": "C-03"' in ln)) + 1, "value": m.group(0).upper() if m else None}

all_ident = {**md_ident, **js_ident}
ident_ok = all(v.get("value") == RIGHT for v in all_ident.values())

bad_runs = [r for r in hex_runs(md) + hex_runs(js) if r.upper() == WRONG]
runs_md = hex_runs(md)
runs_js = hex_runs(js)
c_in_run = [r for r in runs_md + runs_js if "C47C419" in r.upper()]

live_md = md.split("## 8. rev.3 修订说明")[0]
local_rec = author["candidatePackage"]["sha256Provenance"]["localRecompute"]
statements = {
    "md L48 false phrase absent in live prose": "与本文档记录值**逐字符相同**" not in live_md,
    "json localRecompute false phrase absent": "与本字段逐字符相同" not in local_rec,
    "md section7 F-1 false claim absent in live prose": "原产物记录的 `…C47D419…` 才是正确的" not in live_md,
    "md L48 replacement present": "r3 起本文档身份字段已写入该实算值" in live_md,
    "json localRecompute replacement present": "r3 已把本字段" in local_rec,
    "md section7 F-1 replacement present": "但未把 D 写回身份字段" in live_md,
}
regression = {
    "F2 D-4 title 14 vs 23 net9": ("14 个已装文件 vs 23 个候选文件" in md and "净增 9" in md),
    "json counts 14/23/9": (author["candidateVsInstalledDiff"]["installedFileCount"] == 14 and author["candidateVsInstalledDiff"]["candidateFileCount"] == 23 and author["candidateVsInstalledDiff"].get("netNewFileCount") == 9),
    "F3 A-4 baseline in md": ("SQLite 基线" in md and "user_version" in md and "mode=rw" in md),
    "json A-4 baselineRequirements": bool(next(a for a in author["authorizationRequiredActions"] if a["id"] == "A-4").get("baselineRequirements")),
    "A-1 postInstallVerification": bool(next(a for a in author["authorizationRequiredActions"] if a["id"] == "A-1").get("postInstallVerification")),
    "A-2 merge semantics": ("深合并" in md and "workspaceRoot" in md),
    "app.asar.unpacked 837 explained": ("app.asar.unpacked" in md and "837" in md),
    "pnpm integrity sha512 in md": "sha512-Q6dKF7" in md,
    "notObserved 9 with reasons": len(author["notObserved"]) == 9 and all(x.get("reason") for x in author["notObserved"]),
    "project.json not rewritten claim": "不改写" in md and "created_at" in md,
}

result = {
    "schemaVersion": 1,
    "reviewer": "LIVE-001-reviewer-f0e2914f-c636-40b0-a8bc-36f63bf6f8d9",
    "reviewRound": "r3",
    "readOnly": True,
    "method": "hashlib + tarfile in-memory; all 64-hex runs extracted from artifacts; no disk extraction",
    "candidate": {"path": str(CAND), **cand, "tarMemberCount": len(members), "fileCount": len(members)},
    "artifactHashRuns": {
        "md": {"runs": len(runs_md), "lengths": sorted({len(r) for r in runs_md}), "wrongFullValue": sum(1 for r in runs_md if r.upper() == WRONG)},
        "json": {"runs": len(runs_js), "lengths": sorted({len(r) for r in runs_js}), "wrongFullValue": sum(1 for r in runs_js if r.upper() == WRONG)},
        "wrongFullValueTotal": len(bad_runs),
        "C47C419Occurrences": {"md": md.count("C47C419"), "json": js.count("C47C419")},
        "C47C419InsideHexRun": len(c_in_run),
    },
    "identityFields": all_ident,
    "identityAllEqualRecompute": ident_ok,
    "statements": statements,
    "regression": regression,
    "setCompare": {"identicalCount": len(same), "differentCount": len(diff), "candidateOnlyCount": len(only_c), "installedOnlyCount": len(only_i)},
    "fileHashesMatch": f"{claim_match}/{len(claim)}",
    "authorEvidence": {"revision": author.get("revision"), "schemaVersion": author.get("schemaVersion")},
    "verdict": "approve" if (ident_ok and not bad_runs and not c_in_run and all(statements.values()) and all(regression.values())) else "reject",
}
out = ROOT / "projects/workbench-live-readonly/artifacts/live-001-review-r3-verification.json"
out.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
print("wrote", out, out.stat().st_size)
print("ident_ok", ident_ok, "wrongFull", len(bad_runs), "C_in_run", len(c_in_run))
print("statements", statements)
print("regression all", all(regression.values()), {k: v for k, v in regression.items() if not v})
print("verdict", result["verdict"])