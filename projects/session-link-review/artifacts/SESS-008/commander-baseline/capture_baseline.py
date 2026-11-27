#!/usr/bin/env python3
# Commander baseline capture for SESS-008 (read-only).
# Writes JSON + Markdown evidence into this directory. Does not modify any state.
import hashlib
import json
import os
import sqlite3
import sys
import tarfile
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(r"D:\技术研发部\agent-team")
INSTALLED = Path(os.environ["APPDATA"]) / "dsh-desktop/harness/profiles/web/node_modules/dsh-agent-team"
WORKSPACE_PLUGIN = ROOT / "plugin" / "dsh-agent-team"
TGZ = ROOT / "projects" / "workbench-next" / "artifacts" / "WB-NEXT-016-rc8" / "dsh-agent-team-0.7.0-rc.8.tgz"
OUT = ROOT / "projects" / "session-link-review" / "artifacts" / "SESS-008" / "commander-baseline"
OUT.mkdir(parents=True, exist_ok=True)


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def tree(base: Path) -> dict:
    files = {}
    for path in sorted(base.rglob("*")):
        if path.is_file():
            rel = path.relative_to(base).as_posix()
            files[rel] = {"bytes": path.stat().st_size, "sha256": sha256_file(path)}
    return files


def tgz_members(path: Path) -> tuple[str, dict]:
    members = {}
    with tarfile.open(path, "r:gz") as tar:
        for info in tar.getmembers():
            if not info.isfile():
                continue
            name = info.name
            if name.startswith("package/"):
                name = name[len("package/"):]
            data = tar.extractfile(info).read()
            members[name] = {"bytes": len(data), "sha256": sha256_bytes(data)}
    return sha256_file(path), members


