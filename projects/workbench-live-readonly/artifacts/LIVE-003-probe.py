# -*- coding: utf-8 -*-
"""LIVE-003 read-only probe.

Collects every fact this task cites, straight from disk. Writes ONE machine
artefact (LIVE-003-probe.json). No host file is modified. No install, no config
write, no process start, no app.asar read. Exactly one anonymous loopback GET.
"""
import sys
sys.dont_write_bytecode = True

import hashlib
import io
import json
import os
import re
import sqlite3  # noqa: F401  (not used to open anything; only imports for clarity)
import tarfile
import time
import urllib.request
from datetime import datetime, timezone

ROOT = r"D:\技术研发部\agent-team"
ART = os.path.join(ROOT, "projects", "workbench-live-readonly", "artifacts")
DSH_HOME = os.environ.get("DSH_HOME", r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness")
PROFILE = os.environ.get("DSH_PROFILE_DIR", os.path.join(DSH_HOME, "profiles", "web"))
CAND = os.path.join(ROOT, "projects", "workbench-p0", "artifacts", "release", "r2-readme-repack",
                    "dsh-agent-team-0.5.1.tgz")
OLD = os.path.join(ROOT, "plugin", "dsh-agent-team", "dsh-agent-team-0.5.1.tgz")
INSTALLED = os.path.join(PROFILE, "node_modules", "dsh-agent-team")
LOG = r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\logs\harness.log"
STORAGE = os.path.join(PROFILE, "desktop-storage.json")
WB_STATE = os.path.join(DSH_HOME, "desktop-workbenches", "state.json")
PROFILE_PATCH = os.path.join(PROFILE, "cordis.patch.yml")
PROFILE_CORDIS = os.path.join(PROFILE, "cordis.yml")
HOST_SRC_PATCH = os.path.join(DSH_HOME, "desktop-host-sources.patch.yml")
HOST_PLUGINS = os.path.join(DSH_HOME, "desktop-host-plugins.json")
MARKET_STATE = os.path.join(PROFILE, ".dsh-market", "state.json")
PROFILE_PKG = os.path.join(PROFILE, "package.json")
PNPM_LOCK = os.path.join(PROFILE, "pnpm-lock.yaml")
ASAR = r"C:\Users\Administrator\AppData\Local\Programs\DSH Desktop\resources\app.asar"
ASAR_UNPACKED = r"C:\Users\Administrator\AppData\Local\Programs\DSH Desktop\resources\app.asar.unpacked"
P0_DIR = os.path.join(ROOT, ".agent-team-workbench-p0")
P0_DB = os.path.join(P0_DIR, "p0.sqlite3")
SANDBOX_PY = os.path.join(r"C:\Users\Administrator\AppData\Local\Programs\DSH Desktop", "resources",
                          "office-runtime", "primary-runtime", "dependencies", "python", "python.exe")

NOW_TZ = datetime.now(timezone.utc).astimezone()


def now_iso():
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="milliseconds")


def iso_local(ts):
    return datetime.fromtimestamp(ts).astimezone().isoformat(timespec="milliseconds")


def sha256_bytes(b):
    return hashlib.sha256(b).hexdigest()


def sha1_bytes(b):
    return hashlib.sha1(b).hexdigest()


def md5_bytes(b):
    return hashlib.md5(b).hexdigest()


def file_snapshot(path, hash_it=True):
    st = os.stat(path)
    out = {
        "path": path,
        "exists": True,
        "sizeBytes": st.st_size,
        "mtimeLocal": iso_local(st.st_mtime),
        "readAtLocal": now_iso(),
    }
    if hash_it:
        with open(path, "rb") as f:
            data = f.read()
        out["sha256"] = sha256_bytes(data)
        out["hashedBytes"] = len(data)
        out["sizeAtHashBytes"] = len(data)
        out["stableDuringRead"] = (len(data) == st.st_size)
    return out


def read_text(path):
    with open(path, "rb") as f:
        return f.read()


def count_pat(text, pat):
    return len(re.findall(pat, text))


