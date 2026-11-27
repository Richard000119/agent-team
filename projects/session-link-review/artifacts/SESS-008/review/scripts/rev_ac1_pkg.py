#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
rev_ac1_pkg.py  -- SESS-008 独立复核方（security_reviewer）自写脚本
独立重算：已装目录逐文件 SHA256 + tgz SHA256 + 解包后清单 + 逐文件比对
与 Worker 的 r2_ac1_package_hashes.py 无任何复用（自行实现遍历/解包/比对逻辑）。
只读宿主目录；解包只写入 review\work\ 下。
"""
import sys, os, io, json, time, hashlib, tarfile, pathlib

sys.stdout.reconfigure(encoding="utf-8")

INSTALLED = r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\profiles\web\node_modules\dsh-agent-team"
TGZ = {
    "rc17": r"D:\技术研发部\agent-team\projects\workbench-next\artifacts\WB-NEXT-016-rc17\dsh-agent-team-0.7.0-rc.17.tgz",
    "rc8":  r"D:\技术研发部\agent-team\projects\workbench-next\artifacts\WB-NEXT-016-rc8\dsh-agent-team-0.7.0-rc.8.tgz",
}
OUT = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else None
WORK = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else None


def sha256_file(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def walk_manifest(root):
    """返回 {relpath: {bytes, sha256}}，relpath 用 '/' 分隔（POSIX 风格），不含目录。"""
    out = {}
    for dirpath, dirnames, filenames in os.walk(root):
        for fn in filenames:
            full = os.path.join(dirpath, fn)
            rel = os.path.relpath(full, root).replace(os.sep, "/")
            out[rel] = {
                "bytes": os.path.getsize(full),
                "sha256": sha256_file(full),
                "mtimeLocal": time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(os.path.getmtime(full))),
            }
    return out


def read_pkg_json(root):
    p = os.path.join(root, "package.json")
    if not os.path.exists(p):
        return None
    with open(p, "rb") as f:
        return json.loads(f.read().decode("utf-8", "replace"))


def tgz_manifest(tgz_path, extract_to):
    """解包 tgz 并对解包结果计算清单。返回 (meta, manifest)。"""
    meta = {
        "path": tgz_path,
        "exists": os.path.exists(tgz_path),
        "tgzBytes": None,
        "tgzSha256": None,
        "memberCount": None,
        "unpackedFileCount": None,
        "unpackedBytes": None,
        "extractError": None,
    }
    if not meta["exists"]:
        return meta, {}
    meta["tgzBytes"] = os.path.getsize(tgz_path)
    meta["tgzSha256"] = sha256_file(tgz_path)
    if extract_to is not None:
        extract_to = pathlib.Path(extract_to)
        if extract_to.exists():
            import shutil
            shutil.rmtree(extract_to)
        extract_to.mkdir(parents=True, exist_ok=True)
    try:
        with tarfile.open(tgz_path, "r:gz") as tf:
            members = [m for m in tf.getmembers() if m.isfile()]
            meta["memberCount"] = len(members)
            if extract_to is not None:
                tf.extractall(extract_to)
    except Exception as e:
        meta["extractError"] = repr(e)
        return meta, {}
    pkgroot = None
    for dirpath, dirnames, filenames in os.walk(extract_to):
        if "package.json" in filenames:
            pkgroot = dirpath
            break
    if pkgroot is None:
        pkgroot = str(extract_to)
    man = walk_manifest(pkgroot)
    meta["unpackedFileCount"] = len(man)
    meta["unpackedBytes"] = sum(v["bytes"] for v in man.values())
    meta["packageRootRel"] = os.path.relpath(pkgroot, extract_to).replace(os.sep, "/")
    return meta, man


def compare(inst_man, tgz_man):
    only_i = sorted(set(inst_man) - set(tgz_man))
    only_t = sorted(set(tgz_man) - set(inst_man))
    identical, different = [], []
    for k in sorted(set(inst_man) & set(tgz_man)):
        a, b = inst_man[k], tgz_man[k]
        if a["sha256"] == b["sha256"] and a["bytes"] == b["bytes"]:
            identical.append(k)
        else:
            different.append({
                "path": k,
                "installedBytes": a["bytes"], "installedSha256": a["sha256"],
                "tgzBytes": b["bytes"], "tgzSha256": b["sha256"],
            })
    return {
        "identical": len(identical),
        "different": len(different),
        "onlyInstalled": len(only_i),
        "onlyTgz": len(only_t),
        "onlyInstalledPaths": only_i,
        "onlyTgzPaths": only_t,
        "differentFiles": different,
        "identicalPaths": identical,
    }


def main():
    result = {
        "generatedAtLocal": time.strftime("%Y-%m-%dT%H:%M:%S%z"),
        "script": "rev_ac1_pkg.py (independent reviewer rewrite)",
        "installedDir": INSTALLED,
        "installedExists": os.path.isdir(INSTALLED),
    }
    inst_man = {}
    if result["installedExists"]:
        inst_man = walk_manifest(INSTALLED)
        pj = read_pkg_json(INSTALLED)
        result["installedPackageJson"] = {"name": pj.get("name"), "version": pj.get("version")} if pj else None
        result["installedFileCount"] = len(inst_man)
        result["installedTotalBytes"] = sum(v["bytes"] for v in inst_man.values())
        mt = sorted(v["mtimeLocal"] for v in inst_man.values())
        result["installedMtimeMin"] = mt[0] if mt else None
        result["installedMtimeMax"] = mt[-1] if mt else None
        result["installedManifest"] = inst_man

    result["tgz"] = {}
    for key, p in TGZ.items():
        ext = None
        if WORK is not None:
            ext = pathlib.Path(WORK) / ("tgz-" + key)
        meta, man = tgz_manifest(p, ext)
        meta["manifest"] = man
        if inst_man:
            meta["comparisonVsInstalled"] = compare(inst_man, man)
        result["tgz"][key] = meta

    if OUT is not None:
        OUT.parent.mkdir(parents=True, exist_ok=True)
        with open(OUT, "w", encoding="utf-8") as f:
            json.dump(result, f, ensure_ascii=False, indent=2)

    # 人类可读摘要
    print("=== AC1 独立重算 ===")
    print("generatedAt:", result["generatedAtLocal"])
    print("installedDir:", INSTALLED, "exists=", result["installedExists"])
    if inst_man:
        print("installed version:", result["installedPackageJson"])
        print("installed files:", result["installedFileCount"], " bytes:", result["installedTotalBytes"])
        print("installed mtime min/max:", result["installedMtimeMin"], "/", result["installedMtimeMax"])
    for key, meta in result["tgz"].items():
        print(f"--- tgz[{key}] {meta['path']}")
        print("  exists:", meta["exists"], " bytes:", meta["tgzBytes"], " sha256:", meta["tgzSha256"])
        print("  members:", meta["memberCount"], " unpackedFiles:", meta["unpackedFileCount"], " unpackedBytes:", meta["unpackedBytes"])
        c = meta.get("comparisonVsInstalled")
        if c:
            print("  vs installed -> identical:", c["identical"], "different:", c["different"],
                  "onlyInstalled:", c["onlyInstalled"], "onlyTgz:", c["onlyTgz"])
            for d in c["differentFiles"]:
                print("    DIFF", d["path"], d["installedBytes"], d["installedSha256"][:16], "->", d["tgzBytes"], d["tgzSha256"][:16])
            for p_ in c["onlyInstalledPaths"]:
                print("    ONLY-INSTALLED", p_)
            for p_ in c["onlyTgzPaths"]:
                print("    ONLY-TGZ", p_)


if __name__ == "__main__":
    main()