def dump_sqlite(path: Path) -> dict:
    result = {"path": str(path), "exists": path.exists()}
    if not path.exists():
        return result
    result["mtime"] = datetime.fromtimestamp(path.stat().st_mtime, timezone.utc).astimezone().isoformat(timespec="seconds")
    con = sqlite3.connect(f"file:{path.as_posix()}?mode=ro", uri=True)
    con.row_factory = sqlite3.Row
    try:
        tables = [r[0] for r in con.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")]
        result["tables"] = tables
        result["rows"] = {}
        for table in tables:
            try:
                rows = [dict(r) for r in con.execute(f'SELECT * FROM "{table}"')]
            except sqlite3.Error as exc:  # pragma: no cover
                rows = [{"error": str(exc)}]
            result["rows"][table] = rows
    finally:
        con.close()
    return result


def compare(installed: dict, reference: dict) -> dict:
    only_installed = sorted(set(installed) - set(reference))
    only_reference = sorted(set(reference) - set(installed))
    different = sorted(k for k in set(installed) & set(reference) if installed[k]["sha256"] != reference[k]["sha256"])
    same = sorted(k for k in set(installed) & set(reference) if installed[k]["sha256"] == reference[k]["sha256"])
    return {
        "identical": len(same),
        "different": different,
        "onlyInInstalled": only_installed,
        "onlyInReference": only_reference,
    }


def main() -> int:
    facts = {"capturedAt": datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds"), "host": {}, "package": {}, "comparisons": {}, "stores": {}, "environment": {}}

    # process facts
    facts["environment"]["python"] = sys.version
    facts["environment"]["cwd"] = str(ROOT)

    installed_files = tree(INSTALLED)
    tgz_hash, tgz_files = tgz_members(TGZ)
    workspace_files = tree(WORKSPACE_PLUGIN)

    facts["package"] = {
        "installedPath": str(INSTALLED),
        "installedFileCount": len(installed_files),
        "installedBytes": sum(v["bytes"] for v in installed_files.values()),
        "installedFiles": installed_files,
        "tgzPath": str(TGZ),
        "tgzSha256": tgz_hash,
        "tgzFileCount": len(tgz_files),
        "tgzBytes": sum(v["bytes"] for v in tgz_files.values()),
        "tgzFiles": tgz_files,
        "installedPackageJson": json.loads((INSTALLED / "package.json").read_text(encoding="utf-8")),
    }
    facts["comparisons"]["installedVsTgz"] = compare(installed_files, tgz_files)
    # workspace vs tgz restricted to packaged files
    ws_packaged = {k: v for k, v in workspace_files.items() if k in tgz_files}
    facts["comparisons"]["workspaceVsTgz"] = compare(ws_packaged, tgz_files)
    facts["comparisons"]["workspaceExtraFiles"] = sorted(set(workspace_files) - set(tgz_files))

    facts["stores"]["sessionRoots"] = dump_sqlite(ROOT / ".agent-team-session-roots" / "roots.sqlite3")
    facts["stores"]["commandMessages"] = dump_sqlite(ROOT / ".agent-team-command-messages" / "messages.sqlite3")
    facts["stores"]["workspace"] = json.loads((ROOT / ".agent-team-manager" / "workspace.json").read_text(encoding="utf-8"))
    # management: only summary to avoid huge text
    mgmt = json.loads((ROOT / ".agent-team-manager" / "management.json").read_text(encoding="utf-8"))
    facts["stores"]["management"] = {
        "contexts": len(mgmt.get("contexts", {})),
        "commands": [
            {
                "id": c.get("id"),
                "operationId": c.get("operationId"),
                "status": c.get("status"),
                "delivery": c.get("delivery"),
                "createdAt": c.get("createdAt"),
                "deliveryTarget": c.get("deliveryTarget"),
            }
            for c in mgmt.get("commands", [])
        ],
        "taskAcceptances": mgmt.get("taskAcceptances", []),
    }

    (OUT / "baseline.json").write_text(json.dumps(facts, ensure_ascii=False, indent=2), encoding="utf-8")

    cmp_i = facts["comparisons"]["installedVsTgz"]
    cmp_w = facts["comparisons"]["workspaceVsTgz"]
    bindings = facts["stores"]["sessionRoots"].get("rows", {}).get("bindings", [])
    messages = facts["stores"]["commandMessages"].get("rows", {}).get("messages", [])
    lines = [
        "# SESS-008 Commander baseline (read-only)",
        "",
        f"capturedAt: {facts['capturedAt']}",
        "",
        "## 1. Package",
        f"- installed path: {INSTALLED}",
        f"- installed version: {facts['package']['installedPackageJson'].get('version')}",
        f"- installed files/bytes: {facts['package']['installedFileCount']} / {facts['package']['installedBytes']}",
        f"- tgz: {TGZ}",
        f"- tgz sha256: {tgz_hash}",
        f"- tgz files/bytes: {facts['package']['tgzFileCount']} / {facts['package']['tgzBytes']}",
        f"- installed vs tgz: identical={cmp_i['identical']} different={len(cmp_i['different'])} onlyInstalled={len(cmp_i['onlyInInstalled'])} onlyTgz={len(cmp_i['onlyInReference'])}",
        f"- workspace vs tgz: identical={cmp_w['identical']} different={len(cmp_w['different'])} onlyWorkspace={len(cmp_w['onlyInReference'])} onlyTgz={len(cmp_w['onlyInInstalled'])}",
        "",
        "## 2. Stores",
    ]
    for name in ("sessionRoots", "commandMessages"):
        store = facts["stores"][name]
        lines.append(f"- {name}: exists={store.get('exists')} mtime={store.get('mtime')} tables={store.get('tables')}")
    lines.append(f"- bindings rows: {len(bindings)}")
    for b in bindings:
        lines.append(f"  - {json.dumps({k: b.get(k) for k in ('slot','workspaceId','sessionId','revision','generation','updatedAt') if k in b}, ensure_ascii=False)}")
    lines.append(f"- messages rows: {len(messages)}")
    for m in messages:
        lines.append(
            f"  - messageId={m.get('messageId')} kind={m.get('kind')} hop={m.get('hop')} "
            f"from={m.get('senderSessionId')}({m.get('senderRole')}@{m.get('senderWorkspaceId')}) "
            f"to={m.get('recipientSessionId')}({m.get('recipientRole')}@{m.get('recipientWorkspaceId')}) "
            f"status={m.get('deliveryStatus')} replyTo={m.get('replyToMessageId')} createdAt={m.get('createdAt')}"
        )
    lines.append("")
    lines.append("Full JSON: baseline.json")
    (OUT / "baseline.md").write_text("\n".join(lines) + "\n", encoding="utf-8")

    print(json.dumps({
        "ok": True,
        "installedCount": facts["package"]["installedFileCount"],
        "tgzSha256": tgz_hash,
        "installedVsTgz": {k: (v if not isinstance(v, list) else v) for k, v in cmp_i.items()},
        "workspaceVsTgz": facts["comparisons"]["workspaceVsTgz"],
        "bindings": len(bindings),
        "messages": len(messages),
        "out": str(OUT),
    }, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
