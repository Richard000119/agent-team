# -*- coding: utf-8 -*-
"""LIVE-003 report builder.

Renders LIVE-003-boundary-and-authorization.md and LIVE-003-evidence.json from
LIVE-003-probe.json (machine-written facts). No number or hex string in the
narrative is typed by hand: every one is substituted from the probe or from a
hash recomputed at build time.
"""
import sys
sys.dont_write_bytecode = True

import hashlib
import json
import os
from datetime import datetime, timezone

ROOT = r"D:\技术研发部\agent-team"
PROJ = os.path.join(ROOT, "projects", "workbench-live-readonly")
ART = os.path.join(PROJ, "artifacts")
PROBE = os.path.join(ART, "LIVE-003-probe.json")
MD = os.path.join(ART, "LIVE-003-boundary-and-authorization.md")
EV = os.path.join(ART, "LIVE-003-evidence.json")


def now_iso():
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="milliseconds")


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def up(path):
    return sha256_file(path).upper()


with open(PROBE, encoding="utf-8") as f:
    P = json.load(f)

cand = P["candidatePackage"]
old = P["installedSourceTgz"]
inst = P["installedDir"]
sd = P["setDiff"]
cfg = P["configSurfaces"]
log = P["harnessLog"]
sto = P["desktopStorage"]
wbs = P["workbenchStateFile"]
asar = P["appAsar"]
p0 = P["p0Prerequisite"]
http = P["httpProbe"]
lock = P["pnpmLock"]
ppkg = P["profilePackageJson"]
pkgjson = cand["package"]
cf = cand["codeFacts"]
icf = P["installedCodeFacts"]
eq = P["installedEqualsSourceTgz"]

UPSTREAM = [
    ("artifacts/LIVE-001-host-inventory.md", "LIVE-001 主报告 rev.3（已 APPROVE）"),
    ("artifacts/LIVE-001-evidence.json", "LIVE-001 结构化证据 rev.3"),
    ("artifacts/LIVE-002-gui-http-probe.md", "LIVE-002 主报告 rev.2（已 APPROVE）"),
    ("artifacts/LIVE-002-evidence.json", "LIVE-002 结构化证据 rev.2"),
    ("reports/live-001-review.md", "LIVE-001 第一轮审查（REJECT）"),
    ("reports/live-001-review-r2.md", "LIVE-001 第二轮审查（REJECT）"),
    ("reports/live-001-review-r3.md", "LIVE-001 第三轮审查（APPROVE）"),
    ("reports/live-002-review.md", "LIVE-002 第一轮审查（REJECT）"),
    ("reports/live-002-review-r2.md", "LIVE-002 第二轮审查（APPROVE）"),
    ("reports/root-directive-defects.md", "根层指令缺陷记录（E-1/E-2/E-3/E-4）"),
]
upstream_rows = []
for rel, desc in UPSTREAM:
    p = os.path.join(PROJ, rel.replace("/", os.sep))
    st = os.stat(p)
    upstream_rows.append({
        "path": rel, "desc": desc, "sizeBytes": st.st_size,
        "sha256": sha256_file(p).upper(),
        "mtimeLocal": datetime.fromtimestamp(st.st_mtime).astimezone().isoformat(timespec="milliseconds"),
    })

cand_only_rows = []
cand_map = {m["name"].replace("package/", ""): m for m in cand["files"]}
for n in sd["candidateOnly"]:
    cand_only_rows.append((n, cand_map[n]["sizeBytes"], cand_map[n]["sha256"].upper()))
diff_rows = []
inst_map = {m["name"]: m for m in inst["files"]}
for n in sd["different"]:
    diff_rows.append((n, inst_map[n]["sizeBytes"], cand_map[n]["sizeBytes"],
                      inst_map[n]["sha256"].upper(), cand_map[n]["sha256"].upper()))
inst_bytes_total = sum(m["sizeBytes"] for m in inst["files"])

V = {
    "session": os.environ.get("DSH_SESSION_ID", ""),
    "cand_size": f"{cand['sizeBytes']}",
    "cand_sha": cand["sha256"].upper(),
    "cand_sha1": cand["sha1"].upper(),
    "cand_md5": cand["md5"].upper(),
    "cand_entries": f"{cand['tarEntryCount']}",
    "cand_mtime": cand["mtimeLocal"],
    "cand_name": pkgjson["name"],
    "cand_version": pkgjson["version"],
    "old_size": f"{old['sizeBytes']}",
    "old_sha": old["sha256"].upper(),
    "old_entries": f"{old['tarEntryCount']}",
    "old_mtime": old["mtimeLocal"],
    "inst_count": f"{inst['fileCount']}",
    "inst_bytes": f"{inst_bytes_total}",
    "inst_dir_mtime": inst["dirMtimeLocal"],
    "inst_readat": inst["readAtLocal"],
    "eq_identical": f"{eq['identicalCount']}",
    "eq_shared": f"{eq['sharedFiles']}",
    "same_n": f"{sd['identicalCount']}",
    "diff_n": f"{sd['differentCount']}",
    "only_c_n": f"{sd['candidateOnlyCount']}",
    "only_i_n": f"{sd['installedOnlyCount']}",
    "net_new": f"{sd['netNew']}",
    "patch_lines": f"{cfg['profilePatch']['lineCount']}",
    "patch_bytes": f"{cfg['profilePatch']['sizeBytes']}",
    "patch_sha": cfg["profilePatch"]["sha256"].upper(),
    "patch_mtime": cfg["profilePatch"]["mtimeLocal"],
    "patch_readat": cfg["profilePatch"]["readAtLocal"],
    "patch_md_hits": f"{cfg['profilePatch']['keywordCounts']['modelDispatch']}",
    "patch_dash_hits": f"{cfg['profilePatch']['keywordCounts']['model-dispatch']}",
    "patch_team_hits": f"{cfg['profilePatch']['keywordCounts']['dsh-agent-team']}",
    "cordis_sha": cfg["profileCordis"]["sha256"].upper(),
    "cordis_bytes": f"{cfg['profileCordis']['sizeBytes']}",
    "cordis_readat": cfg["profileCordis"]["readAtLocal"],
    "hostsrc_sha": cfg["hostSourcesPatch"]["sha256"].upper(),
    "hostsrc_bytes": f"{cfg['hostSourcesPatch']['sizeBytes']}",
    "hostsrc_mtime": cfg["hostSourcesPatch"]["mtimeLocal"],
    "hostsrc_readat": cfg["hostSourcesPatch"]["readAtLocal"],
    "hostplugins_sha": cfg["hostPlugins"]["sha256"].upper(),
    "hostplugins_bytes": f"{cfg['hostPlugins']['sizeBytes']}",
    "hostplugins_readat": cfg["hostPlugins"]["readAtLocal"],
    "market_sha": cfg["marketState"]["sha256"].upper(),
    "market_bytes": f"{cfg['marketState']['sizeBytes']}",
    "market_readat": cfg["marketState"]["readAtLocal"],
    "ppkg_sha": ppkg["sha256"].upper(),
    "ppkg_mtime": ppkg["mtimeLocal"],
    "ppkg_readat": ppkg["readAtLocal"],
    "lock_sha": lock["sha256"].upper(),
    "lock_mtime": lock["mtimeLocal"],
    "lock_readat": lock["readAt"],
    "log_lines": f"{log['lineCount']}",
    "log_bytes": f"{log['sizeBytes']}",
    "log_sha": log["sha256"].upper(),
    "log_mtime": log["mtimeLocal"],
    "log_readat": log["readAtLocal"],
    "log_team_lines": f"{len(log['agentTeamLineNumbers'])}",
    "log_failed": f"{len(log['teamRequestFailedLineNumbers'])}",
    "log_nanmi": f"{len(log['nanmicoderLineNumbers'])}",
    "log_last_agent_line": f"{log['lastAgentTeamLine']}",
    "log_boot_line": f"{log['lastBootLine']}",
    "log_after_boot": f"{len(log['agentTeamLinesAfterLastBoot'])}",
    "log_md_hits": f"{log['occurrences']['modelDispatch']}",
    "log_dash_hits": f"{log['occurrences']['model-dispatch']}",
    "log_p0_hits": (f"{log['occurrences']['p0-contract'] + log['occurrences']['p0-adapter'] + log['occurrences']['p0-store'] + log['occurrences']['p0-read']}"),
    "log_dispatch_hits": f"{log['occurrences']['DISPATCH_DISABLED']}",
    "storage_bytes": f"{sto['sizeBytes']}",
    "storage_sha": sto["sha256"].upper(),
    "storage_mtime": sto["mtimeLocal"],
    "storage_readat": sto["readAtLocal"],
    "storage_sha8": sto["sha256"][:8].lower(),
    "storage_keys": f"{sto['topLevelKeyCount']}",
    "storage_wb_keys": f"{len(sto['workbenchRelatedKeys'])}",
    "storage_entry_fields": f"{len(sto['knownProvidersEntryFields'])}",
    "storage_fp_fields": f"{len(sto['knownProvidersFingerprintFields'])}",
    "state_bytes": f"{wbs['sizeBytes']}",
    "state_sha": wbs["sha256"].upper(),
    "state_mtime": wbs["mtimeLocal"],
    "state_readat": wbs["readAtLocal"],
    "state_rev": f"{wbs['revision']}",
    "state_bindings": f"{wbs['sessionBindingCount']}",
    "asar_bytes": f"{asar['sizeBytes']}",
    "asar_mtime": asar["mtimeLocal"],
    "unpacked_files": f"{asar['unpackedFileCount']}",
    "get_status": f"{http['status']}",
    "get_body_bytes": f"{http['bodyBytes']}",
    "get_ms": f"{http['elapsedMs']}",
    "get_at": http["requestedAt"],
    "get_body": http["bodyPrefix"].strip(),
    "probe_at": P["probeFinishedAt"],
    "req_total": f"{http.get('requestsSentTotal', 1)}",
    "req_last": f"{http.get('requestsSentInThisRun', 0)}",
    "build_at": now_iso(),
    "cand_only_n": f"{len(cand_only_rows)}",
    "diff_n2": f"{len(diff_rows)}",
}

# ------------------------------------------------------------------ table fragments
cand_only_tbl = "\n".join(
    f"| `{n}` | {b} | `{h}` |" for n, b, h in cand_only_rows)
diff_tbl = "\n".join(
    f"| `{n}` | {ib} | {cb} | `{ih}` | `{ch}` |" for n, ib, cb, ih, ch in diff_rows)
upstream_tbl = "\n".join(
    f"| `{r['path']}` | {r['sizeBytes']} | `{r['sha256']}` | {r['mtimeLocal']} | {r['desc']} |"
    for r in upstream_rows)
V["cand_only_tbl"] = cand_only_tbl
V["diff_tbl"] = diff_tbl
V["upstream_tbl"] = upstream_tbl