probe = {
    "schemaVersion": 1,
    "task": "LIVE-003",
    "probeStartedAt": now_iso(),
    "cwd": os.getcwd(),
    "environment": {
        "DSH_HOME": DSH_HOME,
        "DSH_PROFILE": os.environ.get("DSH_PROFILE"),
        "DSH_PROFILE_DIR": PROFILE,
        "DSH_SESSION_ID": os.environ.get("DSH_SESSION_ID"),
        "DSH_WEB_URL": os.environ.get("DSH_WEB_URL"),
    },
}

# ---------------------------------------------------------------- candidate tgz
cand_bytes = read_text(CAND)
cand_st = os.stat(CAND)
cand = {
    "path": CAND,
    "exists": True,
    "sizeBytes": cand_st.st_size,
    "mtimeLocal": iso_local(cand_st.st_mtime),
    "sha256": sha256_bytes(cand_bytes),
    "sha1": sha1_bytes(cand_bytes),
    "md5": md5_bytes(cand_bytes),
}
members = []
with tarfile.open(fileobj=io.BytesIO(cand_bytes), mode="r:gz") as tf:
    for m in tf.getmembers():
        if not m.isfile():
            continue
        fh = tf.extractfile(m)
        payload = fh.read()
        members.append({
            "name": m.name,
            "sizeBytes": len(payload),
            "sha256": sha256_bytes(payload),
        })
cand["tarEntryCount"] = len(members)
cand["files"] = sorted(members, key=lambda x: x["name"])
cand["names"] = [m["name"] for m in cand["files"]]
# package.json / index.js / p0-store.py read from the tar (in memory, no unpack)
by_name = {m["name"]: m for m in members}
pkg_raw = None
idx_raw = None
p0_raw = None
readme_raw = None
adapter_raw = None
with tarfile.open(fileobj=io.BytesIO(cand_bytes), mode="r:gz") as tf:
    for name in ("package/package.json", "package/src/index.js",
                 "package/src/p0-store.py", "package/README.md",
                 "package/src/model-dispatch-adapter.js"):
        try:
            raw = tf.extractfile(name).read().decode("utf-8", "replace")
        except KeyError:
            raw = ""
        if name.endswith("package.json"):
            pkg_raw = raw
        elif name.endswith("index.js"):
            idx_raw = raw
        elif name.endswith("p0-store.py"):
            p0_raw = raw
        elif name.endswith("README.md"):
            readme_raw = raw
        else:
            adapter_raw = raw
pkg = json.loads(pkg_raw) if pkg_raw else {}
cand["package"] = {
    "name": pkg.get("name"),
    "version": pkg.get("version"),
    "type": pkg.get("type"),
    "main": pkg.get("main"),
    "files": pkg.get("files"),
}
cand["codeFacts"] = {
    "index.js:modelDispatchHits": count_pat(idx_raw, r"modelDispatch|model-dispatch"),
    "index.js:modelDispatchSchemaLine": next((ln.strip() for ln in idx_raw.splitlines()
                                              if "modelDispatchSchema" in ln and "enabled" in ln), None),
    "index.js:enabledDefaultFalse": bool(re.search(r"enabled:\s*Schema\.boolean\(\)\.default\(false\)", idx_raw)),
    "index.js:allowedRoutesDefaultEmpty": bool(re.search(r"allowedRoutes:[^,]*\.default\(\[\]\)", idx_raw)),
    "index.js:DISPATCH_DISABLED": count_pat(idx_raw, r"DISPATCH_DISABLED"),
    "index.js:503GuardLine": next((ln.strip() for ln in idx_raw.splitlines()
                                   if "DISPATCH_DISABLED" in ln and "503" in ln), None),
    "index.js:p0-contract-v1": count_pat(idx_raw, r"p0-contract-v1"),
    "index.js:workspaceRootRequired": count_pat(idx_raw, r"workspaceRoot"),
    "index.js:pythonRequired": count_pat(idx_raw, r"python"),
    "p0-store.py:mode=rw": count_pat(p0_raw, r"mode=rw"),
    "p0-store.py:user_version": count_pat(p0_raw, r"user_version"),
    "p0-store.py:SCHEMA_UNSUPPORTED": count_pat(p0_raw, r"SCHEMA_UNSUPPORTED"),
    "p0-store.py:notExistsReturnsNone": bool(re.search(r"not\s+db\.exists\(\)\s+and\s+not\s+write", p0_raw)),
    "p0-store.py:connectLine": next((ln.strip() for ln in p0_raw.splitlines()
                                     if "sqlite3.connect" in ln), None),
    "README:installBundle": count_pat(readme_raw, r"installBundle"),
    "README:restart-required": count_pat(readme_raw, r"restart-required"),
    "adapter:project.json": count_pat(adapter_raw, r"project\.json"),
    "adapter:created_at": count_pat(adapter_raw, r"created_at"),
    "adapter:makeTaskVersionToken": count_pat(adapter_raw, r"makeTaskVersionToken"),
}
probe["candidatePackage"] = cand

