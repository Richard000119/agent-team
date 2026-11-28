# -*- coding: utf-8 -*-
"""把 state.json 压成可读摘要，供 WORKSPACE-OVERVIEW.md 引用。"""
import json
import os

P = r"D:\技术研发部\agent-team\projects\workspace-overview\artifacts\collect\state.json"
with open(P, "r", encoding="utf-8") as fh:
    data = json.load(fh)

lines = []
for p in data:
    pj = p["project_json"]
    counts = p["task_status_counts"]
    csum = ", ".join("%s=%d" % (k, v) for k, v in sorted(counts.items()))
    pending = [t["id"] for t in p["tasks"] if t["status"] not in ("completed",)]
    noreview = [t["id"] for t in p["tasks"] if t["status"] == "completed" and t["reviewed"] is not True]
    lines.append(
        "%-24s pj.status=%-9s tasks=%-3d [%s] lastEvent=%s(%s) artifactsEntries=%d md=%d reports=%d"
        % (
            p["slug"], pj.get("status", "?"), p["task_count"], csum or "-",
            p.get("last_event_at"), p.get("last_event_type"),
            len(p["artifacts_entries"]), p["artifact_md_count"], len(p["reports"]),
        )
    )
    if pending:
        lines.append("    未完成: " + ", ".join("%s(%s)" % (t["id"], t["status"]) for t in p["tasks"] if t["status"] not in ("completed",)))
    if noreview:
        lines.append("    completed但无review.approved: " + ", ".join(noreview))
    lines.append("    reports: " + (", ".join(p["reports"]) if p["reports"] else "无"))
    lines.append("    artifacts: " + (", ".join(p["artifacts_entries"][:8]) if p["artifacts_entries"] else "无"))
print("\n".join(lines))
print("--- slug 数: %d ---" % len(data))
