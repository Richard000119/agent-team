# -*- coding: utf-8 -*-
"""WS-OVERVIEW-20261128-AT 事实采集：只读遍历 projects/ 下每个 slug 的账本状态。

输出 JSON + 文本，供 WORKSPACE-OVERVIEW.md 逐条追溯依据。
不做任何状态推断：只把账本里读到的东西原样列出。
"""
import json
import os
import datetime

ROOT = r"D:\技术研发部\agent-team"
PROJECTS = os.path.join(ROOT, "projects")

STATUS_ORDER = ["pending", "in_progress", "blocked", "completed", "failed", "cancelled"]


def read_json(path):
    try:
        with open(path, "r", encoding="utf-8") as fh:
            return json.load(fh)
    except Exception as exc:  # noqa: BLE001
        return {"__error__": repr(exc)}


def dir_entries(path, suffix=None):
    try:
        names = sorted(os.listdir(path))
    except Exception as exc:  # noqa: BLE001
        return ["<error: %r>" % (exc,)]
    if suffix:
        names = [n for n in names if n.endswith(suffix)]
    return names


def main():
    out = []
    slugs = sorted(
        d for d in os.listdir(PROJECTS)
        if os.path.isdir(os.path.join(PROJECTS, d))
    )
    for slug in slugs:
        pdir = os.path.join(PROJECTS, slug)
        project = read_json(os.path.join(pdir, "project.json"))
        tasks_file = os.path.join(pdir, "tasks.json")
        task_rows = []
        counts = {}
        if os.path.exists(tasks_file):
            data = read_json(tasks_file)
            tasks = data.get("tasks", []) if isinstance(data, dict) else []
            for t in tasks:
                counts[t.get("status", "?")] = counts.get(t.get("status", "?"), 0) + 1
                task_rows.append({
                    "id": t.get("id"),
                    "title": t.get("title"),
                    "team": t.get("team"),
                    "role": t.get("role"),
                    "assignee": t.get("assignee"),
                    "status": t.get("status"),
                    "reviewed": bool((t.get("review") or {}).get("approved")) if isinstance(t.get("review"), dict) else None,
                    "has_summary": bool(t.get("summary")),
                    "depends_on": t.get("depends_on", []),
                    "updated_at": t.get("updated_at"),
                })
        artifacts_dir = os.path.join(pdir, "artifacts")
        reports_dir = os.path.join(pdir, "reports")
        artifacts = dir_entries(artifacts_dir) if os.path.isdir(artifacts_dir) else []
        artifact_md = []
        if os.path.isdir(artifacts_dir):
            for dirpath, _dirs, files in os.walk(artifacts_dir):
                for f in sorted(files):
                    if f.endswith(".md"):
                        artifact_md.append(os.path.relpath(os.path.join(dirpath, f), pdir).replace("\\", "/"))
        reports = dir_entries(reports_dir) if os.path.isdir(reports_dir) else []
        events_file = os.path.join(pdir, "events.jsonl")
        events_count = 0
        last_event = None
        if os.path.exists(events_file):
            with open(events_file, "r", encoding="utf-8", errors="replace") as fh:
                for line in fh:
                    line = line.strip()
                    if not line:
                        continue
                    events_count += 1
                    last_event = line
        out.append({
            "slug": slug,
            "project_json": project,
            "tasks_file_exists": os.path.exists(tasks_file),
            "task_count": len(task_rows),
            "task_status_counts": counts,
            "tasks": task_rows,
            "artifacts_entries": artifacts,
            "artifact_md_count": len(artifact_md),
            "artifact_md_sample": artifact_md[:12],
            "reports": reports,
            "events_count": events_count,
            "last_event_at": (json.loads(last_event).get("at") if last_event else None),
            "last_event_type": (json.loads(last_event).get("type") if last_event else None),
            "dir_mtime": datetime.datetime.fromtimestamp(os.path.getmtime(pdir)).isoformat(timespec="seconds"),
        })
    print(json.dumps(out, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