# ---------------------------------------------------------------- old source tgz
old_bytes = read_text(OLD)
old_st = os.stat(OLD)
old = {
    "path": OLD,
    "sizeBytes": old_st.st_size,
    "mtimeLocal": iso_local(old_st.st_mtime),
    "sha256": sha256_bytes(old_bytes),
}
old_names = []
old_members = []
with tarfile.open(fileobj=io.BytesIO(old_bytes), mode="r:gz") as tf:
    for m in tf.getmembers():
        if m.isfile():
            old_names.append(m.name)
            payload = tf.extractfile(m).read()
            old_members.append({"name": m.name.replace("package/", ""), "sizeBytes": len(payload),
                                "sha256": sha256_bytes(payload)})
old["tarEntryCount"] = len(old_names)
old["names"] = sorted(old_names)
old["files"] = sorted(old_members, key=lambda x: x["name"])
probe["installedSourceTgz"] = old

# ---------------------------------------------------------------- installed dir
inst_files = []
for base, _dirs, files in os.walk(INSTALLED):
    for fn in files:
        p = os.path.join(base, fn)
        with open(p, "rb") as f:
            b = f.read()
        rel = os.path.relpath(p, INSTALLED).replace("\\", "/")
        inst_files.append({"name": rel, "sizeBytes": len(b), "sha256": sha256_bytes(b),
                           "mtimeLocal": iso_local(os.stat(p).st_mtime)})
inst_files.sort(key=lambda x: x["name"])
inst_st = os.stat(INSTALLED)
probe["installedDir"] = {
    "path": INSTALLED,
    "dirMtimeLocal": iso_local(inst_st.st_mtime),
    "readAtLocal": now_iso(),
    "fileCount": len(inst_files),
    "files": inst_files,
}
cand_map = {m["name"].replace("package/", ""): m["sha256"] for m in cand["files"]}
inst_map = {m["name"]: m["sha256"] for m in inst_files}
same = sorted(set(cand_map) & set(inst_map) & {n for n in cand_map if cand_map[n] == inst_map.get(n)})
diff = sorted(n for n in set(cand_map) & set(inst_map) if cand_map[n] != inst_map[n])
only_c = sorted(set(cand_map) - set(inst_map))
only_i = sorted(set(inst_map) - set(cand_map))
probe["setDiff"] = {
    "candidateCount": len(cand_map),
    "installedCount": len(inst_map),
    "identical": same,
    "identicalCount": len(same),
    "different": diff,
    "differentCount": len(diff),
    "candidateOnly": only_c,
    "candidateOnlyCount": len(only_c),
    "installedOnly": only_i,
    "installedOnlyCount": len(only_i),
    "netNew": len(cand_map) - len(inst_map),
}
# installed src/index.js modelDispatch hits (code fact for the OLD package)
old_map = {m["name"]: m["sha256"] for m in old["files"]}
probe["installedEqualsSourceTgz"] = {
    "sharedFiles": len(set(old_map) & set(inst_map)),
    "identicalCount": sum(1 for n in set(old_map) & set(inst_map) if old_map[n] == inst_map[n]),
    "mismatched": sorted(n for n in set(old_map) & set(inst_map) if old_map[n] != inst_map[n]),
    "onlyInTgz": sorted(set(old_map) - set(inst_map)),
    "onlyInInstalled": sorted(set(inst_map) - set(old_map)),
}
inst_idx = os.path.join(INSTALLED, "src", "index.js")
if os.path.exists(inst_idx):
    t = read_text(inst_idx).decode("utf-8", "replace")
    probe["installedCodeFacts"] = {
        "src/index.js:modelDispatchHits": count_pat(t, r"modelDispatch|model-dispatch"),
        "src/index.js:DISPATCH_DISABLED": count_pat(t, r"DISPATCH_DISABLED"),
        "src/index.js:p0-contract-v1": count_pat(t, r"p0-contract-v1"),
        "src/index.js:ConfigLine": next((ln.strip() for ln in t.splitlines() if "Config" in ln and "Schema" in ln), None),
    }

