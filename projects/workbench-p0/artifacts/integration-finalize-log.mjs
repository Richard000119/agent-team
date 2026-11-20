// INTEGRATE-001: prepend an identity/method header and append a closing summary
// to the evidence log, without altering any recorded step verbatim.
//
// Usage: node integration-finalize-log.mjs <logPath>
import { readFileSync, writeFileSync } from 'node:fs'

const p = process.argv[2]
const original = readFileSync(p, 'utf8')
const marker = '==============================================================================\n## STEP '
const firstStep = original.indexOf(marker)
if (firstStep < 0) throw new Error('no step marker found; refusing to rewrite the log')
const steps = original.slice(firstStep)

const header = `# INTEGRATE-001 证据日志（integration-utf8.txt）

任务：INTEGRATE-001 · 集成发布清单与候选构建核验
执行角色：developer（Worker）
模型路由：localhost/MiniMax-M3（根显式指定；无 advertised effort，未附 effort；未使用 fallback 路由）

## 身份说明

- 账本 assignee 标签：\`INTEGRATE-001-release-worker-session-a69e4ca1-9807-4c04-956f-9e3f63c22cd9\`
- 作者真实 session：\`debe2859-941e-4f8c-954b-3043a67501b5\`
- **账本标签 ≠ 作者 session**：标签由根以根的完整 session id 预置，领取后保持稳定，未手改账本、未重复 start-task。
- **作者 ≠ 后续 Reviewer**：独立 Reviewer 由根在本任务正式提交后创建，属另一会话。

## 本日志的读法

- 每一条 \`## STEP\` 记录包含：\`cwd\`、完整 \`command\`、\`argv\`、\`spawned_via\`/\`spawn_argv\`、\`started_at\`/\`ended_at\`、\`exit_code\`、\`signal\`、\`error\`、stdout/stderr 的**逐字原文**与字节数。
- 所有 exit code 均记录在案；**唯一非零 exit** 是第 11 步（索引 10）\`UNPACK to isolated dir\`：\`tar.exe: could not chdir to ...\\\\unpacked-0.5.1\`，原因是目标目录尚未创建。**原始报错原文保留**；随后用 Node \`mkdirSync\` 创建目标目录后重试（第 12 步 / 索引 11，exit 0）成功。
- 日志含**两轮打包**：
  - 第 1 轮（步骤 1–12 / 索引 0–11）：README 发布说明写入**之前**完成，tarball 内为旧 README（2615 B），**已作废**，且**未被覆盖**（sha256/mtime 至今不变）。
  - 第 2 轮（步骤 20–34 / 索引 19–33）：README 写入**之后**，落到独立的新 release 子目录 \`release\\\\r2-readme-repack\`，是**最终候选**。
- 所有 \`npm pack\` 调用（dry-run 与正式）**均**带 \`--ignore-scripts\`，且 cwd = \`D:\\\\技术研发部\\\\agent-team\\\\plugin\\\\dsh-agent-team\`，\`--pack-destination\` 一律为**工作区绝对路径**。
- 编码：UTF-8 无 BOM（本文件由 Node 以 \`writeFileSync(..., 'utf8')\` 写入；从未使用 PowerShell \`>\` 重定向）。
- 本日志为**只读证据**，不含任何凭证。

---

`

const summary = `
==============================================================================
## STEP SUMMARY (INTEGRATE-001) — final state
==============================================================================
final_candidate_tarball_abs : D:\\技术研发部\\agent-team\\projects\\workbench-p0\\artifacts\\release\\r2-readme-repack\\dsh-agent-team-0.5.1.tgz
final_candidate_tarball_bytes : 150043
final_candidate_tarball_sha256 : 7BA63D5797DC213EA13581D272B6C72F2DAA8F4C82CEAC47D4195DBD56A57BC4
npm_shasum : f89c166601aa193c6abc6f93eafbc46e7f4c25ad
npm_integrity : sha512-prQ6lwD2Y1IdGOuql8AzykZiuh0Bd7ChEaIsN7pxTXKe6YcEMaeFj/Knemg86FoPg3VtigD6dpKbgl55ipPn5A==
unpacked_copy_abs : D:\\技术研发部\\agent-team\\projects\\workbench-p0\\artifacts\\release\\r2-readme-repack\\unpacked-0.5.1\\package
packaged_file_count : 23
version : 0.5.1 (matches src/index.js)
--- results ---
r3_freeze_check : PASS (37/37 tracked files byte-identical; src/client.js 4903FB25..., lib/client.js B3651A08..., test/model-client.test.js 8AC41705...)
pack_dry_run : exit 0
real_pack : exit 0
prepack_never_ran : PASS (src/lib sha256 identical before and after both packs)
unpacked_vs_source : PASS (23/23 byte-identical)
exclusion_violations : 0 (test/, node_modules/, projects/, reports/, artifacts/, probe *.mjs, __pycache__/, *.pyc, *.tgz, scripts/ all absent)
node_check_src_js : 15/15 PASS
smoke_test : 40/40 PASS
python_in_memory_compile : 3/3 PASS (DSH bundled Python 3.12.14, zero .pyc written)
bundle_in_memory_recompute : PASS (lib == wrapper(src) byte-identical in tree AND unpacked copy; factory_occurrences=1; build NOT executed)
pyc_in_final_unpacked : 0
pyc_in_release_dir : 0
protection_diff : changed=2 (package.json, README.md only); unauthorized_changed=0; added=0; removed=0
product_diff : PASS (package.json: only the \`files\` array; version still 0.5.1 | README: original 17 lines preserved as an exact prefix, 84 lines appended)
--- status ---
CANDIDATE — NOT installed, NOT deployed, NOT GUI-verified, NOT HTTP/Schema-verified, no real paid/business model probe.
runtimeDispatchAccepted = unverified; hostRequestModel = null; verificationStatus = unavailable; supplierExecution = unknown.
--- end SUMMARY (INTEGRATE-001) ---
`

writeFileSync(p, header + steps + summary, { encoding: 'utf8' })
process.stdout.write(`finalized ${p}: ${(header + steps + summary).length} chars\n`)
