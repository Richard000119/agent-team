# V08-ORG-001 组织模型存储与绑定 API — 实现说明（v2）

- 项目：workbench-v08
- 任务：V08-ORG-001「组织模型存储与绑定 API」
- 团队/角色：engineering / architect
- assignee：V08-ORG-001-architect-org
- 实现时间：2026-11-23
- 修订：v2「按项目选模板 + 允许自定义角色」。v1 把六个开发角色写死为全局常量，已废弃；
  `dev` 六角色现在只是默认模板。

## 1. 范围

组织面底层：总指挥 / 项目指挥官 / 项目角色成员三层实体，按项目选择角色模板，显式绑定、
校验、持久化、迁移与只读查询 API。不做 UI，不做命令寻址（下一任务），不推断任何角色。

## 2. 改动文件

| 文件 | 类型 | 说明 |
| --- | --- | --- |
| `plugin/dsh-agent-team/src/org-model.js` | 新增（v2 重写） | 模板/自定义 profile、v1→v2 迁移、原子持久化、绑定校验、只读视图、幂等回执 |
| `plugin/dsh-agent-team/src/index.js` | 修改（增量） | 引入 `createOrgModel`；`POST /api/agent-team` 增加 `org` / `org-bind` / `org-unbind` / `org-profile`；capabilities 增加 `org-model` |
| `plugin/dsh-agent-team/test/org-model.test.js` | 新增（v2 重写） | 16 条测试，覆盖模板默认值/切换/custom 校验/迁移/幂等/损坏降级/只读不写盘/inject 守卫 |

未改动：`src/client.js`、`lib/`、`package.json`、`scripts`、`README.md`、`src/evidence-index.js`、
`src/command-outcome.js`、`src/management.js`、`src/overview.js`。未改任何既有断言。

## 3. 内置模板

角色词表不再是全局常量；项目通过 `profile` 选模板。

| template id | label | 角色（key / label，order） |
| --- | --- | --- |
| `dev`（默认） | 开发项目 | analyst 项目分析 / architect 项目架构 / frontend 前端开发 / backend 后端开发 / test 测试 / audit 审计 |
| `marketing` | 市场营销项目 | market-research 市场调研 / audience 受众分析 / content 内容策划 / channel 渠道投放 / analytics 数据分析 / conversion 转化优化 |
| `business-analysis` | 业务分析项目 | requirements 需求分析 / process 流程分析 / data 数据核对 / stakeholders 干系人 / report 报告输出 |
| `custom` | 自定义项目 | 由绑定方在 `org-profile` 中显式给出 `roles` |

市场模板按常见投放漏斗排列（调研→受众→内容→渠道→数据→转化），业务分析模板按
需求→流程→数据→干系人→报告排列；两套都只是内置建议，可随时通过 `custom` 替换。

## 4. 数据模型（v2）

文件：`config.workspaceRoot/.agent-team-manager/org.json`（与 `manager-store.js` 同目录）。

```json
{
  "version": 2,
  "overallCommander": { "sessionId": "...", "declaredAt": "...", "declaredBy": "operator", "source": "manual" },
  "projects": {
    "<workspaceId>": {
      "profile": {
        "id": "dev",
        "label": "开发项目",
        "source": "template",
        "roles": [
          { "key": "analyst", "label": "项目分析", "order": 1 }
        ]
      },
      "commander": { "sessionId": "...", "declaredAt": "...", "declaredBy": "operator", "source": "manual" },
      "roles": {
        "analyst": { "sessionId": "...", "declaredAt": "...", "declaredBy": "operator", "source": "manual" }
      },
      "history": [
        { "at": "...", "action": "bind|rebind|unbind|profile|migrate", "kind": "commander|role|profile", "role": "analyst", "sessionId": "...", "declaredBy": "...", "reason": "profile-changed", "profileId": "marketing", "fromProfileId": "dev" }
      ]
    }
  },
  "history": [
    { "at": "...", "action": "bind|rebind|unbind", "kind": "overall-commander", "role": null, "sessionId": "...", "declaredBy": "..." }
  ],
  "requests": {
    "<requestId>": { "fingerprint": "sha256", "at": "...", "response": { } }
  }
}
```

- `profile.source`：`template`（显式选择内置模板）、`custom`（显式自定义）、
  `default`（从未选择，读接口按 `dev` 默认展示；不代表用户选择）。
- `roles` 的键完全由 `profile.roles` 决定，不再固定六键；未绑定槽位为 `null`。
- `overallCommander` 是顶层单例，独立于项目；缺失一律 `null`，不补位。
- `history` 每项目最多 500 条，读取视图返回最近 50 条；`requests` 保留最近 200 个幂等回执。
- 原子写：`org-<uuid>.tmp` + `rename`，与 `manager-store` 一致。

