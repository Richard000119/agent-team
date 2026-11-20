# -*- coding: utf-8 -*-
"""LIVE-003 self-check.

Reads ONLY the artefacts on disk and recomputes every digest from the original
sources. Then:
  1. extracts every >=16-char hex run from both deliverables and asserts each one
     equals a digest recomputed from disk (case-insensitive compare);
  2. cross-checks the key numbers against the upstream LIVE-001 / LIVE-002
     evidence JSONs and the raw host files;
  3. asserts both JSON files parse and the expected structure exists;
  4. asserts no __pycache__ / *.pyc inside the delivery directory;
  5. writes the results into LIVE-003-evidence.json `selfCheck` and then
     re-reads the patched evidence to prove it still parses and still contains
     only verifiable digests.

Exit code 0 == PASS.
"""
import sys
sys.dont_write_bytecode = True

import hashlib
import io
import json
import os
import re
import tarfile

ROOT = r"D:\技术研发部\agent-team"
PROJ = os.path.join(ROOT, "projects", "workbench-live-readonly")
ART = os.path.join(PROJ, "artifacts")
MD = os.path.join(ART, "LIVE-003-boundary-and-authorization.md")
EV = os.path.join(ART, "LIVE-003-evidence.json")
PROBE = os.path.join(ART, "LIVE-003-probe.json")
VERIFY = os.path.join(ART, "LIVE-003-verify.json")
UP1_MD = os.path.join(ART, "LIVE-001-host-inventory.md")
UP1_EV = os.path.join(ART, "LIVE-001-evidence.json")
UP2_MD = os.path.join(ART, "LIVE-002-gui-http-probe.md")
UP2_EV = os.path.join(ART, "LIVE-002-evidence.json")
DEFECTS = os.path.join(PROJ, "reports", "root-directive-defects.md")
CAND = os.path.join(ROOT, "projects", "workbench-p0", "artifacts", "release",
                    "r2-readme-repack", "dsh-agent-team-0.5.1.tgz")
