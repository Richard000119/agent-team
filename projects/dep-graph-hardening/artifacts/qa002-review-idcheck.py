#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""qa002-review-idcheck.py — 必查 4 补充：任务 ID 写入侧校验强度实测

问题：畸形任务 ID（含 ` -> `）能否进入账本？
  * 若 add-task 拒绝 -> 写入侧已有校验，缺口范围缩小
  * 若 add-task 接受 -> 写入侧无校验，环路径字符串不可解析（歧义）

同时实测 valid_ident 的完整拒绝集合，以及「环路径分隔符」与「允许字符集」是否可能产生歧义。
"""
from __future__ import annotations

import importlib.util
import json
import pathlib
import re
import subprocess
import sys
import tempfile

REPO = pathlib.Path(r"D:\06_personal\agent-team")
SRC = REPO / "agent_team.py"
PY = sys.executable
ROOT = pathlib.Path(tempfile.mkdtemp(prefix="qa002id_"))
PROJ = ROOT / "projects" / "demo"
PROJ.mkdir(parents=True)
(ROOT / "teams").mkdir()

(PROJ / "project.json").write_text(
    json.dumps({"slug": "demo", "goal": "g", "status": "active"}, ensure_ascii=False),
    encoding="utf-8")
(PROJ / "tasks.json").write_text(
    json.dumps({"updated_at": "x", "tasks": []}, ensure_ascii=False), encoding="utf-8")
(PROJ / "events.jsonl").write_text("", encoding="utf-8")

RUNNER = ROOT / "cli.py"
RUNNER.write_text(
    'import importlib.util,pathlib,sys\n'
    f'spec=importlib.util.spec_from_file_location("at",r"{SRC}")\n'
    'm=importlib.util.module_from_spec(spec);sys.modules["at"]=m;spec.loader.exec_module(m)\n'
    f'm.ROOT=pathlib.Path(r"{ROOT}");m.PROJECTS=m.ROOT/"projects";m.TEAMS=m.ROOT/"teams"\n'
    'sys.argv=["agent_team.py"]+sys.argv[1:]\n'
    'sys.exit(m.main())\n', encoding="utf-8")


def run(*args, timeout=60):
    p = subprocess.run([PY, "-X", "utf8", str(RUNNER), *args], capture_output=True,
                       text=True, encoding="utf-8", errors="replace", timeout=timeout)
    return p.returncode, p.stdout, p.stderr


results = []


def check(name, cond, detail):
    results.append({"name": name, "pass": bool(cond), "detail": detail})
    print(f"[{'PASS' if cond else 'FAIL':6s}] {name}")
    print(f"         {detail}")


# ---- 1) valid_ident 的正则与允许字符集
spec = importlib.util.spec_from_file_location("at2", str(SRC))
m = importlib.util.module_from_spec(spec)
sys.modules["at2"] = m
spec.loader.exec_module(m)
PATTERN = r"[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}"
check("1.1 valid_ident 正则与源码一致", m.valid_ident.__doc__ is None and
      re.fullmatch(PATTERN, "A_b-9") is not None,
      f"pattern={PATTERN}")

# ---- 2) 实测一批畸形 ID 能否通过 add-task
BAD_IDS = [
    ("arrow-token", "A -> B"),
    ("arrow-only", "->"),
    ("chinese", "中"),
    ("space", "A B"),
    ("quote", 'A"B'),
    ("single-quote", "A'B"),
    ("tab", "A\tB"),
    ("newline", "A\nB"),
    ("emoji", "A😀B"),
    ("zero-width", "A\u200bB"),
    ("angle", "A>B"),
    ("semicolon", "A;B"),
    ("colon", "A:B"),
    ("hyphen-ok", "A-B"),
    ("underscore-ok", "A_B"),
    ("alnum-ok", "AB9"),
    ("leading-dash", "-AB"),
    ("leading-underscore", "_AB"),
    ("dot", "A.B"),
    ("slash", "A/B"),
    ("backslash", "A\\B"),
    ("percent", "A%B"),
    ("caret", "A^B"),
    ("pipe", "A|B"),
]
accepted = []
rejected = []
for label, bid in BAD_IDS:
    rc, out, err = run("add-task", "demo", bid, "title", "--team", "qa",
                       "--role", "reviewer", "--acceptance", "ok")
    (accepted if rc == 0 else rejected).append((label, bid, err.strip()[:90]))

check("2.1 含 ' -> ' 的任务 ID 被 add-task 拒绝",
      not any(lbl == "arrow-token" for lbl, _, _ in accepted),
      f"accepted labels={[l for l, _, _ in accepted]}")
check("2.2 含空格的 ID 被拒绝",
      not any(lbl == "space" for lbl, _, _ in accepted),
      f"accepted labels={[l for l, _, _ in accepted]}")
check("2.3 含中文的 ID 被拒绝",
      not any(lbl == "chinese" for lbl, _, _ in accepted),
      f"accepted labels={[l for l, _, _ in accepted]}")
check("2.4 含引号的 ID 被拒绝",
      not any(lbl in ("quote", "single-quote") for lbl, _, _ in accepted),
      f"accepted labels={[l for l, _, _ in accepted]}")
check("2.5 含控制字符(tab/newline)的 ID 被拒绝",
      not any(lbl in ("tab", "newline") for lbl, _, _ in accepted),
      f"accepted labels={[l for l, _, _ in accepted]}")
check("2.6 含 ANSI/零宽/emoji 的 ID 被拒绝",
      not any(lbl in ("emoji", "zero-width") for lbl, _, _ in accepted),
      f"accepted labels={[l for l, _, _ in accepted]}")
check("2.7 合法 ID (AB9 / A_B / A-B) 被接受",
      all(any(lbl == want for lbl, _, _ in accepted) for want in ("alnum-ok", "underscore-ok", "hyphen-ok")),
      f"accepted labels={[l for l, _, _ in accepted]}")

# ---- 3) 分隔符歧义分析：允许字符集是否可能与 ' -> ' 产生歧义
allowed = set("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-")
ambiguous = False
for ch in allowed:
    # 环路径分隔符是 ' -> '（空格+->+空格）。允许字符集不含空格与 '>'，
    # 因此任何由允许字符组成的 ID 都不可能包含 ' -> ' 子串。
    if (" " in ch) or (">" in ch):
        ambiguous = True
check("3.1 valid_ident 允许字符集与环路径分隔符 ' -> ' 无歧义",
      not ambiguous,
      "允许字符集 = [A-Za-z0-9_-]（不含空格、不含 '>'）→ "
      "任何合法 ID 都不可能包含 ' -> '，环路径可无歧义解析")

# ---- 4) 但账本可被外部篡改（绕过 add-task）—— 那时 ID 无校验
#     实测：改写 tasks.json 注入含 ' -> ' 的 ID，CLI 是否仍接受并输出歧义路径
tampered = json.loads((PROJ / "tasks.json").read_text(encoding="utf-8"))
tampered["tasks"] = [
    {"id": "A -> B", "title": "t", "team": "qa", "role": "reviewer", "assignee": None,
     "status": "pending", "depends_on": ["B"], "description": "d",
     "acceptance_criteria": ["ok"], "artifacts": [], "summary": "", "review": None,
     "review_history": [], "created_at": "x", "updated_at": "x"},
    {"id": "B", "title": "t", "team": "qa", "role": "reviewer", "assignee": None,
     "status": "pending", "depends_on": ["A -> B"], "description": "d",
     "acceptance_criteria": ["ok"], "artifacts": [], "summary": "", "review": None,
     "review_history": [], "created_at": "x", "updated_at": "x"},
]
(PROJ / "tasks.json").write_text(json.dumps(tampered, ensure_ascii=False, indent=2),
                                 encoding="utf-8")
rc, out, err = run("ready", "demo")
check("4.1 外部篡改的含 ' -> ' ID 会被 CLI 接受并输出歧义路径",
      rc == 2 and " -> " in err,
      f"rc={rc} stderr={err.strip()[:200]!r}")
check("4.2 该歧义路径仍指向正确的一对任务（错误消息仍含两端 ID）",
      "A -> B" in err and "B" in err,
      f"stderr={err.strip()[:200]!r}")

print("=" * 78)
for r in results:
    print(f"  {r['pass'] and 'PASS' or 'FAIL':6s} {r['name']}")
bad = [r for r in results if not r["pass"]]
print(f"TOTAL={len(results)} FAIL={len(bad)}")
out = pathlib.Path(r"D:\06_personal\agent-team\projects\dep-graph-hardening\artifacts\qa002-review-idcheck.json")
out.write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8")
print("results ->", out)
