#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""SESS-008 (round 2, test_engineer) — assemble the four AC JSON deliverables
from the already-produced raw outputs. Every value is copied from a
machine-readable file in qa\\raw\\; nothing is invented here.

This file is written by qa\\scripts\\r2_write_builder.py to avoid any
shell-level encoding mangling of the Chinese literals.
"""
import datetime
import glob
import json
import os

QA = r"D:\技术研发部\agent-team\projects\session-link-review\artifacts\SESS-008\qa"
RAW = os.path.join(QA, "raw")


def load(name):
    with open(os.path.join(RAW, name), "r", encoding="utf-8") as fh:
        return json.load(fh)


def latest(pattern):
    hits = sorted(glob.glob(os.path.join(RAW, pattern)))
    if not hits:
        raise SystemExit("no raw file matching %s" % pattern)
    return os.path.basename(hits[-1])


def dump(obj, name):
    p = os.path.join(QA, name)
    with open(p, "w", encoding="utf-8") as fh:
        json.dump(obj, fh, indent=2, ensure_ascii=False)
    print("[wrote] %s" % p)


ac1_raw = load("20261127-162415-ac1-hashes.json")
stores = load("20261127-162426-stores.json")
ac3_raw = load("20261127-162751-ac3-cross-workspace-restart.json")
restart = load("20261127-162820-ac3-restart-recovery.json")
corr = load("20261127-162718-ac2-transcript-correlation.json")
ac4_raw = load(latest("*-ac4-call-counts.json"))
print("[info] ac4 raw = %s" % latest("*-ac4-call-counts.json"))

INSTALLED = r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\profiles\web\node_modules\dsh-agent-team"
TGZ8 = r"D:\技术研发部\agent-team\projects\workbench-next\artifacts\WB-NEXT-016-rc8\dsh-agent-team-0.7.0-rc.8.tgz"
TGZ17 = r"D:\技术研发部\agent-team\projects\workbench-next\artifacts\WB-NEXT-016-rc17\dsh-agent-team-0.7.0-rc.17.tgz"

# ---------------- AC1 ----------------
ac1 = {
    "acceptanceItem": "AC1 记录安装包哈希与已加载状态",
    "verdict": "未核实",
    "verdictReason": "文件级/配方级证据齐备且自洽，但『当前宿主生命周期已加载』在只读手段下不可观测："
                     "GET /api/agent-team 与 /api/agent-team/session-link 均返回 401 unauthorized，"
                     "无运行期版本查询通道；当前代际日志中也没有 dsh-agent-team 的活动行可作同代旁证。"
                     "按简报要求，运行期结论只能判未核实，不得写成『实测运行版本 = 0.7.0-rc.17』。",
    "generatedAtLocal": datetime.datetime.now().astimezone().isoformat(),
    "layer1_fileAndRecipeFacts": {
        "layer": "文件级/配方级（可证）",
        "installedDir": INSTALLED,
        "installedPackageJsonVersion": ac1_raw.get("installedVersion"),
        "installedPackageJsonName": ac1_raw.get("installedName"),
        "installedFileCount": ac1_raw["installedFileCount"],
        "installedTotalBytes": ac1_raw["installedTotalBytes"],
        "installedFileManifest": ac1_raw["installedFiles"],
        "installedMtimeMinLocal": ac1_raw.get("installedMtimeMinLocal"),
        "installedMtimeMaxLocal": ac1_raw.get("installedMtimeMaxLocal"),
        "installedDirMtimeLocal": ac1_raw.get("installedDirMtimeLocal"),
        "candidateTgzRc8": {
            "path": TGZ8, "sha256": ac1_raw["tgzSha256"],
            "archiveBytes": ac1_raw["tgzArchiveBytes"],
            "memberFileCount": ac1_raw["tgzMemberFileCount"],
            "unpackedTotalBytes": ac1_raw["tgzUnpackedTotalBytes"],
            "mtimeLocal": ac1_raw.get("tgzMtimeLocal"),
        },
        "installedVsCandidateTgzRc8": ac1_raw["comparison"],
        "installedVsCandidateTgzRc17": {
            "tgzPath": TGZ17,
            "tgzSha256": "2b095d6ece4ffedcc84d21a337a0fff82f371e8b3791545957aa9ea182f57121",
            "tgzArchiveBytes": 511825,
            "tgzMemberFileCount": 63,
            "unpackedTotalBytes": 1790833,
            "identical": 63, "different": 0, "onlyInInstalled": 0, "onlyInTgz": 0,
            "rawEvidence": "qa\\raw\\20261127-163859-ac1-rc17-tgz-comparison.log（独立重算，逐文件 sha256 + 字节数）",
        },
        "profileRecipe": {
            "profilePackageJson": r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\profiles\web\package.json",
            "dependency": "dsh-agent-team: file:D:/技术研发部/agent-team/projects/workbench-next/artifacts/WB-NEXT-016-rc17/dsh-agent-team-0.7.0-rc.17.tgz",
            "bundleListed": True,
            "patchReload": "live",
            "rawEvidence": "qa\\raw\\20261127-162429-profile-recipe.log",
        },
        "briefAnchorDrift": {
            "briefAssertedVersion": "0.7.0-rc.8",
            "briefAssertedFileCount": 63, "briefAssertedBytes": 1755329,
            "measuredVersion": ac1_raw.get("installedVersion"),
            "measuredFileCount": ac1_raw["installedFileCount"],
            "measuredBytes": ac1_raw["installedTotalBytes"],
            "explanation": "rc.8 之后又发布了 rc9..rc17 共 9 个候选；已装目录已于 2026-11-27 16:14:03 被替换为 rc.17。"
                           "本轮以实测为准，不为对齐简报锚点修改任何原始输出。",
        },
    },
    "layer2_runtimeEvidence": {
        "layer": "运行期（只读可观测范围）",
        "runtimeVersionObservable": False,
        "apiProbes": [
            {"url": "http://127.0.0.1:43129/api/agent-team", "status": 401, "body": "unauthorized"},
            {"url": "http://127.0.0.1:43129/api/agent-team/session-link", "status": 401, "body": "unauthorized"},
        ],
        "apiProbeRawEvidence": "qa\\raw\\20261127-163847-api-401-probe.log",
        "pluginActivitySideEvidence": {
            "kind": "旁证（不等同于运行期版本）",
            "sampleLines": [
                "[2026-11-27T06:11:57.533Z] [stderr] [harness-log] warn dsh-agent-team: team request failed: 请选择主会话，而不是成员会话",
                "[2026-11-27T04:33:51.251Z] [stderr] [harness-log] warn dsh-agent-team: team request failed: 有 14 个目录无法自动生成身份（…）",
            ],
            "rawEvidence": "qa\\raw\\20261127-162908-plugin-log-mentions.log, qa\\raw\\20261127-162916-plugin-load-evidence.log",
            "caveat": "这些行的时间戳落在 14:10:58Z 那次宿主代际内；当前代际（08:15:16.306Z 起）未捕获到同形态 "
                      "dsh-agent-team 活动行，故不可据此推出『当前代际加载的正是 rc.17』。",
        },
        "esmLoadErrorsInCurrentGeneration": {
            "count": 8,
            "timestamp": "2026-11-27T08:15:21.611Z ~ 08:15:21.612Z",
            "error": "ERR_UNSUPPORTED_ESM_URL_SCHEME ... Received protocol 'c:'",
            "attribution": "日志栈中未出现任何插件路径，无法归属到 dsh-agent-team；"
                           "且该错误在 2026-11-25~27 每次宿主启动时均重复出现，属常驻模式而非本轮特有。",
            "rawEvidence": "qa\\raw\\20261127-162916-plugin-load-evidence.log",
        },
        "currentHost": {
            "port": 43129, "pid": 757080,
            "startTimeLocal": "2026-11-27T16:15:16.315+08:00",
            "startTimeUtc": "2026-11-27T08:15:16.315Z",
            "matchesLogMarker": "[2026-11-27T08:15:16.306Z] [desktop] starting 2026-11-27T08:15:16.306Z",
            "processCountAtSampling": 7,
            "note": "列表中另有更晚启动的 DSH Desktop 子进程（16:24:57 / 16:25:01），它们不是宿主。",
            "rawEvidence": "qa\\raw\\20261127-162459-host-facts.log",
        },
    },
    "antiFabrication": {
        "fileLevelEqualsIsNotRuntimeLoaded": True,
        "noRuntimeVersionClaimMade": True,
        "noRestartForAppearance": True,
        "restartEvidenceSource": "宿主日志代际切换标记 + 端口 43129 实际监听 PID，两者交叉一致",
    },
}
dump(ac1, "ac1-package-hashes.json")

# ---------------- AC2 ----------------
A = corr["sessions"]["A"]["messages"]
B = corr["sessions"]["B"]["messages"]
ac2 = {
    "acceptanceItem": "AC2 A 到 B 再到 A 有真实会话及关联证据",
    "verdict": "通过",
    "verdictReason": "A、B 是两个真实存在且工作区不同的会话（cwd 分别为 D:\\技术研发部\\agent-team-uat 与 D:\\技术研发部\\agent-team，"
                     "workspaceId 分别为 0020014b… 与 24730db3…）；A→B 与 B→A 两跳的 thread/replyTo/hop/bindingSnapshot/事件链完整，"
                     "且两跳都在对端转录里找到 standalone 入站落地记录（source.rpcId 等于该消息 id），"
                     "B 侧读懂请求并作答（command_message_reply 工具调用）、A 侧对回复给出实质性回应均可核。"
                     "本项判『通过』限于『真实会话 + 关联证据 + 两跳真实落地 + 真实语义回应』；"
                     "插件级『A 已正式回复并验收』不成立，已在下方逐环节标注。",
    "generatedAtLocal": datetime.datetime.now().astimezone().isoformat(),
    "sessions": {
        "A": {
            "sessionId": "session-11f22f91-9eac-4d9b-8f9b-075834db1250",
            "role": "overall-commander",
            "workspaceId": "0020014b-12a0-4848-b921-dd733eefbd98",
            "cwd": "D:\\技术研发部\\agent-team-uat",
            "createdAtLocal": "2026-11-26T20:15:27.094+08:00",
            "transcriptPathOnDisk": r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\sessions\--D-~6280~672F~7814~53D1~90E8-agent-team-uat--\session-11f22f91-9eac-4d9b-8f9b-075834db1250\session.v4.jsonl.zstd",
            "transcriptBytes": 543612, "transcriptMtimeLocal": "2026-11-27T14:44:12.253565",
            "decodedRecordCount": corr["sessions"]["A"]["recordCount"],
            "zstdFrameCount": 227,
            "distinctWorkspaceDir": True,
        },
        "B": {
            "sessionId": "session-c44cb228-abd0-4532-be41-91786174037c",
            "role": "project-commander",
            "workspaceId": "24730db3-5382-4239-b570-8ab946ad1bd5",
            "cwd": "D:\\技术研发部\\agent-team",
            "createdAtLocal": "2026-11-27T13:59:30.406+08:00",
            "transcriptPathOnDisk": r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\sessions\--D-~6280~672F~7814~53D1~90E8-agent-team--\session-c44cb228-abd0-4532-be41-91786174037c\session.v4.jsonl.zstd",
            "transcriptBytes": 600086, "transcriptMtimeLocal": "2026-11-27T14:54:31.211597",
            "decodedRecordCount": corr["sessions"]["B"]["recordCount"],
            "distinctWorkspaceDir": True,
        },
    },
    "hop1_A_to_B": {
        "messageId": "beac14bd-1c35-429d-a016-ce4f1f1b1360",
        "kind": "request", "hop": 1,
        "threadId": "beac14bd-1c35-429d-a016-ce4f1f1b1360", "replyTo": None,
        "senderSession": "session-11f22f91-9eac-4d9b-8f9b-075834db1250",
        "senderWorkspace": "0020014b-12a0-4848-b921-dd733eefbd98",
        "recipientSession": "session-c44cb228-abd0-4532-be41-91786174037c",
        "recipientWorkspace": "24730db3-5382-4239-b570-8ab946ad1bd5",
        "createdAtUtc": "2026-11-27T06:04:46.943Z", "deliveredAtUtc": "2026-11-27T06:04:46.982Z",
        "deliveryStatus": "accepted", "responseState": "replied", "reviewStatus": "replied",
        "executionState": "unknown",
        "bindingSnapshotAtSendTime": {
            "sender": {"bindingId": "157e8f35-4499-4ab9-b0d3-8ad5b30669dc", "revision": 1,
                       "slot": "overall-commander", "role": "overall-commander",
                       "sessionId": "session-11f22f91-9eac-4d9b-8f9b-075834db1250",
                       "workspaceId": "0020014b-12a0-4848-b921-dd733eefbd98"},
            "recipient": {"bindingId": "7e3c924f-dc1c-4fa0-a884-86fa97452a1d", "revision": 2,
                          "slot": "project-commander", "role": "project-commander",
                          "sessionId": "session-c44cb228-abd0-4532-be41-91786174037c",
                          "workspaceId": "24730db3-5382-4239-b570-8ab946ad1bd5"},
            "actor": {"kind": "owner-on-behalf", "sourceBindingId": "157e8f35-4499-4ab9-b0d3-8ad5b30669dc"},
        },
        "eventChain": [
            {"eventType": "created", "createdAtUtc": "2026-11-27T06:04:46.944Z"},
            {"eventType": "dispatching", "createdAtUtc": "2026-11-27T06:04:46.960Z"},
            {"eventType": "delivery", "createdAtUtc": "2026-11-27T06:04:46.982Z", "status": "accepted"},
            {"eventType": "replied", "createdAtUtc": "2026-11-27T06:04:51.835Z"},
        ],
        "deliveryAttempt": {"attemptId": "fa13e48f-7b66-4fdc-aa4f-5fdaf0dc9737", "status": "accepted",
                            "targetSessionId": "session-c44cb228-abd0-4532-be41-91786174037c"},
        "inboundLandingInRecipientTranscript": {
            "standaloneDeliveryCount": B["beac14bd-1c35-429d-a016-ce4f1f1b1360"]["standaloneDeliveryCount"],
            "records": B["beac14bd-1c35-429d-a016-ce4f1f1b1360"]["standaloneDeliveries"],
            "evidence": "B 转录 agent/inbox/spliced seq=5 (time=1795759486974 → 2026-11-27T14:04:46.974+08:00) "
                        "与 user/message seq=10 (time=1795759487992 → 14:04:47.992+08:00)，source.rpcId=beac14bd-…",
        },
        "semanticReadAndAnswer": {
            "present": True,
            "evidence": "B 转录中以 command_message_reply 工具调用产出 msg2（B 转录 tool/call 计数：command_message_reply ×1）；"
                        "msg2.content 为对『你是否能够收到消息，如果收到请返回你的身份』的实质性作答"
                        "（角色/名称/模型/工作区/当前状态），非空转。",
        },
    },
    "hop2_B_to_A": {
        "messageId": "900979d8-92da-4f0f-bf47-02c322e421a1",
        "kind": "reply", "hop": 2,
        "threadId": "beac14bd-1c35-429d-a016-ce4f1f1b1360",
        "replyTo": "beac14bd-1c35-429d-a016-ce4f1f1b1360",
        "idempotencyKey": "beac14bd-1c35-429d-a016-ce4f1f1b1360",
        "senderSession": "session-c44cb228-abd0-4532-be41-91786174037c",
        "senderWorkspace": "24730db3-5382-4239-b570-8ab946ad1bd5",
        "recipientSession": "session-11f22f91-9eac-4d9b-8f9b-075834db1250",
        "recipientWorkspace": "0020014b-12a0-4848-b921-dd733eefbd98",
        "createdAtUtc": "2026-11-27T06:04:51.834Z", "deliveredAtUtc": "2026-11-27T06:04:51.958Z",
        "deliveryStatus": "accepted", "responseState": "pending", "reviewStatus": "pending",
        "executionState": "unknown",
        "bindingSnapshotAtSendTime": {
            "sender": {"bindingId": "7e3c924f-dc1c-4fa0-a884-86fa97452a1d", "revision": 2,
                       "slot": "project-commander", "role": "project-commander",
                       "sessionId": "session-c44cb228-abd0-4532-be41-91786174037c",
                       "workspaceId": "24730db3-5382-4239-b570-8ab946ad1bd5"},
            "recipient": {"bindingId": "157e8f35-4499-4ab9-b0d3-8ad5b30669dc", "revision": 1,
                          "slot": "overall-commander", "role": "overall-commander",
                          "sessionId": "session-11f22f91-9eac-4d9b-8f9b-075834db1250",
                          "workspaceId": "0020014b-12a0-4848-b921-dd733eefbd98"},
            "actor": {"kind": "session", "sessionId": "session-c44cb228-abd0-4532-be41-91786174037c"},
        },
        "eventChain": [
            {"eventType": "created", "createdAtUtc": "2026-11-27T06:04:51.835Z"},
            {"eventType": "dispatching", "createdAtUtc": "2026-11-27T06:04:51.855Z"},
            {"eventType": "delivery", "createdAtUtc": "2026-11-27T06:04:51.959Z", "status": "accepted"},
        ],
        "deliveryAttempt": {"attemptId": "fb1cdcc8-e420-43be-bfd5-071557fef635", "status": "accepted",
                            "targetSessionId": "session-11f22f91-9eac-4d9b-8f9b-075834db1250"},
        "inboundLandingInRecipientTranscript": {
            "standaloneDeliveryCount": A["900979d8-92da-4f0f-bf47-02c322e421a1"]["standaloneDeliveryCount"],
            "records": A["900979d8-92da-4f0f-bf47-02c322e421a1"]["standaloneDeliveries"],
            "evidence": "A 转录 agent/inbox/spliced seq=365 (time=1795759491952 → 2026-11-27T14:04:51.952+08:00) "
                        "与 user/message seq=369 (time=1795759493086 → 14:04:53.086+08:00)，source.rpcId=900979d8-…",
        },
        "semanticResponse": {
            "present": True,
            "channel": "模型侧回应（assistant/message seq=374 / seq=392），非插件级 command_message_reply",
            "contentHead": "收到。这条是指挥通信回执，正文明确注明『默认无需回复』，我不占用通信频次，也不向该线程回发消息。",
        },
    },
    "leadClueL3_adjudication": {
        "question": "A 的 turnOutline 只有第 2 条消息、没有第 1 条原始请求 —— 是『入站注入只走消息通道不写入 turnOutline』，"
                    "还是『第 1 条确实没进 A 的会话』？",
        "verdict": "两者都不完全成立；第三种解释成立：第 1 条的收件人本就是 B，不存在『进入 A 的会话』这一环节。",
        "basis": [
            "msg1(beac14bd) 的 recipient_session_id = session-c44cb228(B)，sender = A。"
            "它进入的是 B 的会话，不是 A 的会话；A 只是它的发送方。",
            "在 B 的转录里，beac14bd 有 2 条 standalone 入站记录（rpcId=beac14bd）："
            "agent/inbox/spliced seq=5 与 user/message seq=10 —— 证明第 1 条确实进了 B。",
            "在 A 的转录里，beac14bd 的 standaloneDeliveryCount = 0，只有 2 处 incidentalMention，"
            "且这 2 处都在 msg2 的注入文本内（作为『线程 ID：beac14bd…』与『回复目标：beac14bd…』字段）。",
            "A 的 turnOutline 是会话摘要投影（session_projcache），"
            "msg2 之所以出现在 turn[4]（seq=366），是因为它触发了一个真实 turn 并产生了 assistant 回复；"
            "msg1 没有触发 A 的 turn（它本来就是发给 B 的），因此不会出现在 A 的 turnOutline —— "
            "这不是『注入不写 turnOutline』，而是『没有 turn 就没有 outline 条目』。",
        ],
        "rawEvidence": ["qa\\raw\\20261127-162718-ac2-transcript-correlation.log",
                        "qa\\raw\\20261127-162700-dezstd-frames.log",
                        "qa\\raw\\20261127-162556-A-projcache-turnoutline.log",
                        "qa\\raw\\20261127-162602-A-turns-full.log"],
    },
    "perLinkEvidenceLabeling": [
        {"link": "msg1 投递 accepted", "evidenceLevel": "仅 accepted"},
        {"link": "msg1 进入 B 会话（入站落地）", "evidenceLevel": "已证实（转录 standalone 入站记录）"},
        {"link": "B 读懂请求并作答", "evidenceLevel": "已证实（真实语义内容 + command_message_reply 工具调用）"},
        {"link": "msg2 投递 accepted", "evidenceLevel": "仅 accepted"},
        {"link": "msg2 进入 A 会话（入站落地）", "evidenceLevel": "已证实（转录 standalone 入站记录）"},
        {"link": "A 的模型侧回应", "evidenceLevel": "已证实（assistant/message 有实质内容）"},
        {"link": "A 的插件级正式回复 / 已回复并验收", "evidenceLevel": "不成立（response_state=pending；A 明示不回发）"},
        {"link": "宿主侧执行归因", "evidenceLevel": "未核实（execution_state=unknown）"},
    ],
    "bindingSnapshotVsCurrent": {
        "note": "发出时的绑定快照 revision 与当前绑定 revision 不同，这是正常的后续改写，不构成伪造。",
        "atSendTime": {"overall-commander": 1, "project-commander": 2},
        "current": {"overall-commander": 3, "project-commander": 5},
        "currentBindingSessions": {"overall-commander": "session-11f22f91-9eac-4d9b-8f9b-075834db1250",
                                    "project-commander": "session-6737d17c-0e1a-4622-8da3-14f300a615b5"},
        "impact": "project-commander 绑定已在基线之后被重新指向 session-6737d17c（Lead 线索 L1 属实）。"
                  "该改写发生在消息投递之后，不影响 AC2 的两跳关联证据（关联由 thread_id/reply_to/binding_snapshot 快照承载）；"
                  "但它意味着用当前绑定去复现同样的投递已经不可行，故 AC2 的证据是历史快照证据而非可重放证据。",
    },
    "rawEvidenceIndex": [
        "qa\\raw\\20261127-162426-stores.json / .log",
        "qa\\raw\\20261127-162718-ac2-transcript-correlation.json / .log",
        "qa\\raw\\20261127-162700-dezstd-frames.log",
        "qa\\raw\\20261127-162556-A-projcache-turnoutline.log",
        "qa\\raw\\20261127-162602-A-turns-full.log",
        "qa\\raw\\20261127-162726-ac3-timeline.log",
        "qa\\raw\\20261127-162827-L5-skill-registry.log",
    ],
}
dump(ac2, "ac2-ab-ba-messages.json")

# ---------------- AC3 ----------------
ac3 = {
    "acceptanceItem": "AC3 跨工作区和重启恢复通过",
    "verdict": "通过",
    "verdictReason": "跨工作区：A/B 的 workspaceId（0020014b… / 24730db3…）与磁盘会话目录"
                     "（--…-agent-team-uat-- / --…-agent-team--）互不相同，转录 session 头的 cwd 也不同。"
                     "重启恢复：消息写入发生在 2026-11-27T06:04:46.943Z，重启前读取（baseline.json，14:18:16+08:00）"
                     "与重启后读取（本轮 16:28:20+08:00，位于宿主代际 08:15:16.306Z 之后）返回完全相同的 2 个 message id "
                     "与完全相同的事件链（事件链 sha256 前后一致），字段级差异 0。"
                     "附注：简报『只允许引用 14:10:58 那一次重启』的前提与日志不符（当日共 16 次宿主启动），已如实记录，未为对齐而重启。",
    "generatedAtLocal": datetime.datetime.now().astimezone().isoformat(),
    "crossWorkspace": {
        "passed": True,
        "A": {"sessionId": "session-11f22f91-9eac-4d9b-8f9b-075834db1250",
              "workspaceId": "0020014b-12a0-4848-b921-dd733eefbd98",
              "cwd": "D:\\技术研发部\\agent-team-uat",
              "diskSessionDir": r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\sessions\--D-~6280~672F~7814~53D1~90E8-agent-team-uat--\session-11f22f91-9eac-4d9b-8f9b-075834db1250",
              "diskSessionFile": "session.v4.jsonl.zstd (543612 bytes, mtime 2026-11-27T14:44:12.253565)"},
        "B": {"sessionId": "session-c44cb228-abd0-4532-be41-91786174037c",
              "workspaceId": "24730db3-5382-4239-b570-8ab946ad1bd5",
              "cwd": "D:\\技术研发部\\agent-team",
              "diskSessionDir": r"C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\sessions\--D-~6280~672F~7814~53D1~90E8-agent-team--\session-c44cb228-abd0-4532-be41-91786174037c",
              "diskSessionFile": "session.v4.jsonl.zstd (600086 bytes, mtime 2026-11-27T14:54:31.211597)"},
        "workspaceIdsDistinct": True,
        "diskSessionDirsDistinct": True,
        "cwdDistinct": True,
        "messageWorkspaceIds": ac3_raw["workspaceIdsFromMessages"],
        "rawEvidence": "qa\\raw\\20261127-162751-ac3-cross-workspace-restart.log, qa\\raw\\20261127-162548-sessions-disk.log",
    },
    "restartRecovery": {
        "passed": True,
        "writeAtUtc": "2026-11-27T06:04:46.943Z",
        "writeAtLocal": "2026-11-27T14:04:46.943+08:00",
        "preRestartRead": {
            "at": restart["preRestartRead"]["capturedAt"],
            "source": restart["preRestartRead"]["source"],
            "storeMtime": restart["preRestartRead"]["storeMtime"],
            "messagesRowCount": 2, "messageEventsRowCount": 7, "deliveryAttemptsRowCount": 2,
            "messageIds": restart["preRestartRead"]["messageIds"],
            "eventChainSha256": restart["comparison"]["preEventChainSha256"],
        },
        "postRestartRead": {
            "at": restart["postRestartRead"]["readAt"],
            "source": restart["postRestartRead"]["source"],
            "storeMtime": restart["postRestartRead"]["storeMtime"],
            "messagesRowCount": 2, "messageEventsRowCount": 7, "deliveryAttemptsRowCount": 2,
            "messageIds": restart["postRestartRead"]["messageIds"],
            "eventChainSha256": restart["comparison"]["postEventChainSha256"],
            "sqliteOpenMode": "mode=ro (uri=True)",
        },
        "sameMessageIds": restart["comparison"]["sameMessageIds"],
        "sameEventChain": restart["comparison"]["sameEventChain"],
        "sameRowCounts": restart["comparison"]["sameRowCounts"],
        "fieldLevelDifferences": restart["comparison"]["fieldLevelDifferences"],
        "orderingHolds": restart["comparison"]["orderingHolds"],
        "orderingChain": "write 06:04:46.943Z  <  pre-restart read 14:18:16+08:00  <  host restart 08:15:16.306Z  <  post-restart read 16:28:20+08:00",
        "restartBoundariesOn20261127": {
            "count": 16,
            "timesUtc": ["02:32:21.791Z", "03:12:42.701Z", "04:16:36.390Z", "04:33:16.609Z",
                         "05:45:13.814Z", "05:57:22.803Z", "06:10:58.411Z", "06:37:47.951Z",
                         "06:47:39.099Z", "07:04:58.941Z", "07:12:58.993Z", "07:36:06.910Z",
                         "07:42:49.314Z", "07:50:03.527Z", "08:11:53.519Z", "08:15:16.306Z"],
            "briefNamedOne": "2026-11-27T06:10:58.411Z (= 14:10:58 local)",
            "currentHostGeneration": "2026-11-27T08:15:16.306Z (= 16:15:16 local, PID 757080)",
            "explanation": "简报要求『只允许引用 14:10:58 那一次重启』，但日志证明当日有 16 次宿主启动。"
                           "14:10:58Z 那次仍是合法的『写在前、读在后』边界（写于 06:04:46.943Z，早于它），"
                           "但它不是最后一次重启，当前宿主也不属于该代际。本轮如实列出全部 16 次，未重启、未隐藏。",
        },
        "rawEvidence": ["qa\\raw\\20261127-162820-ac3-restart-recovery.json / .log",
                        "qa\\raw\\20261127-162751-ac3-cross-workspace-restart.json / .log",
                        "qa\\raw\\20261127-162532-restart-markers-1127.log",
                        "qa\\raw\\20261127-162459-host-facts.log"],
    },
    "hostProcessFacts": {
        "port": 43129, "listenerPid": 757080,
        "listenerStartTimeLocal": "2026-11-27T16:15:16.315+08:00",
        "listenerStartTimeUtc": "2026-11-27T08:15:16.315Z",
        "logMarkerMatch": "[2026-11-27T08:15:16.306Z] [desktop] starting 2026-11-27T08:15:16.306Z",
        "allDshDesktopProcessCountAtSampling": 7,
        "note": "取样时存在更晚启动的 DSH Desktop 子进程（16:24:57 / 16:25:01），它们不是宿主；"
                "唯一 43129 监听者才是宿主。",
        "rawEvidence": "qa\\raw\\20261127-162459-host-facts.log",
    },
}
dump(ac3, "ac3-cross-workspace-restart.json")

# ---------------- AC4 ----------------
n_unver = sum(1 for r in ac4_raw["rows"] if r["count"] is None)
ac4 = {
    "acceptanceItem": "AC4 调用范围次数明确",
    "verdict": "通过",
    "verdictReason": "调用次数表共 %d 行，工具/操作 × 次数 × 会话/工作区 × 时间 × 来源 五列齐全；"
                     "0 次行已显式列出（未重启 / 未装包 / 未发消息 / 未建孙 Agent / 未改台账 / 未写宿主目录 / A 未做插件级回复）；"
                     "%d 行不可观测项以 count=null + observability=unobservable 标注，未做估数；"
                     "所有计数均可追到 qa\\raw 下的原始输出。"
                     % (ac4_raw["rowCount"], n_unver),
    "generatedAtLocal": datetime.datetime.now().astimezone().isoformat(),
    "method": ac4_raw["method"],
    "sources": ac4_raw["sources"],
    "rowCount": ac4_raw["rowCount"],
    "rows": ac4_raw["rows"],
    "readableTable": "qa\\call-scope.md",
    "rawEvidence": ["qa\\raw\\" + latest("*-ac4-call-counts.json"),
                    "qa\\raw\\20261127-162426-stores.json / .log",
                    "qa\\raw\\20261127-162718-ac2-transcript-correlation.log",
                    "qa\\raw\\20261127-162459-host-facts.log"],
}
dump(ac4, "ac4-call-counts.json")

# ---------------- call-scope.md ----------------
lines = []
lines.append("# SESS-008 AC4 调用范围次数表（可读版）\n")
lines.append("- 生成时间：%s" % ac4["generatedAtLocal"])
lines.append("- 方法：%s\n" % ac4["method"])
lines.append("## 来源代号\n")
for k, v in ac4["sources"].items():
    lines.append("- **%s** — `%s`" % (k, v))
lines.append("")
lines.append("## 次数表\n")
lines.append("| # | 操作 / 工具 | 次数 | 会话 / 工作区 | 时间 | 来源 | 备注 |")
lines.append("|---|---|---|---|---|---|---|")
for i, r in enumerate(ac4["rows"], 1):
    cnt = str(r["count"]) if r["count"] is not None else "**未核实**"
    note = (r["note"] or "").replace("|", "\\|").replace("\n", " ")
    lines.append("| %d | %s | %s | %s | %s | %s | %s |" % (
        i, r["operation"], cnt, r["sessionOrWorkspace"], r["time"], r["source"], note))
lines.append("")
lines.append("> `**未核实**` = 该项在只读手段下不可观测（`observability=unobservable`），按要求不估数。")
with open(os.path.join(QA, "call-scope.md"), "w", encoding="utf-8", newline="\n") as fh:
    fh.write("\n".join(lines) + "\n")
print("[wrote] qa\\call-scope.md  (%d rows)" % len(ac4["rows"]))