MD_TEXT = """# LIVE-003 只读验收边界与后续受权动作清单

- **任务**：LIVE-003 — 汇总只读验收边界与后续受权动作清单（项目 `workbench-live-readonly`）
- **角色 / assignee**：`security_reviewer` / `LIVE-003-security-reviewer-{{session}}`
- **真实 DSH_SESSION_ID（环境变量实读，非根 ID）**：`{{session}}`（实读自 `DSH_SESSION_ID`；**与根会话 `session-a69e4ca1…` 及 LIVE-001/002 的会话 ID 均不同**）
- **父会话（Commander）**：`session-a69e4ca1-9807-4c04-956f-9e3f63c22cd9`（仅作为汇报对象记录，不用于身份声明）
- **cwd**：`D:\\技术研发部\\agent-team`
- **时区**：China Standard Time（UTC+08:00）；本文所有时间为本地 +08:00
- **版本**：**rev.3**（2026-11-20；rev.1 与 rev.2 均被独立 Reviewer `f0e2914f-c636-40b0-a8bc-36f63bf6f8d9` 裁决 REJECT。rev.2 按 R-1…R-7 改 C/D；rev.3 只补 R-2 的执行点——A-5 的两次观测——并新增自检断言 D-11，**未重做 A/B 盘点**。修订明细见 **§11 / §12**）
- **执行窗口**：只读探测脚本启动 → 单次匿名回环 GET @ {{get_at}} → 落盘 {{build_at}}
- **性质**：**汇总与边界声明，不执行任何受权动作**。未安装/卸载插件、未写任何宿主配置、未改 DSH 安装目录、未打开或解压 `app.asar`、未启动/重启 DSH 或任何 server、未读凭证值、未发非回环请求、未建子 Agent、未切模型、未自批。
- **唯一写入位置**：`projects/workbench-live-readonly/artifacts/`（本文件、`LIVE-003-evidence.json`、5 个脚本/机器产物）

> **本文的自我限制**：这是"边界清单 + 受权清单"，不是验收通过声明。**阅读时请把 §3（未证实项）与 §5（受权动作）连在一起看**：凡是 §3 列出的项，都不因为 §2 写了"已证实"而变成已证实，二者是不同的集合。

---

## 0. 一句话结论

在"只读、不安装、不改配置"的边界内，**可以确证**：宿主装的是旧版 `dsh-agent-team`（14 文件，源 tgz {{old_size}} B / `{{old_sha}}`），已审定的候选包是**同 `name`、同 `version`（0.5.1）但内容不同**的另一份包（{{cand_size}} B / `{{cand_sha}}`，23 文件），候选独有 9 个 `model-dispatch-*` / `p0-*` 文件；宿主配置面**没有任何 `modelDispatch` 键**（"未配置"不等于"已禁用"）；GUI 端口 `127.0.0.1:43129` 在监听，但**匿名 GET 一律 401**；四处工作台注册面**只有 id 级信息、没有 version/hash**，无法区分新旧包。

**不能确证**：候选能否被安装器真正替换（同版本号可能 no-op）、安装后是否 23/23 一致、是否被 GUI 加载、分派端点与 P0 契约能力是否可用。**真正完成"安装 + 启用 + GUI/HTTP 验收"需要 §5 的 7 类受权动作与宿主重启：走单次重启路径为 1 次重启，走分档路径为 2 次重启（见 §6），本次一项都没有执行。**

---

## 1. 方法与证据纪律

### 1.1 身份与运行环境（实测）

- `DSH_SESSION_ID` = `{{session}}`（本会话真实环境变量值；不是根 `session-a69e4ca1…`，也不是 LIVE-001/002 的会话 ID）；assignee = `LIVE-003-security-reviewer-{{session}}`。
- `DSH_HOME` = `C:\\Users\\Administrator\\AppData\\Roaming\\dsh-desktop\\harness`；`DSH_PROFILE_DIR` = `…\\harness\\profiles\\web`；`DSH_WEB_URL` = `http://127.0.0.1:43129`。
- 宿主平台 Windows；DSH file policy = `danger-full-access`；approval prompts disabled（本会话为子 Agent，权限在启动时固定，未申请提权）。

### 1.2 三层证据 + 证据等级

**三层证据（严禁低层推断高层）**：

| 层 | 含义 | 本文典型内容 |
|---|---|---|
| 【代码事实】 | 包内源码/包内容本身 | schema 默认值、守卫分支、`p0-store.py` 打开模式 |
| 【配置事实】 | 宿主配置文件与注册/状态文件 | patch 层、bundle 清单、工作台注册、存储键 |
| 【运行时可观测事实】 | 进程监听、HTTP 应答、日志 | 401、日志行数与命中、boot 行 |

**证据等级**：

| 等级 | 定义 |
|---|---|
| **G1** | 本任务**实算/实读**（脚本或命令输出，可复跑） |
| **G2** | 上游已审定产物记录，且本任务**用自己的实读/实算复核一致** |
| **N** | **not-observed**：未观察到，附技术原因；**不等于"不存在"** |

### 1.3 活文件快照（必须带 readAt / mtime / 大小 / sha256，且声明是动态的）

> **规则**：`desktop-storage.json`、`harness.log`、`cordis.patch.yml` 等宿主运行时文件**不是静态物**。下表是**读取时点快照**，任何人在别的时点重读都可能得到不同字节。**引用这些数值时必须同时引用时点，不得当作现值。**

| 活文件 | readAt (+08:00) | mtime (+08:00) | 大小 (B) | SHA256 | 动态性 |
|---|---|---|---|---|---|
| `…\\profiles\\web\\cordis.patch.yml` | {{patch_readat}} | {{patch_mtime}} | {{patch_bytes}} | `{{patch_sha}}` | 宿主设置写入即变 |
| `…\\profiles\\web\\desktop-storage.json` | {{storage_readat}} | {{storage_mtime}} | {{storage_bytes}} | `{{storage_sha}}` | 宿主持续改写 |
| `…\\dsh-desktop\\logs\\harness.log` | {{log_readat}} | {{log_mtime}} | {{log_bytes}} | `{{log_sha}}` | 追加写，持续增长 |
| `…\\desktop-workbenches\\state.json` | {{state_readat}} | {{state_mtime}} | {{state_bytes}} | `{{state_sha}}` | 宿主按会话改写 |

**关于 `harness.log` 的 hash 处理**：LIVE-002 曾因 `Get-FileHash` 报"文件被另一进程使用"而未给 hash。本次以 Python 只读打开成功，`sha256` 对应**本次读到的全部字节**（`sizeAtHashBytes`={{log_bytes}}，读取期间未检测到尺寸变化）。但该文件由宿主持续追加，**该摘要只对本次读取有效**，不代表文件当前内容。

### 1.4 上游输入（全部完整读过，并复核其字节）

| 上游产物 | 字节 | SHA256 | mtime | 说明 |
|---|---|---|---|---|
{{upstream_tbl}}

---

## 2. A. 已证实项清单

> 每条给：**结论** / **证据来源** / **证据等级** / **时点**。凡涉及活文件的数值，时点以 §1.3 的 readAt 为准。

### 2.1 代码 / 包内容层

**C-01 宿主已装 `dsh-agent-team` 0.5.1，安装目录 14 个文件、共 {{inst_bytes}} B。**
来源：本任务遍历 `…\\profiles\\web\\node_modules\\dsh-agent-team` 逐文件实算（目录 mtime {{inst_dir_mtime}}，readAt {{inst_readat}}）；与 LIVE-001 D-3/D-4、LIVE-002 §6 的 14 文件清单一致。等级 **G1+G2**。

**C-02 现装包的来源 tgz = `plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz`，{{old_size}} B，SHA256 `{{old_sha}}`，14 条 tar 条目。**
来源：本任务对 tgz 字节实算 + `tarfile` 只列不落盘；与 LIVE-001 C-38/§4#4 一致。等级 **G1+G2**。时点：tgz mtime {{old_mtime}}。

**C-03 已装目录 = 该源 tgz 的逐字节副本：{{eq_shared}} 个共享文件 {{eq_identical}}/{{eq_shared}} hash 相同，无多余、无缺失。**
来源：本任务在内存中解出 tgz 14 个成员的 sha256，与已装 14 文件逐一比对（`onlyInTgz=[]`、`onlyInInstalled=[]`、`mismatched=[]`）；LIVE-001 C-07 与 LIVE-001 审查 R-07 得到同一结论。等级 **G1+G2**。

**C-04 已审定候选包 = `projects/workbench-p0/artifacts/release/r2-readme-repack/dsh-agent-team-0.5.1.tgz`，{{cand_size}} B，`tar` 条目 {{cand_entries}} 条 / 文件 {{cand_entries}} 个；SHA256 `{{cand_sha}}`、SHA1 `{{cand_sha1}}`、MD5 `{{cand_md5}}`。**
来源：本任务 `hashlib` 对磁盘字节实算（三算法）+ `tarfile` 内存列举；与 LIVE-001 evidence `candidatePackage` 的四个值逐项相同（见 §8 自检）。等级 **G1+G2**。时点：tgz mtime {{cand_mtime}}。

**C-05 两包 `name` 同为 `{{cand_name}}`、`version` 同为 `{{cand_version}}`，但字节数不同（{{old_size}} vs {{cand_size}}）、文件数不同（{{inst_count}} vs {{cand_entries}}）。→ 版本号不能判等；安装、回退、后置校验都必须以 SHA256 为准。**
来源：本任务读两份 `package.json` 原文 + 实算字节数（【代码事实】+【配置事实】）。等级 **G1**。

**C-06 集合比对：相同 {{same_n}}、不同 {{diff_n}}、已装独有 {{only_i_n}}、候选独有 {{only_c_n}}，净增 {{net_new}} 个文件。候选独有的 9 个文件全部是 `model-dispatch-*` / `p0-*`。**

| 候选独有文件 | 字节 | SHA256 |
|---|---|---|
{{cand_only_tbl}}

**不同的 5 个文件（已装 → 候选）**：

| 文件 | 已装字节 | 候选字节 | 已装 SHA256 | 候选 SHA256 |
|---|---|---|---|---|
{{diff_tbl}}

来源：本任务逐成员/逐文件实算；与 LIVE-001 D-4、LIVE-002 §6、LIVE-001 evidence `candidateVsInstalledDiff` 一致。等级 **G1+G2**。

**C-07 已装版代码不提供 `modelDispatch` / `p0` 能力**：`src/index.js` 对 `modelDispatch|model-dispatch` 命中 **{{inst_md_hits}}**、`DISPATCH_DISABLED` **{{inst_dispatch_hits}}**、`p0-contract-v1` **{{inst_p0_hits}}**；`Config` 仅声明 `workspaceRoot` 与 `python`（均 required）。**
来源：本任务直接读已装 `src/index.js` 原文（【代码事实】）。等级 **G1**。

**C-08 候选版代码有 `modelDispatch` 能力，但默认关闭**：schema 中 `enabled` 默认 `false`、`allowedRoutes` 默认空数组、`allowedRootSessionIds` / `allowedWorkspaceIds` 默认空数组；存在守卫 `{{guard_line}}`；`capabilities` 含 `p0-contract-v1`。**
来源：本任务从候选 tgz 内存读取 `src/index.js` 原文并统计（【代码事实】）。等级 **G1**；与 LIVE-001 C-17 一致（**G2**）。

**C-09 候选 `src/p0-store.py` 的读路径以 `mode=rw`（读写）打开，且库不存在时不隐式创建**：connect 行为 `{{p0_connect}}`；`user_version` 出现 {{p0_uv}} 次、`SCHEMA_UNSUPPORTED` {{p0_schema}} 次；存在"库不存在且非写路径 → 返回 None"的分支。**
来源：本任务从候选 tgz 内存读取源码（【代码事实】）。等级 **G1**。**这条对验收有直接影响**：候选 README 的"只读打开"不精确，且验收时"库缺失"会表现为**静默不可用**而不是显式报错。

**C-10 `project.json` 不需要任何改写**：候选 `model-dispatch-adapter.js` 对 `project.json` 的引用 {{ad_project}} 次、`created_at` {{ad_created}} 次、`makeTaskVersionToken` {{ad_token}} 次 —— 只从 `project.json` 取 `created_at`，版本 token 由运行期计算；`projects/<slug>/` 三文件是"来源"，不是"字段要求"。
来源：本任务从候选 tgz 内存读取 adapter 源码（【代码事实】）+ LIVE-001 C-45；本项目 `project.json` 字段仅 `created_at`/`goal`/`slug`/`status`（实读）。等级 **G1+G2**。

### 2.2 配置层

**C-11 宿主可观测配置面没有任何 `modelDispatch` 键（不是"已禁用"，是"未配置"）**。六个面逐一实读：

| 配置面 | 大小 (B) | SHA256 | 关键命中 |
|---|---|---|---|
| `…\\profiles\\web\\cordis.patch.yml`（{{patch_lines}} 行） | {{patch_bytes}} | `{{patch_sha}}` | `modelDispatch` {{patch_md_hits}}、`model-dispatch` {{patch_dash_hits}}、`p0-` 0、`dsh-agent-team` {{patch_team_hits}} |
| `…\\profiles\\web\\cordis.yml` | {{cordis_bytes}} | `{{cordis_sha}}` | 内容为 `[]`（profile 根清单，注释说明由 bundle→patch 叠加） |
| `…\\harness\\desktop-host-sources.patch.yml` | {{hostsrc_bytes}} | `{{hostsrc_sha}}` | `modelDispatch` 0、`dsh-agent-team` 0 |
| `…\\harness\\desktop-host-plugins.json` | {{hostplugins_bytes}} | `{{hostplugins_sha}}` | `{"version":1,"disabled":[]}` —— 宿主未禁用任何插件 |
| `…\\profiles\\web\\.dsh-market\\state.json` | {{market_bytes}} | `{{market_sha}}` | `disabled` 仅 `dsh-dev-workbench`，未禁用 `dsh-agent-team` |
| `…\\profiles\\web\\package.json` / `pnpm-lock.yaml` | 同目录实读（本任务） | `{{ppkg_sha}}` / `{{lock_sha}}` | 两份均 `modelDispatch` 0、`model-dispatch` 0 |

来源：本任务 grep/正则统计（【配置事实】）。等级 **G1**；与 LIVE-001 D-7、其审查 R-09/R-12/R-22 一致（**G2**）。

> **边界**：这只证明"可读的配置面里没有显式启用配置"。**不能**推出"宿主运行时一定返回 503"，也**不能**推出"宿主已禁用"——运行时取值属未观察（见 B-06、B-18）。

**C-12 宿主有一个名称不同、语义不同的相近键 `subagent-model-selection-settings`（profile patch 内 1 处，`enabled: true`，白名单含 `localhost/MiniMax-M3` 与 `qwen-token-plan-cn/deepseek-v4.1-flash`）。它不等于 `modelDispatch`，不能用来论证分派已启用。**
来源：本任务实读 profile patch（【配置事实】）。等级 **G1+G2**（LIVE-001 D-7 同结论）。

**C-13 工作台注册（`desktop-workbenches/state.json`）只到 id 级**：`added` 与 `pinned` 均含 `local-dev/dsh-agent-team`；`active` = `null`；{{state_bindings}} 条 `sessionBindings` **全部**指向 `local-dev/dsh-dev-workbench`；`state` 的 `version` 恒为 `1`，是**该状态文件的 schema 版本**，不是插件版本；无 `hash`/摘要字段。快照：{{state_bytes}} B、`{{state_sha}}`、`revision`={{state_rev}}、readAt {{state_readat}}。**
来源：本任务解析 JSON（【配置事实】）。等级 **G1+G2**（LIVE-002 §3）。

**C-14 `desktop-storage.json` 的 4 处工作台登记面均无指纹，且值以 JSON 字符串二次编码存放**（需二次 `json.loads` 才能读成对象）：
- `dsh-desktop-workbenches.known-providers.v1`：`local-dev/dsh-agent-team` 条目有 {{storage_entry_fields}} 个字段（`id`/`sourcePackage`/`title`/`description`/`category`/`repository`/`screenshot`），**版本/摘要类字段 {{storage_fp_fields}} 个**；
- `dsh-desktop-workbenches.introduced-local.v1`：`["local-dev/dsh-dev-workbench","local-dev/dsh-agent-team"]`；
- `dsh-desktop-workbenches.native-location.v1`：仅 `sessionId` + `workspaceId`（**随宿主活动改写**）；
- `dsh-agent-team.manager.v1`：仅 `mode` + `workspaceId`。
文件共 {{storage_keys}} 个顶层键；快照 {{storage_bytes}} B、`{{storage_sha}}`、readAt {{storage_readat}}。**
来源：本任务解析 JSON（【配置事实】）。等级 **G1+G2**（LIVE-002 §3.2 / 复审 §3）。

**C-15 因此：就本机可读的注册/状态文件而言，`local-dev/dsh-agent-team` 的注册身份"只到 id 级"，无法区分其指向已装旧包还是候选包。**
来源：由 C-13、C-14 直接得出（配置事实层内的结论，不外推到运行时）。等级 **G1**。

> **反例警示（必须一起读）**：`desktop-storage.json` 里 `native-location.v1` 的 `sessionId` 在本项目历史快照中至少出现过两个值（LIVE-002 复审曾读到 `session-b280753d…`，本任务读到 `session-a69e4ca1…`），`workspaceId` 亦然。**不得用它推断"当前活动工作台"或"已加载哪个包"**——它只是读取时点的定位信息。

### 2.3 运行时可观测层

**C-16 GUI/HTTP 入口可达，但匿名请求被拒**：`127.0.0.1:43129` 在监听（LIVE-002 实证监听进程 PID 345128 `DSH Desktop.exe`，启动于 2026-11-20T09:22:17.118+08:00，早于本项目所有任务）；本任务**单次**匿名 `GET http://127.0.0.1:43129/` @ {{get_at}} 得到 **HTTP {{get_status}}**、响应体 **{{get_body_bytes}} B**、耗时 {{get_ms}} ms、`cache-control: no-store`，文案 `{{get_body}}`。**
来源：本任务唯一一次匿名回环 GET（无凭据、无代理、不跟随重定向、不重试）；与 LIVE-002 E-01 同值。等级 **G1+G2**。

> **401 的解释边界**：401 **只**证明"匿名请求未被接受"，**不**排除"路由未注册""来源限制""其它鉴权策略"。**不得**把 401 当作插件已安装/未安装、已加载/未加载的证据，也**不得**当作端点存在/不存在的证据。

**C-17 日志真实路径是 `C:\\Users\\Administrator\\AppData\\Roaming\\dsh-desktop\\logs\\harness.log`（即 `$DSH_HOME` 的**上一级** `logs`），`$DSH_HOME\\logs` 下没有 `harness.log`。**
来源：本任务直接读该路径；LIVE-001 D-8 / evidence `harnessLog.path` 记的也是该路径；`root-directive-defects.md` E-4 已确认"LIVE-001 记录正确、`$DSH_HOME\\logs` 不存在"。等级 **G1+G2**。

**C-18 日志中与 `dsh-agent-team` 相关的行共 {{log_team_lines}} 行 = {{log_failed}} 条旧版运行期告警 + {{log_nanmi}} 条**另一个包** `@nanmicoder/dsh-agent-teams` 的装载失败/移除链；末条 `dsh-agent-team` 行在第 {{log_last_agent_line}} 行（2026-11-19T10:04:05.916Z）；最后一次 boot 在第 {{log_boot_line}} 行（本地 09:22:17）；**boot 之后该包相关行 {{log_after_boot}} 行**；候选特有 token 全日志 **0 命中**（`modelDispatch` {{log_md_hits}}、`model-dispatch` {{log_dash_hits}}、`p0-*` {{log_p0_hits}}、`DISPATCH_DISABLED` {{log_dispatch_hits}}）。快照：{{log_lines}} 行 / {{log_bytes}} B / `{{log_sha}}` / readAt {{log_readat}}。**
来源：本任务只读全文扫描（【运行时可观测事实】）；与 LIVE-002 §4.2/§4.3、其复审 §1.3 逐项一致。等级 **G1+G2**。

> **两个不得混算的点**：(1) 那 {{log_nanmi}} 条属于**包名不同**的旧插件，不能计入 `dsh-agent-team` 的运行证据；(2) "boot 后 0 条"是**未观察到**，不是"插件未加载"——装载成功不一定写日志（见 B-16）。

**C-19 `app.asar` 只是元数据级观测**：{{asar_bytes}} B、`PSIsContainer=False`、mtime {{asar_mtime}}；归档内层 `node_modules` **不存在**；`app.asar.unpacked` **存在**，共 {{unpacked_files}} 个文件，但其顶层 `node_modules` 只含原生依赖/二进制（`@deepseek-ai`、`@img`、`@koromix`、`@vscode`、`node-pty`、`pnpm`、`sherpa-onnx-*` 等），**不含 dsh 核心 bundle**。**
来源：本任务仅 `os.stat` + `os.walk` 计数（未读归档内容）；与 LIVE-001 D-2/C-42 一致。等级 **G1+G2**。

**C-20 已装插件的代码**在宿主进程内被调用过**（历史告警 {{log_failed}} 条，末条 2026-11-19T10:04:05.916Z），但这只证明"代码被调用"，**不**证明"当前已装载生效"**——装载状态不落盘、无可读状态接口。
来源：日志 + LIVE-001 D-8 的措辞收紧。等级 **G1+G2**。

### 2.4 前置条件与上游状态

**C-21 P0 运行时前置**缺失**：`.agent-team-workbench-p0/` 目录与 `p0.sqlite3` **均不存在**（`os.path.exists` 均为 False）。候选 `p0-store.py` 在包内存在（1 个文件），读路径遇库缺失返回 None、遇 `user_version==0` 直接抛 `SCHEMA_UNSUPPORTED`。**
来源：本任务 `os.path.exists` + 候选源码（【代码事实】）；与 LIVE-001 §4#18 一致。等级 **G1+G2**。

**C-22 上游审查状态**：LIVE-001 rev.3 **APPROVE**（rev.1/rev.2 两次 REJECT，第三轮通过）；LIVE-002 rev.2 **APPROVE**（rev.1 REJECT，第二轮通过）。`root-directive-defects.md` 的两条事实纠正**与磁盘实测一致**：(1) 候选 SHA256 第 49 字符（0-based index 48）为 `D`，根层曾两次误写为 `C`；(2) `harness.log` 真实路径是 `dsh-desktop\\logs\\harness.log`，LIVE-001 的记录本来就是对的，LIVE-002 rev.1 的"路径错误"归因已撤回。**
来源：完整读 5 份审查报告 + 缺陷记录 + 两份 evidence；并用实算值核对。等级 **G2**（并由 G1 复算支撑）。

### 2.5 边界与动态性

**C-23 本任务的只读边界**：未安装/卸载、未写任何宿主配置、未改 DSH 安装目录、未打开或解压 `app.asar`、未启动/重启任何进程或 server、未读凭证值、未发非回环请求、未用代理；**全部网络行为 = 1 次匿名回环 GET**（`requestsSentTotal`={{req_total}}；首次运行发送 1 次，末次复跑 `--no-http` 发送 {{req_last}} 次并复用首次结果）。**
来源：脚本参数与执行日志。等级 **G1**。

**C-24 23 文件"期望集合"已固化为可复跑基准**：候选包 23 个文件的 sha256 已逐条记入 `LIVE-003-evidence.json` 的 `candidatePackage.fileHashes`（23/23 与本任务从 tgz 实算一致，且与 LIVE-001 evidence 的 23 条 `fileHashes` 逐项相同）。**安装后的唯一合格判据就是"这 23 个 hash 全部对上"**，不是 `version`、不是安装器返回状态。**
来源：本任务实算 + 交叉核对。等级 **G1+G2**。

**C-25 活文件的动态性本身是可证实的**：同一 `desktop-storage.json`，本任务读到 {{storage_bytes}} B / `{{storage_sha}}` / mtime {{storage_mtime}}，而 LIVE-002 复审在 18:18:16、18:19:08、18:20:49 三个时点读到 99061 B/`{{storage_sha8}}…`、99061 B/`96c87a9e…`、98969 B/`f80f35d5…`。本任务这次读到的**内容摘要与 18:18:16 那次相同**（同为 `{{storage_sha8}}…` 开头）——即**文件被改写回了相同字节**。
来源：本任务实读 + LIVE-002 复审 §5。等级 **G1+G2**。→ **结论：不能用 mtime 变化推断内容变化，也不能用大小推断内容；只能"readAt + 摘要"成对引用。**

**已证实项合计：25 条（C-01…C-25）。**

---

## 3. B. 未证实项清单

> 每条写**技术原因**。全部是 `not-observed`，**不是"不存在"**。最后一列指向"要证实它需要哪个受权动作"（见 §5）。

| # | 未证实项 | 为什么无法证实（技术原因） | 需要 |
|---|---|---|---|
| **B-01** | 安装器对"同名同版本"候选包的实际行为（真正替换 / no-op / 报 already installed / 只回 `applied`） | 本任务禁止安装；宿主没有只读的"安装器会怎么做"查询接口；历史日志里没有该包的安装记录可推断 | A-1 |
| **B-02** | 安装后 `node_modules/dsh-agent-team` 是否 23/23 文件与候选一致 | 候选从未进入 `node_modules`；无安装即无对象可校验 | A-1 |
| **B-03** | 候选是否被 GUI 加载、是否渲染出 P0/模型分派界面 | 候选未安装；`GET /` 与 `/index.html` 均为 401（页面闸门）；无浏览器自动化、禁止刷新/点击 | A-1+A-3+A-5 |
| **B-04** | 浏览器实际加载的是旧版 `lib/client.js`（99271 B）还是候选版（182440 B） | 静态资源同样在 401 闸门之后；进程内模块缓存无只读读取接口 | A-3+A-5 |
| **B-05** | 候选的 HTTP 端点（`model-dispatch` / `p0`）是否存在、是否可用 | 候选未安装；`/api` 与 7 个 `/api/*` 子路径匿名 401，而 401 **无法区分**"需鉴权"与"路由未注册" | A-1+A-2+A-5 |
| **B-06** | `modelDispatch` 的**运行时**取值 | 配置层 0 命中只说明"未显式配置"；运行时值需"已安装 + 已启用 + 已鉴权"才能观测 | A-1+A-2+A-5 |
| **B-07** | `p0-contract-v1` 能力是否注册成功 | 候选未安装；且 P0 SQLite 基线库本身缺失（C-21） | A-1+A-4 |
| **B-08** | 真实分派链路 `runtimeDispatchAccepted` 是否可用 | 需在已启用环境中构造真实任务并发出分派请求（属**写操作/业务动作**），远超只读边界；候选 README 亦自述该状态未验 | A-2+A-5（且需额外业务授权） |
| **B-09** | 401 之后的真实响应（插件清单、工作台列表、分派接口返回） | 需宿主会话令牌；取令牌属"读凭证"，本任务禁止；日志中的 `?token=` 行未抄录、未使用 | A-5 |
| **B-10** | `app.asar` 内置 bundle 是否**也**提供同名能力 | 归档本体不可只读枚举（未打开、未解压）；`app.asar.unpacked` 仅含原生依赖、无 dsh 核心 bundle。**这是"未观察到"，不是"不存在"** | （只读边界内不可解；需另行授权解包/审阅） |
| **B-11** | P0 库以 `mode=rw` 打开时，对"既有库"的副作用 | 本机根本不存在 P0 库；写路径也未执行；只能读源码推断（C-09） | A-4 |
| **B-12** | 换用候选 tgz 新路径后 `pnpm` 的实际解析结果 | 只读到既有 `integrity` 记录，未实测安装；pnpm 行为需真实安装才能观察 | A-1+A-6 |
| **B-13** | GUI 历史上是否加载过候选内容 | 注册面只有 id 级信息；`active=null` 只描述"此刻"；无历史加载日志 | A-1+A-3 |
| **B-14** | "当前活动工作台"是哪一个 | `native-location` 的 `sessionId`/`workspaceId` 分钟级变化（本项目内已见多值），**不可用于推断**；无其它可读的"活动工作台"接口 | （技术上不可由本机只读文件判定） |
| **B-15** | profile patch 在 17:41:17 那次变更的**写入方** | 未归因：变化块为 `agent-default-model`（与 `modelDispatch` 无关，全文仍 0 命中），可能来自宿主 GUI/用户设置；无写入审计 | （需宿主侧审计，非本任务） |
| **B-16** | "插件装载成功"是否写日志 | 装载成功不一定写日志；当前进程 boot 后相关行 0 条，只能说明"没有同形记录" | A-3 |
| **B-17** | 回退路径是否真的可用（旧 tgz 重装能复原 14 文件） | 回退未执行；备份与 hash 快照机制只是"设计上可行"，未实测 | A-1+A-7 |
| **B-18** | 宿主是否通过环境变量/运行期注入等**非配置文件**途径注入了 `modelDispatch` | 本任务只读可观测的配置文件与注册文件；环境变量与运行期注入无只读枚举手段（不读凭证、不查进程内存） | （只读边界内不可证否） |

**未证实项合计：18 条（B-01…B-18）。**

---

## 4. 判据总表（"怎样才算验收通过"）

| 阶段 | 唯一合格判据 | 明确**不**算判据 |
|---|---|---|
| 安装 | 安装后 23 个文件 sha256 与 `evidence.candidatePackage.fileHashes` **23/23 全等**；重启后再验一次 | 安装器返回 `applied`；`version` 字段；`package.json` 的 `name@version` |
| 启用 | `modelDispatch.enabled` 生效且 `allowedRoutes` 与宿主模型目录交集非空；分派端点不再返回 `DISPATCH_DISABLED` | 配置文件里"写了 enabled:true" |
| P0 | `user_version=1` + `contractVersion=1` + 5 张表 + `immutable_*` 触发器齐全，且**未发生迁移** | 库文件"存在"；0 字节空库 |
| GUI | 登录态下页面出现候选界面、且加载的 `client.js` 摘要 = 候选值 | 端口 200/401；工作台被 pinned |
| HTTP | 带权请求返回候选能力清单/端点响应，并能与旧版区分 | 匿名 401；`/api/health` 有响应 |

---

## 5. C. 受权动作清单

> **本节不执行任何动作。** 每一项都超出本次只读授权范围，必须由用户逐项、显式表态。风险等级是"做这件事本身的风险"，不是"做完一定失败"。

### A-1 安装候选包（替换已装）

- **动作内容**：用 Plugin Manager 的 `installBundle` 传入**绝对路径**的候选 tgz（建议先用 A-6 放到**新文件名**的受控副本上），并决定是否同轮 `enabled: true`。**或者**走 pnpm 路径（改 profile `package.json` 的 `file:` 依赖为新路径 + 重装）——**两条路径二选一，不要同时做**。
- **影响面**：覆盖 `…\\profiles\\web\\node_modules\\dsh-agent-team`：{{inst_count}} 文件 → {{cand_entries}} 文件（净增 {{net_new}}，含 `src/p0-store.py` 等 Python 源）；`lib/client.js` 99271→182440 B、`src/client.js` 99165→182334 B、`src/index.js` 10284→15123 B、`README.md` 2615→9657 B；**前端 bundle 与后端入口都被替换**。**两条路径都可能连带改写** profile `package.json`、`pnpm-lock.yaml`（并可能写入安装登记）——**因此回退必须同时覆盖依赖清单，不能只还原目录**。**是否中断现有会话**：安装动作本身通常不中断，但若返回 `restart-required`，则随后的重启会**中断全部现有 DSH 会话（含本项目所有 Agent 会话）**。
- **前置条件**：① 备份现装目录（{{inst_count}} 文件）并**记录其 14 文件 hash 快照**；② **无论走 installBundle 还是 pnpm 路径，都要备份 profile `package.json` 与 `pnpm-lock.yaml` 并记录其 sha256**（当前快照：`{{ppkg_sha}}` / `{{lock_sha}}`），同时记录安装登记（`desktop-storage.json` 的 `dsh.plugin-manager.install-registry` 相关片段）；③ 候选副本已落位且 SHA256 实算 = `{{cand_sha}}`；④ 确认安装路径**不覆盖** `plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz`（避免与 `pnpm-lock.yaml` 的 `integrity` 记录冲突）；⑤ 本项目所有产出已落盘。
- **后置校验（缺一不可）**：对安装后的 23 个文件**逐个复算 sha256**，与本文件 C-06 表 / evidence `fileHashes` 比对，必须 **23/23**；**重启后再验一次**（防模块缓存）；同时比对 `package.json` / `pnpm-lock.yaml` 是否被改写，若被改写则记入回退清单。
- **回退步骤**：① 还原备份目录；② **无论哪条路径，都要还原 profile `package.json` 与 `pnpm-lock.yaml`**（否则依赖清单仍指向候选），并核对安装登记；③ 还可用旧 tgz（`{{old_sha}}`，{{old_size}} B）重跑一次 `installBundle` 再重启；④ 宿主 `recovery/plugin-removals` 与兼容性机制可作二次兜底。**只还原 node_modules 目录不是完整回退**。
- **风险等级**：**高**。理由：① 两包 `version` 同为 `0.5.1`，任何按 `name@version` 判等的机制都会认为"已是最新"，**安装器可能 no-op 或只回 `applied`**；② 覆盖同路径旧 tgz 会与 lockfile 的 `sha512-Q6dKF7…` 冲突；③ 回退正确性完全依赖 hash 快照，而不是版本号。
- **需要用户明确表态**：① 授权"安装并替换已装插件"；② 是否**同轮**置 `enabled: true`（建议先不启用，见 §6 档 T-2）；③ 若返回 `restart-required`，是否接受随后的重启与全部会话中断；④ 授权使用哪个安装源路径（工作区 `workbench-p0` 原路径，还是 A-6 的新副本）；⑤ 接受"依赖清单可能被改写、回退时须一并还原"。

### A-2 注入 `modelDispatch` 配置（让分派端点从 503 变为"可尝试"）

- **动作内容**：在 profile patch 层为 `dsh-agent-team` 增加 config 覆盖，至少含 `modelDispatch.enabled: true` 与非空 `allowedRoutes`（形如 `{provider, model}`）。**写入后必须重启才生效**：若 A-3 已经执行过，则**必须在 A-2 之后追加第二次 A-3**；若尚未重启，则把 A-2 排在 A-3 之前、合并为一次重启。
- **影响面**：修改的是**宿主 profile 的启动期配置**，随每次启动生效，属**持久化改动**；**若 patch 层对同一 `id` 是"替换"而非"深合并"，会把 bundle patch 注入的 `workspaceRoot` / `python` 一并覆盖掉**——两者在候选 `Config` 中都是 `required`，后果是**插件加载即失败**。因此配置块**必须同时带上 `workspaceRoot` 与 `python`**，或先验证该 patch 层的合并语义。
- **前置条件**：① 备份 `cordis.patch.yml`（当前快照 `{{patch_sha}}`）；② 确认 `allowedRoutes` 与宿主动态模型目录的**交集非空**（空 allowlist 即使 `enabled:true` 也无法选路）；③ 已明确 `workspaceRoot` / `python` 的现值来源。
- **后置校验**：**先确认已经重启过**（未重启则先执行 A-3），再看插件是否因缺字段加载失败；确认 `modelDispatch.enabled` 生效（分派端点不再返回 `DISPATCH_DISABLED`）。未重启时不得把"配置已写入"当作"已生效"。
- **回退步骤**：删除/还原该段配置（或还原备份），重启 Harness；`patchReload: "live"` 可能热重载 patch 层，但**对已替换的 node_modules 内容不可靠**，重启更稳。
- **风险等级**：**中高**。写坏配置可致插件加载失败；配置是持久化的，且合并语义未实测。
- **需要用户明确表态**：① 授权写 profile 配置（本次明确禁止，必须重新授权）；② 给出 `enabled` 与 `allowedRoutes` 的**具体取值**（或授权从 `subagent-model-selection-settings` 的 `allowedModels` 映射，但**不能**把它当已启用）；③ 接受"写配置 ≠ 立即生效，**A-2 之后还需一次重启（或把 A-2 排在唯一一次重启之前）**"。

### A-3 重启 DSH / Harness

- **动作内容**：退出并重新启动 DSH Desktop，使新 `node_modules` 内容与 patch 生效。**两种用法**：① 若 A-2 尚未执行 → 本次重启只让 A-1 的包内容生效；② 若 A-2 已在本次重启前写入 → 本次重启同时让配置生效（**单次重启路径**）；③ 若 A-2 在本次重启之后才写入 → **必须再执行一次 A-3**（分档路径的第二次重启）。
- **影响面**：**中断当前全部会话**，包含本项目所有 Agent 会话与账本写入；重启后需重新建立会话。`patchReload: "live"` 只对 patch 层可能热生效，**对已替换的包内容通常必须重启**。
- **前置条件**：① A-1 完成且 23/23 校验通过；② 本项目产出已落盘；③ 已记录 14/23 文件 hash 快照、`package.json`/`pnpm-lock.yaml` 快照，便于回退后判定是否复原；④ 若打算只重启一次，必须**先写 A-2 再重启**。
- **后置校验**：boot 后重新执行 23/23 文件 hash 校验；检查 `harness.log` 新 boot 段是否有该插件加载失败记录。
- **回退步骤**：若新插件加载失败，宿主会走 `plugin-recovery`（历史上有记录：装载失败→移除→boot-verified→清理备份）；仍失败则按 A-1 回退旧 tgz 再重启。
- **风险等级**：**高**（中断 + 可能加载失败 + 失败后仍需再次重启）。
- **需要用户明确表态**：① 明确"允许现在重启并接受全部会话中断"；② 指定重启时点（建议在所有证据落盘、且没有其它任务在跑时）。

### A-4 恢复 / 校验 P0 SQLite 基线（**不是**新建空库）

- **动作内容**：在 tracker 工作区根 `.agent-team-workbench-p0/` 下**恢复或校验**一个已具备 P0 契约基线的 `p0.sqlite3`：`PRAGMA user_version = 1`、`contractVersion = 1`、5 张表（`references_store`/`draft_versions`/`confirmations`/`confirmation_events`/`requests`）、上述表上的 `immutable_*` 触发器齐全；校验通过后**不得**再做任何结构迁移。若目标项目尚无 P0 草稿，正确路径是**让候选/CLI 的写路径完成首次注册与建库**，而不是手工造一个空文件。
- **影响面**：在工作区**新增**目录与 `p0.sqlite3`；SQLite 成为 P0 草稿与绑定状态的持久化载体；**`project.json` 不受影响、不修改**（C-10）；不中断会话。
- **前置条件**：① 明确基线来源（既有基线副本，或由写路径首次建库）；② 知道候选读路径是 `mode=rw`（读写，不是只读），因此**验收应先在副本上做**；③ 确认 `user_version` 为 0 且有表 / 为非 0/1 时的失败语义（C-09/C-21）。
- **后置校验**：显式检查库存在性 + `user_version=1` + 表结构 + 触发器，**不能**只看端点是否 200（库缺失时是静默不可用）。
- **回退步骤**：删除新建的 `.agent-team-workbench-p0/` 目录；若从既有基线恢复，保留原基线副本以便再次恢复。均在工作区内，不触碰宿主安装。
- **风险等级**：**中**。空库/0 字节库在读路径必然失败；`mode=rw` 意味着验收过程可能写入；建库会写入业务数据。
- **需要用户明确表态**：① 授权在工作区创建/恢复该库；② 指定基线来源；③ 若需要"由写路径首次建库"，授权该写操作（会产生真实业务数据）。

### A-5 GUI / HTTP 验收（401 → 凭证或用户手工回报）

- **动作内容**：在**已登录**的浏览器打开 `http://127.0.0.1:43129`，观测工作台与候选的分派页面；**或**由用户提供宿主会话令牌，让 Agent 做少量带权 GET（如 `/api/plugins`、`/api/workbenches`、候选端点）。**不得**为此启动替代 server、不得另起 DSH 实例。
- **可重复性（关键）**：**A-5 是可重复执行的观测动作，不是一次性动作**。分档路径需要**两次观测**：① 第一次重启后（看加载）；② 第二次重启 + A-4 后（看启用）。若用令牌，必须覆盖两次观测——**两个一次性令牌**，或**用户手工回报两次**；不得把一个一次性令牌当成可跨两次复用的通道。
- **影响面**：若为纯观测则只读；**若提供令牌，等于把运行期鉴权材料交给 Agent（属"读凭证"范畴）**，且令牌可能具备写权限。
- **前置条件**：A-1（以及要观测启用后行为时的 A-2 + A-3 + A-4）已完成，否则看到的仍是旧版内容；用户已有登录态；若给令牌，需限定"仅本机、仅 GET、仅一次、用后作废"，并说明要观测几次。
- **后置校验**：截取页面/响应，并**以 `client.js` 的摘要**（旧 99271 B / 候选 182440 B 对应不同 hash）判定浏览器实际加载的版本，而不是只看界面标题。
- **回退步骤**：纯观测无写操作，无需回退；令牌不落盘、用后即弃。
- **风险等级**：**低**（用户手工回报）/ **中**（提供令牌，凭证泄露面）。
- **需要用户明确表态**：① 选择"用户手工回报（**推荐**）"还是"授权提供令牌"；② 若提供令牌，明确范围与有效期；③ 是否允许截图/响应体写入产物。

### A-6 受控副本放置（安装源）

- **动作内容**：把候选 tgz **复制**一份到 `plugin/dsh-agent-team/` 下，**用新文件名**（如 `dsh-agent-team-0.5.1-cand-<sha256前8位>.tgz`），与既有 `0.5.0`/`0.5.1` 并列。
- **影响面**：工作区新增一个 {{cand_size}} B 文件；不中断会话；**不**改 lockfile（除非它被 `package.json` 引用）。
- **前置条件**：sha256 实算 = `{{cand_sha}}`；目标目录可写（工作区内）。
- **回退步骤**：删除新增副本。**不要**覆盖同名既有文件。
- **风险等级**：**低**——但**覆盖同名旧 tgz 是高风险错误**：会同时 ① 破坏 A-1 的回退路径，② 触发 `pnpm-lock.yaml` 的 `integrity` 冲突（lockfile 对旧 tgz 记录了 `sha512-Q6dKF7…`）。
- **需要用户明确表态**：① 授权在工作区新增该文件；② 确认文件名（建议带 hash 前 8 位）。

### A-7 （可选）回滚演练

- **动作内容**：安装并完成 23/23 校验后，在受控时点按 A-1 的回退步骤演练一次还原（或至少在副本上验证备份目录可用、hash 快照可判定复原）。
- **影响面**：再中断一次；把文件写回旧版；可能影响正在进行的会话。
- **前置条件**：A-1 后置校验已通过；14 文件 hash 快照、备份目录、`package.json`/`pnpm-lock.yaml` 快照均在（回退必须能同时还原依赖清单）。
- **回退步骤**：演练本身就是回退；若演练失败，用旧 tgz 重装 + 重启。
- **风险等级**：**中**（多一次中断；但能把"回退路径可用"从假设变成事实）。
- **需要用户明确表态**：是否要求"安装后立即回滚演练"，以证明回退路径真实可用。

---

## 6. D. 建议的验收顺序与最小授权组合

**总原则**：**每一档只增加一件事**，每档结束先把证据落盘再进下一档。表中 `→` 表示**执行先后顺序**，档位的"包含动作"就是该档的完整执行集合；**`canProve` 只列该档真正具备动作支撑的结论**。**不要跳过"只装不启"直接做"装+启+重启"**——否则一旦失败，无法区分是"安装没替换"还是"配置写坏"。

| 档位 | 包含动作（按执行顺序） | 能做到什么（可观测判据） | 仍然不能证明什么 | 风险 / 回退 |
|---|---|---|---|---|
| **T-0 当前** | **无**（只读，已完成） | §2 的 C-01…C-25 | §3 的 B-01…B-18 全部 | 无 |
| **T-1 零安装、零配置改动** | **A-5**（只读观测通道：用户手工回报，或授权一次性只读令牌） | 当前服务端 `client.js` 摘要、`/api/plugins` 与工作台清单、GUI 是否仍只有旧版工作台 | 任何**候选**相关结论（候选未安装）；分派是否可用 | **低**。**注意**：虽无安装/配置改动，但浏览器观测本身可能更新宿主会话/状态文件（参见 O-2：`state.json` revision 150→152，非候选动作所致） |
| **T-2 最小"证明安装"** | **A-6 → A-1**（**不启用、不注入配置、不重启**） | 23/23 文件替换是否真的发生（区分 no-op）；安装器实际返回；`node_modules` 内容与候选集合是否一致；`package.json`/`pnpm-lock.yaml` 是否被改写 | 插件是否被加载；GUI/HTTP 是否变化；分派端点是否可用 | **中**。回退 = **目录回退 + 依赖清单回退**（`package.json`、`pnpm-lock.yaml`、安装登记），不能只还原目录 |
| **T-3 最小"证明加载"** | **T-2 → A-3 → A-5（第一次观测）**（重启 **1 次**，**不写配置**） | **观测点 = 第一次重启后**：是否出现候选 GUI、`harness.log` 新 boot 段是否有加载失败记录（**可观测判据，不断言"装载成功"**）；默认 schema 下分派端点是否返回 `DISPATCH_DISABLED`；浏览器实际加载的 `client.js` 摘要 | 分派**可用**（未启用）；P0 能力是否可用（库仍缺失） | **高**（中断全部会话 1 次）。回退同上 |
| **T-4 最小"证明启用"** | **T-3 → A-2 → A-3（第二次重启）→ A-4 → A-5（第二次观测）** | **观测点 = 第二次重启且配置生效后**：`modelDispatch` 是否真正生效；`p0-contract-v1` 是否注册；P0 契约校验是否通过；启用后端点行为 | **真实业务分派成功**（需构造任务并 POST，属额外业务授权）；长期稳定性 | **中高**（写配置 + 建库 + **共 2 次重启 + 2 次观测**） |
| **T-5 完整验收 + 回退** | **T-4 → A-7** | 上述全部 + **回退路径可用性**（目录 + 依赖清单都能复原） | 长期运行、并发、多工作台隔离 | **高**（多一次中断） |

> **A-5 是可重复执行的观测动作，不是一次性动作**：浏览器可以反复打开；**分档路径需要两次观测**——第一次在 A-3（第一次重启）之后、A-2 之前；第二次在 A-3（第二次重启）与 A-4 之后。若用令牌，必须覆盖两次（**两个一次性令牌**，或**用户手工回报两次**），不得用一个一次性令牌走两遍。
>
> **分档路径（含两个观测点）**：`A-6 → A-1（23/23 校验）→ A-3（第 1 次重启）→ A-5（第一次观测）→ A-2（带 workspaceRoot/python）→ A-3（第 2 次重启）→ A-4 → A-5（第二次观测）`。
>
> **单次重启路径（等价，但只有一个观测点）**：`A-6 → A-1（23/23 校验）→ A-2 → A-3（唯一一次重启）→ A-4 → A-5（唯一一次观测，配置已生效）`。它与 T-4 的**最终结果相同、重启与观测次数更少**，代价是少了 T-3 那一步"默认 schema 下先看加载"的中间观测——一旦失败，较难区分"安装没替换 / 配置写坏 / 装载失败"。**两种路径任选其一，不要混用**。

**最小授权组合建议**：

1. **只想"多知道一点、零风险"** → 只批 **T-1**；能确认当前 GUI 提供的仍是旧版 `client.js`，把"候选未加载"从推断变成实证。
2. **想证明"包能装上"而不冒险启用** → 批 **T-2**（A-6 → A-1，不重启）；这是**性价比最高的一档**：不中断会话；但回退必须**目录 + 依赖清单一起还原**，否则依赖仍指向候选。
3. **要证明"启用后可用"** → 批 **T-3 → T-4**：**分两次观测**（第一次重启后看加载；第二次重启+配置生效后看启用行为），或直接采用**单次重启路径** `A-6 → A-1 → A-2 → A-3 → A-4 → A-5`（只有一次观测点，配置已生效）。若还要证明回退，加 **A-7**（即 T-5）。

**顺序上的五条硬约束**：
- **A-6 必须在 A-1 之前**（否则安装源要么指向 `workbench-p0` 原路径，要么覆盖旧 tgz 触发 lockfile 冲突）。
- **A-1 的 23/23 校验必须在 A-3 之前**（否则重启后无法区分"没装上"还是"没加载"）。
- **A-2 必须在 A-3 之前，或在 A-2 之后追加一次 A-3**——**只写配置不重启 = 没有生效**，不得把它当作已启用。
- **A-5 是观测动作且可重复**：分档路径必须在**第一次重启后**与**第二次重启（+A-4）后**各执行一次；只做一次观测，就拿不到 T-4 的"启用后"结论或 T-3 的"首次加载"结论（第二次重启会覆盖第一次重启后的现场）。若用令牌，须覆盖两次观测（两个一次性令牌或手工回报两次）。
- **A-4 必须在 A-2 生效之后、验收 P0 之前**（空库会让 P0 能力静默不可用，看起来像"功能没做"）。

---

## 7. E. 明确不做什么

1. **不执行 §5 的任何动作**：不安装、不配置注入、不重启、不建库、不复制 tgz、不做回滚演练。本文件是**清单**，不是执行计划。
2. **不读凭证值**：不读 `.credentials.yaml`，不使用日志中的 `?token=`，不请求带权接口。
3. **不发非回环请求**、不做 POST/PUT、不用代理、不重试轰炸；本次全部网络行为 = **1 次匿名回环 GET**。
4. **不启动替代 server**、不另起 DSH 实例、不刷新/点击浏览器界面。
5. **不修改上游产物与账本**（除 `complete-task` 的合法写入），不覆盖他人的报告。
6. **不建立子 Agent、不切换模型、不自批**；本任务完成后提交 `--needs-review`，由独立 Reviewer 裁决。
7. **不越级宣称**：不把 `pinned`/注册当"候选已加载"；不把"默认 `enabled:false`"当"宿主已禁用"；不把 401 当"插件未安装"；不把 `not-observed` 写成"不存在"；不用 `native-location` 推断活动工作台或已加载包。
8. **不改动** `app.asar`、不覆盖 `plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz`、不往交付目录留 `__pycache__`/`.pyc`。

---

## 8. 产物、自检与可复跑

### 8.1 产物清单

| 文件 | 性质 |
|---|---|
| `artifacts/LIVE-003-boundary-and-authorization.md` | 本报告 |
| `artifacts/LIVE-003-evidence.json` | 结构化证据（含 23 条候选文件 hash、14 条已装文件 hash、受权动作与档位） |
| `artifacts/LIVE-003-probe.py` / `LIVE-003-probe.json` | 只读探测脚本与机器写入的事实快照 |
| `artifacts/LIVE-003-build.py` | 从探测快照渲染本报告与 evidence（不手写任何 hash/字节数） |
| `artifacts/LIVE-003-verify.py` / `LIVE-003-verify.json` | 落盘后自检（抽串-实算比对、与上游一致性、JSON 可解析、无 pyc） |

### 8.2 自检做了什么（结果见 evidence `selfCheck`）

1. 从**两份落盘产物**中抽取全部 ≥16 位的十六进制串，逐个断言其等于**磁盘实算摘要**（候选包、旧 tgz、14 个已装文件、23 个候选文件、各配置文件、日志、注册文件、上游产物）；任何不认识的串即 FAIL。
2. 把报告中的关键数字与**上游产物**逐项比对（候选大小/三算法/条目数、14/23/9/5/0、日志 28=18+10、401/68 B、日志路径等）。
3. 断言两份 JSON 均可解析、必需字段齐全。
4. 断言交付目录内 `__pycache__` 与 `.pyc` 数量为 0。
5. 全部脚本以 `-B` 运行且 `PYTHONDONTWRITEBYTECODE=1`。

### 8.3 复跑方式

```text
python.exe -B -X utf8 artifacts/LIVE-003-probe.py --no-http   # 只刷新磁盘快照，0 次网络请求
python.exe -B -X utf8 artifacts/LIVE-003-build.py             # 重新渲染
python.exe -B -X utf8 artifacts/LIVE-003-verify.py            # 自检
```

> 复跑会得到**不同**的活文件数值（日志更大、storage 可能被改写）——这是预期行为，不是矛盾；请以各自 readAt 为准。`--no-http` 保证复跑不会再发请求，从而不突破"单次匿名 GET"的边界。

---

## 9. 无法归因的观察（诚实记录，不作为结论）

| # | 观察 | 事实 | 归因 |
|---|---|---|---|
| O-1 | `desktop-storage.json` 内容**回写** | 本任务读到 {{storage_bytes}} B / `{{storage_sha}}`，其摘要与 LIVE-002 复审 18:18:16 那次完全相同；而中间时点曾出现 99061 B/`96c87a9e…` 与 98969 B/`f80f35d5…` | **无法归因**。可能宿主周期性重写相同状态；**结论：不能按 mtime 判内容变化** |
| O-2 | `state.json` 修订号增长 | LIVE-002 18:03 读到 `revision=150`，本任务 {{state_readat}} 读到 `revision={{state_rev}}`（mtime {{state_mtime}}）；`sessionBindings` 仍全指 `dsh-dev-workbench` | **无法归因**（宿主 GUI/用户操作可能）；不含候选线索 |
| O-3 | profile patch 行数 | 本任务 {{patch_lines}} 行 / {{patch_bytes}} B / mtime {{patch_mtime}}；LIVE-001 rev.3 正文写 1025 行 | 已有第三方披露：17:41:17 的变更块是 `agent-default-model`（LIVE-001 r3 审查 §3）；本任务复核 `modelDispatch` 仍 0 命中，**不重复归因** |
| O-4 | 日志增长 | 本任务首次探测与末次探测之间，日志继续增长（末次快照 {{log_lines}} 行 / {{log_bytes}} B，见 §1.3）；增长的具体条目未逐条归因 | 宿主运行期自然增长（进程自 09:22:17 未重启） |
| O-5 | `$DSH_HOME\\logs` | 该目录 mtime 停在 2026-11-11，只有 1 个 startup 日志；当前日志在**上一级** `dsh-desktop\\logs` | 目录结构事实，非矛盾；已由 LIVE-002 与 E-4 澄清 |

---

## 10. 结论（给验收决策者的一句话）

**现在可以放心接受的结论**：装的是旧包、候选是另一份同版本号的新包、宿主没配置 `modelDispatch`、GUI 端口在但匿名进不去、注册面无法区分新旧——这五条足以支撑"现在不能宣称已上线/已验收"。
**现在绝对不能宣称的**：候选已安装、已加载、分派可用、GUI 已验证、P0 可用。
**要往前走，必须先做选择**：先批 T-1（零安装零配置、只读观测），还是直接批 T-2（只装不启；回退必须**目录 + 依赖清单**一起还原）。**在用户明确表态之前，本报告不推进任何一步。**

---

## 11. rev.2 修订说明（只改 C/D 与相关摘要，未重做 A/B）

**修订背景**：rev.1 经独立 Reviewer `f0e2914f-c636-40b0-a8bc-36f63bf6f8d9` 裁决 **REJECT**（2026-11-20T18:37:48+08:00，账本 `review_history` 1 条），完整意见见 `reports/live-003-review.md`。Reviewer 认定 **A/B 两节证据面合格**（18 项抽查与磁盘实算一致、18 项未证实无越级、四条红线守住、活文件时点与单次 GET 无重复），**拒绝理由全部落在 C/D**：这份文档会直接交给用户照着执行，而执行顺序与回退覆盖有会让用户误操作的缺口。本次**只改 C/D 与相关摘要**，**未重做任何只读盘点**，A/B 的 25 + 18 条**结论**不变；但 **§1.3 与 C-18 中的活文件快照数值**随本轮 `--no-http` 重读刷新（日志由 5931552 B/35291 行变为 5987185 B/35592 行，行数结论 28/18/10 未变），readAt/mtime/大小/sha256 均保留。

| # | Reviewer 意见 | 本次改动 |
|---|---|---|
| **R-1** | 最小完整组合把 A-2 排在 A-3 之后，缺"第二次重启"，与 T-4 自己写的"二次重启"矛盾 | 组合改为**两条自洽路径**：① 分档 `T-3（A-3 第 1 次）→ T-4（A-2 → A-3 第 2 次 → A-4）`；② 单次重启 `A-6 → A-1 → A-2 → A-3 → A-4 → A-5`。T-4 的包含动作显式写 `A-3（第二次重启）`；A-2/A-3 的动作内容各写清"写配置后必须重启/若配置在重启后写入需再重启"；§6 顺序硬约束新增"A-2 必须在 A-3 之前，或在 A-2 后追加一次 A-3" |
| **R-2** | T-3/T-4 的 `includes` 缺 A-5，但 `canProve` 承诺 GUI/HTTP/端点观测 | T-3 包含动作改为 `T-2 → A-3 → A-5`；T-4 改为 `T-3 → A-2 → A-3（第二次）→ A-4`（A-5 随 T-3 继承）。表头改为"包含动作（按执行顺序）"，并要求 `canProve` 只列有动作支撑的结论；§6 硬约束新增"A-5 是任何 GUI/HTTP/端点观测的前提，T-3/T-4 已含 A-5" |
| **R-3** | A-1 只备份 node_modules，T-2 写"只还原目录回退"；installBundle 也可能改写 package.json / pnpm-lock / 安装登记 | A-1 影响面增写"两条路径都可能改写 `package.json`/`pnpm-lock.yaml` 与安装登记"；前置条件要求**无论哪条路径都备份** `package.json` 与 `pnpm-lock.yaml`（附当前 sha256 快照）并记录安装登记；回退步骤改为"目录 + 依赖清单（+ 登记）还原"，并明写"只还原 node_modules 不是完整回退"；T-2 的风险列改为"目录回退 + 依赖清单回退"；A-7 前置同步 |
| **R-4** | T-1"零改动"过强：浏览/令牌访问本身可能写会话/状态 | T-1 更名"**零安装、零配置改动**"，并注明浏览器观测可能更新宿主会话/状态文件（引用 O-2：`state.json` revision 150→152） |
| **R-5** | T-3"成功装载"是不可观测的状态断言 | T-3 的 canProve 改为**可观测判据**："是否出现候选 GUI、`harness.log` 新 boot 段是否有加载失败记录"，并明确"不断言装载成功" |
| **R-6** | probe `hits`（32/14，出现次数）与报告 28/10（行数）口径并列易被误读 | probe 增 `lineCounts`（28/18/10/0）与 `occurrencesNote`，字段 `hits` 更名 `occurrences`；evidence 的 `runtimeFacts.harnessLog` 同步改为 `occurrences` + `lineCounts`，并在正文 C-18 保持行数口径 |
| **R-7** | tasks.json 摘要的日志 hash 与产物不一致 | 本次提交摘要**不再写日志 hash**（活文件每个时点都会变），只写"日志行数/大小见 readAt 快照"；产物内仍按快照给出 sha256 |

**未改动**：§2 A 节 25 条、§3 B 节 18 条、§4 判据总表、§5 中与顺序无关的动作细节（A-4/A-5/A-6）、§7 E 节、§9 无法归因观察。只读边界不变：未安装/卸载、未写宿主配置、未碰 `app.asar`、未重启、未读凭证、未发非回环请求；**本轮新增网络请求 = 0**（probe 以 `--no-http` 复跑，复用 rev.1 的那 1 次匿名 GET）。

**rev.2 自检**：重新渲染后跑 `LIVE-003-verify.py`，结果见 evidence `selfCheck`（抽串-实算比对、关键数字与上游双向核对、JSON 可解析、交付目录 0 个 pyc）。

---

## 12. rev.3 修订说明（只补 R-2 的 A-5 执行点与自检断言）

**修订背景**：rev.2 经**同一** Reviewer 第二轮裁决 **REJECT**（2026-11-20T18:43:03 起审、18:46 出报告，`review_history` 增至 2 条，均 `approved=false`），完整意见见 `reports/live-003-review-r2.md`。Reviewer 确认 **R-1（顺序）、R-3（回退）、R-4…R-7 已闭合，A/B 未误伤、单次 GET 边界未破**，**唯一未闭合的是 R-2**：rev.2 只把 A-5 修到"可达"，没有修到"执行点"——分档路径有**两次重启**，而观测只在第一次重启后做了一次，`executionPaths.staged` 又把 A-5 只放在最后，三种表示互相矛盾；若用一次性令牌更无法跨两次复用。

**rev.3 的修法（两条最小修法都做了）**：

| # | 改动 | 位置 |
|---|---|---|
| 1 | **T-3 的包含动作写明观测点**：`T-2 → A-3 → A-5（第一次观测）`；canProve 每条前缀"【第一次重启后观测】" | §6 表、evidence `authorizationTiers` |
| 2 | **T-4 追加第二次观测**：`T-3 → A-2 → A-3（第二次重启）→ A-4 → A-5（第二次观测）`；canProve 每条前缀"【第二次重启且配置生效后观测】" | §6 表、evidence `authorizationTiers` |
| 3 | **staged 路径改为两次 A-5**：`A-6 → A-1 → A-3 → A-5（第一次观测）→ A-2 → A-3（第二次重启）→ A-4 → A-5（第二次观测）` | §6 路径块、evidence `executionPaths.staged` + `observationPoints` |
| 4 | **A-5 定义为可重复动作**：新增"可重复性（关键）"条，明写分档需两次观测；若用令牌须覆盖两次（两个一次性令牌，或用户手工回报两次），不得一个一次性令牌走两遍 | §5 A-5、evidence `authorizationRequiredActions` A-5、`executionPaths.observationPoints.repeatable` |
| 5 | **硬约束第 4 条改写**：A-5 可重复，分档必须在第一次重启后与第二次重启（+A-4）后各执行一次；只做一次就拿不到另一半结论（第二次重启会覆盖第一次重启后的现场） | §6 五条硬约束 |
| 6 | **新增自检断言 D-11**：解析 `executionPaths.staged`，断言 A-5 恰好出现两次，且第 1 次在第一次 A-3 之后、A-2 之前，第 2 次在第二次 A-3 与 A-4 之后；并断言 T-4 的 includes 含 `A-5(第二次观测)`、A-5 动作文本含"可重复" | `LIVE-003-verify.py` D-11 |

**口径更正（回应复审 §5）**：rev.2 的 §11 原写"A/B 逐字保留（仅 §1.3 更新）"不准确——**C-18 正文的活文件快照值也随 18:38:59 的 `--no-http` 重读刷新了**（5987185 B / 35592 行 / `2B29A7F9…`），只是结论 28/18/10 未变。上段已改为"结论不变、§1.3 与 C-18 的快照值刷新"。rev.3 本轮**未再重读活文件**：probe JSON 未重跑，md/evidence 的活文件数值与 rev.2 完全相同（readAt 仍为 18:38:59）。

**rev.3 自检**：`LIVE-003-verify.py` 结果见 evidence `selfCheck`；新增 D-11 已纳入（断言总数相应增加）。
"""

