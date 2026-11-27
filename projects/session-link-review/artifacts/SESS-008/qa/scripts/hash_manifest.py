#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""SESS-008 AC1: recompute tgz + installed package manifests and compare.

Read-only w.r.t. inputs. Writes nothing except optional --out json.
Usage:
  python hash_manifest.py --tgz <tgz> --installed <dir> --baseline <baseline.json> --out <json>
"""
import argparse
import hashlib
import json
import os
import sys
import tarfile
import tempfile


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
    """Yield posix-relative paths of regular files under root."""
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


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--tgz", required=True)
    ap.add_argument("--installed", required=True)
    ap.add_argument("--baseline", default=None)
    ap.add_argument("--out", default=None)
    args = ap.parse_args()

    result = {"tgzPath": args.tgz, "installedPath": args.installed}

    # 1) tgz file-level hash
    tgz_sha, tgz_bytes = sha256_file(args.tgz)
    result["tgzSha256"] = tgz_sha
    result["tgzArchiveBytes"] = tgz_bytes

    # 2) tar member listing (files only), extracted to a throwaway temp dir inside qa/work
    tgz_files = {}
    tar_member_count = 0
    workdir = os.path.join(os.path.dirname(os.path.abspath(args.out)) if args.out else tempfile.gettempdir(), "..")
    extract_root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "work", "tgz-extract")
    extract_root = os.path.abspath(extract_root)
    if os.path.isdir(extract_root):
        import shutil
        shutil.rmtree(extract_root)
    os.makedirs(extract_root, exist_ok=True)
    with tarfile.open(args.tgz, "r:gz") as tar:
        members = [m for m in tar.getmembers() if m.isfile()]
        for m in members:
            tar_member_count += 1
            tar.extract(m, extract_root)
            # hash the extracted bytes, keyed by the package-relative name
            sha, size = sha256_file(os.path.join(extract_root, m.name))
            tgz_files[norm_tar_name(m.name)] = {"bytes": size, "sha256": sha}
    result["tgzMemberCount"] = tar_member_count
    result["tgzFileCount"] = len(tgz_files)
    result["tgzFiles"] = tgz_files
    result["tgzTotalBytes"] = sum(v["bytes"] for v in tgz_files.values())
    result["extractDir"] = extract_root

    # 3) installed tree
    inst_files = {}
    mtimes = []
    for rel, full in walk_files(args.installed):
        sha, size = sha256_file(full)
        st = os.stat(full)
        inst_files[rel] = {"bytes": size, "sha256": sha,
                           "mtimeLocal": __import__("datetime").datetime.fromtimestamp(st.st_mtime).strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]}
        mtimes.append(st.st_mtime)
    result["installedFileCount"] = len(inst_files)
    result["installedTotalBytes"] = sum(v["bytes"] for v in inst_files.values())
    result["installedFiles"] = inst_files
    if mtimes:
        import datetime
        mn, mx = min(mtimes), max(mtimes)
        result["installedMtimeMin"] = datetime.datetime.fromtimestamp(mn).strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]
        result["installedMtimeMax"] = datetime.datetime.fromtimestamp(mx).strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]
    # also raw dir mtime for reference
    st = os.stat(args.installed)
    import datetime
    result["installedDirMtime"] = datetime.datetime.fromtimestamp(st.st_mtime).strftime("%Y-%m-%d %H:%M:%S.%f")[:-3]

    # 4) compare installed vs tgz
    only_inst = sorted(set(inst_files) - set(tgz_files))
    only_tgz = sorted(set(tgz_files) - set(inst_files))
    different = []
    identical = 0
    for rel in sorted(set(inst_files) & set(tgz_files)):
        if inst_files[rel]["sha256"] == tgz_files[rel]["sha256"] and inst_files[rel]["bytes"] == tgz_files[rel]["bytes"]:
            identical += 1
        else:
            different.append({"path": rel,
                              "installed": inst_files[rel],
                              "tgz": tgz_files[rel]})
    result["comparison"] = {
        "identical": identical,
        "different": different,
        "onlyInInstalled": only_inst,
        "onlyInTgz": only_tgz,
    }

    # 5) compare against commander baseline (independent cross-check of the input, not a source of truth)
    if args.baseline and os.path.isfile(args.baseline):
        with open(args.baseline, "r", encoding="utf-8") as fh:
            base = json.load(fh)
        bp = base.get("package", {})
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
        result["vsCommanderBaseline"] = {
            "baselineInstalledFileCount": len(base_inst),
            "mismatches": mism,
            "extraInMyScan": extra,
            "baselineTgzSha256": bp.get("tgzSha256"),
            "baselineInstalledBytes": bp.get("installedBytes"),
            "baselineInstalledFileCount": bp.get("installedFileCount"),
            "baselineComparison": base.get("comparisons", {}).get("installedVsTgz"),
        }

    # 6) installed package.json (raw text for version evidence)
    pkg_path = os.path.join(args.installed, "package.json")
    if os.path.isfile(pkg_path):
        with open(pkg_path, "r", encoding="utf-8") as fh:
            txt = fh.read()
        result["installedPackageJsonText"] = txt
        try:
            pj = json.loads(txt)
            result["installedVersion"] = pj.get("version")
            result["installedName"] = pj.get("name")
        except Exception as exc:  # noqa: BLE001
            result["installedPackageJsonParseError"] = repr(exc)

    payload = json.dumps(result, indent=2, ensure_ascii=False)
    if args.out:
        with open(args.out, "w", encoding="utf-8") as fh:
            fh.write(payload)
    # concise stdout summary
    print("tgz:", args.tgz)
    print("tgzSha256:", result["tgzSha256"])
    print("tgzArchiveBytes:", result["tgzArchiveBytes"])
    print("tgzFileCount:", result["tgzFileCount"], "tgzTotalBytes:", result["tgzTotalBytes"])
    print("installedFileCount:", result["installedFileCount"], "installedTotalBytes:", result["installedTotalBytes"])
    print("installedVersion:", result.get("installedVersion"))
    print("compared: identical=%d different=%d onlyInstalled=%d onlyTgz=%d" % (
        identical, len(different), len(only_inst), len(only_tgz)))
    print("installedMtimeMin:", result.get("installedMtimeMin"))
    print("installedMtimeMax:", result.get("installedMtimeMax"))
    if different:
        for d in different[:20]:
            print("DIFF:", d["path"])
    if only_inst:
        print("ONLY-INSTALLED:", only_inst[:20])
    if only_tgz:
        print("ONLY-TGZ:", only_tgz[:20])
    b = result.get("vsCommanderBaseline")
    if b:
        print("vsBaseline: mismatches=%d extra=%d baselineFiles=%s baselineBytes=%s baselineComparison=%s" % (
            len(b["mismatches"]), len(b["extraInMyScan"]),
            b.get("baselineInstalledFileCount"), b.get("baselineInstalledBytes"), b.get("baselineComparison")))


if __name__ == "__main__":
    sys.exit(main())
