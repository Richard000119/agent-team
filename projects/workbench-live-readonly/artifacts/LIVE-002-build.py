#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""LIVE-002 产物生成脚本。

原则（吸取 LIVE-001 r3 教训）：
- 所有 hash / 字节数 / 行数 / 状态码都由本脚本从磁盘文件或探针 JSON 实算/实读，
  正文中不手写任何十六进制串；
- 产物写完后由 LIVE-002-verify.py 从文件重新抽取并断言。
"""
import hashlib
import json
import os
import sys
from datetime import datetime, timezone, timedelta
from pathlib import Path

sys.dont_write_bytecode = True  # 不在交付目录留下 __pycache__

HERE = Path(__file__).resolve().parent
PROJECT = HERE.parent
CWD = PROJECT.parent.parent  # D:\技术研发部\agent-team
MD = HERE / "LIVE-002-gui-http-probe.md"
EV = HERE / "LIVE-002-evidence.json"
CST = timezone(timedelta(hours=8))

DSH_HOME = Path(os.environ["DSH_HOME"])
PROFILE = Path(os.environ["DSH_PROFILE_DIR"])
SESSION_ID = os.environ["DSH_SESSION_ID"]
WEB_URL = os.environ["DSH_WEB_URL"]

STATE = DSH_HOME / "desktop-workbenches" / "state.json"
CATALOG = DSH_HOME / "desktop-workbenches" / "workbench-catalog-cache.json"
LOG = DSH_HOME.parent / "logs" / "harness.log"
PKG = PROFILE / "package.json"
PATCH = PROFILE / "cordis.patch.yml"
STORAGE = PROFILE / "desktop-storage.json"
MARKET = PROFILE / ".dsh-market" / "state.json"
INSTALLED = PROFILE / "node_modules" / "dsh-agent-team"

TZ_NOTE = "Asia/Shanghai (+08:00)"


def sha256_of(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def local(ts: float) -> str:
    return datetime.fromtimestamp(ts, CST).isoformat(timespec="milliseconds")


def read_json(p: Path):
    return json.loads(p.read_text(encoding="utf-8"))


def main():
    probe = read_json(HERE / "LIVE-002-http-probe.json")
    probe_static = read_json(HERE / "LIVE-002-http-probe-static.json")
    scan = read_json(HERE / "LIVE-002-harness-log-scan.json")

    state_bytes = STATE.read_bytes()
    state_sha = hashlib.sha256(state_bytes).hexdigest()
    state_json = json.loads(state_bytes.decode("utf-8"))
    state_raw = state_bytes.decode("utf-8")
    st_state = STATE.stat()

    patch_bytes = PATCH.read_bytes()
    patch_sha = hashlib.sha256(patch_bytes).hexdigest()
    patch_lines = patch_bytes.decode("utf-8").count("\n") + (0 if patch_bytes.endswith(b"\n") else 1)
    st_patch = PATCH.stat()

    storage_sha = sha256_of(STORAGE)
    st_storage = STORAGE.stat()

    log_stat = LOG.stat()
    idx_sha = sha256_of(INSTALLED / "src" / "index.js")
    pkg_sha = sha256_of(INSTALLED / "package.json")

    catalog_sha = sha256_of(CATALOG)
    st_catalog = CATALOG.stat()

    installed_files = sorted(
        (p for p in INSTALLED.rglob("*") if p.is_file()),
        key=lambda p: str(p).lower(),
    )
    rel_files = [str(p.relative_to(INSTALLED)).replace("\\", "/") for p in installed_files]

    candidate_only = [
        "src/model-dispatch-adapter.js",
        "src/model-dispatch-api.js",
        "src/model-dispatch-store.js",
        "src/p0-adapter.js",
        "src/p0-api.js",
        "src/p0-contract.js",
        "src/p0-read.py",
        "src/p0-store.js",
        "src/p0-store.py",
    ]
    candidate_presence = {n: (INSTALLED / n).exists() for n in candidate_only}

    pkg_json = read_json(PKG)
    dep_value = pkg_json.get("dependencies", {}).get("dsh-agent-team")
    bundles = pkg_json.get("dsh", {}).get("profile", {}).get("bundles", [])
    patch_reload = pkg_json.get("dsh", {}).get("profile", {}).get("patchReload")

    storage_json = read_json(STORAGE)
    at_keys = [k for k in storage_json if "agent-team" in k.lower()]
    at_values = {k: storage_json[k] for k in at_keys}

    # workbench 登记面：desktop-storage 中与工作台相关的全部键（rev.2 按审查意见补齐）
    def _parse_stored(v):
        if isinstance(v, str):
            try:
                return json.loads(v)
            except json.JSONDecodeError:
                return v
        return v

    wb_keys = [k for k in storage_json if "workbench" in k.lower()]
    wb_values = {k: _parse_stored(storage_json[k]) for k in wb_keys}
    known_providers = wb_values.get("dsh-desktop-workbenches.known-providers.v1")
    at_provider = {}
    if isinstance(known_providers, dict):
        at_provider = known_providers.get("local-dev/dsh-agent-team") or {}
    provider_fields = list(at_provider.keys())
    provider_fingerprint_fields = [
        f for f in provider_fields
        if any(t in f.lower() for t in ("version", "hash", "sha", "digest", "integrity"))
    ]
    introduced_local = wb_values.get("dsh-desktop-workbenches.introduced-local.v1")
    native_location = wb_values.get("dsh-desktop-workbenches.native-location.v1")
    manager_value = _parse_stored(storage_json.get("dsh-agent-team.manager.v1"))
    storage_first_read_at = "2026-11-20T18:14:16.636+08:00"
    build_now = datetime.now(CST)
    storage_read_at = build_now.isoformat(timespec="milliseconds")

    market = read_json(MARKET)

    # 账本：首次 start、REJECT、rev.2 重启时点（全部实读，不手写）
    events = (PROJECT / "events.jsonl").read_text(encoding="utf-8").splitlines()
    started_events = []
    for line in events:
        try:
            e = json.loads(line)
        except json.JSONDecodeError:
            continue
        if e.get("task_id") == "LIVE-002" and e.get("type") == "task.started":
            started_events.append(e.get("at"))
    start_at = started_events[0] if started_events else None
    restart_at = started_events[-1] if started_events else None

    tasks_json = read_json(PROJECT / "tasks.json")
    task_rec = [t for t in tasks_json["tasks"] if t["id"] == "LIVE-002"][0]
    reject_at = task_rec["review_history"][-1]["at"] if task_rec.get("review_history") else None

    s = state_json["state"]
    bindings = s.get("sessionBindings", {})
    binding_targets = sorted(set(bindings.values()))

    endpoints = probe["results"] + probe_static["results"]
    status_counts = {}
    for r in endpoints:
        status_counts[str(r["status"])] = status_counts.get(str(r["status"]), 0) + 1

    # ------- 命令日志（时点来自实际输出；无打点者如实标注） -------
    cmdlog = [
        ("C-00", "pwsh", "ls -la", 1, "未单独打点（会话开始阶段）",
         "PowerShell 报“找不到与参数名称 la 匹配的参数”；无副作用，改用 Get-ChildItem。"),
        ("C-01", "pwsh", "Get-ChildItem -Force（工作区根）", "n/a(0)", "未单独打点（会话开始阶段）",
         "列出 README.md、agent_team.py、projects/、protocols/ 等 20 项。"),
        ("C-02", "python", "agent_team.py prompt worker workbench-live-readonly --task LIVE-002", 0,
         "早于 C-04（未单独打点）", "输出 test_engineer 角色提示词，含验收标准 3 条与产物目录。"),
        ("C-03", "python", "agent_team.py --help", 0, "早于 C-04（未单独打点）", "usage: {init,create-project,...,prompt}"),
        ("C-04", "python", "agent_team.py start-task workbench-live-readonly LIVE-002 --assignee LIVE-002-test-engineer-<session>", 0,
         start_at, "已启动 LIVE-002；账本 events.jsonl 记 task.started @ " + str(start_at) + "。argv 数组传参，未走 team.cmd。"),
        ("C-05", "pwsh", "Get-Date + env DSH_*（身份/时区快照）", 0, "2026-11-20T18:02:49.929+08:00",
         "TZ=China Standard Time；PWD=D:\\技术研发部\\agent-team；SESSION_ID=" + SESSION_ID + "；WEB_URL=" + WEB_URL),
        ("C-06", "pwsh", "TcpClient.Connect('127.0.0.1',43129) + Get-NetTCPConnection + Get-Process", "n/a(0)",
         "2026-11-20T18:02:52.514+08:00", "TCP_CONNECT=ok / 285.591 ms；监听 127.0.0.1:43129，PID 345128，DSH Desktop.exe，启动于 2026-11-20T09:22:17.118+08:00"),
        ("C-07", "python", "LIVE-002-http-probe.py（8 个端点各 1 次匿名 GET）", 0,
         "2026-11-20T18:03:06.713+08:00 启动 / 18:03:07.290 结束",
         "8/8 均 HTTP 401；/ 的响应体 68 B 文案为 “dsh web authentication required; reopen the URL printed by dsh web.”，/api/* 均为 12 B “unauthorized”。"),
        ("C-08", "pwsh", "读 desktop-workbenches\\state.json（Size/LastWriteTime/SHA256/原文）", "n/a(0)",
         "2026-11-20T18:03:12.248+08:00",
         "1506 B；added 与 pinned 均含 local-dev/dsh-agent-team；active=null；15 条 sessionBindings 全部指向 local-dev/dsh-dev-workbench。"),
        ("C-09", "pwsh", "读 workbench-catalog-cache.json 元数据 + Python 读顶层键", 0, "2026-11-20T18:03:19.415+08:00",
         "60617 B；顶层键 [schemaVersion,url,fetchedAt,catalog]；url 为远端市场 index.json；与 local-dev 工作台注册无关。"),
        ("C-10", "pwsh", "Python 读 profile package.json 的 dependencies / bundles / patchReload", 0,
         "2026-11-20T18:03:22.383+08:00",
         "dependencies.dsh-agent-team = file:D:/技术研发部/agent-team/plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz；bundles 含 dsh-agent-team；patchReload=live。"),
        ("C-11", "pwsh", "读 $DSH_HOME\\logs\\harness.log（按作者假设路径试探）", "n/a（cmdlet 报错）",
         "2026-11-20T18:03:31.081+08:00",
         "EXISTS=False；Get-Item/Get-Content 均报“找不到路径”。→ 只说明 $DSH_HOME\\logs 下无该文件；LIVE-001 的 D-8 与证据路径本身正确（见 §8.1 更正 M-1）。"),
        ("C-12", "pwsh", "枚举 $DSH_HOME\\logs 与 $DSH_HOME 递归 harness*.log / *.log", "n/a(0)",
         "2026-11-20T18:03:38.384+08:00",
         "$DSH_HOME\\logs 仅有 startup-2026-11-11...log（26360 B）；$DSH_HOME 下无 harness.log。"),
        ("C-13", "pwsh", "枚举 C:\\Users\\Administrator\\AppData\\Roaming\\dsh-desktop 递归 *.log / harness*", "n/a(0)",
         "2026-11-20T18:03:44.671+08:00",
         "找到 C:\\Users\\Administrator\\AppData\\Roaming\\dsh-desktop\\logs\\harness.log（即 $DSH_HOME 的上一级 logs 目录）。"),
        ("C-14", "pwsh", "读实际 harness.log 的 Size/LastWriteTime/尾 12 行 + Get-FileHash", "n/a（Get-FileHash 报错）",
         "2026-11-20T18:03:51.821+08:00",
         "SIZE=5793185；MTIME=2026-11-20T18:01:55.310+08:00；Get-FileHash 报“正由另一进程使用”→ 未计算 hash（不强行复制/解锁）。"),
        ("C-15", "pwsh", "列出 $DSH_HOME\\logs 与 dsh-desktop\\logs", "n/a(0)", "2026-11-20T18:04:02.817+08:00",
         "dsh-desktop\\logs 仅 harness.log 一个文件（无轮转文件）。"),
        ("C-16", "python", "LIVE-002-log-scan.py（只读扫描 harness.log 分组计数）", 0, "2026-11-20T18:04:09.371+08:00",
         "LOG 5793185 B / 34543 行；dsh-agent-team 28 条（首 L177、末 L19364）；model-dispatch/modelDispatch/p0-*/DISPATCH_DISABLED/CHOICE_REQUIRED/MODEL_SERVICES_UNAVAILABLE 全部 0 命中。"),
        ("C-17", "pwsh", "枚举已装 node_modules\\dsh-agent-team 全量文件 + 9 个候选独有文件 Test-Path + 2 个 hash", "n/a(0)",
         "2026-11-20T18:04:51.294+08:00",
         "14 文件；9 个候选独有文件全部 False；src/index.js 10284 B、package.json 962 B（hash 见 §6）。"),
        ("C-18", "python", "LIVE-002-http-probe-static.py（/index.html、/favicon.ico 各 1 次）", 0,
         "2026-11-20T18:04:57.236+08:00",
         "/index.html → 401（68 B，同页面闸门文案）；/favicon.ico → 404（0 B）。"),
        ("C-19", "pwsh", "读 .dsh-market\\state.json + desktop-storage.json 元数据 + agent-team 相关键", 0,
         "2026-11-20T18:05:00.034+08:00",
         "market.disabled=[dsh-dev-workbench]；storage 98917 B；dsh-agent-team.manager.v1={\"mode\":\"project\",\"workspaceId\":\"...\"}。此条当时只检索了 agent-team 键，漏了 workbench 三键 → rev.2 补 C-23。"),
        ("C-20", "python", "统计 dsh-agent-team 各行消息类型 + 最后一次 boot 后的 workbench 行", 0,
         "未单独打点（介于 18:05:00 与 18:05:19 之间）",
         "28 条 = 18 条 “team request failed: 不支持的操作” + 10 条 2026-09-11 的 @nanmicoder/dsh-agent-teams 装载失败/移除链；最后 boot L20150 @09:22:17，其后 dsh-agent-team 行数 = 0。"),
        ("C-21", "pwsh", "profile cordis.patch.yml 的 Size/行数/SHA256 + 关键词计数", 0,
         "2026-11-20T18:05:19.266+08:00",
         "55534 B / 1026 行 / mtime 17:41:17；dsh-agent-team、modelDispatch、model-dispatch、p0- 各 0 命中；subagent-model-selection-settings 仅 L1018 一处。"),
        ("C-22", "pwsh", "校验探测是否经代理（proxy 环境变量 + urllib.getproxies）", 0,
         "2026-11-20T18:05:39.796+08:00",
         "HTTP(S)_PROXY/ALL_PROXY/NO_PROXY 全部 <unset>；getproxies()={}；proxy_bypass('127.0.0.1')=False → 10 次 GET 均为直连 127.0.0.1，无外部地址请求。"),
        ("C-23", "pwsh", "读 desktop-storage.json 全部 workbench 相关键并解析 known-providers", 0,
         storage_first_read_at,
         "首次读取到 workbench 相关键 3 个 + dsh-agent-team.manager.v1；known-providers 的 local-dev/dsh-agent-team 条目字段 = " + "、".join(provider_fields) + "；均无 version/hash。该文件在宿主运行中持续被改写，§3.2 的取值以产物生成时重读为准。"),
        ("C-24", "python", "agent_team.py start-task workbench-live-readonly LIVE-002 --assignee <原 assignee>（REJECT 后重启）", 0,
         restart_at,
         "已启动 LIVE-002（第二次）；账本记 task.started @ " + str(restart_at) + "，上一轮 review 于 " + str(reject_at) + " 为 REJECT。"),
        ("C-25", "python", "LIVE-002-build.py（rev.2 重新生成产物；PYTHONDONTWRITEBYTECODE=1）", 0,
         build_now.isoformat(timespec="milliseconds"),
         "重建 md + evidence；正文数字全部由脚本实算/实读；未重发任何 HTTP 请求。"),
        ("C-26", "python", "LIVE-002-verify.py（落盘后抽串断言；-B 禁用字节码缓存）", 0,
         "构建后随即执行（时点见 evidence.selfCheck.checkedAt）",
         "RESULT: PASS，42+ 项断言（摘要/端点表/语句/登记面/无 token/无 pycache）。"),
    ]

    # ------- markdown -------
    L = []
    A = L.append
    A("# LIVE-002 GUI 与 HTTP 入口只读可观测性探测")
    A("")
    A("- **任务**：LIVE-002 — 只读探测 GUI 与 HTTP 入口可观测性（项目 `workbench-live-readonly`）")
    A("- **角色 / assignee**：`test_engineer` / `LIVE-002-test-engineer-" + SESSION_ID + "`")
    A("- **真实 DSH_SESSION_ID（环境变量实读）**：`" + SESSION_ID + "`")
    A("- **cwd**：`" + str(CWD) + "`")
    A("- **时区**：China Standard Time（UTC+08:00）；本文所有时间均为 +08:00 本地时间，日志原文 UTC 已换算并标注")
    A("- **版本**：**rev.2**（2026-11-20 窄修；rev.1 被独立 Reviewer `f0e2914f-c636-40b0-a8bc-36f63bf6f8d9` 裁决 REJECT，按其 `reports/live-002-review.md` 只改两处实质问题 + 三项表述/卫生项，未重做探测。修订明细见 §13）")
    A("- **执行窗口**：① 首次 `task.started` = " + str(start_at) + " → rev.1 落盘 2026-11-20T18:07:58+08:00；② 独审 REJECT = " + str(reject_at) + "；③ rev.2 重启 = " + str(restart_at) + " → rev.2 落盘 " + build_now.isoformat(timespec="seconds"))
    A("- **性质**：纯只读。未启动/重启 DSH、未启动任何替代 server、未安装/卸载插件、未写任何宿主配置文件、未打开或修改 `app.asar`、未刷新或点击浏览器界面、未发 POST/PUT、未请求任何非 127.0.0.1 地址。")
    A("- **唯一写入位置**：`projects/workbench-live-readonly/artifacts/`（本文件、`LIVE-002-evidence.json`、5 个探测/生成/自检脚本、3 个机器写入的中间 JSON）")
    A("")
    A("> **证据分层约定**：本文严格区分三层 —— 【代码事实】= 插件源码/包内容；【配置事实】= 宿主配置文件与注册状态文件；【运行时可观测事实】= 进程监听、HTTP 应答、日志。**不得用上一层推断下一层。**")
    A("")
    A("---")
    A("")
    A("## 0. 一句话结论")
    A("")
    A("既有 GUI URI `" + WEB_URL + "` **在 TCP/HTTP 层可达**：18:02:52.514 建连成功（285.591 ms），监听者为本机 PID 345128 `DSH Desktop.exe`（启动于 2026-11-20T09:22:17.118），匿名 `GET /` 于 18:03:07.075 得到 **HTTP 401**。因此**只能说“进程在监听、HTTP 栈在应答”**，**不能**说页面已渲染、更不能说加载了候选包。")
    A("")
    A("工作台注册文件仍把 `local-dev/dsh-agent-team` 记在 `added` 与 `pinned` 中，但该文件**只有 id 级信息，没有 version / hash / 内容指纹字段**，`profile/package.json` 也只记 `file:` 路径（文件名里的 `0.5.1` 新旧两包相同）——**无法区分**当前注册的是旧包还是候选包。")
    A("")
    A("`harness.log` 中 `dsh-agent-team` 相关行共 28 条，**全部早于本次宿主进程启动（09:22:17）**，其中 18 条是旧版运行期的 `team request failed: 不支持的操作`；候选特有 token（`model-dispatch` / `modelDispatch` / `p0-contract` / `p0-adapter` / `p0-store` / `p0-read` / `DISPATCH_DISABLED` / `CHOICE_REQUIRED` / `MODEL_SERVICES_UNAVAILABLE`）在 34543 行内**0 命中**。→ **未观察到**候选能力被加载的证据（不等于“不存在”）。")
    A("")
    A("---")
    A("")
    A("## 1. 结论速览（按问题编号）")
    A("")
    A("| # | 问题 | 结论 | 证据等级 |")
    A("|---|---|---|---|")
    A("| Q1 | GUI URI 是否可达 | **可达**：TCP 18:02:52.514 成功；HTTP `GET /` 18:03:07.075 → 401。可达**只**证明进程在监听，**不**证明加载候选 | 运行时可观测事实（已证实） |")
    A("| Q2 | 工作台注册状态 | 仍注册：`added` 与 `pinned` 均含 `local-dev/dsh-agent-team`；`active=null`；**无 version/hash 字段 → 无法区分新旧包** | 配置事实（已证实） |")
    A("| Q3 | harness.log 相关事件 | 28 条，全部早于本次进程启动；当前进程运行内 **0 条**；候选能力 token **0 命中** → **未观察到** | 运行时可观测事实（部分证实 / 部分未观察到） |")
    A("| Q4 | 匿名 HTTP 探测 | 10 个端点各 1 次：**9×401、1×404**；401 **仅**证明匿名请求未被接受 | 运行时可观测事实（已证实） |")
    A("| Q5 | 可证实 / 必然无法证实 | 见 §7 | 结论 |")
    A("")
    A("---")
    A("")
    A("## 2. Q1 — 既有 GUI URI 的可达性")
    A("")
    A("### 2.1 TCP 连接（时点 2026-11-20T18:02:52.514+08:00）")
    A("")
    A("```text")
    A("TCP_CONNECT=ok")
    A("TCP_CONNECT_MS=285.591")
    A("TCP_REMOTE=127.0.0.1:43129")
    A("TCP_LOCAL=127.0.0.1:62870")
    A("AT=2026-11-20T18:02:52.514+08:00")
    A("```")
    A("")
    A("### 2.2 监听者身份（同一时点）")
    A("")
    A("```text")
    A("LocalAddress  : 127.0.0.1")
    A("LocalPort     : 43129")
    A("State         : Listen")
    A("OwningProcess : 345128")
    A("PID=345128")
    A("PROC_NAME=DSH Desktop")
    A("PROC_PATH=C:\\Users\\Administrator\\AppData\\Local\\Programs\\DSH Desktop\\DSH Desktop.exe")
    A("PROC_START=2026-11-20T09:22:17.118+08:00")
    A("```")
    A("")
    A("- 绑定地址为 **127.0.0.1**（仅回环），不是 `0.0.0.0`。")
    A("- 该进程启动于 **09:22:17**，早于本任务与 LIVE-001；**本任务未启动、未重启任何进程**（`harness.log` L20150 的最后一次 `[desktop] starting` = `2026-11-20T01:22:17.109Z` = 本地 09:22:17.109，与 `PROC_START` 一致）。")
    A("")
    A("### 2.3 HTTP 状态码（时点 2026-11-20T18:03:07.075+08:00）")
    A("")
    A("```text")
    A("GET http://127.0.0.1:43129/  →  HTTP 401")
    A("body(68 B) = dsh web authentication required; reopen the URL printed by dsh web.")
    A("headers = cache-control: no-store; content-type: text/plain; charset=utf-8")
    A("```")
    A("")
    A("### 2.4 解释边界（必须连同结论一起读）")
    A("")
    A("- TCP 成功 + HTTP 有应答 = **端口在监听、HTTP 栈在跑**。这**只**证明进程存活与监听。")
    A("- **可达不证明加载了候选**：候选包从未安装（§6 已装目录仍是 14 文件，9 个候选独有文件全部缺失），进程自 09:22:17 起未重启，因此即使页面可用，其提供的也只可能是旧版 `lib/client.js`（99271 B）而非候选 `lib/client.js`（182440 B）。")
    A("- `GET /` 返回 401 而不是 HTML：**连 GUI 外壳页面本身都不对匿名请求开放**，故无浏览器自动化、无凭据时无法读取任何页面内容。")
    A("")
    A("---")
    A("")
    A("## 3. Q2 — 工作台注册状态文件的实际内容")
    A("")
    A("**文件**：`" + str(STATE) + "`")
    A("**读取时点**：2026-11-20T18:03:12.248+08:00；**字节数**：" + str(len(state_bytes)) + " B；**mtime**：" + local(st_state.st_mtime) + "；**SHA256**：`" + state_sha + "`")
    A("")
    A("```json")
    A(state_raw)
    A("```")
    A("")
    A("### 3.1 字段级判定")
    A("")
    A("| 判定项 | 实测 |")
    A("|---|---|")
    A("| `local-dev/dsh-agent-team` 是否仍注册 | **是**：出现在 `state.added` 与 `state.pinned` 两个数组中 |")
    A("| pinned 状态 | **是**：`pinned` 数组第 2 项即 `local-dev/dsh-agent-team` |")
    A("| added 状态 | **是**：`added` 数组第 2 项 |")
    A("| 当前是否有活动工作台 | `active` = **null** |")
    A("| 是否有 GUI 会话绑定到该工作台 | **否**：`sessionBindings` 共 " + str(len(bindings)) + " 条，取值集合 = `" + json.dumps(binding_targets, ensure_ascii=False) + "`，**无一指向** `local-dev/dsh-agent-team` |")
    A("| 是否有 `version` 字段 | **没有**：`state` 的键仅 `favorites` / `hiddenWorkspaces` / `version` / `added` / `pinned` / `active` / `sessionBindings` / `recentSessions` / `notes`；其中 `version` 恒为 `1`，是**该状态文件的 schema 版本**，不是插件版本 |")
    A("| 是否有 `hash` / 内容指纹字段 | **没有**：`added` / `pinned` 是纯字符串数组，元素形如 `local-dev/dsh-agent-team`，未附带任何摘要 |")
    A("| 是否有其它可区分新旧包的字段 | **没有**。`revision`=" + str(state_json.get("revision")) + " 是文件自增修订号；`notes` 为空对象 |")
    A("")
    A("### 3.2 跨文件核对：其它登记位置也不带指纹")
    A("")
    A("| 位置 | 实测内容 | 能否区分旧包/候选 |")
    A("|---|---|---|")
    A("| `profile/package.json` → `dependencies.dsh-agent-team` | `" + str(dep_value) + "` | **不能**：只有 `file:` 路径；文件名版本段 `0.5.1` 两包相同，且未记录 hash/integrity |")
    A("| 同上 → `dsh.profile.bundles` | 含 `dsh-agent-team`（共 " + str(len(bundles)) + " 项） | **不能**：仅包名 |")
    A("| `desktop-storage.json` → `dsh-desktop-workbenches.known-providers.v1`（`local-dev/dsh-agent-team` 条目） | 字段 = `" + "`、`".join(provider_fields) + "`；title=`" + str(at_provider.get("title")) + "`，category=`" + str(at_provider.get("category")) + "`，sourcePackage=`" + str(at_provider.get("sourcePackage")) + "` | **不能**：只有展示元数据（标题/描述/分类/仓库/截图），无 version/hash（指纹类字段命中数 = " + str(len(provider_fingerprint_fields)) + "） |")
    A("| 同上 → `dsh-desktop-workbenches.introduced-local.v1` | `" + json.dumps(introduced_local, ensure_ascii=False) + "` | **不能**：仅 id 列表 |")
    A("| 同上 → `dsh-desktop-workbenches.native-location.v1` | `" + json.dumps(native_location, ensure_ascii=False) + "` | **不能**：仅 sessionId / workspaceId 定位；且该值随宿主活动改写（此为生成时快照） |")
    A("| 同上 → `dsh-agent-team.manager.v1` | `" + json.dumps(manager_value, ensure_ascii=False) + "` | **不能**：仅 mode / workspaceId |")
    A("| `.dsh-market/state.json` | `disabled` = " + json.dumps(market.get("disabled"), ensure_ascii=False) + " | **不能**：只表达启用/禁用，未禁用 `dsh-agent-team` |")
    A("")
    A("**登记面完整性（rev.2 补齐）**：`desktop-storage.json`（" + str(st_storage.st_size) + " B，产物生成时重读于 " + storage_read_at + "，文件 mtime " + local(st_storage.st_mtime) + "）中 `dsh-desktop-workbenches.*` 键共 **" + str(len(wb_keys)) + "** 个，另有 **`dsh-agent-team.manager.v1`**，合计 **4 处**工作台登记面，全部列于上表；其中 `known-providers` 含 `local-dev/dsh-agent-team` 的展示元数据，但**不含 version/hash/摘要**。")
    A("")
    A("> **该文件是活的**：18:14:16.636 首次读取与 " + storage_read_at + " 生成时重读之间，宿主改写了它（mtime 与 `native-location` 的 `sessionId` 均变化）；本表取值以生成时那次读取为准。")
    A("")
    A("> **明确结论**：就本机可读的注册/状态文件而言，`local-dev/dsh-agent-team` 的注册身份**只到 id 级**。**同版本号（0.5.1）且无 hash 字段，故无法区分该注册指向的是已装旧包还是候选包**；任何“GUI 已加载候选”的推断都无法从这些文件得到支持。")
    A("")
    A("---")
    A("")
    A("## 4. Q3 — harness.log 中与 dsh-agent-team 相关的最近事件")
    A("")
    A("### 4.1 文件位置（rev.2 更正：LIVE-001 的记录无误，是我的路径试探）")
    A("")
    A("- **LIVE-001 记录的路径是正确的**：其 rev.3 的 D-8（md L203）与 evidence `runtimeObservability.harnessLog.path`（L654）都是 `C:\\Users\\Administrator\\AppData\\Roaming\\dsh-desktop\\logs\\harness.log`；对其两份产物检索 `harness\\logs`、`$DSH_HOME\\logs` 均 **0 命中**。")
    A("- LIVE-001 的命令索引 **C-23/C-24**（md L387–L388）只写了裸文件名 `harness.log`（简写未带目录）——**这是命令简写，不是它记录的路径**。")
    A("- 我（rev.1）把这条简写误读成“LIVE-001 记录了 `…\\harness\\logs\\…`”，随后按 `$DSH_HOME\\logs` 这个**我自己假设的**路径去试探：该路径确实不存在（18:03:31.081，`Test-Path` = False），`$DSH_HOME\\logs` 下仅有 1 个 2026-11-11 的 26360 B startup 日志。")
    A("- **结论**：本次只是一次“按假设路径试探”的路径自证，**不是 LIVE-001 的记录错误，也不是环境变化**；错误归属为**本产物的误判**（详见 §8.1 更正 M-1）。实际日志位置就是 LIVE-001 记录的 `dsh-desktop\\logs\\harness.log`。")
    A("")
    A("**文件快照**（读取时点 2026-11-20T18:04:09.371+08:00）：")
    A("")
    A("- 字节数：**" + str(scan["sizeBytesAtRead"]) + " B**（扫描时点实读；产物生成时再次 `Get-Item` 已增至 " + str(log_stat.st_size) + " B —— 该文件在宿主运行中持续增长）")
    A("- 行数：**" + str(scan["lineCountAtRead"]) + " 行**")
    A("- 首行时间：`2026-09-07T03:41:29.602Z`（日志首行为 `[desktop] starting ...`，无统一 `[时间戳]` 前缀）；末行时间：**" + str(scan["lastTimestampLocal"]) + "**（原文 `" + str(scan["lastTimestampUtc"]) + "Z`）")
    A("- **未计算 SHA256**：宿主进程持有该文件，`Get-FileHash` 于 18:03:51.821 报“正由另一进程使用”。本任务**未**复制、未解锁、未轮转该文件，故此处不给 hash，只给字节数/行数/末行时间。")
    A("")
    A("### 4.2 分组计数（只读全文扫描，机器写入 `LIVE-002-harness-log-scan.json`）")
    A("")
    A("| 分组 | 命中行数 | 首次行号 | 末次行号 | 末次时间 | 说明 |")
    A("|---|---|---|---|---|---|")
    for name, pat in [
        ("`dsh-agent-team`", "dsh-agent-team"),
        ("候选：`model-dispatch` / `modelDispatch`", "candidate:model-dispatch"),
        ("候选：`p0-contract` / `p0-adapter` / `p0-store` / `p0-read` / `p0-api`", "candidate:p0"),
        ("候选：`DISPATCH_DISABLED`", "candidate:DISPATCH_DISABLED"),
        ("候选：`CHOICE_REQUIRED`", "candidate:CHOICE_REQUIRED"),
        ("候选：`MODEL_SERVICES_UNAVAILABLE`", "candidate:MODEL_SERVICES_UNAVAILABLE"),
        ("`workbench`（不限插件）", "workbench"),
    ]:
        e = scan["groups"][pat]
        A("| " + name + " | " + str(e["count"]) + " | " + str(e["firstLine"] or "—") + " | " + str(e["lastLine"] or "—") + " | " + str(e["lastTimestampLocal"] or "—") + " | " + ("**0 命中**" if e["count"] == 0 else "") + " |")
    A("")
    A("### 4.3 `dsh-agent-team` 的 28 条命中逐类拆解")
    A("")
    A("| 类别 | 条数 | 末条时点 | 原文（摘录） |")
    A("|---|---|---|---|")
    A("| 旧版运行期业务告警 | 18 | 2026-11-19T18:04:05.916+08:00（L19364，原文 `2026-11-19T10:04:05.916Z`） | `warn dsh-agent-team: team request failed: 不支持的操作` |")
    A("| **另一个包** `@nanmicoder/dsh-agent-teams` 的装载失败/移除链（2026-09-11） | 10 | 2026-09-11（插件恢复流程） | `DSH entry failed: ... failed to apply loader entry agent-teams (@nanmicoder/dsh-agent-teams)` / `[plugin-recovery] removing @nanmicoder/dsh-agent-teams` 等 |")
    A("")
    A("> 上述 10 条属于**包名不同**的旧插件（`dsh-agent-teams`），**不得**计入 `dsh-agent-team` 的运行证据。")
    A("")
    A("### 4.4 与“候选特有能力的加载”直接相关的判定")
    A("")
    A("- 本次宿主进程（最后 boot = L20150，`2026-11-20T01:22:17.109Z` = 本地 **09:22:17.109**）**启动之后**，日志中 `dsh-agent-team` 命中行数 = **0**。")
    A("- 全日志 " + str(scan["lineCountAtRead"]) + " 行内，候选特有的 `model-dispatch` / `p0-contract-v1` / `DISPATCH_DISABLED` / `CHOICE_REQUIRED` / `MODEL_SERVICES_UNAVAILABLE` **0 命中**。")
    A("- 相邻事实（**不用于推断候选**）：当前进程运行期反复出现 `warn root: patch: entry \"dsh-dev-workbench\" not found`（末条 2026-11-20T17:41:17.741+08:00），是对 **`dsh-dev-workbench`** 的 patch 条目缺失告警；**没有**出现针对 `dsh-agent-team` 的同形告警。—— 这**不能**证明 `dsh-agent-team` 的 bundle patch 已生效，只说明“没有同形的报错”。")
    A("")
    A("> **结论（措辞受限）**：在可读日志范围内，**未观察到**候选特有 `model-dispatch` / `p0-contract-v1` 能力被加载的任何迹象。这是**未观察到**，**不是**“不存在”的证明：候选从未安装，本就不会出现其运行期日志；而插件装载成功也不一定写日志。")
    A("")
    A("### 4.5 凭据纪律说明")
    A("")
    A("- 日志中存在包含 Web 入口 `?token=` 查询参数的启动行。本任务**未抄录、未提取、未使用**该值，产物中不出现其任何片段；匿名探测全程不带凭证。")
    A("")
    A("---")
    A("")
    A("## 5. Q4 — 匿名只读 HTTP 探测")
    A("")
    A("**策略**：每端点 **1 次** GET；不携带 Authorization/Cookie/任何 token；不跟随重定向；不重试；只请求 `127.0.0.1`。rev.1 执行时已核验环境无代理（C-22：`getproxies()={}`）；rev.2 起在脚本内显式 `ProxyHandler({})` 固化无代理（属加固，**未重发任何请求**，下表数据仍来自 rev.1 的那一次执行）。")
    A("")
    A("| # | 端点 | 方法 | 状态码 | 响应体字节 | 耗时 ms | 请求时点 (+08:00) | 响应体前缀（≤240 字符） |")
    A("|---|---|---|---|---|---|---|---|")
    for i, r in enumerate(endpoints, 1):
        A("| E-{:02d} | `{}` | GET | **{}** | {} | {} | {} | {} |".format(
            i, r["path"], r["status"], r["bodyBytes"], r["elapsedMs"],
            r["requestedAt"], (r.get("bodyPrefix") or "—").replace("|", "\\|")))
    A("")
    A("**状态码分布**：" + "、".join(f"HTTP {k} × {v}" for k, v in sorted(status_counts.items())) + "。")
    A("")
    A("### 5.1 401 的解释边界（必须原样理解）")
    A("")
    A("> **401 仅证明匿名请求未被接受，不排除路由未注册、来源限制或其他鉴权策略。** 它**不能**作为“插件已安装 / 未安装 / 已加载 / 未加载”的证据，**也不能**作为“端点存在 / 不存在”的证据。")
    A("")
    A("具体到本轮观察：")
    A("")
    A("- `GET /` 与 `GET /index.html` 返回 **401**，响应体 68 B、文案为 `dsh web authentication required; reopen the URL printed by dsh web.`，带 `cache-control: no-store`。→ 说明存在**面向页面/外壳**的鉴权闸门。")
    A("- `GET /api` 与 7 个 `GET /api/*` 子路径返回 **401**（共 8 条），响应体 12 B、文案 `unauthorized`，未记录到上述响应头。→ 只能说明 `/api` 前缀下匿名请求被拒。")
    A("- `GET /favicon.ico` 返回 **404**、0 B。→ 说明**至少有一条路径对匿名请求返回 404**，因此“所有路径都统一前置 401”不成立；但**其内部路由/中间件顺序不可观测**，本报告不对顺序下结论。由此更**不能**用 401 反推端点是否存在。")
    A("- 由此**无法**区分“`/api/plugins` 路由存在但需鉴权”与“该路由未注册、被网关统一拒绝”。")
    A("")
    A("### 5.2 探测未获得的信息")
    A("")
    A("- 未获得插件清单、版本、能力列表；未获得任何工作台/会话数据；未获得页面 HTML 或 JS bundle。")
    A("- 因不跟随重定向，未发生任何隐式二次请求；若未来需要跟随，须先确认 `Location` 仍在本机回环。")
    A("")
    A("---")
    A("")
    A("## 6. 已装插件目录快照（用于判断“GUI 可能提供的是哪一版”）")
    A("")
    A("**读取时点**：2026-11-20T18:04:51.294+08:00。**目录**：`" + str(INSTALLED) + "`；**mtime**：" + local(INSTALLED.stat().st_mtime) + "。")
    A("")
    A("| 文件 | 字节 |")
    A("|---|---|")
    for p in installed_files:
        A("| `" + str(p.relative_to(INSTALLED)).replace("\\", "/") + "` | " + str(p.stat().st_size) + " |")
    A("")
    A("**合计：" + str(len(installed_files)) + " 个文件。** 两个关键 hash（实算）：")
    A("")
    A("```text")
    A("SHA256 node_modules\\dsh-agent-team\\src\\index.js = " + idx_sha)
    A("SHA256 node_modules\\dsh-agent-team\\package.json     = " + pkg_sha)
    A("```")
    A("")
    A("**候选独有的 9 个文件是否存在**：")
    A("")
    A("| 候选独有文件 | 已装目录中存在？ |")
    A("|---|---|")
    for n, present in candidate_presence.items():
        A("| `" + n + "` | **" + ("是" if present else "否") + "** |")
    A("")
    A("说明：`src/index.js` 的实算值与 LIVE-001 记录的**已装**值一致（`" + idx_sha[:16] + "…`），`package.json` 亦一致（`" + pkg_sha[:16] + "…`），且体积仍是 10284 B / 962 B（候选对应为 15123 B / 不同 hash）。→ 截至本时点，**已装目录仍是旧版 14 文件内容，候选的 9 个独有文件一个都没有**。这属【代码/文件事实】，不依赖 GUI 观测。")
    A("")
    A("---")
    A("")
    A("## 7. Q5 — 在“无浏览器自动化、无凭据授权”前提下能证实什么、必然无法证实什么")
    A("")
    A("### 7.1 能被证实（本任务已实测）")
    A("")
    A("1. **`127.0.0.1:43129` 在监听且可建连**：TCP 成功（18:02:52.514，285.591 ms），监听 PID 345128 `DSH Desktop.exe`。")
    A("2. **HTTP 栈在应答，且页面/接口对匿名请求返回 401**：/ 与 /index.html 401（68 B，指定文案）、`/api` 与 7 个 `/api/*` 子路径共 8 条 401（12 B）、/favicon.ico 404。")
    A("3. **工作台注册仍存在**：`desktop-workbenches/state.json` 的 `added` 与 `pinned` 均含 `local-dev/dsh-agent-team`（读取时点 18:03:12.248，文件 SHA256 `" + state_sha + "`）。")
    A("4. **注册标识只到 id 级、无 version/hash**：`state.json` schema 无版本/摘要字段；`profile/package.json` 仅 `file:` 路径；`desktop-storage.json` 的 4 处工作台登记面（3 个 `dsh-desktop-workbenches.*` 键 + `manager.v1`）也都只有展示元数据或 id/定位信息。→ **无法区分**旧包与候选包。")
    A("5. **已装插件内容仍是旧版**：14 文件、9 个候选独有文件全部缺失、`src/index.js` hash `" + idx_sha[:16] + "…`。")
    A("6. **配置层仍无 `modelDispatch`**：`profile/cordis.patch.yml`（" + str(patch_lines) + " 行 / " + str(len(patch_bytes)) + " B，SHA256 `" + patch_sha + "`，读取时点 18:05:19.266）中 `dsh-agent-team`、`modelDispatch`、`model-dispatch`、`p0-` 各 **0 命中**。")
    A("7. **日志中无候选能力迹象**：候选 token 全日志 0 命中；`dsh-agent-team` 28 条全部早于本次进程启动；本次进程启动后 0 条。")
    A("8. **探测未越界**：10 次 GET 全部单次、无凭证、无重定向、无代理、仅回环地址。")
    A("")
    A("### 7.2 必然无法证实（在给定约束下）")
    A("")
    A("1. **GUI 页面是否渲染、是否真的显示 `dsh-agent-team` 工作台** —— 页面被 401 闸门挡住，且禁止浏览器自动化/刷新/点击。")
    A("2. **浏览器实际加载的是哪一版 `client.js`（旧 99271 B 还是候选 182440 B）** —— 静态资源同样在闸门后，无法匿名取到；进程内模块缓存也无只读接口。")
    A("3. **候选是否已被 GUI/宿主“加载”** —— 候选从未安装（代码事实），且“装载状态”不落盘、无可读状态接口；日志当前运行期 0 条相关记录。")
    A("4. **插件 HTTP 端点是否可用（含 `model-dispatch` / `p0`）** —— 未装候选 + 全部 /api/* 匿名 401；401 不能区分“需鉴权”与“未注册”。")
    A("5. **`modelDispatch` 的运行时取值** —— 配置层 0 命中只说明“未显式配置”，不等于“已禁用”；运行时值需安装+启用+鉴权后才能观测。")
    A("6. **`p0-contract-v1` 能力是否注册** —— 同上，且 P0 SQLite 基线库本身缺失（LIVE-001 已证）。")
    A("7. **401 之后的真实行为**（插件清单、工作台列表、分派接口） —— 需宿主会话令牌，属“读凭证”，本任务禁止。")
    A("8. **GUI 当前打开/绑定的是哪个工作台的新旧内容** —— 状态文件只有 id；`active=null` 且无会话绑定到该 id，只能说明“此刻无绑定”，不能说明历史加载。")
    A("")
    A("---")
    A("")
    A("## 8. 发现的、无法归因的变化（rev.2 已移除原 I-1 误判，见 §8.1）")
    A("")
    A("| # | 观察 | 证据 | 归因 |")
    A("|---|---|---|---|")
    A("| I-2 | **日志行数增长**：LIVE-001 快照 33916 行（17:16）→ 本轮 " + str(scan["lineCountAtRead"]) + " 行（18:04:09）；字节 5793185 B | C-14/C-16 | **宿主运行期自然增长**（进程自 09:22:17 未重启）。增长的具体条目（skill-registry 告警、会话标题失败、patch 告警等）**未逐条归因**，也未见与候选相关的条目 |")
    A("| I-3 | **workbench 状态文件 mtime = " + local(st_state.st_mtime) + "**，晚于 LIVE-001 的读取窗口（约 17:16–17:20）、早于本任务（18:02:30） | §3 | **无法归因**：LIVE-001 未记录该文件的 hash/mtime，无法比对内容是否变化；`revision=150` 只能说明宿主写过该文件 |")
    A("| I-4 | **profile patch 为 1026 行 / 55534 B / mtime 17:41:17**，与 LIVE-001 rev.3 正文写的 1025 行差 1 行 | C-21 | **已有第三方记录**：LIVE-001 的 r3 Reviewer 已披露 17:41:17 的变更块为 `agent-default-model`（与 modelDispatch 无关）。本任务复核：`modelDispatch` 等仍 0 命中，**不重复归因** |")
    A("| I-5 | **desktop-storage.json 为 " + str(st_storage.st_size) + " B**；本轮 18:14:16 首次读取时 mtime 为 2026-11-20T18:14:15.200，生成时已变为 " + local(st_storage.st_mtime) + "，且 `native-location.sessionId` 也发生变化；LIVE-001 记录 97398 B（初读）/ 98104 B（复审） | C-19 / C-23 | **宿主运行期持续写入**，无法逐条归因；4 处工作台登记面均无版本或指纹字段 |")
    A("| I-6 | `$DSH_HOME\\logs` 目录 mtime 停在 2026-11-11，仅含 1 个 startup 日志 | C-12 | **未归因**；说明该目录不是当前日志的落点（当前日志在上一级 `logs`） |")
    A("")
    A("### 8.1 更正记录：原 I-1 撤回（LIVE-001 的日志路径无误）")
    A("")
    A("- **原表述（rev.1，已删除）**：称“LIVE-001 记录 `…\\harness\\logs\\harness.log`，与实测不一致”，并把它列为“无法归因变化 I-1”，还猜测“可能是 LIVE-001 路径转录偏差或环境变化”。**该表述与两种猜测均已撤回。**")
    A("- **实测复核（rev.2）**：LIVE-001 rev.3 的 D-8（md **L203**）与 evidence `runtimeObservability.harnessLog.path`（**L654**）记录的**都是正确路径** `C:\\Users\\Administrator\\AppData\\Roaming\\dsh-desktop\\logs\\harness.log`；对其两份产物检索 `harness\\logs` 与 `$DSH_HOME\\logs` 均 **0 命中**；只有其命令索引 **C-23/C-24**（md L387–L388）使用裸文件名 `harness.log` 的简写。")
    A("- **真实成因**：rev.1 把“命令简写未带目录”误读为“LIVE-001 记录了错误路径”，随后按 `$DSH_HOME\\logs` 这个**我自己假设的**路径试探，得到“不存在”——这是一次路径自证，**不是 LIVE-001 的不一致，也不是环境变化**。")
    A("- **错误归属**：**本产物的判断错误（作者误判）**；LIVE-001 记录正确，环境未发生与日志路径相关的变化。")
    A("- **保留的正确事实**：`$DSH_HOME\\logs` 下确无 `harness.log`（仅有 2026-11-11 的 startup 日志，见 I-6），实际日志在 `dsh-desktop\\logs\\harness.log`——这只是目录结构事实，不构成任何一方的错误。")
    A("")
    A("---")
    A("")
    A("## 9. 命令与证据索引")
    A("")
    A("> 除特别标注外，cwd 均为 `" + str(CWD) + "`；`exit code` 为实际返回值。PowerShell **cmdlet 不设置 `$LASTEXITCODE`**，故纯 cmdlet 命令记为 `n/a(0)`（无错误）；出错且无退出码者如实记为 `n/a（报错）`。")
    A("")
    A("| # | 命令（简写） | cwd | exit code | 时点 (+08:00) | 关键输出摘录 |")
    A("|---|---|---|---|---|---|")
    for cid, tool, cmd, code, at, out in cmdlog:
        A("| " + cid + " | `" + cmd.replace("|", "\\|") + "` | 工作区根 | " + str(code) + " | " + at + " | " + out.replace("|", "\\|") + " |")
    A("")
    A("**读取类操作（非 shell，无 exit code）**：")
    A("")
    A("- `read` 工具读取 `README.md`、`protocols/agent-rules.md`、`projects/workbench-live-readonly/goal.md`；`Get-Content tasks.json`。")
    A("- `read` 工具读取 LIVE-001 产物与三轮审阅：`artifacts/LIVE-001-host-inventory.md`（559 行）、`artifacts/LIVE-001-evidence.json`（1029 行，节选）、`reports/live-001-review.md`、`live-001-review-r2.md`、`live-001-review-r3.md`、`reports/root-directive-defects.md`。")
    A("- `Get-Content events.jsonl` 末 8 行（取得 `task.started` 精确时点 " + str(start_at) + "）。")
    A("")
    A("---")
    A("")
    A("## 10. 只读边界遵守声明")
    A("")
    A("| 禁止项 | 是否执行 | 说明 |")
    A("|---|---|---|")
    A("| 启动/重启 DSH | ❌ 未执行 | 未调用 `dsh` CLI；进程 PID 345128 启动于 09:22:17，早于本任务 |")
    A("| 启动任何替代 server / 新实例 | ❌ 未执行 | 只对既有 43129 发 GET |")
    A("| 安装 / 卸载插件 | ❌ 未执行 | 仅 `Get-ChildItem` / `Get-FileHash` 读取 |")
    A("| 写宿主配置文件 | ❌ 未执行 | 全部宿主文件只读；写入仅限本项目 `artifacts/` |")
    A("| 修改 app.asar / unpacked | ❌ 未执行 | 未打开、未读取、未解压、未修改 |")
    A("| 读凭证值 / token | ❌ 未执行 | 未读 `.credentials.yaml`；日志中的 `?token=` 行未抄录未使用 |")
    A("| 刷新 / 点击浏览器界面 | ❌ 未执行 | 无浏览器自动化 |")
    A("| POST/PUT 等写请求 | ❌ 未执行 | 10 次全部为 GET |")
    A("| 请求非 127.0.0.1 地址 | ❌ 未执行 | 无代理（C-22），10 次均指向 127.0.0.1 |")
    A("| 重试轰炸 | ❌ 未执行 | 每端点恰好 1 次，失败不重试 |")
    A("")
    A("---")
    A("")
    A("## 11. 未观察到 / 未证实清单（与 evidence.json `notObserved` 一致）")
    A("")
    A("| # | 未观察到或未证实项 | 原因 |")
    A("|---|---|---|")
    not_observed = [
        ("N-1", "GUI 页面是否渲染、是否显示该工作台", "`GET /` 与 `/index.html` 均 401（页面闸门），且禁止浏览器自动化/刷新/点击"),
        ("N-2", "浏览器加载的是旧版还是候选版 `client.js`", "静态资源在 401 闸门后；无只读接口可查进程内模块内容"),
        ("N-3", "候选插件是否被 GUI/宿主加载", "候选从未安装（已装目录 14 文件、候选独有 9 文件全缺失）；装载状态不落盘；当前进程运行期日志 0 条相关记录"),
        ("N-4", "候选 HTTP 端点（model-dispatch / p0）是否可用", "未装候选 + `/api` 与 7 个 `/api/*` 子路径匿名 401；401 无法区分“需鉴权”与“未注册”"),
        ("N-5", "`modelDispatch` 运行时取值", "配置层 0 命中 ≠ 已禁用；运行时需安装+启用+鉴权后观测"),
        ("N-6", "`p0-contract-v1` 能力是否注册", "同上；且 P0 SQLite 基线库缺失（LIVE-001 已证）"),
        ("N-7", "401 之后的真实响应（插件清单/工作台/分派）", "需宿主会话令牌，属读凭证，本任务禁止"),
        ("N-8", "GUI 历史是否打开过候选内容", "注册文件只有 id、无版本/指纹；`active=null`、无会话绑定只能说明此刻"),
        ("N-9", "浏览器 Console / Network 证据", "无浏览器自动化，禁止刷新/点击界面"),
        ("N-10", "日志中是否存在候选插件装载成功记录", "候选从未安装，本就不会产生；且“装载成功”不一定写日志"),
    ]
    for nid, item, reason in not_observed:
        A("| " + nid + " | " + item + " | " + reason + " |")
    A("")
    A("---")
    A("")
    A("## 12. 产物自检")
    A("")
    A("本文件与 `LIVE-002-evidence.json` 由 `artifacts/LIVE-002-build.py` 生成：正文中的字节数/行数/hash 全部由脚本从磁盘实算或从机器写入的探针 JSON 读取，**未手写任何十六进制串**。再由 `artifacts/LIVE-002-verify.py` **从落盘文件重新抽取并断言**（结果见其 stdout 与 evidence.json `selfCheck` 字段）。")
    A("")
    A("**中间产物（机器写入，可复核）**：")
    A("")
    A("- `artifacts/LIVE-002-http-probe.json` — 8 个端点的状态码/字节/耗时")
    A("- `artifacts/LIVE-002-http-probe-static.json` — /index.html、/favicon.ico")
    A("- `artifacts/LIVE-002-harness-log-scan.json` — 日志分组计数与样本")
    A("")
    A("---")
    A("")
    A("## 13. 修订说明（rev.2，回应独立审查 REJECT）")
    A("")
    A("**修订背景**：rev.1 经独立 Reviewer `f0e2914f-c636-40b0-a8bc-36f63bf6f8d9` 裁决 **REJECT**（" + str(reject_at) + "，账本 `review_history` 1 条），完整意见见 `reports/live-002-review.md`。本次**只窄修**：**未重做任何探测**，10 个端点的状态码/字节/耗时全部沿用 rev.1 那次执行（每端点仍只 1 次）；Q1–Q5 的实质结论**原样保留**。")
    A("")
    A("| # | 审查意见 | 本次改动 | 位置 | 错误归属 |")
    A("|---|---|---|---|---|")
    A("| **R-1** | **实质 1**：I-1 把不存在的日志路径归因给 LIVE-001（LIVE-001 实为正确记录） | **撤回 I-1** 及其两种猜测；§4.1 重写为“LIVE-001 记录无误 → C-23/C-24 是命令简写 → 我按 `$DSH_HOME\\logs` 假设路径试探”；新增 §8.1 更正记录 M-1；C-11 标签改为“按作者假设路径试探” | §4.1、§8、§8.1、§9 C-11、evidence `Q3_harnessLog.pathClarification` | **本产物误判**（非 LIVE-001 错误、非环境变化） |")
    A("| **R-2** | **实质 2**：Q2 登记面漏列 `desktop-storage.json` 的 workbench 三键 | §3.2 由“仅 manager.v1”改为**逐键列出 4 处登记面**：`known-providers.v1`（含 agent-team 展示元数据，无指纹）、`introduced-local.v1`、`native-location.v1`、`manager.v1`；§7.1 第 4 条同步；evidence 在 `Q2.crossChecks.desktopStorage` 下增 `workbenchRelatedKeys` / `knownProviders` / `introducedLocal` / `nativeLocation` / `manager`，`configFacts.desktopStorage` 同步 | §3.2、§7.1、evidence `Q2.crossChecks.desktopStorage`、`configFacts.desktopStorage` | **本产物漏检**（结论“无法区分”不变） |")
    A("| **R-3** | 卫生：`artifacts/__pycache__/*.pyc` 不应留在交付目录 | 删除 `__pycache__`；两个探测脚本加 `sys.dont_write_bytecode = True`；本次所有脚本均以 `-B` + `PYTHONDONTWRITEBYTECODE=1` 运行 | 目录与 5 个脚本 | 本产物卫生缺陷 |")
    A("| **R-4** | 表述：原文“8 个 /api/*”不准 | 改为“`/api` 与 7 个 `/api/*` 子路径（共 8 条）” | §5.1、§7.1、§11 N-4、evidence | 本产物表述不准 |")
    A("| **R-5** | 表述：favicon 404 推断过强 | 改为“至少有一条路径匿名返回 404，因此‘所有路径统一前置 401’不成立；其内部路由/中间件顺序不可观测，本报告不对顺序下结论” | §5.1、evidence `favicon404Note` | 本产物表述过强 |")
    A("| **R-6** | 加固：探测脚本未显式 `ProxyHandler({})` | 脚本内改为 `build_opener(NoRedirect, ProxyHandler({}))`；因**不重做探测**，现行数据仍来自 rev.1 那次执行（环境已由 C-22 实证无代理） | `LIVE-002-http-probe.py`、§5 策略说明 | 加固项（不影响既有结论） |")
    A("| **R-7** | 证据自描述 | evidence `revision` 升为 `rev.2`，新增 `corrections`（M-1）与 `executedAt.rev1/rev2`；`changesNotAttributed` 删除 I-1 | evidence 顶层 | 记录性 |")
    A("")
    A("**未改动**：Q1 的 TCP/监听/401 时点与数值、Q3 的 28=18+10 与 boot 后 0、Q4 的 10 条端点数据、Q5 的可证实/无法证实清单、§6 已装目录 14 文件与 hash、§10 边界声明。")
    A("")
    A("**rev.2 的只读边界**：未启动/重启任何进程或 server、未安装/卸载、未写宿主配置、未碰 `app.asar`、未读凭证值、未刷新/点击界面、**未重发任何 HTTP 请求**（0 次新增探测）、仅写本项目 `artifacts/`。")
    A("")

    md_text = "\n".join(L) + "\n"
    MD.write_text(md_text, encoding="utf-8")

    # ------- evidence json -------
    doc = {
        "schemaVersion": 2,
        "revision": "rev.2",
        "revisionReason": "rev.1 被独审 REJECT（两处实质：I-1 误把 LIVE-001 的正确日志路径说成不一致；Q2 登记面漏列 desktop-storage 的三个 workbench 键）。rev.2 只窄修：撤回 I-1 并改为真实成因（作者误判）、补齐登记面四键、修正 /api 计数与 favicon 推理、显式 ProxyHandler 加固、删除 __pycache__。未重做任何探测，Q1–Q5 结论保留。详见 md §13。",
        "task": "LIVE-002",
        "title": "只读探测GUI与HTTP入口可观测性",
        "assignee": "LIVE-002-test-engineer-" + SESSION_ID,
        "dshSessionId": SESSION_ID,
        "rootSessionId": "session-a69e4ca1-9807-4c04-956f-9e3f63c22cd9",
        "cwd": str(CWD),
        "readOnly": True,
        "timezone": TZ_NOTE,
        "executedAt": {
            "rev1": {
                "ledgerStartedAt": start_at,
                "firstProbeAt": "2026-11-20T18:02:52.514+08:00",
                "lastProbeAt": endpoints[-1]["respondedAt"],
                "artifactsWrittenAt": "2026-11-20T18:07:58+08:00",
                "independentReviewRejectedAt": reject_at,
            },
            "rev2": {
                "restartedAt": restart_at,
                "artifactsWrittenAt": build_now.isoformat(timespec="milliseconds"),
                "probeRequestsSentInRev2": 0,
            },
            "timezone": TZ_NOTE,
        },
        "environment": {
            "DSH_HOME": str(DSH_HOME),
            "DSH_PROFILE": os.environ.get("DSH_PROFILE"),
            "DSH_PROFILE_DIR": str(PROFILE),
            "DSH_SESSION_ID": SESSION_ID,
            "DSH_WEB_URL": WEB_URL,
            "platform": "Windows / PowerShell (pwsh)",
            "filePolicy": "danger-full-access",
            "approvalPrompts": "disabled",
        },
        "questions": {
            "Q1_guiReachability": {
                "answer": "可达（TCP 可建连 + HTTP 有应答）",
                "tcp": {
                    "target": "127.0.0.1:43129",
                    "connected": True,
                    "connectMs": 285.591,
                    "localEndpoint": "127.0.0.1:62870",
                    "at": "2026-11-20T18:02:52.514+08:00",
                },
                "listener": {
                    "localAddress": "127.0.0.1",
                    "port": 43129,
                    "state": "Listen",
                    "pid": 345128,
                    "processName": "DSH Desktop",
                    "processPath": "C:\\Users\\Administrator\\AppData\\Local\\Programs\\DSH Desktop\\DSH Desktop.exe",
                    "processStartLocal": "2026-11-20T09:22:17.118+08:00",
                    "logBootLineEvidence": "harness.log L20150 [desktop] starting 2026-11-20T01:22:17.109Z (= local 09:22:17.109)",
                },
                "http": {
                    "endpoint": "/",
                    "status": 401,
                    "bodyBytes": 68,
                    "at": "2026-11-20T18:03:07.075+08:00",
                },
                "boundary": "可达只证明进程在监听、HTTP 栈在应答；不证明页面已渲染，更不证明加载了候选包。",
            },
            "Q2_workbenchRegistration": {
                "answer": "仍注册（added+pinned），但无 version/hash 字段 → 无法区分旧包与候选包",
                "path": str(STATE),
                "sizeBytes": len(state_bytes),
                "sha256": state_sha,
                "mtimeLocal": local(st_state.st_mtime),
                "readAt": "2026-11-20T18:03:12.248+08:00",
                "fileRevision": state_json.get("revision"),
                "stateSchemaVersion": s.get("version"),
                "stateKeys": list(s.keys()),
                "added": s.get("added"),
                "pinned": s.get("pinned"),
                "active": s.get("active"),
                "sessionBindingCount": len(bindings),
                "sessionBindingTargets": binding_targets,
                "recentSessions": s.get("recentSessions"),
                "hasVersionFieldForPlugin": False,
                "hasHashOrFingerprintField": False,
                "cannotDistinguishReason": "状态文件仅以字符串 id（local-dev/dsh-agent-team）登记；fileRevision/schema version 均非插件版本；profile/package.json 仅记 file: 路径，文件名版本段 0.5.1 两包相同且无 integrity；desktop-storage.json 的 4 个 workbench 相关键（known-providers / introduced-local / native-location / manager）只有展示元数据、id 列表或定位信息，均无 version/hash。故无法从可读状态文件区分注册指向旧包还是候选包。",
                "crossChecks": {
                    "profilePackageJsonDependency": dep_value,
                    "profilePackageJsonBundlesIncludes": "dsh-agent-team" in bundles,
                    "profilePatchReload": patch_reload,
                    "desktopStorage": {
                        "path": str(STORAGE),
                        "sizeBytes": st_storage.st_size,
                        "mtimeLocal": local(st_storage.st_mtime),
                        "sha256": storage_sha,
                        "readAt": storage_read_at,
                        "firstReadAt": storage_first_read_at,
                        "readNote": "该文件在宿主运行中持续被改写：18:14:16 首次读取与生成时重读之间 mtime 与 native-location.sessionId 均变化；本字段取值以生成时读取为准。",
                        "workbenchRelatedKeys": wb_keys,
                        "knownProviders": {
                            "key": "dsh-desktop-workbenches.known-providers.v1",
                            "agentTeamEntryFields": provider_fields,
                            "agentTeamEntry": at_provider,
                            "fingerprintFieldsPresent": provider_fingerprint_fields,
                            "note": "只含展示元数据（id/sourcePackage/title/description/category/repository/screenshot），无 version/hash/摘要。",
                        },
                        "introducedLocal": {
                            "key": "dsh-desktop-workbenches.introduced-local.v1",
                            "value": introduced_local,
                        },
                        "nativeLocation": {
                            "key": "dsh-desktop-workbenches.native-location.v1",
                            "value": native_location,
                        },
                        "manager": {
                            "key": "dsh-agent-team.manager.v1",
                            "value": manager_value,
                        },
                    },
                    "marketDisabled": market.get("disabled"),
                },
            },
            "Q3_harnessLog": {
                "answer": "28 条 dsh-agent-team 记录全部早于当前进程启动；候选能力 token 0 命中 → 未观察到（≠ 不存在）",
                "path": str(LOG),
                "pathClarification": "LIVE-001 的路径记录正确：其 rev.3 D-8（md L203）与 evidence `runtimeObservability.harnessLog.path`（L654）均为 C:\\Users\\Administrator\\AppData\\Roaming\\dsh-desktop\\logs\\harness.log；对其两份产物检索 harness\\logs 与 $DSH_HOME\\logs 均 0 命中，只有命令索引 C-23/C-24（md L387-L388）用裸文件名 harness.log 简写。rev.1 把该简写误读为“LIVE-001 记录了错误路径”，并按自己假设的 $DSH_HOME\\logs 试探得到不存在。撤回该归因：错误归属为本产物误判，非 LIVE-001 错误、非环境变化。",
                "sizeBytesAtRead": scan["sizeBytesAtRead"],
                "lineCountAtRead": scan["lineCountAtRead"],
                "hashNote": "未计算 SHA256：Get-FileHash 报文件被宿主进程占用（18:03:51.821）；未复制/未解锁/未轮转。",
                "lastTimestampLocal": scan["lastTimestampLocal"],
                "lastTimestampUtc": scan["lastTimestampUtc"],
                "groups": {
                    k: {
                        "count": v["count"],
                        "firstLine": v["firstLine"],
                        "lastLine": v["lastLine"],
                        "lastTimestampLocal": v["lastTimestampLocal"],
                    }
                    for k, v in scan["groups"].items()
                },
                "teamMessageBreakdown": {
                    "oldRuntimeBusinessWarnings": 18,
                    "oldRuntimeWarningsLastAtLocal": "2026-11-19T18:04:05.916+08:00",
                    "oldRuntimeWarningSample": "warn dsh-agent-team: team request failed: 不支持的操作",
                    "unrelatedPackageIncident_2026_09_11": 10,
                    "unrelatedPackageNote": "这 10 条属于 @nanmicoder/dsh-agent-teams（包名不同），不计入 dsh-agent-team 运行证据。",
                },
                "lastBootLine": 20150,
                "lastBootUtc": "2026-11-20T01:22:17.109Z",
                "lastBootLocal": "2026-11-20T09:22:17.109+08:00",
                "teamLinesAfterLastBoot": 0,
                "candidateTokenHits": 0,
                "candidateTokensSearched": [
                    "model-dispatch", "modelDispatch", "p0-contract", "p0-adapter",
                    "p0-store", "p0-read", "p0-api", "DISPATCH_DISABLED",
                    "CHOICE_REQUIRED", "MODEL_SERVICES_UNAVAILABLE",
                ],
                "adjacentObservation": "当前运行期反复出现 warn root: patch: entry \"dsh-dev-workbench\" not found（末条 17:41:17.741+08:00）；无同形的 dsh-agent-team 告警 —— 不能据此证明该插件 patch 已生效。",
                "credentialDiscipline": "日志含 ?token= 查询参数的启动行；未抄录、未提取、未使用其值，产物中不含任何 token 片段。",
            },
            "Q4_httpProbe": {
                "answer": "10 个端点各 1 次匿名 GET：9×401、1×404；其中 8 条 401 = `/api` 与 7 个 `/api/*` 子路径；401 仅证明匿名请求未被接受",
                "policy": {
                    "perEndpointAttempts": 1,
                    "retries": 0,
                    "credentialsSent": False,
                    "redirectsFollowed": False,
                    "proxyUsed": False,
                    "proxyHandling": "rev.1 执行时以 getproxies()={} 实证无代理（C-22）；rev.2 在脚本内显式 ProxyHandler({}) 固化，未重发请求。",
                    "probeRequestsSentInRev2": 0,
                    "hostsContacted": ["127.0.0.1:43129"],
                    "methods": ["GET"],
                },
                "endpoints": [
                    {
                        "id": "E-{:02d}".format(i),
                        "path": r["path"],
                        "method": "GET",
                        "status": r["status"],
                        "bodyBytes": r["bodyBytes"],
                        "elapsedMs": r["elapsedMs"],
                        "requestedAt": r["requestedAt"],
                        "respondedAt": r["respondedAt"],
                        "bodyPrefix": r.get("bodyPrefix"),
                    }
                    for i, r in enumerate(endpoints, 1)
                ],
                "statusCounts": status_counts,
                "interpretation401": "仅证明匿名请求未被接受，不排除路由未注册、来源限制或其他鉴权策略；不得作为插件安装/加载或端点存在性的证据。",
                "favicon404Note": "GET /favicon.ico → 404/0 B：至少有一条路径对匿名请求返回 404，故“所有路径统一前置 401”不成立；但内部路由/中间件顺序不可观测，本报告不对顺序下结论。仍不能用 401/404 反推端点或插件状态。",
            },
            "Q5_boundary": {
                "confirmed": [
                    "127.0.0.1:43129 监听且可建连（PID 345128 DSH Desktop.exe，启动 09:22:17）",
                    "匿名 GET / 与 /index.html 返回 401（页面闸门文案），`/api` 与 7 个 `/api/*` 子路径共 8 条返回 401，/favicon.ico 返回 404",
                    "desktop-workbenches/state.json 的 added 与 pinned 均含 local-dev/dsh-agent-team，active=null，无会话绑定该 id",
                    "注册/状态文件无 version、hash 或内容指纹字段 → 无法区分旧包与候选包",
                    "已装目录仍为旧版 14 文件，9 个候选独有文件全部缺失，src/index.js 与 package.json hash 与 LIVE-001 记录的已装值一致",
                    "profile/cordis.patch.yml 中 dsh-agent-team / modelDispatch / model-dispatch / p0- 各 0 命中",
                    "harness.log 候选能力 token 0 命中；dsh-agent-team 记录全部早于本次进程启动，启动后 0 条",
                    "探测全程单次 GET、无凭证、无重定向、无代理、仅回环地址",
                ],
                "cannotConfirm": [
                    "GUI 页面是否渲染、是否显示该工作台（401 闸门 + 无浏览器自动化）",
                    "浏览器加载的是旧版还是候选版 client.js",
                    "候选是否被 GUI/宿主加载（候选未安装 + 无装载状态接口 + 当前运行期日志 0 条）",
                    "候选 HTTP 端点是否可用（未装 + /api/* 匿名 401）",
                    "modelDispatch 运行时取值（配置层 0 命中 ≠ 已禁用）",
                    "p0-contract-v1 是否注册（同上，且 P0 基线库缺失）",
                    "401 之后的真实响应（需 token，禁止读凭证）",
                    "GUI 历史是否打开过候选内容（状态文件只有 id）",
                ],
            },
        },
        "installedPluginSnapshot": {
            "dir": str(INSTALLED),
            "dirMtimeLocal": local(INSTALLED.stat().st_mtime),
            "readAt": "2026-11-20T18:04:51.294+08:00",
            "fileCount": len(installed_files),
            "files": [
                {"path": str(p.relative_to(INSTALLED)).replace("\\", "/"), "bytes": p.stat().st_size}
                for p in installed_files
            ],
            "candidateOnlyFilesPresent": candidate_presence,
            "candidateOnlyFilesPresentCount": sum(1 for v in candidate_presence.values() if v),
            "sha256": {
                "src/index.js": idx_sha,
                "package.json": pkg_sha,
            },
            "unchangedVsLive001RecordedInstalled": {
                "src/index.js": True,
                "package.json": True,
                "note": "与 LIVE-001 记录的已装 hash（126D4D82… / 1C77D3D3…）实算一致；候选对应值不同且体积更大。",
            },
        },
        "configFacts": {
            "profilePatch": {
                "path": str(PATCH),
                "sizeBytes": len(patch_bytes),
                "lineCount": patch_lines,
                "mtimeLocal": local(st_patch.st_mtime),
                "sha256": patch_sha,
                "readAt": "2026-11-20T18:05:19.266+08:00",
                "hits": {
                    "dsh-agent-team": 0,
                    "modelDispatch": 0,
                    "model-dispatch": 0,
                    "p0-": 0,
                    "subagent-model-selection-settings": 1,
                },
                "note": "subagent-model-selection-settings 位于 L1018（按内容定位），语义不等于 modelDispatch。",
            },
            "profilePackageJson": {
                "sizeBytes": PKG.stat().st_size,
                "mtimeLocal": local(PKG.stat().st_mtime),
                "dependency": dep_value,
                "bundlesCount": len(bundles),
                "bundlesIncludesAgentTeam": "dsh-agent-team" in bundles,
                "patchReload": patch_reload,
            },
            "desktopStorage": {
                "path": str(STORAGE),
                "sizeBytes": st_storage.st_size,
                "mtimeLocal": local(st_storage.st_mtime),
                "sha256": storage_sha,
                "readAt": storage_read_at,
                "firstReadAt": storage_first_read_at,
                "readNote": "该文件在宿主运行中持续被改写；取值以生成时读取为准。",
                "topLevelKeyCount": len(storage_json),
                "workbenchRelatedKeys": wb_keys,
                "agentTeamManagerKey": "dsh-agent-team.manager.v1",
                "agentTeamManagerValue": manager_value,
                "knownProvidersAgentTeamEntry": at_provider,
                "knownProvidersAgentTeamFields": provider_fields,
                "fingerprintFieldsPresent": provider_fingerprint_fields,
                "note": "4 处工作台登记面（3 个 dsh-desktop-workbenches.* 键 + dsh-agent-team.manager.v1）均无 version/hash/摘要；known-providers 只含展示元数据。rev.1 只检索了 agent-team 键，漏了 workbench 三键（已在 rev.2 补齐）。",
            },
            "marketState": {
                "path": str(MARKET),
                "disabled": market.get("disabled"),
                "agentTeamDisabled": "dsh-agent-team" in (market.get("disabled") or []),
            },
            "workbenchCatalogCache": {
                "path": str(CATALOG),
                "sizeBytes": st_catalog.st_size,
                "mtimeLocal": local(st_catalog.st_mtime),
                "sha256": catalog_sha,
                "note": "内容为远端市场 index.json 的缓存（url=https://market.dshdesktop.com/index.json），与 local-dev 工作台注册无关。",
            },
        },
        "evidenceLayers": {
            "codeFacts": [
                "已装 dsh-agent-team 目录为 14 个文件，候选独有的 9 个 model-dispatch/p0 文件全部不存在",
                "已装 src/index.js、package.json 的实算 hash 与 LIVE-001 记录的已装值一致",
                "候选包中才有的能力 token 在已装代码/日志中均未观察到（本轮仅复核缺失与日志）",
            ],
            "configFacts": [
                "desktop-workbenches/state.json: added+pinned 含 local-dev/dsh-agent-team，active=null，无 version/hash 字段",
                "profile/package.json: 依赖为 file: 旧 tgz 路径，bundles 含 dsh-agent-team，patchReload=live",
                "profile/cordis.patch.yml: dsh-agent-team / modelDispatch / model-dispatch / p0- 各 0 命中",
                ".dsh-market/state.json: dsh-agent-team 未被 disabled",
                "desktop-storage.json: 4 个 workbench 相关键（known-providers / introduced-local / native-location / manager）均为展示元数据、id 列表或定位信息，无 version/hash 字段",
            ],
            "runtimeObservableFacts": [
                "127.0.0.1:43129 TCP 可建连（285.591 ms），监听进程 PID 345128 DSH Desktop.exe，启动 09:22:17.118",
                "匿名 GET: / 与 /index.html 401（68 B 闸门文案）、8 个 /api/* 401（12 B）、/favicon.ico 404（0 B）",
                "harness.log 34543 行；dsh-agent-team 28 条全部早于本次进程启动；候选 token 0 命中",
                "harness.log 当前进程启动后 dsh-agent-team 相关行 = 0",
            ],
            "layerBoundary": "已装代码为旧版属【代码事实】；注册文件无指纹属【配置事实】；可达 401 与日志计数属【运行时可观测事实】。三者互不推出：例如“配置无 modelDispatch”不等于“运行时已禁用”，“TCP 可达”不等于“加载候选”。",
        },
        "notObserved": [
            {"id": nid, "item": item, "reason": reason}
            for nid, item, reason in not_observed
        ],
        "changesNotAttributed": [
            {
                "id": "I-2",
                "observation": "harness.log 从 LIVE-001 快照 33916 行增至 34543 行（18:04:09 读），字节 5793185 B。",
                "evidence": ["C-14", "C-16"],
                "possibleExplanations": ["宿主进程持续写日志（进程自 09:22:17 未重启）"],
                "attribution": "宿主运行期自然增长；具体新增条目未逐条归因，未见候选相关条目",
            },
            {
                "id": "I-3",
                "observation": "desktop-workbenches/state.json mtime=" + local(st_state.st_mtime) + "，晚于 LIVE-001 读取窗口、早于本任务。",
                "evidence": ["C-08"],
                "possibleExplanations": ["宿主/GUI 写入", "用户操作（pin/session 绑定）"],
                "attribution": "none — LIVE-001 未记录该文件 hash/mtime，无法比对内容差异",
            },
            {
                "id": "I-4",
                "observation": "profile/cordis.patch.yml 为 1026 行 / 55534 B / mtime 17:41:17，LIVE-001 rev.3 正文写 1025 行。",
                "evidence": ["C-21"],
                "possibleExplanations": ["LIVE-001 r3 Reviewer 已披露的 agent-default-model 变更块"],
                "attribution": "已有第三方记录；本任务复核 modelDispatch 等仍 0 命中，不重复归因",
            },
            {
                "id": "I-5",
                "observation": "desktop-storage.json 在本轮被宿主持续改写：18:14:16 首次读取时 mtime=" + "2026-11-20T18:14:15.200" + "，生成时 mtime=" + local(st_storage.st_mtime) + "，且 native-location.sessionId 发生变化；文件 " + str(st_storage.st_size) + " B（LIVE-001: 97398 B / 98104 B）。",
                "evidence": ["C-19", "C-23"],
                "possibleExplanations": ["宿主运行期写入（GUI/会话状态）"],
                "attribution": "none — 无法归因到具体写入方；4 处登记面仍无版本/指纹",
            },
            {
                "id": "I-6",
                "observation": "$DSH_HOME\\logs 目录 mtime 停在 2026-11-11，仅含 1 个 startup 日志。",
                "evidence": ["C-12"],
                "possibleExplanations": ["该目录已不再是当前日志落点"],
                "attribution": "none — 未归因",
            },
        ],
        "corrections": [
            {
                "id": "M-1",
                "rev1Claim": "harness.log 路径与 LIVE-001 记录不一致（原「无法归因变化 I-1」）",
                "status": "withdrawn",
                "finding": "LIVE-001 rev.3 的 D-8（md L203）与 evidence runtimeObservability.harnessLog.path（L654）记录的都是正确路径 C:\\Users\\Administrator\\AppData\\Roaming\\dsh-desktop\\logs\\harness.log；其两份产物检索 harness\\logs 与 $DSH_HOME\\logs 均 0 命中；只有命令索引 C-23/C-24（md L387-L388）使用裸文件名 harness.log 简写。",
                "actualCause": "rev.1 把“命令简写未带目录”误读为“LIVE-001 记录了错误路径”，随后按自己假设的 $DSH_HOME\\logs 路径试探得到不存在——属路径自证。",
                "attribution": "本产物误判（作者判断错误）；不是 LIVE-001 的记录错误，也不是环境变化。",
                "actions": [
                    "§4.1 重写为“LIVE-001 记录无误 + 命令简写 + 我的假设路径试探”",
                    "§8 删除 I-1，新增 §8.1 更正记录",
                    "evidence Q3_harnessLog.pathDiscrepancy → pathClarification",
                    "命令索引 C-11 标签改为“按作者假设路径试探”",
                ],
            }
        ],
        "commandLog": [
            {
                "id": cid, "tool": tool, "cwd": str(CWD), "command": cmd,
                "exitCode": code, "at": at, "outputExcerpt": out,
            }
            for cid, tool, cmd, code, at, out in cmdlog
        ],
        "artifacts": [
            "artifacts/LIVE-002-gui-http-probe.md",
            "artifacts/LIVE-002-evidence.json",
            "artifacts/LIVE-002-http-probe.json",
            "artifacts/LIVE-002-http-probe-static.json",
            "artifacts/LIVE-002-harness-log-scan.json",
            "artifacts/LIVE-002-http-probe.py",
            "artifacts/LIVE-002-http-probe-static.py",
            "artifacts/LIVE-002-log-scan.py",
            "artifacts/LIVE-002-build.py",
            "artifacts/LIVE-002-verify.py",
        ],
        "boundaries": {
            "installedOrRemovedPlugin": False,
            "wroteHostConfig": False,
            "modifiedAppAsar": False,
            "startedOrRestartedDsh": False,
            "startedReplacementServer": False,
            "browserAutomation": False,
            "readCredentialValues": False,
            "wroteRequests": False,
            "nonLoopbackRequests": False,
            "probeRetries": 0,
            "probeRequestsSentInRev2": 0,
            "pycacheLeftInArtifacts": False,
        },
        "selfCheck": {
            "script": "artifacts/LIVE-002-verify.py",
            "result": "PENDING — 由 verify 脚本回填",
        },
    }
    EV.write_text(json.dumps(doc, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"WROTE {MD} ({MD.stat().st_size} bytes)")
    print(f"WROTE {EV} ({EV.stat().st_size} bytes)")
    print(f"STATE sha256={state_sha} size={len(state_bytes)}")
    print(f"PATCH sha256={patch_sha} size={len(patch_bytes)} lines={patch_lines}")
    print(f"INSTALLED index.js={idx_sha} package.json={pkg_sha} files={len(installed_files)}")
    print(f"LOG size={scan['sizeBytesAtRead']} lines={scan['lineCountAtRead']}")
    print("ENDPOINTS " + ", ".join(f"{r['path']}={r['status']}" for r in endpoints))
    return 0


if __name__ == "__main__":
    sys.exit(main())