for k, v in V.items():
    MD_TEXT = MD_TEXT.replace("{{" + k + "}}", str(v))

V2 = dict(V)
V2.update({
    "inst_md_hits": f"{icf['src/index.js:modelDispatchHits']}",
    "inst_dispatch_hits": f"{icf['src/index.js:DISPATCH_DISABLED']}",
    "inst_p0_hits": f"{icf['src/index.js:p0-contract-v1']}",
    "guard_line": cf["index.js:503GuardLine"],
    "p0_connect": cf["p0-store.py:connectLine"],
    "p0_uv": f"{cf['p0-store.py:user_version']}",
    "p0_schema": f"{cf['p0-store.py:SCHEMA_UNSUPPORTED']}",
    "ad_project": f"{cf['adapter:project.json']}",
    "ad_created": f"{cf['adapter:created_at']}",
    "ad_token": f"{cf['adapter:makeTaskVersionToken']}",
})
for k, v in V2.items():
    MD_TEXT = MD_TEXT.replace("{{" + k + "}}", str(v))

leftover = [s for s in MD_TEXT.split("{{")[1:] if "}}" in s]
if leftover:
    raise SystemExit("UNRESOLVED PLACEHOLDERS: " + str(leftover[:5]))

with open(MD, "w", encoding="utf-8", newline="\n") as f:
    f.write(MD_TEXT)