# ---------------------------------------------------------------- config surfaces
def kw_snapshot(path, patterns):
    st = os.stat(path)
    raw = read_text(path)
    txt = raw.decode("utf-8", "replace")
    return {
        "path": path,
        "sizeBytes": st.st_size,
        "mtimeLocal": iso_local(st.st_mtime),
        "readAtLocal": now_iso(),
        "sha256": sha256_bytes(raw),
        "lineCount": len(txt.splitlines()),
        "keywordCounts": {k: count_pat(txt, v) for k, v in patterns.items()},
    }


probe["configSurfaces"] = {
    "profilePatch": kw_snapshot(PROFILE_PATCH, {
        "modelDispatch": r"modelDispatch",
        "model-dispatch": r"model-dispatch",
        "p0-": r"p0-",
        "dsh-agent-team": r"dsh-agent-team",
        "subagent-model-selection-settings": r"subagent-model-selection-settings",
        "workspaceRoot": r"workspaceRoot",
    }),
    "profileCordis": kw_snapshot(PROFILE_CORDIS, {"bytes": r"."}),
    "hostSourcesPatch": kw_snapshot(HOST_SRC_PATCH, {
        "modelDispatch": r"modelDispatch", "model-dispatch": r"model-dispatch",
        "dsh-agent-team": r"dsh-agent-team"}),
    "hostPlugins": kw_snapshot(HOST_PLUGINS, {"dsh-agent-team": r"dsh-agent-team"}),
    "marketState": kw_snapshot(MARKET_STATE, {"dsh-dev-workbench": r"dsh-dev-workbench",
                                              "dsh-agent-team": r"dsh-agent-team"}),
}
probe["configSurfaces"]["hostPlugins"]["raw"] = read_text(HOST_PLUGINS).decode("utf-8", "replace").strip()
probe["configSurfaces"]["marketState"]["raw"] = read_text(MARKET_STATE).decode("utf-8", "replace").strip()
probe["configSurfaces"]["profileCordis"]["raw"] = read_text(PROFILE_CORDIS).decode("utf-8", "replace").strip()

ppkg = json.loads(read_text(PROFILE_PKG).decode("utf-8"))
ppkg_text = read_text(PROFILE_PKG).decode("utf-8")
probe["profilePackageJson"] = {
    "path": PROFILE_PKG,
    "mtimeLocal": iso_local(os.stat(PROFILE_PKG).st_mtime),
    "readAtLocal": now_iso(),
    "sha256": sha256_bytes(read_text(PROFILE_PKG)),
    "dependency": ppkg.get("dependencies", {}).get("dsh-agent-team"),
    "bundleDeclared": "dsh-agent-team" in (ppkg.get("dsh", {}).get("profile", {}).get("bundles") or []),
    "patchReload": (ppkg.get("dsh", {}).get("profile", {}) or {}).get("patchReload"),
    "keywordCounts": {"modelDispatch": count_pat(ppkg_text, r"modelDispatch"),
                      "model-dispatch": count_pat(ppkg_text, r"model-dispatch"),
                      "p0-": count_pat(ppkg_text, r"p0-")},
}
plock = read_text(PNPM_LOCK).decode("utf-8", "replace")
plock_lines = plock.splitlines()
lock_block = [ln for ln in plock_lines if "dsh-agent-team" in ln or "sha512-Q6dKF7" in ln]
probe["pnpmLock"] = {
    "path": PNPM_LOCK,
    "mtimeLocal": iso_local(os.stat(PNPM_LOCK).st_mtime),
    "readAt": now_iso(),
    "sha256": sha256_bytes(read_text(PNPM_LOCK)),
    "relevantLines": lock_block,
  "integrityPresent": "sha512-Q6dKF7fYPYw79a1Lwt3XhzIdzRDA9ynrqfzUXoe4Mg0IrpJIzZhkYSgavoRmSXv1yMNQbC6W4IsCZSYX1FEeUw==" in plock,
    "keywordCounts": {"modelDispatch": count_pat(plock, r"modelDispatch"),
                      "model-dispatch": count_pat(plock, r"model-dispatch")},
}

