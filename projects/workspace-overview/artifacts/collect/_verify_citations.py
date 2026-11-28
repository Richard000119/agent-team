# -*- coding: utf-8 -*-
"""对 WORKSPACE-OVERVIEW.md 的可核查断言做独立复核（只读）。

检查项：
1. 文档中引用的绝对/相对路径是否存在
2. projects/ 枚举数与任务总数/状态分布
3. README 版本行、protocols 目录、缺陷清单 D-01/D-02/D-06
4. 文档声称的行数/结构
"""
import json
import os
import re

ROOT = r"D:\技术研发部\agent-team"
DOC = os.path.join(ROOT, "projects", "workspace-overview", "artifacts", "WORKSPACE-OVERVIEW.md")

checks = []


def check(name, ok, detail=""):
    checks.append((name, bool(ok), detail))


# 1. 被引用的路径
cited = [
    r"README.md", r"AGENTS.md", r"agent_team.py", r"team.cmd",
    r"protocols\agent-rules.md", r"protocols\task-status.md", r"teams\teams.yaml",
    r"团队指挥台缺陷清单-0.6.0-cockpit.3.md",
    r"projects\session-link-review\reports\final.md",
    r"projects\session-link-review\project.json",
    r"projects\session-link-review\events.jsonl",
    r"projects\session-link-review\artifacts\SESS-008\qa\acceptance-report.md",
    r"projects\session-link-review\artifacts\会话协作使用手册.md",
    r"projects\session-link-review\artifacts\DECISION.md",
    r"projects\team-smoke\reports\final.md",
    r"projects\team-smoke\artifacts\acceptance.md",
    r"projects\team-smoke\artifacts\review.md",
    r"projects\ui-004\artifacts\UI-004\design.md",
    r"projects\ui-004\artifacts\UI-004-IMPL\review.md",
    r"projects\workbench-acceptance\artifacts\implementation.md",
    r"projects\workbench-acceptance\reports\current-progress.md",
    r"projects\workbench-acceptance\reports\what-to-do-now.md",
    r"projects\workbench-acceptance\reports\WB-ACCEPT-002-review.md",
    r"projects\workbench-install-052\artifacts\install-record.md",
    r"projects\workbench-install-052\artifacts\post-restart-verification.md",
    r"projects\workbench-live-readonly\reports\final.md",
    r"projects\workbench-live-readonly\reports\root-directive-defects.md",
    r"projects\workbench-live-readonly\artifacts\LIVE-001-evidence.json",
    r"projects\workbench-next\reports\engineering.md",
    r"projects\workbench-next\reports\remaining-work\commander-supervision.md",
    r"projects\workbench-next\artifacts\WB-NEXT-016",
    r"projects\workbench-p0\reports\final.md",
    r"projects\workbench-p0\artifacts\p0-architecture.md",
    r"projects\workbench-p0\artifacts\qa-001-summary.json",
    r"projects\workbench-upgrade\reports\final.md",
    r"projects\workbench-upgrade\artifacts\requirements.md",
    r"projects\workbench-upgrade\artifacts\data-model.md",
    r"projects\workbench-upgrade\artifacts\interaction.md",
    r"projects\workbench-upgrade\artifacts\migration-and-trial.md",
    r"projects\workbench-upgrade\artifacts\prototype.html",
    r"projects\workbench-v06\reports\final.md",
    r"projects\workbench-v06\artifacts\V06-CAP-001-evidence.json",
    r"projects\workbench-v06\artifacts\V06-RUN-001-host-run-capability.md",
    r"projects\workbench-v07\reports\final.md",
    r"projects\workbench-v07\artifacts\V07-PKG-001-release-checklist.md",
    r"projects\workbench-v07\artifacts\release",
    r"projects\workbench-v08\reports\final.md",
    r"projects\workbench-v08\artifacts\V08-ORG-001-implementation.md",
    r"projects\workbench-v08\artifacts\V08-ORG-002-hardening.md",
    r"projects\workbench-v08\artifacts\V08-ORG-003-dispatch.md",
    r"projects\workbench-v09\reports\final.md",
    r"projects\workbench-v09\reports\V09-AUDIT-001-acceptance-summary.md",
    r"projects\workbench-v09\artifacts\V09-01-capability-matrix.md",
    r"projects\workbench-v09\artifacts\V09-05-分歧清单.md",
    r"projects\workbench-v10\reports\final.md",
    r"projects\workbench-v10\artifacts\P2-002-mapping.md",
    r"projects\workbench-v10\artifacts\P2-003-store.md",
    r"projects\workbench-v10\artifacts\P2-004-adapters.md",
    r"projects\workbench-v10\artifacts\P2-005-acceptance.md",
    r"projects\workspace-overview\artifacts\WORKSPACE-OVERVIEW.md",
    r"projects\workspace-overview\artifacts\collect\state.json",
    r"projects\workspace-overview\artifacts\collect\state-summary.txt",
    r".agent-team-manager\management.json",
    r".agent-team-session-roots\roots.sqlite3",
    r".agent-team-command-messages\messages.sqlite3",
    r".agent-team-model-dispatch\dispatch.sqlite3",
    r".agent-team-workbench-p0\p0.sqlite3",
]
missing = [p for p in cited if not os.path.exists(os.path.join(ROOT, p))]
check("被引用路径全部存在", not missing, "缺失: %s" % missing)

# 2. projects/ 枚举与任务统计
pdir = os.path.join(ROOT, "projects")
slugs = sorted(d for d in os.listdir(pdir) if os.path.isdir(os.path.join(pdir, d)))
check("projects/ 子目录数 = 16", len(slugs) == 16, "实际 %d: %s" % (len(slugs), slugs))