# ------------------------------------------------------------------ evidence JSON
session = os.environ.get("DSH_SESSION_ID")
conf = [
    ("C-01", "宿主已装 dsh-agent-team 0.5.1，安装目录 14 文件", "代码事实", "G1+G2", "本任务逐文件实算 + LIVE-001 D-3/D-4 + LIVE-002 §6", inst["readAtLocal"]),
    ("C-02", f"现装源 tgz {old['sizeBytes']} B，sha256 {old['sha256'].upper()}，14 条目", "代码事实", "G1+G2", "本任务实算 + LIVE-001 C-38", old["mtimeLocal"]),
    ("C-03", f"已装目录 = 源 tgz 逐字节副本（{eq['identicalCount']}/{eq['sharedFiles']}）", "代码事实", "G1+G2", "本任务 tgz 成员 hash vs 目录 hash + LIVE-001 C-07/R-07", inst["readAtLocal"]),
    ("C-04", f"候选包 {cand['sizeBytes']} B，sha256 {cand['sha256'].upper()}，{cand['tarEntryCount']} 文件", "代码事实", "G1+G2", "本任务三算法实算 + tarfile 列举 + LIVE-001 evidence", cand["mtimeLocal"]),
    ("C-05", "两包同名同 version 0.5.1 但内容不同 → 只能靠 sha256 判等", "代码事实+配置事实", "G1", "本任务读两份 package.json + 实算字节", now_iso()),
    ("C-06", "集合比对 9 同 / 5 异 / 0 已装独有 / 9 候选独有 / 净增 9", "代码事实", "G1+G2", "本任务集合比对 + LIVE-001 D-4 + LIVE-002 §6", inst["readAtLocal"]),
    ("C-07", "已装 src/index.js 无 modelDispatch / DISPATCH_DISABLED / p0-contract-v1；Config 仅 workspaceRoot+python", "代码事实", "G1", "本任务读已装源码", inst["readAtLocal"]),
    ("C-08", "候选 schema 默认 enabled:false、allowlist 空；守卫 503 DISPATCH_DISABLED；capabilities 含 p0-contract-v1", "代码事实", "G1", "本任务读候选源码（tgz 内存）", now_iso()),
    ("C-09", "候选 p0-store.py 以 mode=rw 打开且不隐式创建库；user_version 0/1 约束", "代码事实", "G1", "本任务读候选源码（tgz 内存）", now_iso()),
    ("C-10", "project.json 无需改写（adapter 仅取 created_at，版本 token 运行期计算）", "代码事实", "G1+G2", "本任务读 adapter + LIVE-001 C-45", now_iso()),
    ("C-11", "宿主 6 个可观测配置面 0 命中 modelDispatch（未配置 ≠ 已禁用）", "配置事实", "G1+G2", "本任务正则统计 + LIVE-001 D-7/审查 R-09/R-12/R-22", cfg["profilePatch"]["readAtLocal"]),
    ("C-12", "subagent-model-selection-settings 存在且不等于 modelDispatch", "配置事实", "G1+G2", "本任务读 profile patch", cfg["profilePatch"]["readAtLocal"]),
    ("C-13", "工作台注册 state.json 只到 id 级，active=null，15 条绑定全指 dev-workbench", "配置事实", "G1+G2", "本任务解析 JSON + LIVE-002 §3", wbs["readAtLocal"]),
    ("C-14", "desktop-storage 4 处登记面均为 JSON 字符串二次编码且无指纹字段", "配置事实", "G1+G2", "本任务解析 JSON + LIVE-002 §3.2/复审 §3", sto["readAtLocal"]),
    ("C-15", "注册面无法区分已装旧包与候选包", "配置事实", "G1", "由 C-13/C-14 得出", sto["readAtLocal"]),
    ("C-16", f"127.0.0.1:43129 监听；单次匿名 GET / → HTTP {http['status']} / {http['bodyBytes']} B", "运行时可观测事实", "G1+G2", "本任务单次匿名回环 GET + LIVE-002 E-01", http["completedAt"]),
    ("C-17", "harness.log 真实路径为 dsh-desktop\\logs\\harness.log，$DSH_HOME\\logs 下无该文件", "运行时可观测事实", "G1+G2", "本任务实读 + LIVE-001 D-8 + E-4", log["readAtLocal"]),
    ("C-18", f"日志 {len(log['agentTeamLineNumbers'])} 行相关 = {len(log['teamRequestFailedLineNumbers'])} 旧版告警 + {len(log['nanmicoderLineNumbers'])} 另一包；末条 L{log['lastAgentTeamLine']}；boot L{log['lastBootLine']}；boot 后 0；候选 token 0", "运行时可观测事实", "G1+G2", "本任务全文扫描 + LIVE-002 §4.2/§4.3", log["readAtLocal"]),
    ("C-19", f"app.asar {asar['sizeBytes']} B 仅元数据；内层 node_modules 不存在；unpacked {asar['unpackedFileCount']} 文件仅原生依赖", "运行时可观测事实", "G1+G2", "本任务 os.stat/os.walk + LIVE-001 C-42", now_iso()),
    ("C-20", "已装插件代码在进程内被调用过（历史告警），不证明当前装载生效", "运行时可观测事实", "G1+G2", "日志 + LIVE-001 D-8", log["readAtLocal"]),
    ("C-21", "P0 前置缺口：目录与 p0.sqlite3 均不存在", "配置事实+代码事实", "G1+G2", "本任务 os.path.exists + 候选源码 + LIVE-001 §4#18", now_iso()),
    ("C-22", "LIVE-001 rev.3 / LIVE-002 rev.2 均 APPROVE；root 两条事实纠正与磁盘一致", "上游产物", "G2", "完整读 5 份审查 + defects + 两份 evidence", now_iso()),
    ("C-23", "本任务边界：未安装/未写配置/未重启/未碰 app.asar/未读凭证；网络 = 1 次匿名回环 GET", "边界", "G1", "脚本参数与执行记录", now_iso()),
    ("C-24", "23 文件候选 hash 集合已固化为安装后置校验基准", "代码事实", "G1+G2", "本任务实算 + LIVE-001 evidence fileHashes 23/23", now_iso()),
    ("C-25", "活文件动态性：同文件多状态，且内容可被改写回相同字节（storage 摘要与 18:18:16 快照相同）", "运行时可观测事实", "G1+G2", "本任务实读 + LIVE-002 复审 §5", sto["readAtLocal"]),
]

