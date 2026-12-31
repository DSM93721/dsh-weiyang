# 太和 0.9.0 职责承接与卸载指南（未央 0.2.0）

未央 0.2.0 将太和 0.9.0 的**全部运行职责**迁入本包：领域/流程台账、17 项确定性核验、有据 gist、常驻八纲与领域纪律、太和兼容的 lead 流程治理。运行时不 import、不 require、不调用 `@dsm93721/dsh-taihe`，也不读取太和插件的代码目录。

> **旧会话的重要限制**：卸载太和会删除 `taihe` 预设定义。按 DSH 安装版文档，旧会话在重启时按当前预设定义恢复，缺失定义会被拒绝；已在某预设开始过回合的会话也不能切换预设。因此，**卸载后不要指望重新打开旧太和会话或把它切到未央来读旧台账**。旧数据文件仍在磁盘上；读取方法见 §3。

## 1. 交付面映射

| 太和 0.9.0 | 未央 0.2.0 | 说明 |
|---|---|---|
| `taihe`（20 个 ops） | `weiyang_taihe` | 原 engine/schema/store **逻辑迁入** `lib/taihe/`，行为与闸门保留；仅适配工具名、显示文本、错误提示和 map 文本（`schemas.js` 完全一致）；20 个 ops 全部保留 |
| `taihe_check`（17 项） | `weiyang_check` | 原 17 项全部保留（含 batch `jobs`），另合并未央 `bayes:update`、`calibration:score`、`probe:priority`，共 20 项 |
| `taihe_gist` | `weiyang_gist` | 同一抽取算法；错误码改为 `WEIYANG_GIST_INVALID_INPUT` |
| 全局 `taihe:default-system` 纪律 | 全局 `weiyang:default-system` | 八纲、概念澄清、工程可靠性、档案密文、工程选项、仿生映射、证据纪律、`path.*` 自报/无修位边界、gist、存储边界全部保留，工具名改为未央；常驻 guidance 2,771 字符 |
| 太和预设 persona（3,232 字符） | 未央预设 persona（2,266 字符） | 未央六拍循环 + 太和职责完整承接段 + 流程与交接；领域细节继续由 guidance/map/技能承担 |
| `tool-taihe-flow` | `tool-weiyang-flow` | 原 `lib/flow.js` 迁入 `lib/flow.js`；注册 plan_status/plan_enter/get_goal/create_goal/update_goal/schedule_*；用户保留暂停、审批、清除等最终权力；错误码 `WEIYANG_FLOW_*` |
| 太和预设 `tool-plugin-market`、`excludedSkills` | 已补齐 | 与太和预设的官方工具面保持一致 |
| profile 部署默认 `taihe` | profile 部署默认 `weiyang` | 重新加载补丁后生效；DSH 的用户 `selectedDefault` 优先，卸载前应在预设菜单确认未央 |

相对 0.1.0 的预设调整：0.1.0 曾有 `tool-goal`、`tool-schedule` 两行；0.2.0 移除它们，改由 `tool-weiyang-flow` 注册同名流程工具（太和 0.9.0 预设原本就没有这两行）。`command-goal`、`plan-mode`、`todo_write` 保留。

完整工具注册：

- `weiyang`：工作区级探究内核（18 ops）
- `weiyang_taihe`：太和兼容领域/流程台账（20 ops）
- `weiyang_check`：20 项确定性核验（17 项太和继承 + 3 项未央新增；支持 1–50 项 `jobs` 批量）
- `weiyang_gist`：本地有据抽取压缩

## 2. 状态与旧数据