# ---------------------------------------------------------------- live files
# desktop-workbenches/state.json
wb_raw = read_text(WB_STATE)
wb = json.loads(wb_raw.decode("utf-8"))
wb_state = wb.get("state", {})
probe["workbenchStateFile"] = {
    "path": WB_STATE,
    "sizeBytes": len(wb_raw),
    "mtimeLocal": iso_local(os.stat(WB_STATE).st_mtime),
    "readAtLocal": now_iso(),
    "sha256": sha256_bytes(wb_raw),
    "revision": wb.get("revision"),
    "stateKeys": sorted(wb_state.keys()),
    "added": wb_state.get("added"),
    "pinned": wb_state.get("pinned"),
    "active": wb_state.get("active"),
    "sessionBindingCount": len(wb_state.get("sessionBindings") or {}),
    "sessionBindingTargets": sorted(set((wb_state.get("sessionBindings") or {}).values())),
    "agentTeamInAdded": "local-dev/dsh-agent-team" in (wb_state.get("added") or []),
    "agentTeamInPinned": "local-dev/dsh-agent-team" in (wb_state.get("pinned") or []),
    "hasVersionOfPackage": any(k in wb_state for k in ("pluginVersion", "packageVersion")),
}

# desktop-storage.json (alive file)
storage_raw = read_text(STORAGE)
storage = json.loads(storage_raw.decode("utf-8"))
wp_keys = [k for k in storage if k.startswith("dsh-desktop-workbenches")]
agent_keys = [k for k in storage if "dsh-agent-team" in k]
def parse_encoded(value):
    """desktop-storage.json 把这些值存成 JSON 字符串（二次编码）；两种形态都兼容。"""
    if isinstance(value, str):
        try:
            return json.loads(value)
        except ValueError:
            return value
    return value


known = parse_encoded(storage.get("dsh-desktop-workbenches.known-providers.v1")) or {}
entry = known.get("local-dev/dsh-agent-team") if isinstance(known, dict) else None
native = parse_encoded(storage.get("dsh-desktop-workbenches.native-location.v1"))
manager = parse_encoded(storage.get("dsh-agent-team.manager.v1"))
raw_types = {k: type(storage.get(k)).__name__ for k in (
    "dsh-desktop-workbenches.known-providers.v1", "dsh-desktop-workbenches.native-location.v1",
    "dsh-desktop-workbenches.introduced-local.v1", "dsh-agent-team.manager.v1")}
probe["desktopStorage"] = {
    "path": STORAGE,
    "sizeBytes": len(storage_raw),
    "mtimeLocal": iso_local(os.stat(STORAGE).st_mtime),
    "readAtLocal": now_iso(),
    "sha256": sha256_bytes(storage_raw),
    "topLevelKeyCount": len(storage),
    "workbenchRelatedKeys": wp_keys,
    "agentTeamRelatedKeys": agent_keys,
    "rawValueTypes": raw_types,
    "knownProvidersEntry": entry,
    "knownProvidersEntryFields": sorted(entry.keys()) if isinstance(entry, dict) else None,
    "knownProvidersFingerprintFields": [f for f in (entry or {}) if re.search(r"version|hash|digest|integrity|sha", f, re.I)] if isinstance(entry, dict) else None,
    "introducedLocal": parse_encoded(storage.get("dsh-desktop-workbenches.introduced-local.v1")),
    "nativeLocation": native,
    "manager": manager,
    "inferenceWarning": "native-location 的 sessionId/workspaceId 随宿主活动改写，不得用于推断当前活动工作台或已加载包；本对象仅为读取时点快照",
}