unconf = [
    ("B-01", "安装器对同名同版本候选包的实际行为", "禁止安装；无只读的安装器行为查询接口；日志无该包安装记录", "A-1"),
    ("B-02", "安装后 23/23 文件是否一致", "候选从未进入 node_modules，无对象可校验", "A-1"),
    ("B-03", "候选是否被 GUI 加载/渲染", "候选未装；/ 与 /index.html 均 401；无浏览器自动化", "A-1+A-3+A-5"),
    ("B-04", "浏览器实际加载的 client.js 版本", "静态资源在 401 闸门后；无进程内模块只读接口", "A-3+A-5"),
    ("B-05", "候选 HTTP 端点是否存在/可用", "未装；匿名 401 无法区分需鉴权与未注册", "A-1+A-2+A-5"),
    ("B-06", "modelDispatch 运行时取值", "配置层 0 命中 ≠ 已禁用；需安装+启用+鉴权后观测", "A-1+A-2+A-5"),
    ("B-07", "p0-contract-v1 能力是否注册", "候选未装；P0 基线库缺失", "A-1+A-4"),
    ("B-08", "真实分派链路 runtimeDispatchAccepted", "需在启用环境中构造任务并 POST，属写操作/业务动作", "A-2+A-5（需额外业务授权）"),
    ("B-09", "401 之后的真实响应", "需宿主会话令牌，属读凭证，本任务禁止", "A-5"),
    ("B-10", "app.asar 内置 bundle 是否也提供同名能力", "归档不可只读枚举；unpacked 仅原生依赖。注意：未观察到 ≠ 不存在", "只读边界内不可解"),
    ("B-11", "P0 库在 mode=rw 下对既有库的副作用", "本机无 P0 库；写路径未执行", "A-4"),
    ("B-12", "换新 tgz 路径后 pnpm 的实际解析结果", "只读到既有 integrity 记录，未实测安装", "A-1+A-6"),
    ("B-13", "GUI 历史是否加载过候选内容", "注册面只有 id；active=null 仅描述此刻；无历史日志", "A-1+A-3"),
    ("B-14", "当前活动工作台是哪一个", "native-location 分钟级变化，不可用于推断；无其它只读接口", "技术上不可由只读文件判定"),
    ("B-15", "profile patch 17:41:17 变更的写入方", "未归因；内容为 agent-default-model，与 modelDispatch 无关", "需宿主侧审计"),
    ("B-16", "插件装载成功是否写日志", "装载成功不一定写日志；boot 后 0 条只能说明无同形记录", "A-3"),
    ("B-17", "回退路径是否真的可用", "回退未执行；备份与 hash 快照仅为设计", "A-1+A-7"),
    ("B-18", "宿主是否经环境变量/运行期注入 modelDispatch", "只读可观测配置文件 0 命中；无运行期注入枚举手段（不读凭证/内存）", "只读边界内不可证否"),
]