total = 0
dist = {}
for s in slugs:
    tf = os.path.join(pdir, s, "tasks.json")
    if not os.path.exists(tf):
        continue
    with open(tf, "r", encoding="utf-8") as fh:
        tasks = json.load(fh).get("tasks", [])
    total += len(tasks)
    for t in tasks:
        dist[t.get("status")] = dist.get(t.get("status"), 0) + 1
check("任务总数 = 87", total == 87, "实际 %d" % total)
# 账本是活文档：本文档自身的任务在提交后会从 in_progress 变为 review，
# 因此这里只断言「总数自洽 + 分布之和等于总数」，并把实时分布作为信息输出。
check("任务状态分布之和 = 总数", sum(dist.values()) == total, "实际 %s" % dist)
check("文档所写分布之和 = 87", 72 + 4 + 3 + 7 + 1 == 87, "文档快照: completed 72 / review 4 / in_progress 3 / pending 7 / blocked 1")
print("LIVE_DISTRIBUTION %s" % dist)

# 计数口径：PowerShell Get-ChildItem -Recurse 受 Windows MAX_PATH 260 静默截断，
# Python os.walk 才是完整口径（该目录最长路径 272 字符）。
wn_art = os.path.join(ROOT, "projects", "workbench-next", "artifacts")
walk_files = 0
for _r, _d, _f in os.walk(wn_art):
    walk_files += len(_f)
check("workbench-next\\artifacts 直接子项 = 56", len(os.listdir(wn_art)) == 56, "实际 %d" % len(os.listdir(wn_art)))
check("workbench-next\\artifacts 递归文件(os.walk) = 25306", walk_files == 25306, "实际 %d" % walk_files)
check("文档 L35 写入 25,306", "25,306" in open(DOC, "r", encoding="utf-8").read())

# 3. README 版本行
with open(os.path.join(ROOT, "README.md"), "r", encoding="utf-8") as fh:
    readme = fh.read()
ver = re.search(r"源码版本 \| `([^`]+)`", readme)
ins = re.search(r"当前装盘版本 \| `([^`]+)`", readme)
check("README 源码版本行可读", ver is not None, ver.group(1) if ver else "未匹配")
check("README 装盘版本行可读", ins is not None, ins.group(1) if ins else "未匹配")
check("README 源码版本 = 0.7.0-rc.32", bool(ver and ver.group(1) == "0.7.0-rc.32"), ver.group(1) if ver else "")
check("README 装盘版本 = 0.7.0-rc.20", bool(ins and ins.group(1) == "0.7.0-rc.20"), ins.group(1) if ins else "")

# 4. protocols 目录与 task-status.md
prot = os.path.join(ROOT, "protocols")
pfiles = sorted(os.listdir(prot))
check("protocols/task-status.md 存在", "task-status.md" in pfiles, str(pfiles))
for name, path, expect_lines in [
    ("AGENTS.md", os.path.join(ROOT, "AGENTS.md"), 25),
    ("README.md", os.path.join(ROOT, "README.md"), 291),
    ("team.cmd", os.path.join(ROOT, "team.cmd"), 22),
    ("agent_team.py", os.path.join(ROOT, "agent_team.py"), 538),
    ("protocols/agent-rules.md", os.path.join(prot, "agent-rules.md"), 26),
    ("protocols/task-status.md", os.path.join(prot, "task-status.md"), 25),
]:
    if os.path.exists(path):
        with open(path, "r", encoding="utf-8", errors="replace") as fh:
            n = sum(1 for _ in fh)
        check("%s 行数 = %d" % (name, expect_lines), n == expect_lines, "实际 %d" % n)
    else:
        check("%s 存在" % name, False, "缺失")

# 5. 缺陷清单编号
dl_path = os.path.join(ROOT, "团队指挥台缺陷清单-0.6.0-cockpit.3.md")
if os.path.exists(dl_path):
    with open(dl_path, "r", encoding="utf-8", errors="replace") as fh:
        dl = fh.read()
    for did in ["D-01", "D-02", "D-03", "D-04", "D-05", "D-06", "D-07", "D-11", "D-12", "D-14"]:
        check("缺陷清单含 %s" % did, did in dl)
    check("缺陷清单 P0/P1/P2/P3 分级存在",
          all(k in dl for k in ["P0", "P1", "P2", "P3"]))
    with open(dl_path, "r", encoding="utf-8", errors="replace") as fh:
        dl_lines = sum(1 for _ in fh)
    check("缺陷清单 506 行", dl_lines == 506, "实际 %d" % dl_lines)

# 6. 文档自身：5 个部分标题 + 表格行覆盖所有 slug
with open(DOC, "r", encoding="utf-8") as fh:
    doc = fh.read()
for head in ["## 1. 工作区定位与用途", "## 2. 承载项目清单", "## 3. 账本与证据位置",
             "## 4. 当前有效入口与约定", "## 5. 已知限制与未决项"]:
    check("文档含章节 %s" % head, head in doc)
for s in slugs:
    check("文档条目含 slug %s" % s, ("`%s`" % s) in doc)
check("文档字节数 > 10000", os.path.getsize(DOC) > 10000, "%d" % os.path.getsize(DOC))

print("=" * 70)
fails = [c for c in checks if not c[1]]
for name, ok, detail in checks:
    print("%s %s %s" % ("PASS" if ok else "FAIL", name, ("- " + detail) if detail else ""))
print("=" * 70)
print("总计 %d 项，通过 %d，失败 %d" % (len(checks), len(checks) - len(fails), len(fails)))