# harness.log (alive, may be locked for hashing)
log_stat = os.stat(LOG)
log_info = {
    "path": LOG,
    "sizeBytes": log_stat.st_size,
    "mtimeLocal": iso_local(log_stat.st_mtime),
    "readAtLocal": now_iso(),
}
log_raw = None
try:
    with open(LOG, "rb") as f:
        log_raw = f.read()
    log_info["sha256"] = sha256_bytes(log_raw)
    log_info["sizeAtHashBytes"] = len(log_raw)
    log_info["hashNote"] = "宿主进程同时持有该文件；摘要对应本次读取到的字节，读取期间文件可能仍在增长"
    log_info["sizeChangedDuringRead"] = (len(log_raw) != log_stat.st_size)
except OSError as exc:
    log_info["sha256"] = None
    log_info["hashError"] = f"{type(exc).__name__}: {exc}"
if log_raw is not None:
    log_text = log_raw.decode("utf-8", "replace")
    lines = log_text.splitlines()
    log_info["lineCount"] = len(lines)
    pats = {
        "dsh-agent-team": r"dsh-agent-team",
        "dsh-agent-teams(@nanmicoder)": r"dsh-agent-teams",
        "team request failed": r"team request failed",
        "modelDispatch": r"modelDispatch",
        "model-dispatch": r"model-dispatch",
        "p0-contract": r"p0-contract",
        "p0-adapter": r"p0-adapter",
        "p0-store": r"p0-store",
        "p0-read": r"p0-read",
        "DISPATCH_DISABLED": r"DISPATCH_DISABLED",
        "CHOICE_REQUIRED": r"CHOICE_REQUIRED",
        "MODEL_SERVICES_UNAVAILABLE": r"MODEL_SERVICES_UNAVAILABLE",
        "desktop starting": r"\[desktop\] starting",
    }
    log_info["occurrences"] = {k: len(re.findall(v, log_text)) for k, v in pats.items()}
    log_info["occurrencesNote"] = ("occurrences 是文本出现次数（同一行可多次匹配；且 dsh-agent-teams "
                                   "包含 dsh-agent-team 子串），行数以 lineCounts / *LineNumbers 为准")
    agent_lines = [i + 1 for i, ln in enumerate(lines) if "dsh-agent-team" in ln]
    nanmi_lines = [i + 1 for i, ln in enumerate(lines) if "dsh-agent-teams" in ln]
    failed_lines = [i + 1 for i, ln in enumerate(lines) if "team request failed" in ln]
    boot_lines = [i + 1 for i, ln in enumerate(lines) if "[desktop] starting" in ln]
    log_info["lineCounts"] = {
        "dsh-agent-team lines": len(agent_lines),
        "team request failed lines": len(failed_lines),
        "dsh-agent-teams(@nanmicoder) lines": len(nanmi_lines),
        "dsh-agent-team lines after last boot": len([n for n in agent_lines if boot_lines and n > boot_lines[-1]]),
    }
    log_info["agentTeamLineNumbers"] = agent_lines
    log_info["nanmicoderLineNumbers"] = nanmi_lines
    log_info["teamRequestFailedLineNumbers"] = failed_lines
    log_info["bootLineNumbers"] = boot_lines
    log_info["lastBootLine"] = boot_lines[-1] if boot_lines else None
    log_info["agentTeamLinesAfterLastBoot"] = [n for n in agent_lines if boot_lines and n > boot_lines[-1]]
    log_info["lastAgentTeamLine"] = agent_lines[-1] if agent_lines else None
    if agent_lines:
        log_info["lastAgentTeamLineText"] = lines[agent_lines[-1] - 1][:240]
    log_info["lastLogLineText"] = lines[-1][:240] if lines else None
    log_info["tokenParamLineCount"] = len(re.findall(r"token=", log_text))
probe["harnessLog"] = log_info

# ---------------------------------------------------------------- app.asar (metadata only)
asar_st = os.stat(ASAR)
probe["appAsar"] = {
    "path": ASAR,
    "sizeBytes": asar_st.st_size,
    "mtimeLocal": iso_local(asar_st.st_mtime),
    "isDirectory": os.path.isdir(ASAR),
    "innerNodeModulesExists": os.path.exists(os.path.join(ASAR, "node_modules")),
    "unpackedExists": os.path.isdir(ASAR_UNPACKED),
    "unpackedFileCount": sum(len(fs) for _b, _d, fs in os.walk(ASAR_UNPACKED)) if os.path.isdir(ASAR_UNPACKED) else 0,
    "note": "仅取元数据与 unpacked 文件计数；未打开、未解压、未读取 app.asar 内容",
}