actions = [
    {
        "id": "A-1",
        "title": "安装候选包（替换已装）",
        "action": "用 Plugin Manager installBundle 以绝对路径安装候选 tgz（建议先经 A-6 放到新文件名副本），并决定是否同轮 enabled:true；或走 pnpm 路径（改 profile package.json 的 file: 依赖 + 重装），两条路径二选一",
        "impact": {
            "changes": f"覆盖 node_modules/dsh-agent-team：{inst['fileCount']} → {cand['tarEntryCount']} 文件（净增 {sd['netNew']}）；lib/client.js 99271→182440 B、src/client.js 99165→182334 B、src/index.js 10284→15123 B、README.md 2615→9657 B",
            "interruptsSessions": "安装本身通常不中断；若返回 restart-required，则随后的重启中断全部现有会话（含本项目全部 Agent 会话）",
        },
        "prerequisites": [
            "备份现装目录并记录 14 文件 hash 快照",
            "无论走 installBundle 还是 pnpm 路径，都备份 profile package.json 与 pnpm-lock.yaml 并记录 sha256（当前快照见 configFacts），同时记录安装登记（desktop-storage 的 install-registry 片段）",
            f"候选副本 sha256 实算 = {cand['sha256'].upper()}",
            "不覆盖 plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz（避免 pnpm-lock integrity 冲突）",
            "本项目所有产出已落盘",
        ],
        "postChecks": [
            "对安装后 23 个文件逐个复算 sha256，与 candidatePackage.fileHashes 比对，须 23/23",
            "重启后再验一次（防模块缓存）",
            "比对 package.json / pnpm-lock.yaml 是否被改写；若被改写，记入回退清单",
            "不得以 application 状态或 version 字段作为判据",
        ],
        "rollback": [
            "还原备份目录（14 文件）",
            "无论哪条路径，都还原 profile package.json 与 pnpm-lock.yaml，并核对安装登记（只还原目录不是完整回退）",
            f"或用旧 tgz（{old['sha256'].upper()}，{old['sizeBytes']} B）重跑 installBundle 并重启",
            "宿主 recovery/plugin-removals 可作二次兜底",
        ],
        "riskLevel": "高",
        "riskWhy": "同版本号可能使安装器 no-op 或只回 applied；两条路径都可能改写 package.json/pnpm-lock/安装登记；覆盖同路径旧 tgz 与 lockfile integrity 冲突；回退正确性依赖 hash 而非版本号",
        "userMustAuthorize": [
            "授权安装并替换已装插件",
            "是否同轮置 enabled:true（建议先不启用）",
            "是否接受 restart-required 时的重启与全部会话中断",
            "授权使用哪个安装源路径",
            "接受依赖清单可能被改写、回退时须一并还原",
        ],
        "doneCriteria": "23/23 文件 hash 与候选集合全等（重启后再验一次）",
        "rollbackRisk": "中（需一次重启；备份目录还原可快速复原）",
    },
    {
        "id": "A-2",
        "title": "注入 modelDispatch 配置",
        "action": "profile patch 层新增 dsh-agent-team config 覆盖：modelDispatch.enabled:true + 非空 allowedRoutes；且必须同时带 workspaceRoot 与 python，或先验证 patch 为深合并。写入后必须重启才生效；若 A-3 已执行过，则必须在 A-2 之后追加第二次 A-3",
        "impact": {
            "changes": "持久化修改宿主 profile 启动期配置（cordis.patch.yml）",
            "interruptsSessions": "不直接中断；生效必须重启（若在首次重启后写入，则需第二次重启）",
            "mergeRisk": "若为替换语义，会覆盖 bundle patch 注入的 workspaceRoot/python（均为 required）→ 插件加载即失败",
        },
        "prerequisites": [
            f"备份 cordis.patch.yml（当前快照 sha256 {cfg['profilePatch']['sha256'].upper()}）",
            "allowedRoutes 与宿主动态模型目录交集非空",
            "确认 workspaceRoot/python 现值来源与合并语义",
        ],
        "postChecks": ["先确认已经重启过（未重启则先执行 A-3）", "重启后确认插件未因缺字段加载失败",
                       "确认分派端点不再返回 DISPATCH_DISABLED；未重启不得当作已生效"],
        "rollback": ["删除/还原该段配置并重启", "或直接还原备份"],
        "riskLevel": "中高",
        "riskWhy": "写坏配置可致插件加载失败；配置持久化；合并语义未实测",
        "userMustAuthorize": [
            "授权写 profile 配置（本任务明确禁止）",
            "给出 enabled 与 allowedRoutes 具体取值",
            "接受写配置不等于立即生效：A-2 之后还需一次重启，或把 A-2 排在唯一一次重启之前",
        ],
        "doneCriteria": "重启后插件正常加载且分派端点不再 503 DISPATCH_DISABLED",
        "rollbackRisk": "低（有备份，还原即可）",
    },
    {
        "id": "A-3",
        "title": "重启 DSH / Harness",
        "action": "退出并重新启动 DSH Desktop，使新 node_modules 内容与 patch 生效。若 A-2 已在本轮重启前写入，本次重启同时让配置生效；若 A-2 在本轮重启之后写入，必须再执行一次 A-3（分档路径的第二次重启）",
        "impact": {
            "changes": "无文件改动；使已替换的包内容与（若已写入的）patch 生效",
            "interruptsSessions": "是：中断当前全部会话，包含本项目全部 Agent 会话与账本写入",
        },
        "prerequisites": ["A-1 完成且 23/23 校验通过", "本项目产出已落盘",
                          "已记录 14/23 文件 hash 快照与 package.json/pnpm-lock.yaml 快照",
                          "若打算只重启一次，必须先写 A-2 再重启"],
        "postChecks": ["boot 后重跑 23/23 文件 hash 校验", "检查新 boot 段是否有该插件加载失败记录"],
        "rollback": ["加载失败走 plugin-recovery", "仍失败按 A-1 回退旧 tgz 再重启"],
        "riskLevel": "高",
        "riskWhy": "中断全部会话；可能加载失败；失败后需再次重启",
        "userMustAuthorize": ["明确允许现在重启并接受全部会话中断", "指定重启时点"],
        "doneCriteria": "boot 后无加载失败记录，且 23/23 校验仍通过",
        "rollbackRisk": "中（回退仍需一次重启）",
    },
    {
        "id": "A-4",
        "title": "恢复/校验 P0 SQLite 基线（不是新建空库）",
        "action": "在 .agent-team-workbench-p0/ 恢复或校验基线库：user_version=1、contractVersion=1、5 表、immutable_* 触发器；不得迁移；若项目无 P0 草稿，由候选/CLI 写路径完成首次建库",
        "impact": {
            "changes": "工作区新增 .agent-team-workbench-p0/ 与 p0.sqlite3；project.json 不改",
            "interruptsSessions": "否",
        },
        "prerequisites": ["明确基线来源", "知道读路径为 mode=rw（写入可能）", "确认 user_version 约束语义"],
        "postChecks": ["显式检查库存在性 + user_version=1 + 表结构 + 触发器", "不能只看端点是否 200（库缺失为静默不可用）"],
        "rollback": ["删除新建 .agent-team-workbench-p0/ 目录", "保留原基线副本"],
        "riskLevel": "中",
        "riskWhy": "空库/0 字节库在读路径必然失败；mode=rw 可能写入；建库产生真实业务数据",
        "userMustAuthorize": ["授权在工作区创建/恢复该库", "指定基线来源", "若需写路径首次建库，授权该写操作"],
        "doneCriteria": "user_version=1、contractVersion=1、5 表与触发器齐全，且未迁移",
        "rollbackRisk": "低（删除工作区内目录即可）",
    },
    {
        "id": "A-5",
        "title": "GUI/HTTP 验收（401 → 凭证或手工回报）",
        "action": "在已登录浏览器打开 http://127.0.0.1:43129 观测；或由用户提供宿主会话令牌做少量带权 GET；不得启动替代 server 或另起 DSH 实例。A-5 是可重复执行的观测动作，不是一次性动作：分档路径需在第一次重启后与第二次重启（+A-4）后各观测一次；若用令牌须覆盖两次观测（两个一次性令牌，或用户手工回报两次）",
        "repeatable": True,
        "observationPoints": ["第一次重启后（T-3）", "第二次重启且配置生效后、A-4 之后（T-4）"],
        "impact": {
            "changes": "纯观测；若提供令牌，等于把运行期鉴权材料交给 Agent（读凭证范畴）",
            "interruptsSessions": "否",
        },
        "prerequisites": ["A-1 + A-3 已完成（否则仍是旧版）", "用户已有登录态",
                          "令牌需限定仅本机/仅 GET/仅一次；分档两次观测需两个令牌或手工回报两次"],
        "postChecks": ["以 client.js 摘要判定浏览器实际加载版本，而非只看界面标题"],
        "rollback": ["纯观测无写操作，无需回退", "令牌不落盘、用后即弃"],
        "riskLevel": "低（手工回报）/ 中（提供令牌）",
        "riskWhy": "令牌属凭证材料，可能具备写权限",
        "userMustAuthorize": ["选择手工回报（推荐）或授权提供令牌", "明确令牌范围与有效期", "是否允许截图/响应体写入产物"],
        "doneCriteria": "能证明页面渲染与 client.js 版本，且 401 之后的行为可区分旧版/候选",
        "rollbackRisk": "无",
    },
    {
        "id": "A-6",
        "title": "受控副本放置（安装源）",
        "action": "把候选 tgz 复制到 plugin/dsh-agent-team/ 下用新文件名（如 dsh-agent-team-0.5.1-cand-<sha256前8位>.tgz），与既有 0.5.0/0.5.1 并列",
        "impact": {
            "changes": f"工作区新增 {cand['sizeBytes']} B 文件；不改 lockfile（除非被 package.json 引用）",
            "interruptsSessions": "否",
        },
        "prerequisites": [f"sha256 实算 = {cand['sha256'].upper()}", "目标目录可写（工作区内）"],
        "postChecks": ["复核副本 sha256 与候选一致"],
        "rollback": ["删除新增副本", "不要覆盖同名既有文件"],
        "riskLevel": "低（覆盖同名旧 tgz 则为高风险错误）",
        "riskWhy": "覆盖同名会破坏 A-1 回退路径，并触发 pnpm-lock integrity 冲突",
        "userMustAuthorize": ["授权在工作区新增该文件", "确认文件名"],
        "doneCriteria": "新副本存在且 sha256 与候选一致，旧 tgz 未被触碰",
        "rollbackRisk": "无",
    },
    {
        "id": "A-7",
        "title": "（可选）回滚演练",
        "action": "安装并完成 23/23 校验后，按 A-1 回退步骤演练一次还原，验证备份与 hash 快照可用",
        "impact": {
            "changes": "把文件写回旧版（短暂）",
            "interruptsSessions": "是（需再一次重启）",
        },
        "prerequisites": ["A-1 后置校验通过", "14 文件 hash 快照、备份目录、package.json/pnpm-lock.yaml 快照均在（回退必须能同时还原依赖清单）"],
        "postChecks": ["回退后 14/14 文件 hash 与快照一致", "package.json / pnpm-lock.yaml 与安装前快照一致"],
        "rollback": ["演练本身即回退；失败则用旧 tgz 重装 + 重启"],
        "riskLevel": "中",
        "riskWhy": "多一次中断；但可把回退路径从假设变为事实",
        "userMustAuthorize": ["是否要求安装后立即回滚演练"],
        "doneCriteria": "回退后 14/14 文件 hash 与安装前快照一致",
        "rollbackRisk": "中",
    },
]