## 5. 校验规则

### 5.1 profile（`org-profile`）

- `profileId` 必须为 `dev` / `marketing` / `business-analysis` / `custom` 之一，否则 400。
- 内置模板忽略 `roles` 字段，以模板定义为准。
- `custom` 必须显式给出 `roles` 数组，且：
  - 数量 1–12；
  - 每项为 `{key,label}` 对象；
  - `key` 匹配 `^[a-z][a-z0-9-]{1,23}$`（小写字母开头，仅小写字母/数字/连字符，2–24 位）；
  - `label` 去空格后 1–24 个字符（按 Unicode 码点计）；
  - `key` 不得重复。
- 切换模板：保留 key 仍存在的绑定；key 消失且已绑定的角色解绑，并写
  `{action:'unbind', kind:'role', role, sessionId, reason:'profile-changed'}`；
  另写一条 `{action:'profile', kind:'profile', profileId, fromProfileId}`。响应 `unbound` 列出被解绑角色，
  `notice` 给出中文说明。
- 重复选择同一 profile（id/source/角色定义一致）为 no-op：`changed:false`，不写重复 history。

### 5.2 绑定（沿用 v1 并适配模板）

1. 写操作必须 `confirmed:true` + 非空 `requestId`，否则 400。
2. 工作区必须已注册（`workspaceRegistry.get`），否则 403。
3. 会话必须属于该工作区 `workspace.sessionIds`，否则 403。
4. 总指挥 / 项目指挥官必须是主会话（`parentSession` 为空且 `origin !== 'subagent'`），否则 403。
5. 角色成员必须是项目指挥官的直系子会话（`parentSession === commander.sessionId`），否则 403；
   未绑定指挥官时绑角色 409。
6. **`org-bind` 的 `role` 必须属于该项目当前 profile 的 `roles`，否则 409**，并在错误信息中列出当前可用角色。
7. 同一会话不能在同一项目担任两个角色：409。
8. 同一槽位换会话为 `rebind`，允许并写 history；同槽位同会话为 no-op。
9. 解绑 `sessionId` 必须与当前槽位一致，否则 409；空槽位 no-op。
10. 项目指挥官 rebind/unbind 时清空旧指挥官名下角色并写 `reason:'commander-changed'` 的 unbind history。
11. 不推断：角色只来自显式 `role` 字段；label、任务 assignee、会话标题不参与推断。

## 6. API 契约

三个既有动作 + 新增 `org-profile`，都接在 `POST /api/agent-team`；错误沿用
`fail(message,status)` 与 `{ok:false,error}`，中文且可直接展示。

### 6.1 `action:'org'`（只读）

请求：`{ "action": "org", "workspaceId": "<workspaceId>" }`

响应 200：

```json
{
  "ok": true,
  "workspaceId": "ws-1",
  "org": {
    "version": 2,
    "migratedFromV1": false,
    "overallCommander": null,
    "project": {
      "workspaceId": "ws-1",
      "profile": {
        "id": "dev", "label": "开发项目", "source": "default",
        "roles": [{ "key": "analyst", "label": "项目分析", "order": 1 }]
      },
      "commander": null,
      "roles": { "analyst": null },
      "history": [],
      "historyCount": 0
    },
    "history": []
  },
  "errors": []
}
```

- `profile.roles` 是模板定义，`roles` 是绑定值（同 key 动态生成）；缺失为 `null`。
- 绑定槽位含 `sessionId / declaredAt / declaredBy / source / live / activity / header{title,cwd,parentId}`。
- 未知工作区 403；`org.json` 损坏时 200 + 空模型 + `error` 字符串 + `errors:[{error}]`，不抛穿。

### 6.2 `action:'org-bind'` / `'org-unbind'`（写）

请求：

```json
{
  "action": "org-bind",
  "workspaceId": "ws-1",
  "kind": "overall-commander | commander | role",
  "role": "architect",
  "sessionId": "child-1",
  "confirmed": true,
  "requestId": "unique-request-id",
  "declaredBy": "operator"
}
```

成功 200：`{ ok, workspaceId, changed, entry, notice?, org, errors }`；`org` 为更新后完整视图。

### 6.3 `action:'org-profile'`（写，v2 新增）

请求：

```json
{
  "action": "org-profile",
  "workspaceId": "ws-1",
  "profileId": "marketing",
  "roles": [{ "key": "custom-key", "label": "自定义角色" }],
  "confirmed": true,
  "requestId": "unique-request-id",
  "declaredBy": "operator"
}
```