- 未央探究控制数据：`<workspace>/.dsh/weiyang/ledger.json`；同工作区跨会话共享，是新的工作区级控制层。
- 太和兼容领域数据：保留原路径 `<workspace>/.dsh/taihe/sessions/<session-stem>.json`；`weiyang_taihe` 沿用同一 `sessionFileStem`、锁和原子写入逻辑。
- 两个台账不自动同步：`weiyang` 的 campaign/假设/探针/预测不会自动出现在旧太和 case 中，反之亦然。需要跨层引用时，在对应记录中显式写 id 和来源。
- 删除**插件**与删除**数据**是两件事：卸载太和插件不会自动删除 `.dsh/taihe/sessions`。若旧记录仍需要，先备份该目录；删除数据目录是不可逆操作。
- `weiyang_taihe` 兼容层内部保留 `TAIHE_*` 错误码（如 `TAIHE_INVALID_INPUT`）与 `.dsh/taihe` 路径，为旧测试、旧记录和失败语义兼容；这不是对太和包的运行时依赖。

## 3. 卸载后的旧记录怎么读

**删除插件后旧 `taihe` 会话不可依赖 UI 恢复或切换预设。** 旧记录仍保留在 `.dsh/taihe/sessions` 的 JSON 文件中；未央提供显式只读入口，让新未央会话读取它们：

```text
weiyang_taihe{op:"status", args:{legacySessionId:"<旧 session id>"}}
weiyang_taihe{op:"path.status", args:{subject:"<subject>", legacySessionId:"<旧 session id>"}}
```