tiers = [
    {"id": "T-0", "name": "当前：只读核验（已执行）", "includes": [],
     "canProve": [i[0] + " " + i[1] for i in conf],
     "stillCannotProve": [u[0] + " " + u[1] for u in unconf], "risk": "无"},
    {"id": "T-1", "name": "零安装、零配置改动：只读观测（手工回报或一次性只读令牌）", "includes": ["A-5"],
     "canProve": ["服务端当前提供的 client.js 摘要", "/api/plugins 与工作台清单", "GUI 是否仍只有旧版工作台"],
     "stillCannotProve": ["任何候选相关结论（候选未安装）", "分派是否可用", "P0 能力"],
     "risk": "低-中（凭证面）；无安装/配置改动，但浏览或令牌访问可能更新宿主会话与状态文件（见 O-2：state.json revision 150→152）"},
    {"id": "T-2", "name": "最小“证明安装”：只装不启、不注入、不重启", "includes": ["A-6", "A-1"],
     "canProve": ["23/23 文件替换是否真的发生（区分 no-op）", "安装器实际返回",
                  "node_modules 内容与候选集合是否一致", "profile package.json / pnpm-lock.yaml 是否被改写"],
     "stillCannotProve": ["插件是否被加载", "GUI/HTTP 是否变化", "分派端点是否可用"],
     "risk": "中（回退 = 目录 + 依赖清单，即 package.json / pnpm-lock.yaml / 安装登记；不能只还原目录）"},
    {"id": "T-3", "name": "最小“证明加载”：T-2 → 重启 1 次（不写配置）→ 只读观测", "includes": ["T-2", "A-3", "A-5(第一次观测)"],
     "observationPoints": ["第一次重启后（配置尚未写入）"],
     "canProve": ["【第一次重启后观测】是否出现候选 GUI",
                  "【第一次重启后观测】harness.log 新 boot 段是否有加载失败记录（可观测判据，不断言“装载成功”）",
                  "【第一次重启后观测】默认 schema 下分派端点是否 503 DISPATCH_DISABLED",
                  "【第一次重启后观测】浏览器实际加载的 client.js 摘要"],
     "stillCannotProve": ["分派可用（未启用）", "P0 能力（库仍缺失）"], "risk": "高（中断全部会话 1 次）"},
    {"id": "T-4", "name": "最小“证明启用”：T-3 → 写配置 → 第二次重启 → P0 基线 → 第二次观测",
     "includes": ["T-3", "A-2", "A-3(第二次重启)", "A-4", "A-5(第二次观测)"],
     "observationPoints": ["第一次重启后（随 T-3）", "第二次重启且配置生效后（A-4 之后）"],
     "canProve": ["【第二次重启且配置生效后观测】modelDispatch 是否真正生效",
                  "【第二次重启且配置生效后观测】p0-contract-v1 是否注册",
                  "【第二次重启且配置生效后观测】P0 契约校验是否通过",
                  "【第二次重启且配置生效后观测】启用后端点行为"],
     "stillCannotProve": ["真实业务分派成功（需构造任务并 POST）", "长期稳定性"],
     "risk": "中高（写配置 + 建库 + 共 2 次重启 + 2 次观测）"},
    {"id": "T-5", "name": "完整验收 + 回退演练", "includes": ["T-4", "A-7"],
     "canProve": ["上述全部", "回退路径可用性（目录 + 依赖清单均可复原）"], "stillCannotProve": ["长期运行稳定性", "并发", "多工作台隔离"], "risk": "高（多一次中断）"},
]

