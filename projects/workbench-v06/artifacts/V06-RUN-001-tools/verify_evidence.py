"""V06-RUN-001 read-only evidence verifier (rev.2).

Prints, for every citation used in the report: the extract file, its fresh
sha256, its size, and the cited line range verbatim. Prints the host archive
stat and both extract manifests. Writes nothing; stdout only.

Citations starting with "rev2/" resolve under V06-RUN-001-host-extracts-rev2
(the rev.2 supplementary extract root, kept separate so the 241-file manifest
verified by the reviewer stays byte-for-byte intact).
"""
import hashlib
import json
import time
from pathlib import Path

ROOT = Path(r"D:\技术研发部\agent-team\projects\workbench-v06\artifacts")
EX = ROOT / "V06-RUN-001-host-extracts"
EX2 = ROOT / "V06-RUN-001-host-extracts-rev2"
ARCHIVE = Path(r"C:\Users\Administrator\AppData\Local\Programs\DSH Desktop\resources\app.asar")
PKG = "node_modules/@deepseek-ai"
PKG2 = "rev2/node_modules/@deepseek-ai"

CITATIONS = [
    ("subagent lifecycle emitter", f"{PKG}/dsh-subagent/lib/types/lifecycle.js", 21, 38),
    ("subagent run identity + start/end payload", f"{PKG}/dsh-subagent/lib/types/lifecycle.js", 44, 62),
    ("subagent service prompt() returns messageId", f"{PKG}/dsh-subagent/lib/types/index.js", 290, 336),
    ("subagent generation events contract", f"{PKG}/dsh-subagent/lib/typert.host.js", 1046, 1131),
    ("activation observer wiring (per-materialize runId)", f"{PKG}/dsh-subagent/lib/index.js", 1834, 1866),
    ("activation settle -> subagent/end", f"{PKG}/dsh-subagent/lib/index.js", 2034, 2045),
    ("natural settlement: watchLocalSettlement", f"{PKG}/dsh-subagent/lib/index.js", 1920, 1976),
    ("explicit dispose path", f"{PKG}/dsh-subagent/lib/index.js", 1698, 1705),
    ("startLocal initial prompt source has no rpcId", f"{PKG}/dsh-subagent/lib/index.js", 1458, 1467),
    ("submitAdmitted: source -> message -> id", f"{PKG}/dsh-subagent/lib/index.js", 2218, 2233),
    ("settlement notice to parent", f"{PKG}/dsh-subagent/lib/index.js", 2047, 2062),
    ("activation settlement doc", f"{PKG}/dsh-subagent/README.zh.md", 117, 121),
    ("prompt source rpcId = requestId", f"{PKG}/dsh-subagent/lib/types/index.js", 296, 315),
    ("listDescendants rows", f"{PKG}/dsh-subagent/lib/types/list-children.js", 99, 158),
    ("subagentTiming / identity projections", f"{PKG}/dsh-subagent/lib/types/projection.js", 38, 88),
    ("scope carrier admission rule", f"{PKG}/dsh-scope/lib/index.js", 315, 338),
    ("session/event dispatch + carrier", f"{PKG}/dsh-session/lib/types/index.js", 702, 731),
    ("session enter() carrier", f"{PKG}/dsh-session/lib/types/index.js", 1012, 1025),
    ("session snapshotEvents deprecated", f"{PKG}/dsh-session/lib/types/index.js", 561, 600),
    ("known session event vocabulary", f"{PKG}/dsh-session/lib/types/known-event-types.js", 21, 84),
    ("agent event payload injects agent", f"{PKG}/dsh-agent/lib/types/dispatch.js", 31, 60),
    ("inbox claimed carries turn", f"{PKG}/dsh-agent-loop/lib/index.js", 97, 111),
    ("inbox discarded notification", f"{PKG}/dsh-agent-loop/lib/index.js", 197, 207),
    ("agent status only idle/running", f"{PKG}/dsh-agent-loop/lib/index.js", 790, 799),
    ("agent/error payload", f"{PKG}/dsh-agent-loop/lib/index.js", 876, 885),
    ("turn/start + turn/end append", f"{PKG}/dsh-agent-loop/lib/index.js", 937, 948),
    ("turn/end reason", f"{PKG}/dsh-agent-loop/lib/index.js", 1027, 1036),
    ("host subscribes session/event", f"{PKG}/dsh-api-session-controller/lib/index.js", 1717, 1725),
    ("host subscribes agent events", f"{PKG}/dsh-api-session-controller/lib/index.js", 3358, 3370),
    ("slash-command lifecycle append", f"{PKG}/dsh-commands/lib/index.js", 300, 345),
    ("persistence open(read) + handle.read", f"{PKG}/dsh-session-persistence-jsonl/lib/index.js", 2482, 2518),
    ("persistence handle read contract", f"{PKG}/dsh-session-persistence-jsonl/lib/index.js", 56, 93),
    ("turnOutline projection", f"{PKG}/dsh-session-turn-outline/lib/types/projection.js", 75, 134),
    ("host list_agents exposure", f"{PKG}/dsh-tool-subagent-control/lib/types/list-agents.js", 17, 37),
    ("third-party host-style subscriptions", f"{PKG}/dsh-experimental-agent-team/lib/index.js", 1464, 1471),
    ("rev2: ModEvents declaration (turn events)", f"{PKG2}/dsh-tool-cordis/lib/types/api-catalog.js", 6186, 6204),
    ("rev2: PromptSubmitInput.turnId?", f"{PKG2}/dsh-tool-cordis/lib/types/api-catalog.js", 6506, 6509),
    ("rev2: TurnCompleteInput / TurnStartInput turnId", f"{PKG2}/dsh-tool-cordis/lib/types/api-catalog.js", 8290, 8317),
]


def sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def resolve(rel: str) -> Path:
    if rel.startswith("rev2/"):
        return EX2 / rel[len("rev2/"):]
    return EX / rel


def main() -> None:
    print("# V06-RUN-001 raw evidence verification (rev.2)")
    print(f"# generatedAt: {time.strftime('%Y-%m-%dT%H:%M:%S%z')}")
    print(f"# cwd: {Path.cwd()}")
    st = ARCHIVE.stat()
    print(f"# host archive: {ARCHIVE}")
    print(f"# host archive bytes={st.st_size} mtime={time.strftime('%Y-%m-%dT%H:%M:%S%z', time.localtime(st.st_mtime))}")
    manifest = json.loads((EX / "_extract-manifest.json").read_text(encoding="utf-8"))
    print(f"# extract manifest: {EX / '_extract-manifest.json'}")
    print(f"# extract manifest count={manifest['count']} readAt={manifest['readAt']} archiveBytes={manifest['archiveBytes']}")
    if (EX2 / "_extract-manifest.json").exists():
        m2 = json.loads((EX2 / "_extract-manifest.json").read_text(encoding="utf-8"))
        print(f"# rev2 supplement manifest: {EX2 / '_extract-manifest.json'} count={m2['count']} readAt={m2['readAt']}")
    print()
    failures = 0
    for label, rel, start, end in CITATIONS:
        path = resolve(rel)
        print(f"=== {label}")
        print(f"--- file: {rel} lines {start}-{end}")
        if not path.exists():
            failures += 1
            print("--- MISSING")
            continue
        print(f"--- sha256={sha(path)} bytes={path.stat().st_size}")
        lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
        for number in range(start, min(end, len(lines)) + 1):
            print(f"{number:5d}| {lines[number - 1]}")
        print()
    root_citations = [rel for _, rel, _, _ in CITATIONS if not rel.startswith("rev2/")]
    print(f"# citations={len(CITATIONS)} (base={len(root_citations)} rev2={len(CITATIONS) - len(root_citations)}) failures={failures}")
    print(f"# manifest cross-check: every base citation file is present in manifest = "
          f"{all(any(f['path'] == rel for f in manifest['files']) for rel in root_citations)}")


if __name__ == "__main__":
    main()
