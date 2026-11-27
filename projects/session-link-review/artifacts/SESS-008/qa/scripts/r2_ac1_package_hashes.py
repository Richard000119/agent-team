#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""SESS-008 (round 2, test_engineer) — AC1 package/hash recompute.

Read-only with respect to all inputs. Writes only into qa\\work and qa\\raw.

Recomputes, from scratch:
  G1: installed package tree -> per-file {relPath, bytes, sha256, mtimeLocal}, file count, total bytes, mtime min/max
  G2: candidate tgz -> sha256, archive bytes, member file count, unpacked total bytes
  G3: installed vs tgz per-file compare -> identical / different / onlyInstalled / onlyTgz
  G4: cross-check against commander-baseline/baseline.json (as an INPUT to verify, not as truth)

Usage:
  python r2_ac1_package_hashes.py --tgz <tgz> --installed <dir> --baseline <baseline.json> \
      --out-json <qa/raw/<ts>-ac1-hashes.json> --out-log <qa/raw/<ts>-ac1-hashes.log>
"""
import argparse
import datetime
import hashlib
import json
import os
import sys
import tarfile


def sha256_file(path):
    h = hashlib.sha256()
    size = 0
    with open(path, "rb") as fh:
        while True:
            chunk = fh.read(1024 * 1024)
            if not chunk:
                break
            size += len(chunk)
            h.update(chunk)
    return h.hexdigest(), size


def walk_files(root):
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames.sort()
        for name in sorted(filenames):
            full = os.path.join(dirpath, name)
            rel = os.path.relpath(full, root).replace(os.sep, "/")
            yield rel, full


def norm_tar_name(name):
    name = name.replace("\\", "/")
    if name.startswith("./"):
        name = name[2:]
    if name.startswith("package/"):
        name = name[len("package/"):]
    return name


def fmt_ts(ts):
    return datetime.datetime.fromtimestamp(ts).strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tgz", required=True)
    ap.add_argument("--installed", required=True)
    ap.add_argument("--baseline", default=None)
    ap.add_argument("--extract-root", required=True)
    ap.add_argument("--out-json", required=True)
    ap.add_argument("--out-log", required=True)
    args = ap.parse_args()

    log_lines = []
    def log(s=""):
        print(s)
        log_lines.append(s)

    started = datetime.datetime.now().astimezone()
    result = {
        "generatedAtLocal": started.isoformat(),
        "generator": "r2_ac1_package_hashes.py",
        "tgzPath": os.path.abspath(args.tgz),
        "installedPath": os.path.abspath(args.installed),
    }

    # ---------- G2: tgz ----------
    tgz_sha, tgz_bytes = sha256_file(args.tgz)
    st_tgz = os.stat(args.tgz)
    result["tgzSha256"] = tgz_sha
    result["tgzArchiveBytes"] = tgz_bytes
    result["tgzMtimeLocal"] = fmt_ts(st_tgz.st_mtime)
    log("=== G2: candidate tgz ===")
    log("tgzPath            = %s" % result["tgzPath"])
    log("tgzSha256          = %s" % tgz_sha)
    log("tgzArchiveBytes    = %d" % tgz_bytes)
    log("tgzMtimeLocal      = %s" % result["tgzMtimeLocal"])

    extract_root = os.path.abspath(args.extract_root)
    os.makedirs(extract_root, exist_ok=True)
    tgz_files = {}
    member_count = 0
    with tarfile.open(args.tgz, "r:gz") as tar:
        for m in tar.getmembers():
            if not m.isfile():
                continue
            member_count += 1
            tar.extract(m, extract_root)
            sha, size = sha256_file(os.path.join(extract_root, m.name))
            tgz_files[norm_tar_name(m.name)] = {"bytes": size, "sha256": sha}
    result["tgzMemberFileCount"] = member_count
    result["tgzFileCount"] = len(tgz_files)
    result["tgzUnpackedTotalBytes"] = sum(v["bytes"] for v in tgz_files.values())
    result["tgzFiles"] = tgz_files
    result["tgzExtractDir"] = extract_root
    log("tgzMemberFileCount = %d" % member_count)
    log("tgzFileCount       = %d" % len(tgz_files))
    log("tgzUnpackedBytes   = %d" % result["tgzUnpackedTotalBytes"])

    # ---------- G1: installed tree ----------
    inst_files = {}
    mtimes = []
    for rel, full in walk_files(args.installed):
        sha, size = sha256_file(full)
        st = os.stat(full)
        inst_files[rel] = {
            "bytes": size,
            "sha256": sha,
            "mtimeLocal": fmt_ts(st.st_mtime),
        }
        mtimes.append(st.st_mtime)
    result["installedFileCount"] = len(inst_files)
    result["installedTotalBytes"] = sum(v["bytes"] for v in inst_files.values())
    result["installedFiles"] = inst_files
    if mtimes:
        result["installedMtimeMinLocal"] = fmt_ts(min(mtimes))
        result["installedMtimeMaxLocal"] = fmt_ts(max(mtimes))
    st_inst = os.stat(args.installed)
    result["installedDirMtimeLocal"] = fmt_ts(st_inst.st_mtime)
    log("")
    log("=== G1: installed package tree ===")
    log("installedPath      = %s" % result["installedPath"])
    log("installedFileCount = %d" % result["installedFileCount"])
    log("installedTotalBytes= %d" % result["installedTotalBytes"])
    log("installedMtimeMin  = %s" % result.get("installedMtimeMinLocal"))
    log("installedMtimeMax  = %s" % result.get("installedMtimeMaxLocal"))
    log("installedDirMtime  = %s" % result["installedDirMtimeLocal"])
    log("--- per-file manifest (relPath | bytes | sha256 | mtimeLocal) ---")
    for rel in sorted(inst_files):
        r = inst_files[rel]
        log("%s | %d | %s | %s" % (rel, r["bytes"], r["sha256"], r["mtimeLocal"]))

    # ---------- G3: compare ----------
    only_inst = sorted(set(inst_files) - set(tgz_files))
    only_tgz = sorted(set(tgz_files) - set(inst_files))
    different = []
    identical = 0
    for rel in sorted(set(inst_files) & set(tgz_files)):
        i, t = inst_files[rel], tgz_files[rel]
        if i["sha256"] == t["sha256"] and i["bytes"] == t["bytes"]:
            identical += 1
        else:
            different.append({"path": rel, "installed": i, "tgz": t})
    result["comparison"] = {
        "identical": identical,
        "differentCount": len(different),
        "different": different,
        "onlyInInstalled": only_inst,
        "onlyInTgz": only_tgz,
    }
    log("")
    log("=== G3: installed vs tgz per-file compare ===")
    log("identical          = %d" % identical)
    log("different          = %d" % len(different))
    log("onlyInInstalled    = %d %s" % (len(only_inst), only_inst))
    log("onlyInTgz          = %d %s" % (len(only_tgz), only_tgz))
    for d in different:
        log("DIFF %s installed=%s/%s tgz=%s/%s" % (
            d["path"], d["installed"]["sha256"], d["installed"]["bytes"],
            d["tgz"]["sha256"], d["tgz"]["bytes"]))

    # ---------- G4: cross-check vs commander baseline ----------
    if args.baseline and os.path.isfile(args.baseline):
        with open(args.baseline, "r", encoding="utf-8") as fh:
            base = json.load(fh)
        bp = base.get("package", {}) or {}
        base_inst = bp.get("installedFiles", {}) or {}
        mism = []
        for rel, rec in base_inst.items():
            mine = inst_files.get(rel)
            if mine is None:
                mism.append({"path": rel, "reason": "missing-in-my-scan"})
            elif mine["sha256"] != rec.get("sha256") or mine["bytes"] != rec.get("bytes"):
                mism.append({"path": rel, "reason": "hash-or-size-differs",
                             "baseline": rec, "mine": mine})
        extra = sorted(set(inst_files) - set(base_inst))
        missing = sorted(set(base_inst) - set(inst_files))
        result["vsCommanderBaseline"] = {
            "baselineFile": os.path.abspath(args.baseline),
            "baselineInstalledFileCount": len(base_inst),
            "baselineInstalledBytes": bp.get("installedBytes"),
            "baselineTgzSha256": bp.get("tgzSha256"),
            "baselineComparison": (base.get("comparisons") or {}).get("installedVsTgz"),
            "mismatchCount": len(mism),
            "mismatches": mism,
            "extraInMyScan": extra,
            "missingInMyScan": missing,
        }
        log("")
        log("=== G4: cross-check vs commander baseline (input verification only) ===")
        log("baselineInstalledFileCount = %s" % len(base_inst))
        log("baselineInstalledBytes    = %s" % bp.get("installedBytes"))
        log("baselineTgzSha256         = %s" % bp.get("tgzSha256"))
        log("mismatchCount             = %d" % len(mism))
        for m in mism[:30]:
            log("MISMATCH %s %s" % (m["path"], m["reason"]))
        log("extraInMyScan             = %s" % extra)
        log("missingInMyScan           = %s" % missing)

    # installed package.json raw text (version evidence, file-level only)
    pkg_path = os.path.join(args.installed, "package.json")
    if os.path.isfile(pkg_path):
        with open(pkg_path, "r", encoding="utf-8") as fh:
            txt = fh.read()
        result["installedPackageJsonText"] = txt
        try:
            pj = json.loads(txt)
            result["installedPackageJson"] = pj
            result["installedVersion"] = pj.get("version")
            result["installedName"] = pj.get("name")
        except Exception as exc:
            result["installedPackageJsonParseError"] = repr(exc)
        log("")
        log("=== installed package.json (file-level version evidence) ===")
        log("installedVersion = %s" % result.get("installedVersion"))
        log("installedName    = %s" % result.get("installedName"))

    result["finishedAtLocal"] = datetime.datetime.now().astimezone().isoformat()
    with open(args.out_json, "w", encoding="utf-8") as fh:
        json.dump(result, fh, indent=2, ensure_ascii=False)
    with open(args.out_log, "w", encoding="utf-8", newline="\n") as fh:
        fh.write("\n".join(log_lines) + "\n")
    print("\n[wrote] %s" % args.out_json)
    print("[wrote] %s" % args.out_log)
    return 0


if __name__ == "__main__":
    sys.exit(main())