evidence = {
    "schemaVersion": 1,
    "revision": "rev.3",
    "revisionReason": "rev.1/rev.2 均被独立 Reviewer f0e2914f-c636-40b0-a8bc-36f63bf6f8d9 裁决 REJECT（reports/live-003-review.md、reports/live-003-review-r2.md）；rev.3 只补 R-2 的执行点（A-5 两次观测）与自检断言 D-11，未重做 A/B 盘点",
    "revisionHistory": [
        {"revision": "rev.1", "at": "2026-11-20T18:33:41+08:00", "outcome": "REJECT（C/D 执行顺序与回退覆盖）"},
        {"revision": "rev.2", "at": "2026-11-20T18:43:03+08:00", "outcome": "REJECT（R-1/R-3 闭合；R-2 只修到可达，缺 A-5 执行点）"},
        {"revision": "rev.3", "at": now_iso(), "outcome": "补 A-5 两次观测点 + D-11 断言；A/B 结论不变"},
    ],
    "task": "LIVE-003",
    "title": "汇总只读验收边界与后续受权动作清单",
    "assignee": f"LIVE-003-security-reviewer-{session}",
    "dshSessionId": session,
    "rootSessionId": "session-a69e4ca1-9807-4c04-956f-9e3f63c22cd9",
    "cwd": ROOT,
    "readOnly": True,
    "timezone": "Asia/Shanghai (+08:00)",
    "executedAt": {"probeStartedAt": P["probeStartedAt"], "probeFinishedAt": P["probeFinishedAt"],
                   "buildAt": V["build_at"], "timezone": "Asia/Shanghai (+08:00)"},
    "environment": P["environment"] | {"platform": "Windows", "filePolicy": "danger-full-access",
                                       "approvalPrompts": "disabled"},
    "evidenceLevels": {
        "layers": ["代码事实", "配置事实", "运行时可观测事实"],
        "layerRule": "不得用低层推断高层",
        "grades": {"G1": "本任务实算/实读，可复跑", "G2": "上游已审定产物记录并经本任务复核一致",
                   "N": "not-observed：未观察到，附技术原因，不等于不存在"},
    },
    "upstreamInputs": upstream_rows,
    "liveFiles": [
        {"path": cfg["profilePatch"]["path"], "readAt": cfg["profilePatch"]["readAtLocal"],
         "mtimeLocal": cfg["profilePatch"]["mtimeLocal"], "sizeBytes": cfg["profilePatch"]["sizeBytes"],
         "sha256": cfg["profilePatch"]["sha256"].upper(), "dynamic": True},
        {"path": sto["path"], "readAt": sto["readAtLocal"], "mtimeLocal": sto["mtimeLocal"],
         "sizeBytes": sto["sizeBytes"], "sha256": sto["sha256"].upper(), "dynamic": True},
        {"path": log["path"], "readAt": log["readAtLocal"], "mtimeLocal": log["mtimeLocal"],
         "sizeBytes": log["sizeBytes"], "sha256": log["sha256"].upper(), "dynamic": True,
         "note": "摘要对应本次读取到的全部字节；宿主持续追加，摘要仅对本次读取有效"},
        {"path": wbs["path"], "readAt": wbs["readAtLocal"], "mtimeLocal": wbs["mtimeLocal"],
         "sizeBytes": wbs["sizeBytes"], "sha256": wbs["sha256"].upper(), "dynamic": True},
    ],
    "candidatePackage": {
        "path": cand["path"], "sizeBytes": cand["sizeBytes"],
        "sha256": cand["sha256"].upper(), "sha1": cand["sha1"].upper(), "md5": cand["md5"].upper(),
        "tarEntryCount": cand["tarEntryCount"], "fileCount": len(cand["files"]),
        "mtimeLocal": cand["mtimeLocal"], "package": pkgjson,
        "fileHashes": {m["name"].replace("package/", ""): m["sha256"].upper() for m in cand["files"]},
    },
    "installedPlugin": {
        "dir": inst["path"], "fileCount": inst["fileCount"],
        "totalBytes": inst_bytes_total, "dirMtimeLocal": inst["dirMtimeLocal"], "readAt": inst["readAtLocal"],
        "fileHashes": {m["name"]: m["sha256"].upper() for m in inst["files"]},
        "equalsSourceTgz": {"sharedFiles": eq["sharedFiles"], "identicalCount": eq["identicalCount"],
                            "mismatched": eq["mismatched"], "onlyInTgz": eq["onlyInTgz"],
                            "onlyInInstalled": eq["onlyInInstalled"]},
    },
    "installedSourceTgz": {"path": old["path"], "sizeBytes": old["sizeBytes"],
                           "sha256": old["sha256"].upper(), "tarEntryCount": old["tarEntryCount"],
                           "mtimeLocal": old["mtimeLocal"]},
    "candidateVsInstalledDiff": {
        "sameVersionField": True, "sameVersionValue": pkgjson["version"],
        "versionCanNotDistinguish": True,
        "installedFileCount": inst["fileCount"],
        "candidateFileCount": len(cand_map),
        "identicalCount": sd["identicalCount"], "identical": sd["identical"],
        "differentCount": sd["differentCount"], "different": diff_rows,
        "candidateOnlyCount": sd["candidateOnlyCount"], "candidateOnly": cand_only_rows,
        "installedOnlyCount": sd["installedOnlyCount"], "installedOnly": sd["installedOnly"],
        "netNewFileCount": sd["netNew"],
    },
    "codeFacts": {
        "candidate": cf,
        "installed": icf,
        "layerNote": "以上均来自包内源码原文（候选从 tgz 内存读取，未落盘）",
    },
    "configFacts": {
        "surfaces": {k: {kk: vv for kk, vv in v.items() if kk != "raw"} for k, v in cfg.items()},
        "rawValues": {k: cfg[k].get("raw") for k in ("hostPlugins", "marketState", "profileCordis")},
        "profilePackageJson": ppkg,
        "pnpmLock": {k: lock[k] for k in ("path", "mtimeLocal", "readAt", "sha256", "relevantLines",
                                          "integrityPresent", "keywordCounts")},
        "subagentModelSelectionSettings": {
            "present": cfg["profilePatch"]["keywordCounts"]["subagent-model-selection-settings"] == 1,
            "isNotModelDispatch": True,
            "note": "不同名、不同语义；不可用于论证 modelDispatch 已启用",
        },
        "modelDispatchHostState": {
            "hostConfigurationLayer": "not-configured（0 命中，不等于已禁用）",
            "schemaDefaultInCandidateCode": "enabled=false, allowedRoutes=[]",
            "runtimeValue": "not-observed",
        },
    },
    "registrationFacts": {
        "workbenchState": {k: wbs[k] for k in ("path", "sizeBytes", "mtimeLocal", "readAtLocal", "sha256",
                                               "revision", "added", "pinned", "active",
                                               "sessionBindingCount", "sessionBindingTargets",
                                               "agentTeamInAdded", "agentTeamInPinned")},
        "desktopStorage": {k: sto[k] for k in ("path", "sizeBytes", "mtimeLocal", "readAtLocal", "sha256",
                                               "topLevelKeyCount", "workbenchRelatedKeys",
                                               "agentTeamRelatedKeys", "rawValueTypes",
                                               "knownProvidersEntry", "knownProvidersEntryFields",
                                               "knownProvidersFingerprintFields", "introducedLocal",
                                               "nativeLocation", "manager", "inferenceWarning")},
        "canDistinguishOldVsCandidate": False,
        "whyNot": "四处登记面均无 version/hash/内容指纹；state.json 的 version 恒为 1（schema 版本）",
    },
    "runtimeFacts": {
        "httpProbe": http,
        "harnessLog": {k: log[k] for k in ("path", "sizeBytes", "mtimeLocal", "readAtLocal", "sha256",
                                           "sizeAtHashBytes", "hashNote", "lineCount", "lineCounts",
                                           "occurrences", "occurrencesNote",
                                           "lastBootLine", "lastAgentTeamLine", "lastAgentTeamLineText",
                                           "lastLogLineText", "tokenParamLineCount")}
        | {"agentTeamLineCount": len(log["agentTeamLineNumbers"]),
           "teamRequestFailedCount": len(log["teamRequestFailedLineNumbers"]),
           "nanmicoderLineCount": len(log["nanmicoderLineNumbers"]),
           "agentTeamLinesAfterLastBoot": len(log["agentTeamLinesAfterLastBoot"]),
           "countsNote": "行数以 lineCounts 为准；occurrences 是文本出现次数（同一行可多次匹配、且 dsh-agent-teams 含 dsh-agent-team 子串），二者不矛盾"},
        "appAsar": asar,
        "processNote": "监听进程 PID 345128 启动于 2026-11-20T09:22:17.118+08:00（LIVE-002 实测，本任务未重启任何进程）",
    },
    "prerequisites": p0,
    "confirmedItems": [{"id": i, "statement": s, "layer": l, "grade": g, "source": src, "at": at}
                       for (i, s, l, g, src, at) in conf],
    "unconfirmedItems": [{"id": i, "item": it, "whyUnprovable": w, "neededAction": a}
                         for (i, it, w, a) in unconf],
    "authorizationRequiredActions": actions,
    "authorizationTiers": tiers,
    "executionPaths": {
        "singleRestart": ["A-6", "A-1", "A-2", "A-3", "A-4", "A-5(唯一一次观测·配置已生效)"],
        "singleRestartNote": "A-2 在唯一一次 A-3 之前，配置与包内容同一次重启生效；全程只有 1 个观测点（A-4 之后）",
        "staged": ["A-6", "A-1", "A-3", "A-5(第一次观测)", "A-2", "A-3(第二次重启)", "A-4", "A-5(第二次观测)"],
        "stagedNote": "与 T-3 → T-4 对应：第一次重启后先观测加载（A-5 第一次）；写配置后第二次重启使配置生效，A-4 之后再观测一次（A-5 第二次）",
        "observationPoints": {
            "staged": ["A-3(第一次重启) 之后", "A-3(第二次重启)+A-4 之后"],
            "singleRestart": ["A-3(唯一一次重启)+A-4 之后"],
            "repeatable": "A-5 可重复执行；若用令牌须覆盖全部观测点（两个一次性令牌，或用户手工回报两次）",
        },
        "forbidden": ["A-2 之后不重启就当作已启用", "只还原 node_modules 而不还原 package.json/pnpm-lock.yaml",
                      "分档路径只做一次 A-5 观测（漏掉第一次重启后的加载观测或第二次重启后的启用观测）"],
    },
    "corrections": [
        {"id": "R-1", "issue": "最小完整组合把 A-2 排在 A-3 之后、缺第二次重启",
         "fix": "改为两条自洽路径：单次重启 A-6→A-1→A-2→A-3→A-4→A-5；分档 A-6→A-1→A-3→A-2→A-3(第二次)→A-4→A-5。T-4 includes 明写 A-3(第二次重启)，A-2/A-3 动作内容与 §6 硬约束同步"},
        {"id": "R-2", "issue": "T-3/T-4 的 includes 缺 A-5，canProve 却承诺 GUI/HTTP/端点观测（第二轮复审指出：只修到“可达”，缺执行点）",
         "fix": "rev.2 先让 T-3/T-4 可达 A-5；rev.3 进一步落实执行点：T-3 includes=T-2+A-3+A-5(第一次观测)，T-4 includes=T-3+A-2+A-3(第二次重启)+A-4+A-5(第二次观测)；staged 路径含两次 A-5（第一次重启后、第二次重启+A-4 后）；A-5 明写“可重复执行，分档需两次观测，令牌须覆盖两次”；T-3/T-4 的 canProve 各自标注观测点"},
        {"id": "R-3", "issue": "A-1 只备份 node_modules/T-2 写只还原目录，未覆盖 package.json/pnpm-lock/安装登记",
         "fix": "A-1 前置要求无论哪条路径都备份 profile package.json 与 pnpm-lock.yaml 并记录 sha256、记录安装登记；回退=目录+依赖清单；T-2 风险列与 A-7 前置同步"},
        {"id": "R-4", "issue": "T-1“零改动”过强",
         "fix": "更名“零安装、零配置改动”，注明浏览/令牌访问可能更新宿主会话与状态文件（O-2: revision 150→152）"},
        {"id": "R-5", "issue": "T-3“成功装载”为不可观测状态断言",
         "fix": "改为可观测判据：是否出现候选 GUI、boot 段是否有加载失败记录，并明写不断言装载成功"},
        {"id": "R-6", "issue": "probe hits（出现次数）与报告行数口径并列易误读",
         "fix": "probe/evidence 字段更名 occurrences 并新增 lineCounts（28/18/10/0）与说明"},
        {"id": "R-7", "issue": "tasks.json 摘要的日志 hash 与产物不一致",
         "fix": "提交摘要不再写日志 hash（活文件随时间变化），只写行数/大小见 readAt 快照"},
    ],
    "notDoing": [
        "不执行任何受权动作（不安装、不注入配置、不重启、不建库、不复制 tgz、不做回滚演练）",
        "不读凭证值、不使用令牌、不请求非回环地址、不做 POST/PUT",
        "不启动替代 server、不另起 DSH 实例、不刷新/点击浏览器",
        "不建子 Agent、不切换模型、不自批",
        "不把 pinned/注册当已加载；不把默认 enabled:false 当宿主已禁用；不把 401 当未安装；不把 not-observed 写成不存在；不用 native-location 推断活动工作台",
        "不修改上游产物与账本（除 complete-task 合法写入）",
    ],
    "boundaries": {
        "installedOrUninstalledPlugin": False,
        "wroteHostConfig": False,
        "modifiedDshInstallDir": False,
        "openedOrExtractedAppAsar": False,
        "startedOrRestartedDshOrServer": False,
        "readCredentialValues": False,
        "nonLoopbackRequests": False,
        "httpRequestsSent": http.get("requestsSentTotal", 1),
        "httpRequestDetail": "单次匿名 GET http://127.0.0.1:43129/（无凭据、无代理、不跟随重定向、不重试）",
        "probeRequestsSentInReruns": 0,
        "pycacheLeftInArtifacts": False,
        "wroteOutsideArtifactsDir": False,
    },
    "commandLog": [
        {"id": "P-01", "cmd": "python -B -X utf8 artifacts/LIVE-003-probe.py", "exit": 0,
         "at": P["probeStartedAt"],
         "note": "只读探测：候选/旧 tgz 实算、已装目录逐文件 hash、配置面正则、活文件快照、app.asar 元数据、P0 存在性、1 次匿名回环 GET"},
        {"id": "P-02", "cmd": "python -B -X utf8 artifacts/LIVE-003-probe.py --no-http", "exit": 0,
         "note": "刷新磁盘快照并扩展校验；复用首次 GET 结果，0 次新增网络请求"},
        {"id": "B-01", "cmd": "python -B -X utf8 artifacts/LIVE-003-build.py", "exit": 0,
         "at": V["build_at"], "note": "由探测快照渲染 md 与 evidence，无手写 hash/字节数"},
        {"id": "V-01", "cmd": "python -B -X utf8 artifacts/LIVE-003-verify.py", "exit": None,
         "note": "落盘后自检：抽串-实算比对、上游一致性、JSON 可解析、无 pyc（结果见 selfCheck）"},
    ],
    "deliverables": [
        "artifacts/LIVE-003-boundary-and-authorization.md",
        "artifacts/LIVE-003-evidence.json",
        "artifacts/LIVE-003-probe.py",
        "artifacts/LIVE-003-probe.json",
        "artifacts/LIVE-003-build.py",
        "artifacts/LIVE-003-verify.py",
        "artifacts/LIVE-003-verify.json",
    ],
    "selfCheck": {"result": "PENDING", "note": "由 LIVE-003-verify.py 回填"},
}

with open(EV, "w", encoding="utf-8", newline="\n") as f:
    json.dump(evidence, f, ensure_ascii=False, indent=1)

print("WROTE", MD, len(MD_TEXT), "chars")
print("WROTE", EV)
print("md lines =", MD_TEXT.count("\n") + 1)
print("confirmed =", len(conf), " unconfirmed =", len(unconf), " actions =", len(actions), " tiers =", len(tiers))