- `legacySessionId` 仅作为 `status` / `path.status` 的可选字段；这是**只读**读取，不写入旧会话。新会话自己的 `weiyang_taihe` 写入仍进入当前 session 台账。
- 读取受当前工作区约束：`legacySessionId` 只解析当前 `<workspace>/.dsh/taihe/sessions`（及原回退目录）中的对应台账，不跨工作区读取。
- 旧 session id 不是文件名；文件名带有路径/会话哈希。每个旧台账 JSON 顶层的 `sessionId` 字段就是可用值。可在工作区用只读命令列出，例如：

  ```powershell
  Get-ChildItem .dsh/taihe/sessions/*.json | ForEach-Object { $j = Get-Content $_ -Raw | ConvertFrom-Json; "{0}`t{1}" -f $j.sessionId, $_.Name }
  ```

  也可以先记下旧会话标题/ID，或在仍安装太和时从会话信息中获得。
- **最稳妥的顺序是：卸载前，在仍能打开旧会话时读取或导出需要的内容并备份目录。** 卸载后的 `legacySessionId` 只读入口是补救与查阅路径，不替代备份；它不支持导入、合并、re-key 或继续在旧会话中追加记录。
- 找不到旧台账 | 旧文件损坏时：`legacySessionId` 读取返回 `TAIHE_LEGACY_NOT_FOUND` 或原存储错误，不会创建空台账或覆盖旧文件。

## 4. 卸载太和的顺序

1. 确认未央 0.2.0 已安装、enabled，并重新加载；新建未央会话确认四个未央工具和 `plan_status` 可用；在预设菜单确认未央（若用户级 `selectedDefault` 仍是 `taihe`，先手动改选；部署默认不能覆盖用户选择）。
2. **在卸载前**：若旧会话记录仍需要，打开旧会话，用 `weiyang_taihe{op:"status"}` 读取，或至少记下各旧 `sessionId`（来自旧台账 `sessionId` 字段）并备份 `.dsh/taihe/sessions`。注意旧会话可能随时不可用，不要留到卸载后再处理。
3. 在 DSH Plugins 页面禁用/移除 **太和**；等价动作：

   ```text
   plugin_manager{action:"remove_bundle", target:"@dsm93721/dsh-taihe"}
   ```

   本包没有执行这一步；是否、何时卸载由你决定。
4. 新建未央会话（不要试图恢复旧 `taihe` 会话或切换它的预设）；调用 `weiyang{op:"map"}`、`weiyang_taihe{op:"map"}` 确认四个工具。
5. 如需查旧记录：在新未央会话用 `weiyang_taihe{op:"status", args:{legacySessionId:"<旧 session id>"}}` 只读；需要继续工作则在新未央台账写新记录。

## 5. 删除太和之后的功能检查清单

- [ ] `weiyang` 18 ops：`campaign.open`（必须有 primary + rival/null）、`probe.plan`、`probe.result`、`contest`、`decision`、`handoff` 至少各跑一遍。
- [ ] `weiyang_taihe` 20 ops：`frame`→`evidence`→`clarify`→`incident`→`archive`→`design`（含 `bio`）→`reflect`→`act.plan`→`act.review`→`path.open`→`path.observe`→`path.propose`→`path.audit`→`path.handoff`→`path.close` 的主路径由测试覆盖；实机查 `map`/`status` 并写一条 `frame`。
- [ ] `weiyang_check`：1 项未央计算（`bayes:update`）、1 项继承核验（`math:eval`/`logic:check`）、1 个 batch 含故意失败。
- [ ] `weiyang_gist`：短预算返回 `complete:false` 并列出 `droppedCritical`。
- [ ] 流程：`plan_status`、`get_goal`、`schedule_list` 等出现；`todo_write`、`plan_enter`、`exit_plan_mode` 可用；原生 `tool-goal`/`tool-schedule` 不再重复注册。
- [ ] 全局系统提示含“八纲”和“未央工作纪律”；未央 persona 含“太和职责完整承接”。
- [ ] 新会话默认预设显示 **未央**（或用户已显式选择未央）。
- [ ] 旧记录仍需时：新会话 `legacySessionId` 只读旧台账成功，原文件未被修改。

## 6. 未声称与边界

- 本文件是结构/测试覆盖与实机装配记录；不证明未央在真实任务上比太和更有效，也不证明删除数据目录后旧数据仍存在。
- 未央 0.2.0 的常驻文本：persona 2,266 + guidance 2,771 = 5,037 字符，对比太和 5,438（不计两边相同的 flow guidance）；仍略短，但 0.1.0 的极简定位已让渡给完整承接。
- 旧太和会话**不保证能在卸载后重新打开或切换预设**；旧台账只支持显式 `legacySessionId` 只读和备份文件访问，不自动迁移、合并或 re-key。
- 业务流程治理移植后仍依赖 DSH 提供的 goals/planMode/schedule 服务；`weiyang` 不提供独立的审批、授权或外部动作执行。
- 所有台账、审计、PASS、Brier、预算与验证状态仍是调用者自报或条件计算，不构成独立验证、专业裁决或真理。

## 7. 发布前实机核对摘要（0.2.0）

- 新建测试会话 A 使用预设 `weiyang`；该环境请求头为 55 个工具，包含基准太和会话的全部 51 个工具名并新增 4 个未央工具，无旧工具缺失；`plan_status` 返回 `{"active":false}`。脱敏摘要见 [examples/live-0.2.0-evidence.json](examples/live-0.2.0-evidence.json)（快照时 discipline 为 2,654 字符；最终代码补回 `path.*` 边界后为 2,771 字符）。
- Host 写入：`weiyang campaign.open` 成功并读回 1 战役/2 假设；`weiyang_taihe frame` 成功并读回 case；`weiyang_check` 3 项 batch 中 2 成功、1 项故意失败；`weiyang_gist` 在 50 字符预算下保留规则、例外、数量。合成台账在核对后清理，见 [examples/live-0.2.0-write-smoke.json](examples/live-0.2.0-write-smoke.json)。
- 旧台账只读：测试会话 B 为先前太和 0.9.0 会话。显式以 `legacySessionId` 读取其旧台账成功（`order=20`，5 案卷、1 test、2 clarification、2 incident、5 archive、5 design）；旧文件未修改。该模拟只证明显式只读入口，不证明旧 UI 会话在卸载后可恢复。
- 核对期间太和插件仍安装；未执行真实卸载后的 profile 启动验证。新会话系统章节因此还含 `taihe:default-system`；卸载后该项应消失。
- 热重载旁注：旧会话（预设 `taihe`）在 `set_bundle` 后只保留 16 个 Host 工具；新会话完整。验收以新会话为准。