# ---------------------------------------------------------------- P0 prerequisite
probe["p0Prerequisite"] = {
    "p0Dir": P0_DIR, "p0DirExists": os.path.exists(P0_DIR),
    "p0Db": P0_DB, "p0DbExists": os.path.exists(P0_DB),
    "candidateP0StoreExistsInTgz": "package/src/p0-store.py" in by_name,
    "projectJsonExists": os.path.exists(os.path.join(ROOT, "projects", "workbench-live-readonly", "project.json")),
}
pj = json.loads(read_text(os.path.join(ROOT, "projects", "workbench-live-readonly", "project.json")).decode("utf-8"))
probe["p0Prerequisite"]["projectJsonFields"] = sorted(pj.keys())

# ---------------------------------------------------------------- ONE anonymous loopback GET
# 本任务只允许"单次匿名回环 GET"。若以 --no-http 复跑（例如仅刷新磁盘快照），
# 则复用首次运行的 GET 结果，绝不再发第二次请求。
NO_HTTP = "--no-http" in sys.argv
PREV = {}
if NO_HTTP and os.path.exists(os.path.join(ART, "LIVE-003-probe.json")):
    with open(os.path.join(ART, "LIVE-003-probe.json"), encoding="utf-8") as f:
        PREV = json.load(f)

get_result = {"url": "http://127.0.0.1:43129/", "method": "GET", "anonymous": True,
              "credentialsSent": False, "redirectsFollowed": False, "proxies": "empty (explicit)"}

if NO_HTTP and "httpProbe" in PREV:
    get_result = PREV["httpProbe"]
    get_result["reusedByNoHttpRun"] = True
    get_result["requestsSentInThisRun"] = 0
    get_result["requestsSentTotal"] = PREV["httpProbe"].get("requestsSentTotal", 1)
else:
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *a, **k):
            return None

    opener = urllib.request.build_opener(NoRedirect, urllib.request.ProxyHandler({}))
    req = urllib.request.Request("http://127.0.0.1:43129/", method="GET")
    get_result["requestedAt"] = now_iso()
    t0 = time.perf_counter()
    try:
        with opener.open(req, timeout=10) as resp:
            body = resp.read()
            get_result.update({"status": resp.status, "bodyBytes": len(body),
                               "bodyPrefix": body[:160].decode("utf-8", "replace"),
                               "headers": {k.lower(): v for k, v in resp.headers.items()}})
    except urllib.error.HTTPError as exc:
        body = exc.read()
        get_result.update({"status": exc.code, "bodyBytes": len(body),
                           "bodyPrefix": body[:160].decode("utf-8", "replace"),
                           "headers": {k.lower(): v for k, v in exc.headers.items()}})
    finally:
        get_result["elapsedMs"] = round((time.perf_counter() - t0) * 1000, 3)
        get_result["completedAt"] = now_iso()
    get_result["requestCount"] = 1
    get_result["requestsSentInThisRun"] = 1
    get_result["requestsSentTotal"] = 1
probe["httpProbe"] = get_result

probe["probeFinishedAt"] = now_iso()

out = os.path.join(ART, "LIVE-003-probe.json")
with open(out, "w", encoding="utf-8", newline="\n") as f:
    json.dump(probe, f, ensure_ascii=False, indent=1)
print("WROTE", out)
print("candidate sha256 =", cand["sha256"])
print("candidate size   =", cand["sizeBytes"], "tar entries =", cand["tarEntryCount"])
print("installed files  =", len(inst_files))
print("setDiff          =", {k: (len(v) if isinstance(v, list) else v) for k, v in probe["setDiff"].items()})
print("log lines        =", log_info.get("lineCount"), "size =", log_info["sizeBytes"])
print("GET /            =", get_result.get("status"), get_result.get("bodyBytes"), "B")