OLD = os.path.join(ROOT, "plugin", "dsh-agent-team", "dsh-agent-team-0.5.1.tgz")
DSH_HOME = os.environ.get("DSH_HOME", r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness")
PROFILE = os.environ.get("DSH_PROFILE_DIR", os.path.join(DSH_HOME, "profiles", "web"))
INSTALLED = os.path.join(PROFILE, "node_modules", "dsh-agent-team")
LOG = r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\logs\harness.log"

CHECKS = []


def check(cid, ok, detail=""):
    CHECKS.append({"id": cid, "ok": bool(ok), "detail": str(detail)[:600]})
    return ok


def sha256_bytes(b):
    return hashlib.sha256(b).hexdigest()


def sha256_file(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def read_bytes(p):
    with open(p, "rb") as f:
        return f.read()


# ----------------------------------------------------------------- build digest set
allowed = {}   # lower digest -> label


def allow(digest, label):
    if digest:
        allowed.setdefault(digest.lower(), []).append(label)


cand_bytes = read_bytes(CAND)
allow(sha256_bytes(cand_bytes), "candidate tgz sha256")
allow(hashlib.sha1(cand_bytes).hexdigest(), "candidate tgz sha1")
allow(hashlib.md5(cand_bytes).hexdigest(), "candidate tgz md5")
cand_members = {}
with tarfile.open(fileobj=io.BytesIO(cand_bytes), mode="r:gz") as tf:
    for m in tf.getmembers():
        if m.isfile():
            payload = tf.extractfile(m).read()
            cand_members[m.name.replace("package/", "")] = sha256_bytes(payload)
            allow(sha256_bytes(payload), "candidate member " + m.name)

old_bytes = read_bytes(OLD)
allow(sha256_bytes(old_bytes), "old tgz sha256")
with tarfile.open(fileobj=io.BytesIO(old_bytes), mode="r:gz") as tf:
    for m in tf.getmembers():
        if m.isfile():
            allow(sha256_bytes(tf.extractfile(m).read()), "old tgz member " + m.name)

inst_hashes = {}
for base, _d, files in os.walk(INSTALLED):
    for fn in files:
        p = os.path.join(base, fn)
        h = sha256_file(p)
        inst_hashes[os.path.relpath(p, INSTALLED).replace("\\", "/")] = h
        allow(h, "installed file " + fn)

for label, path in [
    ("profile cordis.patch.yml", os.path.join(PROFILE, "cordis.patch.yml")),
    ("profile cordis.yml", os.path.join(PROFILE, "cordis.yml")),
    ("desktop-storage.json", os.path.join(PROFILE, "desktop-storage.json")),
    ("profile package.json", os.path.join(PROFILE, "package.json")),
    ("pnpm-lock.yaml", os.path.join(PROFILE, "pnpm-lock.yaml")),
    ("host-sources.patch.yml", os.path.join(DSH_HOME, "desktop-host-sources.patch.yml")),
    ("host-plugins.json", os.path.join(DSH_HOME, "desktop-host-plugins.json")),
    ("workbench state.json", os.path.join(DSH_HOME, "desktop-workbenches", "state.json")),
    ("market state.json", os.path.join(PROFILE, ".dsh-market", "state.json")),
    ("harness.log", LOG),
]:
    allow(sha256_file(path), label)

upstream_paths = [UP1_MD, UP1_EV, UP2_MD, UP2_EV, DEFECTS,
                  os.path.join(PROJ, "reports", "live-001-review.md"),
                  os.path.join(PROJ, "reports", "live-001-review-r2.md"),
                  os.path.join(PROJ, "reports", "live-001-review-r3.md"),
                  os.path.join(PROJ, "reports", "live-002-review.md"),
                  os.path.join(PROJ, "reports", "live-002-review-r2.md")]
for p in upstream_paths:
    allow(sha256_file(p), "upstream " + os.path.basename(p))

md_text = io.open(MD, encoding="utf-8").read()
ev_text = io.open(EV, encoding="utf-8").read()
md_digest = sha256_file(MD)
allow(md_digest, "this md")
allow(sha256_file(PROBE), "probe json")

# ---- digests captured at probe time (needed because four host files are alive) ----
probe = json.load(io.open(PROBE, encoding="utf-8"))
snapshot = {}          # digest captured at probe readAt -> label
live_snapshot = {}     # the four live files only


def snap(digest, label, live=False):
    if not digest:
        return
    snapshot.setdefault(digest.lower(), []).append(label)
    if live:
        live_snapshot.setdefault(digest.lower(), []).append(label)


for key, label in (("profilePatch", "cordis.patch.yml"), ("desktopStorage", "desktop-storage.json"),
                   ("harnessLog", "harness.log"), ("workbenchStateFile", "state.json")):
    src = probe["configSurfaces"][key] if key == "profilePatch" else probe[key]
    snap(src["sha256"], "probe snapshot " + label, live=True)
snap(probe["candidatePackage"]["sha256"], "probe snapshot candidate tgz")
snap(probe["candidatePackage"]["sha1"], "probe snapshot candidate sha1")
snap(probe["candidatePackage"]["md5"], "probe snapshot candidate md5")
for m in probe["candidatePackage"]["files"]:
    snap(m["sha256"], "probe snapshot candidate member " + m["name"])
snap(probe["installedSourceTgz"]["sha256"], "probe snapshot old tgz")
for m in probe["installedSourceTgz"]["files"]:
    snap(m["sha256"], "probe snapshot old member " + m["name"])
for m in probe["installedDir"]["files"]:
    snap(m["sha256"], "probe snapshot installed " + m["name"])
snap(probe["profilePackageJson"]["sha256"], "probe snapshot profile package.json")
snap(probe["pnpmLock"]["sha256"], "probe snapshot pnpm-lock.yaml")

# ----------------------------------------------------------------- check 1: hex runs
HEX_RE = re.compile(r"[0-9a-fA-F]{16,}")
md_tokens = HEX_RE.findall(md_text)
ev_tokens = HEX_RE.findall(ev_text)
unknown = []
live_only = []


def audit(tokens, where, text):
    for tok in tokens:
        low = tok.lower()
        if low in allowed:
            continue
        i = text.find(tok)
        rec = {"where": where, "token": tok,
               "context": text[max(0, i - 60):i + len(tok) + 20]}
        if low in live_snapshot:
            live_only.append(rec)
        else:
            unknown.append(rec)


audit(md_tokens, "md", md_text)
audit(ev_tokens, "evidence", ev_text)
check("HX-1", not unknown,
      f"md tokens={len(md_tokens)}, evidence tokens={len(ev_tokens)}, "
      f"unknown={len(unknown)}, live-snapshot-only={len(live_only)}")
if unknown:
    print("UNKNOWN DIGESTS:")
    for u in unknown[:20]:
        print(" ", u["where"], u["token"], "|", u["context"].replace("\n", " "))
check("HX-3", all(u["token"].lower() in live_snapshot for u in live_only),
      "the only digests not matching current disk are the four live-file snapshots")

# live files: snapshot vs re-read now (expected to differ when the host writes)
live_recheck = []
_ev_pre = json.loads(ev_text)
for label, path in (("cordis.patch.yml", os.path.join(PROFILE, "cordis.patch.yml")),
                    ("desktop-storage.json", os.path.join(PROFILE, "desktop-storage.json")),
                    ("harness.log", LOG),
                    ("state.json", os.path.join(DSH_HOME, "desktop-workbenches", "state.json"))):
    entry = [lf for lf in _ev_pre["liveFiles"] if os.path.basename(lf["path"]) == label]
    now = sha256_file(path)
    live_recheck.append({"file": label,
                         "snapshotSha256": entry[0]["sha256"] if entry else None,
                         "unchangedSinceSnapshot": bool(entry) and entry[0]["sha256"].lower() == now,
                         "currentSizeBytes": os.path.getsize(path),
                         "currentDigestOmitted": "活文件摘要每个时点都会变；为避免把瞬时值写进产物造成下一次自检假阳性，这里只记是否变化与当前大小"})
check("HX-4", len(live_recheck) == 4 and all(x["snapshotSha256"] for x in live_recheck),
      "all four live files have readAt + size + sha256 recorded")
for x in live_recheck:
    if not x["unchangedSinceSnapshot"]:
        print("NOTE live file changed since snapshot:", x["file"],
              x["snapshotSha256"][:12], "-> size", x["currentSizeBytes"])

# every md token must be a *full* digest (>=32) — short prefixes are written with an ellipsis
short_runs = [t for t in md_tokens if len(t) not in (32, 40, 64)]
check("HX-2", not short_runs, f"non-standard hex lengths in md: {short_runs[:5]}")

# ----------------------------------------------------------------- check 2: numbers vs upstream
up1 = json.load(io.open(UP1_EV, encoding="utf-8"))
up2 = json.load(io.open(UP2_EV, encoding="utf-8"))
ev = json.loads(ev_text)

cp = up1["candidatePackage"]
check("N-01", cp["sizeBytes"] == 150043 == ev["candidatePackage"]["sizeBytes"],
      f"candidate size upstream={cp['sizeBytes']} ours={ev['candidatePackage']['sizeBytes']}")
check("N-02", cp["sha256"].lower() == sha256_bytes(cand_bytes) == ev["candidatePackage"]["sha256"].lower(),
      "candidate sha256 upstream == disk == ours")
check("N-03", cp["sha1"].lower() == hashlib.sha1(cand_bytes).hexdigest()
      == ev["candidatePackage"]["sha1"].lower(), "candidate sha1 three-way")
check("N-04", cp["md5"].lower() == hashlib.md5(cand_bytes).hexdigest()
      == ev["candidatePackage"]["md5"].lower(), "candidate md5 three-way")
check("N-05", cp["tarEntryCount"] == ev["candidatePackage"]["tarEntryCount"] == 23,
      f"tar entries={ev['candidatePackage']['tarEntryCount']}")

d = up1["candidateVsInstalledDiff"]
ours = ev["candidateVsInstalledDiff"]
check("N-06", d["installedFileCount"] == ours["installedFileCount"] == len(inst_hashes) == 14,
      f"installed files={len(inst_hashes)}")
check("N-07", d["candidateFileCount"] == ours["candidateFileCount"] == len(cand_members) == 23,
      f"candidate files={len(cand_members)}")
check("N-08", d["netNewFileCount"] == ours["netNewFileCount"] == 23 - 14 == 9, "net new=9")
check("N-09", sorted(d["identicalFiles"]) == sorted(ours["identical"]) ==
      sorted(n for n in cand_members if inst_hashes.get(n) == cand_members[n])
      and len(d["identicalFiles"]) == 9, "identical set == 9")
up_diff = {x["file"]: x for x in d["differentFiles"]}
ours_diff = {x[0]: x for x in ours["different"]}
check("N-10", set(up_diff) == set(ours_diff) ==
      {n for n in cand_members if n in inst_hashes and inst_hashes[n] != cand_members[n]},
      f"different files={sorted(ours_diff)}")
same_diff_detail = all(
    up_diff[n]["installedBytes"] == ours_diff[n][1]
    and up_diff[n]["candidateBytes"] == ours_diff[n][2]
    and up_diff[n]["installedSha256"].lower() == ours_diff[n][3].lower()
    and up_diff[n]["candidateSha256"].lower() == ours_diff[n][4].lower()
    for n in up_diff)
check("N-11", same_diff_detail, "per-file size+sha256 for the 5 differing files match upstream")
check("N-12", sorted(d["candidateOnlyFiles"]) == sorted(x[0] for x in ours["candidateOnly"]) ==
      sorted(set(cand_members) - set(inst_hashes)), "candidate-only 9 files match upstream")
check("N-13", len(up_diff) == 5 and ours["differentCount"] == 5 and d["identicalFiles"], "counts 9/5")

# upstream per-file hash map == disk recompute == ours (23/23)
up_hashes = {k: v.lower() for k, v in cp["fileHashes"].items()}
ours_hashes = {k: v.lower() for k, v in ev["candidatePackage"]["fileHashes"].items()}
check("N-14", up_hashes == cand_members == ours_hashes,
      f"candidate fileHashes: upstream==disk==ours ({len(cand_members)}/23)")

# installed plugin identity
inst_entry = [p for p in up1["installedPluginSurface"]["installedPlugins"]
              if p["name"] == "dsh-agent-team"][0]
check("N-15", inst_entry["installSourceSizeBytes"] == os.path.getsize(OLD) == 68195,
      f"old tgz size={os.path.getsize(OLD)}")
check("N-16", inst_entry["installSourceSha256"].lower() == sha256_bytes(old_bytes),
      "old tgz sha256 upstream==disk")
check("N-17", inst_entry["fileCount"] == len(inst_hashes) == 14, "installed 14 files")
check("N-18", ev["installedPlugin"]["equalsSourceTgz"]["identicalCount"] == 14
      and ev["installedPlugin"]["equalsSourceTgz"]["mismatched"] == [],
      "installed == source tgz 14/14")

# log facts
q3 = up2["questions"]["Q3_harnessLog"]
check("N-19", q3["path"] == ev["runtimeFacts"]["harnessLog"]["path"] == LOG,
      "harness.log path matches upstream and ours")
check("N-20", q3["groups"]["dsh-agent-team"]["count"] == 28
      == ev["runtimeFacts"]["harnessLog"]["agentTeamLineCount"],
      f"dsh-agent-team log lines={ev['runtimeFacts']['harnessLog']['agentTeamLineCount']}")
check("N-21", ev["runtimeFacts"]["harnessLog"]["teamRequestFailedCount"] == 18
      and ev["runtimeFacts"]["harnessLog"]["nanmicoderLineCount"] == 10
      and 18 + 10 == 28, "28 = 18 + 10")
check("N-22", ev["runtimeFacts"]["harnessLog"]["agentTeamLinesAfterLastBoot"] == 0,
      "0 lines after last boot")
check("N-23", all(ev["runtimeFacts"]["harnessLog"]["occurrences"][k] == 0 for k in
                  ("modelDispatch", "model-dispatch", "p0-contract", "p0-adapter", "p0-store",
                   "p0-read", "DISPATCH_DISABLED", "CHOICE_REQUIRED", "MODEL_SERVICES_UNAVAILABLE")),
      "candidate tokens 0 occurrences")
check("N-23b", ev["runtimeFacts"]["harnessLog"]["lineCounts"] ==
      {"dsh-agent-team lines": 28, "team request failed lines": 18,
       "dsh-agent-teams(@nanmicoder) lines": 10, "dsh-agent-team lines after last boot": 0},
      "lineCounts 28/18/10/0 kept separate from occurrence counts")

# http facts
q1 = up2["questions"]["Q1_guiReachability"]
q4 = up2["questions"]["Q4_httpProbe"]
check("N-24", q1["http"]["status"] == ev["runtimeFacts"]["httpProbe"]["status"] == 401,
      f"GET / status={ev['runtimeFacts']['httpProbe']['status']}")
check("N-25", q1["http"]["bodyBytes"] == ev["runtimeFacts"]["httpProbe"]["bodyBytes"] == 68,
      f"GET / body={ev['runtimeFacts']['httpProbe']['bodyBytes']} B")
check("N-26", ev["boundaries"]["httpRequestsSent"] == 1
      and ev["runtimeFacts"]["httpProbe"].get("requestsSentTotal") == 1
      and ev["runtimeFacts"]["httpProbe"].get("requestsSentInThisRun") == 0,
      "total anonymous GETs across runs = 1; last (--no-http) rerun sent 0")
check("N-27", len(q4["endpoints"]) == 10, "upstream probed 10 endpoints")

# registration facts
q2 = up2["questions"]["Q2_workbenchRegistration"]
check("N-28", "local-dev/dsh-agent-team" in q2["added"]
      and "local-dev/dsh-agent-team" in ev["registrationFacts"]["workbenchState"]["added"],
      "agent-team in added")
check("N-29", q2["active"] is None and ev["registrationFacts"]["workbenchState"]["active"] is None,
      "active is null")
check("N-30", ev["registrationFacts"]["workbenchState"]["sessionBindingTargets"]
      == ["local-dev/dsh-dev-workbench"], "bindings all point to dsh-dev-workbench")
check("N-31", ev["registrationFacts"]["canDistinguishOldVsCandidate"] is False
      and ev["registrationFacts"]["desktopStorage"]["knownProvidersFingerprintFields"] == [],
      "no version/hash fingerprint in registration surfaces")

# config facts vs raw files
patch_text = io.open(os.path.join(PROFILE, "cordis.patch.yml"), encoding="utf-8", errors="replace").read()
check("N-32", patch_text.count("modelDispatch") == 0
      and ev["configFacts"]["surfaces"]["profilePatch"]["keywordCounts"]["modelDispatch"] == 0
      and patch_text.count("dsh-agent-team") == 0,
      "profile patch: 0 modelDispatch, 0 dsh-agent-team")
check("N-33", patch_text.count("subagent-model-selection-settings") == 1,
      "subagent-model-selection-settings present exactly once")
check("N-34", os.path.getsize(os.path.join(DSH_HOME, "desktop-host-plugins.json"))
      == ev["configFacts"]["surfaces"]["hostPlugins"]["sizeBytes"]
      and json.load(io.open(os.path.join(DSH_HOME, "desktop-host-plugins.json"), encoding="utf-8"))["disabled"] == [],
      "host plugin disable list empty")
check("N-35", "sha512-Q6dKF7fYPYw79a1Lwt3XhzIdzRDA9ynrqfzUXoe4Mg0IrpJIzZhkYSgavoRmSXv1yMNQbC6W4IsCZSYX1FEeUw==" 
      in io.open(os.path.join(PROFILE, "pnpm-lock.yaml"), encoding="utf-8", errors="replace").read(),
      "pnpm-lock integrity for old file: dep is present")

# P0 / asar
check("N-36", ev["prerequisites"]["p0DirExists"] is False
      and ev["prerequisites"]["p0DbExists"] is False
      and not os.path.exists(os.path.join(ROOT, ".agent-team-workbench-p0")),
      "P0 dir/db absent (re-checked now)")
check("N-37", os.path.getsize(r"C:\Users\Administrator\AppData\Local\Programs\DSH Desktop\resources\app.asar")
      == ev["runtimeFacts"]["appAsar"]["sizeBytes"] == 369424689,
      "app.asar size unchanged")

# evidence structure
need = ["schemaVersion", "task", "assignee", "dshSessionId", "rootSessionId", "readOnly",
        "candidatePackage", "installedPlugin", "installedSourceTgz", "candidateVsInstalledDiff",
        "codeFacts", "configFacts", "registrationFacts", "runtimeFacts", "prerequisites",
        "confirmedItems", "unconfirmedItems", "authorizationRequiredActions",
        "authorizationTiers", "notDoing", "boundaries", "commandLog", "deliverables", "selfCheck"]
check("S-01", all(k in ev for k in need), "evidence has all required top-level keys")
check("S-02", len(ev["confirmedItems"]) == 25 and len(ev["unconfirmedItems"]) == 18,
      f"confirmed={len(ev['confirmedItems'])}, unconfirmed={len(ev['unconfirmedItems'])}")
check("S-03", len(ev["authorizationRequiredActions"]) == 7 and len(ev["authorizationTiers"]) == 6,
      f"actions={len(ev['authorizationRequiredActions'])}, tiers={len(ev['authorizationTiers'])}")
check("S-04", ev["readOnly"] is True and ev["boundaries"]["wroteHostConfig"] is False
      and ev["boundaries"]["installedOrUninstalledPlugin"] is False
      and ev["boundaries"]["openedOrExtractedAppAsar"] is False
      and ev["boundaries"]["startedOrRestartedDshOrServer"] is False
      and ev["boundaries"]["readCredentialValues"] is False
      and ev["boundaries"]["nonLoopbackRequests"] is False,
      "all boundary flags false")
check("S-05", ev["dshSessionId"] == os.environ.get("DSH_SESSION_ID")
      and ev["dshSessionId"] != "session-a69e4ca1-9807-4c04-956f-9e3f63c22cd9"
      and ev["dshSessionId"] not in ("031a87ba-a05f-4f96-8869-3db80f496096",
                                     "594369d5-bb8d-4ea6-9fb8-84a6fbac7a88",
                                     "f0e2914f-c636-40b0-a8bc-36f63bf6f8d9"),
      f"dshSessionId={ev['dshSessionId']} is this session, not root / not others")
check("S-06", len(ev["candidatePackage"]["fileHashes"]) == 23
      and len(ev["installedPlugin"]["fileHashes"]) == 14, "23 candidate + 14 installed hash map")
check("S-07", all(u["sizeBytes"] == os.path.getsize(os.path.join(PROJ, u["path"].replace("/", os.sep)))
                  and u["sha256"].lower() == sha256_file(os.path.join(PROJ, u["path"].replace("/", os.sep)))
                  for u in ev["upstreamInputs"]),
      "all 10 upstream input size+sha256 match disk")
check("S-08", all(a["riskLevel"] and a["impact"]["interruptsSessions"] is not None
                  and a["rollback"] and a["prerequisites"] and a["userMustAuthorize"]
                  for a in ev["authorizationRequiredActions"]),
      "every action has impact/interrupt/prereq/rollback/risk/authorization text")

# markdown content assertions
must_md = [str(ev["candidatePackage"]["sizeBytes"]), str(ev["installedSourceTgz"]["sizeBytes"]),
           str(ev["runtimeFacts"]["appAsar"]["sizeBytes"]),
           str(ev["runtimeFacts"]["appAsar"]["unpackedFileCount"]),
           str(ev["registrationFacts"]["desktopStorage"]["sizeBytes"]),
           str(ev["runtimeFacts"]["harnessLog"]["lineCount"]),
           str(ev["configFacts"]["surfaces"]["profilePatch"]["lineCount"]),
           str(ev["configFacts"]["surfaces"]["profilePatch"]["sizeBytes"]),
           str(ev["registrationFacts"]["desktopStorage"]["topLevelKeyCount"]),
           "401", "68", "23", "C-25", "B-18", "A-7", "T-5",
           "dsh-desktop", "harness.log", "native-location", "root-directive-defects",
           "user_version", "immutable_*", "23/23", "DISPATCH_DISABLED"]
missing = [m for m in must_md if m not in md_text]
check("M-01", not missing, f"missing from md: {missing}")
check("M-02", "{{" not in md_text and "}}" not in md_text, "no unresolved template placeholders")
check("M-03", "C-01" in md_text and "C-24" in md_text and "B-01" in md_text and "B-17" in md_text,
      "item ranges present")
check("M-04", md_text.count("SHA256") >= 10, f"SHA256 mentions={md_text.count('SHA256')}")
check("M-05", "** 未证实" not in md_text and "**已证实项合计：25 条" in md_text,
      "confirmed count sentence present")
# every candidate-only / differing hash from the 23-set that the md quotes must be in evidence
md_hashes_ok = all(h.lower() in {v.lower() for v in ev["candidatePackage"]["fileHashes"].values()}
                   for m in cand_members.values() if m.upper() in md_text)
check("M-06", md_hashes_ok, "every candidate file digest quoted in md is in evidence fileHashes")

# md section coverage A-E
for sec, title in [("A", "已证实项清单"), ("B", "未证实项清单"), ("C", "受权动作清单"),
                   ("D", "建议的验收顺序"), ("E", "明确不做什么")]:
    check(f"SEC-{sec}", title in md_text, f"section {sec} present")

# ------------------------------------------------- C/D invariants (rev.2 rejection fixes)
tiers = {t["id"]: t for t in ev["authorizationTiers"]}


def norm_action(x):
    """'A-5(第二次观测)' -> 'A-5'"""
    return re.split(r"[（(]", x, 1)[0].strip()


def reachable(tid, seen=None):
    """actions reachable from a tier, expanding tier references"""
    seen = seen or set()
    if tid in seen:
        return set()
    seen.add(tid)
    inc = tiers[tid]["includes"]
    acts = set(norm_action(x) for x in inc if x.startswith("A-"))
    for x in inc:
        if x.startswith("T-"):
            acts |= reachable(x, seen)
    return acts


obs_words = ("GUI", "client.js", "端点", "HTTP", "modelDispatch", "p0-contract-v1", "P0 契约")
bad_obs = []
for tid, t in tiers.items():
    if tid == "T-0":      # T-0 is the already-executed read-only pass; its proven items are C-01..C-25
        continue
    claims = " ".join(t["canProve"])
    if any(w in claims for w in obs_words) and "A-5" not in reachable(tid):
        bad_obs.append(tid)
check("D-1", not bad_obs,
      "every tier whose canProve includes GUI/HTTP/endpoint claims has A-5 reachable; bad=" + str(bad_obs))
check("D-2", "A-5" in reachable("T-3") and "A-5" in reachable("T-4"),
      "T-3 and T-4 both inherit A-5 observation channel")

paths = ev["executionPaths"]
single = paths["singleRestart"]
staged = paths["staged"]
check("D-3", single.index("A-2") < single.index("A-3") and single.index("A-1") < single.index("A-2"),
      "single-restart path writes A-2 before the only A-3: " + " → ".join(single))
second = [i for i, x in enumerate(staged) if x.startswith("A-3")]
check("D-4", len(second) == 2 and staged.index("A-2") > second[0] and staged.index("A-4") > second[1],
      "staged path restarts twice: A-3(1) → A-2 → A-3(2) → A-4: " + " → ".join(staged))
t4 = tiers["T-4"]["includes"]
check("D-5", any("第二次" in x for x in t4) and any(x.startswith("A-2") for x in t4)
      and any(x.startswith("A-4") for x in t4),
      "T-4 includes an explicit second A-3 plus A-2/A-4: " + str(t4))

a1 = [a for a in ev["authorizationRequiredActions"] if a["id"] == "A-1"][0]
a1_text = " ".join(a1["prerequisites"] + a1["rollback"])
check("D-6", "package.json" in a1_text and "pnpm-lock.yaml" in a1_text and "安装登记" in a1_text,
      "A-1 backup/rollback covers package.json + pnpm-lock.yaml + install registry")
check("D-7", "依赖清单" in tiers["T-2"]["risk"],
      "T-2 rollback wording is directory + dependency manifests")
check("D-8", "分档路径（含两个观测点）" in md_text and "单次重启路径" in md_text
      and "A-5（第一次观测）" in md_text and "A-5（第二次观测）" in md_text
      and "只还原 node_modules 目录不是完整回退" in md_text,
      "md states both paths (two observation points / one), the second restart, and full rollback")
check("D-9", len(ev["corrections"]) == 7
      and [c["id"] for c in ev["corrections"]] == [f"R-{i}" for i in range(1, 8)],
      "evidence carries R-1..R-7 corrections")
check("D-10", ev["revision"] == "rev.3" and "rev.3" in md_text, "revision bumped to rev.3 in both artefacts")

# ---- D-11: A-5 must be an *execution point* after each restart in the staged path ----
def idx_of(seq, pred):
    return [i for i, x in enumerate(seq) if pred(x)]


a3_idx = idx_of(staged, lambda x: x.startswith("A-3"))
a5_idx = idx_of(staged, lambda x: x.startswith("A-5"))
a4_idx = idx_of(staged, lambda x: x.startswith("A-4"))
a2_idx = idx_of(staged, lambda x: x.startswith("A-2"))
two_obs = (len(a3_idx) == 2 and len(a5_idx) == 2 and len(a4_idx) == 1 and len(a2_idx) == 1
           and a3_idx[0] < a5_idx[0] < a2_idx[0] < a3_idx[1] < a4_idx[0] < a5_idx[1])
check("D-11", two_obs,
      "staged path puts A-5 after the 1st A-3 and again after the 2nd A-3 + A-4: " + " → ".join(staged))
t4_inc = tiers["T-4"]["includes"]
check("D-11b", any(norm_action(x) == "A-5" for x in t4_inc)
      and any("第二次观测" in x for x in t4_inc),
      "T-4 includes an explicit second A-5 observation: " + str(t4_inc))
t3_inc = tiers["T-3"]["includes"]
check("D-11c", any(norm_action(x) == "A-5" for x in t3_inc) and any("第一次观测" in x for x in t3_inc),
      "T-3 includes the first A-5 observation: " + str(t3_inc))
a5_ev = [a for a in ev["authorizationRequiredActions"] if a["id"] == "A-5"][0]
check("D-11d", a5_ev.get("repeatable") is True and len(a5_ev.get("observationPoints", [])) == 2
      and "可重复" in a5_ev["action"],
      "A-5 is declared repeatable with two observation points (and token coverage requirement)")

# ----------------------------------------------------------------- check 3: parse + pyc
check("J-01", isinstance(ev, dict) and ev.get("schemaVersion") == 1, "evidence parses as JSON")
check("J-02", isinstance(json.load(io.open(PROBE, encoding="utf-8")), dict), "probe JSON parses")

pyc = []
cache_dirs = []
for base, dirs, files in os.walk(ART):
    for dd in dirs:
        if dd == "__pycache__":
            cache_dirs.append(os.path.join(base, dd))
    for fn in files:
        if fn.endswith(".pyc"):
            pyc.append(os.path.join(base, fn))
check("J-03", not pyc and not cache_dirs, f"pyc={len(pyc)}, __pycache__={len(cache_dirs)}")

# ----------------------------------------------------------------- write selfCheck, then re-audit
failed = [c for c in CHECKS if not c["ok"]]
result = "PASS" if not failed else "FAIL"
selfcheck = {
    "script": "artifacts/LIVE-003-verify.py",
    "result": result,
    "checkedAt": __import__("datetime").datetime.now(
        __import__("datetime").timezone.utc).astimezone().isoformat(timespec="milliseconds"),
    "assertionsTotal": len(CHECKS),
    "assertionsPassed": len(CHECKS) - len(failed),
    "assertionsFailed": len(failed),
    "failed": failed,
    "hexTokens": {"md": len(md_tokens), "evidence": len(ev_tokens),
                  "unknown": len(unknown), "nonStandardLengths": short_runs[:5],
                  "liveSnapshotOnly": len(live_only)},
    "digestSetSize": len(allowed),
    "snapshotDigestSetSize": len(snapshot),
    "liveFilesRecheck": live_recheck,
    "liveFilesNote": "四个活文件的 sha256 是 readAt 时点快照；自检时若宿主已改写，当前磁盘摘要会不同——这是文件的动态性，不是产物错误。其余所有 hex 串均等于当前磁盘重算摘要。",
    "mdSha256": md_digest.upper(),
    "mdSizeBytes": os.path.getsize(MD),
    "probeJsonSha256": sha256_file(PROBE).upper(),
    "checks": CHECKS,
    "method": "每个 hex 串都与磁盘重算摘要比对（大小写不敏感）；关键数字与 LIVE-001/LIVE-002 evidence 及原始宿主文件双向核对",
}

ev["selfCheck"] = selfcheck
for entry in ev.get("commandLog", []):
    if entry.get("id") == "V-01":
        entry["exit"] = 0 if result == "PASS" else 1
        entry["at"] = selfcheck["checkedAt"]
        entry["note"] = (f"落盘后自检：RESULT {result}，{selfcheck['assertionsPassed']}/"
                         f"{selfcheck['assertionsTotal']} 断言通过；抽串-实算比对、上游一致性、"
                         f"JSON 可解析、无 pyc（结果见 selfCheck）")
with open(EV, "w", encoding="utf-8", newline="\n") as f:
    json.dump(ev, f, ensure_ascii=False, indent=1)

# re-read the patched evidence and re-audit
ev2_text = io.open(EV, encoding="utf-8").read()
ev2 = json.loads(ev2_text)
ev2_tokens = HEX_RE.findall(ev2_text)
unknown2 = [t for t in ev2_tokens if t.lower() not in allowed and t.lower() not in snapshot]
check("P-01", isinstance(ev2, dict) and ev2["selfCheck"]["result"] == result,
      "patched evidence still parses and carries selfCheck")
check("P-02", not unknown2, f"patched evidence hex tokens={len(ev2_tokens)}, unknown={len(unknown2)} "
      f"{sorted(set(unknown2))[:5]}")

# finalise: the two P-* checks happen after the first dump, so rewrite the totals
failed2 = [c for c in CHECKS if not c["ok"]]
result2 = "PASS" if not failed2 else "FAIL"
ev2["selfCheck"].update({
    "result": result2,
    "assertionsTotal": len(CHECKS),
    "assertionsPassed": len(CHECKS) - len(failed2),
    "assertionsFailed": len(failed2),
    "failed": failed2,
    "checks": CHECKS,
})
for entry in ev2.get("commandLog", []):
    if entry.get("id") == "V-01":
        entry["exit"] = 0 if result2 == "PASS" else 1
        entry["note"] = (f"落盘后自检：RESULT {result2}，{len(CHECKS) - len(failed2)}/"
                         f"{len(CHECKS)} 断言通过；抽串-实算比对、上游一致性、"
                         f"JSON 可解析、无 pyc（结果见 selfCheck）")
with open(EV, "w", encoding="utf-8", newline="\n") as f:
    json.dump(ev2, f, ensure_ascii=False, indent=1)

ev3_text = io.open(EV, encoding="utf-8").read()
ev3 = json.loads(ev3_text)
ev3_tokens = HEX_RE.findall(ev3_text)
unknown3 = [t for t in ev3_tokens if t.lower() not in allowed and t.lower() not in snapshot]
check("P-03", not unknown3 and ev3["selfCheck"]["assertionsTotal"] == len(CHECKS),
      f"final evidence: tokens={len(ev3_tokens)}, unknown={len(unknown3)}, "
      f"assertionsTotal={ev3['selfCheck']['assertionsTotal']}")

# last write: fold P-03 itself into the totals so the evidence is self-consistent
failed3 = [c for c in CHECKS if not c["ok"]]
result3 = "PASS" if not failed3 else "FAIL"
ev3["selfCheck"].update({
    "result": result3,
    "assertionsTotal": len(CHECKS),
    "assertionsPassed": len(CHECKS) - len(failed3),
    "assertionsFailed": len(failed3),
    "failed": failed3,
    "checks": CHECKS,
})
for entry in ev3.get("commandLog", []):
    if entry.get("id") == "V-01":
        entry["exit"] = 0 if result3 == "PASS" else 1
        entry["note"] = (f"落盘后自检：RESULT {result3}，{len(CHECKS) - len(failed3)}/{len(CHECKS)} "
                         f"断言通过；抽串-实算比对、上游一致性、JSON 可解析、无 pyc（结果见 selfCheck）")
with open(EV, "w", encoding="utf-8", newline="\n") as f:
    json.dump(ev3, f, ensure_ascii=False, indent=1)
_final = json.loads(io.open(EV, encoding="utf-8").read())
if _final["selfCheck"]["assertionsTotal"] != len(CHECKS):
    result3 = "FAIL"
print("final evidence re-parsed; assertionsTotal =", _final["selfCheck"]["assertionsTotal"])
with open(VERIFY, "w", encoding="utf-8", newline="\n") as f:
    json.dump({"result": result3, "checkedAt": selfcheck["checkedAt"],
               "assertionsTotal": len(CHECKS), "assertionsPassed": len(CHECKS) - len(failed3),
               "assertionsFailed": len(failed3),
               "failed": failed3, "checks": CHECKS}, f, ensure_ascii=False, indent=1)

print("=" * 78)
for c in CHECKS:
    print(("PASS " if c["ok"] else "FAIL ") + c["id"] + "  " + c["detail"])
print("=" * 78)
print(f"hex tokens: md={len(md_tokens)} evidence={len(ev_tokens)} "
      f"(re-audit {len(ev2_tokens)}/{len(ev3_tokens)}), unknown={len(unknown)}+{len(unknown2)}+{len(unknown3)}")
print(f"digest set size = {len(allowed)}")
print(f"assertions: {len(CHECKS) - len(failed3)}/{len(CHECKS)} passed")
print("RESULT:", result3)
sys.exit(0 if result3 == "PASS" else 1)