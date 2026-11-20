#!/usr/bin/env python3
# Reviewer LIVE-002 independent verification (read-only).
# Loopback GETs only; no writes except the JSON report next to this script.
import hashlib
import json
import pathlib
import re
import urllib.error
import urllib.request

ROOT = pathlib.Path(r"D:\技术研发部\agent-team")
ART = ROOT / "projects/workbench-live-readonly/artifacts"
DSH = pathlib.Path(r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness")
PROFILE = DSH / "profiles/web"
STATE = DSH / "desktop-workbenches/state.json"
STORAGE = PROFILE / "desktop-storage.json"
PATCH = PROFILE / "cordis.patch.yml"
LOG = pathlib.Path(r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\logs\harness.log")
INST = PROFILE / "node_modules/dsh-agent-team"


def sha(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for c in iter(lambda: f.read(1 << 20), b""):
            h.update(c)
    return h.hexdigest()


state_txt = STATE.read_text(encoding="utf-8")
state = json.loads(state_txt)
storage = json.loads(STORAGE.read_text(encoding="utf-8"))
known = json.loads(storage["dsh-desktop-workbenches.known-providers.v1"])
storage_agent_keys = {}
for k, v in storage.items():
    s = v if isinstance(v, str) else json.dumps(v, ensure_ascii=False)
    if "dsh-agent-team" in s:
        storage_agent_keys[k] = {"len": len(s), "hasVersionField": "version" in s.lower(), "hasShaOrHash": ("sha" in s.lower() or "hash" in s.lower())}

lines = LOG.read_text(encoding="utf-8", errors="replace").splitlines()
team = [(i + 1, ln) for i, ln in enumerate(lines) if "dsh-agent-team" in ln.lower()]
plural = [(n, ln) for n, ln in team if "dsh-agent-teams" in ln.lower()]
rest = [(n, ln) for n, ln in team if "dsh-agent-teams" not in ln.lower()]
boots = [(i + 1, ln) for i, ln in enumerate(lines) if "[desktop] starting" in ln]
last_boot = boots[-1][0] if boots else None
after_boot = [(n, ln) for n, ln in team if last_boot and n > last_boot]
tokens = ["model-dispatch", "modelDispatch", "p0-contract", "p0-adapter", "p0-store", "p0-read", "p0-api", "DISPATCH_DISABLED", "CHOICE_REQUIRED", "MODEL_SERVICES_UNAVAILABLE"]
token_hits = {t: sum(1 for ln in lines if t in ln) for t in tokens}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
probes = {}
for path in ("/", "/favicon.ico", "/api/plugins"):
    try:
        with opener.open(urllib.request.Request("http://127.0.0.1:43129" + path, method="GET"), timeout=5) as r:
            b = r.read()
            probes[path] = {"status": r.status, "bytes": len(b), "headers": dict(r.headers)}
    except urllib.error.HTTPError as e:
        b = e.read()
        probes[path] = {"status": e.code, "bytes": len(b), "headers": dict(e.headers or {})}

# LIVE-001 path record check
live1 = (ART / "LIVE-001-host-inventory.md").read_text(encoding="utf-8")
live1_ev = (ART / "LIVE-001-evidence.json").read_text(encoding="utf-8")
wrong_path_hits = len(re.findall(r"harness\\+logs|dsh-desktop\\+harness\\+logs", live1)) + len(re.findall(r"harness\\\\+logs|dsh-desktop\\\\+harness\\\\+logs", live1_ev))
d8 = [ln.strip() for ln in live1.splitlines() if "dsh-desktop\\logs\\harness.log" in ln]
ev_path = re.findall(r'"path": "([^"]*harness\.log)"', live1_ev)

# token leakage in LIVE-002 artifacts
leaks = {}
for p in ART.glob("LIVE-002-*"):
    if p.is_file():
        t = p.read_text(encoding="utf-8", errors="replace")
        leaks[p.name] = len(re.findall(r"token=[A-Za-z0-9_\-]{16,}", t))

result = {
    "schemaVersion": 1,
    "reviewer": "LIVE-001-reviewer-f0e2914f-c636-40b0-a8bc-36f63bf6f8d9",
    "reviewedTask": "LIVE-002",
    "readOnly": True,
    "method": "filesystem reads + single anonymous loopback GETs; no writes outside this JSON",
    "stateJson": {
        "bytes": STATE.stat().st_size,
        "sha256": sha(STATE),
        "mtimeLocal": STATE.stat().st_mtime,
        "topKeys": list(state.keys()),
        "stateKeys": list(state["state"].keys()),
        "revision": state["revision"],
        "stateVersion": state["state"]["version"],
        "added": state["state"]["added"],
        "pinned": state["state"]["pinned"],
        "active": state["state"]["active"],
        "sessionBindingCount": len(state["state"]["sessionBindings"]),
        "sessionBindingTargets": sorted(set(state["state"]["sessionBindings"].values())),
        "recentSessions": state["state"]["recentSessions"],
    },
    "desktopStorageWorkbenchSurface": {
        "keysWithAgentTeamInValue": storage_agent_keys,
        "knownProvidersIds": list(known.keys()),
        "knownProvidersAgentTeam": known.get("local-dev/dsh-agent-team"),
        "introducedLocal": storage.get("dsh-desktop-workbenches.introduced-local.v1"),
        "nativeLocation": storage.get("dsh-desktop-workbenches.native-location.v1"),
        "distinguishingFieldFound": False,
    },
    "harnessLog": {
        "path": str(LOG),
        "lineCountNow": len(lines),
        "dshAgentTeamLines": len(team),
        "pluralNanmicoderLines": len(plural),
        "teamRequestFailedLines": len(rest),
        "lastTeamLine": team[-1][0] if team else None,
        "lastBootLine": last_boot,
        "teamLinesAfterBoot": len(after_boot),
        "candidateTokenHits": token_hits,
        "firstTeamLine": team[0][0] if team else None,
    },
    "httpProbes": probes,
    "live001PathRecord": {
        "wrongPathLiteralHits": wrong_path_hits,
        "d8CorrectPathLines": d8[:2],
        "evidencePath": ev_path[:2],
    },
    "live002ArtifactTokenLeaks": leaks,
    "pycachePresent": (ART / "__pycache__/LIVE-002-http-probe.cpython-312.pyc").exists(),
    "profilePatch": {"bytes": PATCH.stat().st_size, "sha256": sha(PATCH), "lines": PATCH.read_text(encoding="utf-8").count("\n") + 1,
                     "modelDispatchHits": sum(1 for ln in PATCH.read_text(encoding="utf-8").splitlines() if "modelDispatch" in ln or "model-dispatch" in ln)},
    "installed": {"files": sum(1 for p in INST.rglob("*") if p.is_file()), "indexSha": sha(INST / "src/index.js"), "pkgSha": sha(INST / "package.json")},
    "findings": [
        {"id": "R-1", "severity": "substantive", "summary": "I-1 misattributes a nonexistent log path to LIVE-001 D-8; LIVE-001 md/evidence record the correct dsh-desktop\\logs path and contain no harness\\logs literal", "status": "needs correction"},
        {"id": "R-2", "severity": "substantive", "summary": "Q2 cross-check omits dsh-desktop-workbenches.known-providers.v1/introduced-local.v1/native-location.v1; 'desktop-storage only manager.v1' is false; known-providers has no version/hash so the cannot-distinguish conclusion stands", "status": "needs correction"},
        {"id": "R-3", "severity": "minor", "summary": "__pycache__ pyc left in artifacts; Q4 '/api/*' phrasing includes /api; 404 inference should be stated as one counterexample", "status": "suggestion"},
    ],
    "verdict": "reject",
}
out = ART / "live-002-review-verification.json"
out.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
print("wrote", out, out.stat().st_size)
print("state keys", len(state["state"].keys()), "known ids", list(known.keys()))
print("log", len(team), len(plural), len(rest), "afterBoot", len(after_boot), "tokens", sum(token_hits.values()))
print("probes", {k: (v["status"], v["bytes"]) for k, v in probes.items()})
print("live001 wrong-path hits", wrong_path_hits, "d8", len(d8), "ev", ev_path[:2])
print("leaks", leaks, "pycache", result["pycachePresent"])