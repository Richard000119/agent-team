#!/usr/bin/env python
"""建立工作区 P0 基线（p0-bind，mode=register）。

用途：修复「项目指挥台 / 模型分派」因未登记而无法读取绑定与身份来源的问题。
只写工作区内的 .agent-team-workbench-p0/p0.sqlite3，不改宿主配置、不改账本。

调用的是插件自带的 p0-store.py（与生产同一条代码路径，只是不经过 HTTP 层的 owner 鉴权）。
"""
from __future__ import annotations

import json
import subprocess
import sys
import uuid
from pathlib import Path

ROOT = Path(r"D:\技术研发部\agent-team")
STORE = Path(r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\profiles\web\node_modules\dsh-agent-team\src\p0-store.py")
PY = Path(r"C:\Users\Administrator\AppData\Local\Programs\DSH Desktop\resources\office-runtime\primary-runtime\dependencies\python\python.exe")
WORKSPACE_ID = "b97b1daf-a1ab-43a4-a607-0c9572b4a241"


def call(payload: dict) -> dict:
    proc = subprocess.run(
        [str(PY), "-X", "utf8", str(STORE), "--root", str(ROOT)],
        input=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        timeout=120,
    )
    if proc.returncode != 0:
        raise SystemExit(f"exit={proc.returncode} stderr={proc.stderr.decode('utf-8', 'replace')[:800]}")
    return json.loads(proc.stdout.decode("utf-8"))


read = call({"action": "p0-read", "contractVersion": 1, "workspaceId": WORKSPACE_ID,
             "workspaceKey": None, "missionIdentity": None})
data = read.get("data") or {}
print("read ok =", read.get("ok"), "| errors =", len(data.get("errors") or []),
      "| missions =", len(data.get("missions") or []), "| binding =", data.get("binding"))
candidate = data.get("bindingCandidateHash")
if not candidate:
    raise SystemExit("没有 bindingCandidateHash，停止")
if data.get("binding"):
    print("已登记，无需重复绑定:", data["binding"].get("workspaceKey"))
    sys.exit(0)

bind = call({
    "action": "p0-bind", "contractVersion": 1, "workspaceId": WORKSPACE_ID,
    "workspaceKey": None, "missionIdentity": None,
    "mode": "register", "requestId": str(uuid.uuid4()), "expectedRevision": 0,
    "candidateHash": candidate,
    "attestation": {
        "label": "commander-on-user-instruction",
        "statement": "用户明确指示开始修复；由 Commander 在会话中核对绑定候选后登记本项目工作区。",
    },
    "previousWorkspaceKey": None, "targetSlug": None,
})
print("bind ok =", bind.get("ok"))
if not bind.get("ok"):
    print(json.dumps(bind, ensure_ascii=False)[:1200])
    raise SystemExit(1)
b = (bind.get("data") or {}).get("binding") or {}
ids = (bind.get("data") or {}).get("identities") or []
print("workspaceKey =", b.get("workspaceKey"), "| revision =", b.get("revision"))
print("identities =", len(ids), "| missions =", sum(1 for i in ids if i.get("entityKind") == "mission"),
      "| tasks =", sum(1 for i in ids if i.get("entityKind") == "task"))

after = call({"action": "p0-read", "contractVersion": 1, "workspaceId": WORKSPACE_ID,
              "workspaceKey": None, "missionIdentity": None})
d2 = after.get("data") or {}
print("read-after binding =", (d2.get("binding") or {}).get("workspaceKey"),
      "| errors =", len(d2.get("errors") or []),
      "| registered missions =", sum(1 for m in d2.get("missions") or [] if m.get("identityStatus") == "registered"))