- `roles` 仅 `profileId:'custom'` 时使用；内置模板忽略。
- 成功 200：`{ ok, workspaceId, changed, entry, unbound, notice?, org, errors }`。
- 错误：400（未知模板、custom 校验失败、缺确认/requestId）、403（未知工作区）。

### 6.4 幂等

- 同一 `requestId` + 相同载荷重放返回首次持久化响应；不同载荷 409。
- `org-profile` 的指纹包含 profileId 与自定义角色 key/label/order。
- 回执最多保留最近 200 个。

## 7. v1 → v2 迁移

- 磁盘 `version < 2`（或缺少 version）的 `org.json` 读入时按 v1 处理：
  `profile = {id:'dev', label:'开发项目', source:'default', roles: dev 六角色}`，原六键绑定按 key 映射保留。
- 迁移在规范化后的内存模型中追加一条
  `{action:'migrate', kind:'profile', profileId:'dev', reason:'v1-to-v2', declaredBy:'system:migration'}`。
- **读不写盘**：迁移只在“下一次写操作”时随 v2 文档落盘；落盘后 version=2，后续读取不再追加 migrate 记录。
  即迁移只发生并记录一次。
- 损坏文件仍按空模型降级，不抛穿。

## 8. 测试

文件：`plugin/dsh-agent-team/test/org-model.test.js`（16 条）：

1. dev 模板默认生效；六个角色绑定/读回；落盘为 v2 且 profile.source='default'。
2. 未知工作区 403（org / org-profile）；会话不属于工作区 403。
3. 子会话绑指挥官 403；非子会话绑角色 403；未绑指挥官绑角色 409。
4. 同一会话占两个角色 409。
5. rebind 写 history；unbind 后槽位 null。
6. 项目指挥官 rebind 清空旧角色并写 `reason:'commander-changed'`。
7. 切到 marketing：槽位随模板变化，旧 key 解绑并写 `reason:'profile-changed'`；可绑 marketing 角色；重复选择 no-op。
8. custom：合法 roles 通过；非法 key/label/数量/重复 key/未知模板均 400。
9. 绑定不属于当前 profile 的角色 key → 409（绑定与解绑都拒绝）。
10. v1 文件迁移到 v2 且只在写入时落盘，migrate 记录恰好一次。
11. 未选 profile 时读接口 `source:'default'`；显式选择 dev 后变 `'template'`。
12. requestId 幂等（bind 与 org-profile）；不同载荷 409。
13. 损坏 `org.json` 降级为空模型 + error，不抛穿。
14. `org` 只读：前后文件内容与 mtime 完全不变。
15. inject 守卫：直接 `ctx.agents` 抛错；绑定会话掉线后 `live:false`、header 缺失为 null。
16. 切到 custom 时 key 仍存在的绑定保留，不产生多余 unbind。

验证命令与结果（完整原始输出见 `V08-ORG-001-tests-utf8.txt`）：

- `node --check src/org-model.js` → exit 0
- `node --check src/index.js` → exit 0
- `node --test test/org-model.test.js` → 16 tests / 16 pass / 0 fail
- `node --test test/*.test.js` → 167 tests / 167 pass / 0 fail / 0 skip

环境：`TEAM_TEST_PYTHON` 指向随包 Python；`DSH_PROFILE_DIR` 指向 web profile；
`WORKBENCH_WORKSPACE_ID=b97b1daf-a1ab-43a4-a607-0c9572b4a241`。
基线 151 + 新增 16 = 167；既有断言未改动且全部通过。

端到端路由冒烟（临时 loader 解析 `@deepseek-ai/schemastery`，临时目录运行，不入库）：
`org-bind` 总指挥/指挥官/架构角色均 200；`org-profile` 切 marketing 200，`architect` 被解绑；
`org` 读回 marketing 六槽位；绑定 `market-research` 200；再绑 `architect` 409；
custom 非法 key 400。

## 9. 明确未做

- 未做 UI（含模板选择界面）。
- 未做命令寻址 / 按层级下发命令（下一任务）。
- 未安装/重启宿主，未 npm install，未触碰 profile 或宿主配置。
- 未修改禁止文件（`src/client.js`、`lib/`、`package.json`、`scripts`、`README.md` 等）。
- 未做角色推断、自动补位、第七类全局角色、跨工作区组织迁移。
- 未实现模板的持久化注册表（自定义模板随项目存在 `profile.roles`，不是全局命名模板）。
