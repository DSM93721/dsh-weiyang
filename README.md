# 未央 · Weiyang

> **一个把“记下来”升级为“决定下一步”，同时完整承接太和 0.9.0 职责的 DSH 插件。**  
> 工作区级共享探究台账 + 未央 agent 预设 + 主动下一探针控制器 + 区间贝叶斯更新 + 预测校准 + 自造仪器登记 + 未决异议自动承接 + 自包含的太和兼容领域/流程台账、确定性核验与 gist。

版本：**0.2.0**（MIT）。面向 DeepSeek Harness（DSH）**0.4.0-rc.2**。本包自包含，运行时只使用 Node 内置模块，不依赖太和、其他 `@dsm93721/*` 包或旧实验插件；太和 0.9.0 的 20 个领域/流程 ops、17 项确定性核验、gist、常驻纪律与 lead 流程治理已迁入 `lib/`，删除太和插件后仍可工作。

**完整功能参考**：[docs/FEATURES.md](docs/FEATURES.md)（18 个未央 ops、20 项核验、20 个太和兼容 ops、模式与闸门）。  
**快速导航**：[功能总览](#4-工具) · [安装](#6-安装与使用) · [验证](#7-验证与复现) · [边界](#8-边界) · [文档索引](#9-文件)

## 1. 它解决什么

过去的本地研究线程已经暴露出几类反复出现的损耗：

- 假设越造越多，很多只是等价重述，却没有“新在哪里”的比较；
- 条件命题、有限模型与外部声称被写得过强，后来靠手工审计撤回；
- 好几轮没有新信息，却仍在同一方向换名字或加字段；
- 未决异议在磋商记录里，到了决定/交接时消失；
- 自造工具与脚本增长了，但适用范围、版本和验证状态分散在文档里；
- 每个会话的台账各自为政，下一会话靠长摘要与本地产物重新拼接；
- 没有预注册预测与后续评分，因而无法知道自己“有多准”。

太和 0.9.0 已把**自报台账、形式闸门与确定性核验**做得很扎实；未央的目标不是再加一层更长的表单，而是补上一个**探究控制层**：让记录改变下一步、预算与停止线、决定和交接。

0.2.0 按“删除太和后功能不断档”的要求补齐了完整承接面：`weiyang_taihe` 提供原太和的 20 个领域/流程 ops，`weiyang_check` 合并为 20 项核验（原太和 17 项 + 未央 3 项），`weiyang_gist` 与原太和 gist 同算法；未央预设改用迁入的 `tool-weiyang-flow` 流程治理，并补齐 plugin-market 与技能过滤配置。详细映射、旧数据路径与卸载步骤见 [docs/TAIHE-PARITY.md](docs/TAIHE-PARITY.md)。

## 2. 六拍循环

**布势 → 探针 → 取证 → 对辩 → 取舍 → 交接**

1. **布势**（`campaign.open`）：问题、赌注、非目标、最强现状基线、成功/证伪判据、预算与竞争假设组合。至少一个 `primary` 和一个 `rival`/`null`。
2. **探针**（`probe.plan`）：先写 `ifTrue`/`ifFalse`、判别力、成本、速度、风险与停止条件；再执行。
3. **取证**（`probe.result`）：记录观察、来源、访问层级与似然区间；系统更新目标假设的信念区间。
4. **对辩**（`contest`）：把最强异议写成稳定对象；未决异议会阻塞后续决定，除非逐条处置。
5. **取舍**（`decision`）：强制现状/不作为 baseline、绊线与停止线；不可逆选择必须有补偿；不能静默略过开放异议。
6. **交接**（`next` / `brief` / `handoff`）：自动带上开放假设、在跑探针、未决异议、预算与校准，不让下一会话重新猜。

详细字段见 `weiyang{op:"map"}`；按需加载的 `weiyang-playbook` 技能给操作手册。

## 3. 相对太和 0.9.0 的基线

这里比较的是**架构/机制基线**，不是“实证效果已更优”。完整表、代码依据与反例见 [docs/BASELINES.md](docs/BASELINES.md)。

| 基线 | 太和 0.9.0 | 未央 0.2.0 |
|---|---|---|
| 状态作用域 | 每会话 JSON 台账；跨会话靠检索/手工交接 | **工作区级**共享台账，同工作区跨会话连续，跨工作区隔离 |
| 记录与控制 | 按需台账与局部闸门，没有自动控制平面 | **确定性 `next` 控制器**：预算/停滞/异议/探针状态驱动模式；每次写入还返回下一步提示 |
| 假设组合 | 证据/检验记录；没有候选组合与先验 | **战役组合**：主假设 + rival/null、先验区间、证伪条件、统一 ID |
| 不确定性 | 定性 stance/check | **区间贝叶斯更新**（先验/似然→后验区间与方向），不假装点估计 |
| 预测反馈 | 无预注册预测/评分 | **先登记预测、后结算**；Brier、基线 Brier、skill 与样本数 |
| 预算/停止 | stopLine 以自由文本为主；目标轮次由流程治理 | **可计数轮次/成本/连续停滞线**；`next` 显示耗尽并建议交接/改轨；追加预算只能 `amendBudget` 明示并留痕，不偷偷续预算 |
| 未决异议 | council 内记录；交接未连接 | **稳定异议对象**；开放异议必须逐条 disposition 才能 decision，`handoff` 自动承接 |
| 现状基线 | council 有备选但不强制现状 | decision **恰有一个 statusQuo**；现状成本/风险同样要写 |
| 自造工具 | code/design 记录；无统一登记 | **仪器登记**（接口、成本、验证状态、限制、负责人）并在探针中引用 |
| 默认上下文 | 5,438 字符常驻（3,232 persona + 2,206 GUIDANCE，按源码字符串计） | 2,266 persona + 2,771 guidance = 5,037 字符，仍略短但不再极简；保留按需 `weiyang-playbook` 与硬闸门 |
| 复核/可逆性 | 有行动判据与最新审计阻断 | decision 强制绊线、stopLine、reviewTrigger；不可逆行动须 compensation |
| 停止线防改名 | 流程/交接中人工约束 | cycle 计数 + stale 模式 + handoff 自动记录；**仍需用户/代理按提示真正停止** |

**保留的强基线**：自报不冒充独立验证、最新证据不应静默覆盖旧记录、不投票、不造综合可信度分数、专业/危机边界与转介、凭据形态拒绝按失败关闭。未央的“新”不意味着这些旧基线可以丢。

**没有声称更先进的方面**：未做真实用户/模型行为对照；没有证明它减少过度声称、提高研究质量或更快停止。`probe:priority` 只是透明启发式；Brier 只在自报结算样本上有效；工作区共享增加并发与陈旧风险，已有锁/拒绝/来源字段，但仍需长期使用验证。

> 上下文取舍：0.1.0 的“1,512 字符常驻 persona”不再适用。为了保留太和的八纲、领域纪律与工具指引，0.2.0 恢复了完整常驻 guidance；这使上下文更重，但仍比太和略短。完整承接优先于压缩。

## 4. 工具

### `weiyang`（有状态，一个入口）

`op` ∈ `map`, `status`, `campaign.open`, `campaign.update`, `hypothesis.add`, `hypothesis.update`, `probe.plan`, `probe.drop`, `probe.result`, `contest`, `decision`, `forge`, `forecast`, `forecast.resolve`, `cycle`, `next`, `brief`, `handoff`。

- 先 `weiyang{op:"map"}` 查字段和闸门。
- 写调用可在 `args` 里带 `requestId`，**在同一 op 作用域内唯一**；相同载荷幂等重放，不同载荷同键冲突且零写入。不同 op 可使用相同的 `requestId`（键为 `op:requestId`）。
- 只读 `map/status/next/brief` 不创建目录或文件。

快速例子（字段需符合 map）：

```json
{"op":"campaign.open","args":{
  "title":"小样本探针是否有增益",
  "question":"方法 A 的相对基线 B 有无可复核增益？",
  "stakes":"决定下一轮预算投给 A 还是 B",
  "nonGoals":["不把有限测试当一般定理"],
  "baseline":"B：现有最便宜的可靠流程",
  "successCriteria":["得到能改变下一步且可复核的结果"],
  "falsifiers":["同条件下两次比较与 B 无差异"],
  "budget":{"rounds":6,"costUnits":20,"staleRounds":2},
  "hypotheses":[
    {"claim":"A 有额外增益","role":"primary","prior":{"lo":0.35,"hi":0.6},"falsifier":"与 B 无差异"},
    {"claim":"现状 B 已足够","role":"null","prior":{"lo":0.4,"hi":0.65},"falsifier":"B 在关键子集系统性失败"}
  ],
  "owner":"lead"
}}
```

### `weiyang_check`（无状态）

- **20 项**：未央的 `bayes:update`、`calibration:score`、`probe:priority`；原太和 17 项 `math:eval/stats/unit/int/hash/date`、`logic:check/logic:syllogism`、`cipher:substitution`、`cite:check`、`code:check`、`claim:gate`、`risk:audit`、`team:plan`、`inference:check`、`change:lens/diff`。
- 支持单调用 `{op,args}` 或批量 `{jobs:[{op,args}]}`（1–50 项，部分失败逐项返回）。
- `bayes:update`：先验与似然区间 → 后验区间、更新方向、退化警告；
- `calibration:score`：给定概率与结果 → 样本数、Brier、基线 Brier、skill、均值概率、实际频率；
- `probe:priority`：按 `判别力 × 速度系数 / (成本 + 风险罚项)` 排序候选探针。

这些计算不验证概率是否有根据、结果是否真实、审查是否独立。

### `weiyang_taihe`（太和兼容，自包含）

原太和 0.9.0 的 20 个领域/流程 ops：`map`、`status`、`frame`、`evidence`、`test`、`council`、`clarify`、`incident`、`archive`、`design`、`reflect`、`act.plan`、`act.review`、`path.open`、`path.observe`、`path.propose`、`path.audit`、`path.handoff`、`path.close`、`path.status`。先调用 `weiyang_taihe{op:"map"}`。原逻辑迁入，行为与闸门保留；工具名/显示文本/错误提示适配为未央，兼容层内部保留 `TAIHE_*` 错误码。台账继续使用 `.dsh/taihe/sessions`；`status`/`path.status` 支持可选 `legacySessionId`，让新未央会话只读另一旧会话的台账（见卸载指南）。

### `weiyang_gist`（无状态）

按 `question` 在字符预算内从原文抽取原句，优先规则、例外、条件、数量与否定；预算不足返回 `complete:false` 与 `droppedCritical`。不生成、不持久化、不证明道家修行。

## 5. 存储与安全

- 位置：`<workspace>/.dsh/weiyang/ledger.json`；**同一工作区的多个会话共享**，不同工作区隔离。
- 兼容领域台账：`weiyang_taihe` 继续使用 `<workspace>/.dsh/taihe/sessions/<session-stem>.json`（原太和路径）；旧会话在卸载太和后可能无法恢复，但新未央会话可用 `status`/`path.status` 的 `legacySessionId` 只读旧台账；不自动合并到工作区 ledger。
- 写：工作区目录内原子创建的锁目录（owner 文件 + 恢复 guard；陈旧锁通过互斥回收）+ 临时文件 `wx` + `fsync` + 原子替换；8 MiB 上限；损坏、路径逃逸、符号链接/联接、超限均拒绝，不静默截断。已有 16 进程并发/陈旧锁回归测试；不构成对所有崩溃交错的证明。
- 凭据形态输入：只拒绝、不回显、不写入；不是完整 DLP。
- 只读操作不创建 `.dsh`。没有 `session id` 的写调用被拒；没有工作区的台账操作被拒。
- 记录包含归属会话与时间；来源/访问/质量与仪器引用是字段，不是外部验证。

## 6. 安装与使用

### 从 GitHub 安装

在 DSH 的 Plugin Manager 中从仓库安装（需要可访问 GitHub）：

```text
plugin_manager{action:"install_bundle", target:"https://github.com/DSM93721/dsh-weiyang"}
```

该包没有构建步骤，运行时不需要 `node_modules`。安装完成后在 **Plugins** 页面查看或管理。

### 从本地目录安装

适合修改源码或离线安装：

```text
plugin_manager{action:"install_bundle", target:"<absolute path>/dsh-weiyang"}
```

安装后：

1. 在 **Plugins** 查看“未央”和插件详情；本包会把 profile 默认预设设为 **未央**（`agent-preset-registry.config.default: weiyang`），因此卸载太和且没有用户显式保存的旧默认时，新建会话默认进入未央。DSH 的用户选择 `selectedDefault` 优先于部署默认；卸载前请在预设菜单确认选中未央，必要时清除/更新用户保存的 `taihe` 默认。
2. 新建会话，在预设菜单选择 **未央**；已有会话保留启动时的预设修订，不能拿旧会话验证新预设。
3. 先调用 `weiyang{op:"map"}`；需要操作手册时加载 `weiyang-playbook` 技能。
4. 源文件原地更新后可重载：开发核对时 `plugin_manager{action:"set_bundle", target:"@dsm93721/dsh-weiyang", enabled:true}` 返回 `application:"applied"` 后，新建会话已加载 0.2.0；若未生效，可再用 `set_plugin` 分别重载 `include:tool-weiyang`、`include:tool-weiyang-taihe`、`include:preset-weiyang`。**热重载的旧会话不保证完整更新**：核对中旧太和会话在重载后只剩 Host 工具，新建未央会话才完整加载；验收与日常使用请新建会话。

实机重载后的工具、默认预设与新会话核对摘要见 [docs/RELEASE-0.2.0.md](docs/RELEASE-0.2.0.md)。已有会话保留创建时的预设；要验证未央 persona 与流程，请新建会话。

> 预设在包内 `cordis.patch.yml` 中声明；`weiyang-playbook` 只由该预设的 `skill-filesystem` 挂载，不污染其他预设的常驻 prompt。

> 卸载太和前先确认未央已重载且新会话默认是未央。**旧太和会话在卸载太和后很可能无法在 DSH 中重新打开或切换到未央预设**；需要旧记录时，先在仍能打开旧会话时读取/导出，或至少记下旧 session id 并备份 `.dsh/taihe/sessions`。卸载后可在新未央会话用 `weiyang_taihe{op:"status", args:{legacySessionId:"<旧 session id>"}}` 只读旧台账。然后用 Plugins 页面或 `plugin_manager{action:"remove_bundle", target:"@dsm93721/dsh-taihe"}` 卸载。旧数据与卸载细节见 [docs/TAIHE-PARITY.md](docs/TAIHE-PARITY.md)。

## 7. 验证与复现

```sh
node --test test/engine.test.mjs test/check.test.mjs test/tools.test.mjs test/concurrency.test.mjs \
  test/taihe/engine.test.mjs test/taihe/verify.test.mjs test/taihe/tools.test.mjs \
  test/taihe/gist.test.mjs test/taihe/flow.test.mjs
node test/registration-smoke.mjs
node test/taihe/registration-smoke.mjs
node test/preset-check.mjs
# 完整（需 DSH Electron Node / 可读 app.asar）：
# ELECTRON_RUN_AS_NODE=1 "<DSH executable>" test/preset-check.mjs
```

发布前在 DSH 0.4.0-rc.2 / Electron Node v24.22.3 环境中记录的结果（详见 [docs/TESTING.md](docs/TESTING.md)、[docs/RELEASE-0.2.0.md](docs/RELEASE-0.2.0.md)）：

- 纯函数/集成/多进程测试：**89/89**（未央 29 + 原太和/适配 60；含 16 进程陈旧锁、24 进程陈旧锁+陈旧 guard、空锁不被窃取、太和 16/24 进程写入、迁移后的跨进程测试、`legacySessionId` 只读旧会话测试）；
- 注册 smoke：PASS（未央主插件 3 个工具 + 继承 guidance；兼容层 1 个工具、20 ops）；两套均验证清理；
- 普通 Node 预设体检：**10 passed / 0 failed / 1 skipped**（app.asar 不可读）；
- Electron Node 完整预设体检：**38 passed / 0 failed / 0 skipped**（30 个预设行；persona 2,266 字符；flow 行、默认预设、技能目录解析通过）；
- 新会话实机工具集：55 个，对比原太和会话最初 51 个工具 **无缺失**，多出 4 个未央工具；详见 [docs/TESTING.md](docs/TESTING.md)。
- 运行文件 27 个（`lib/` 递归），零第三方运行时依赖，runtime import 全部为 `node:*` 或包内相对路径；无 `@dsm93721/dsh-taihe` 包引用。

安装级/实机结果见发布记录；运行测试通过只证明这些形式路径已实现，不等于现实效果。

## 8. 边界

- **不是真理裁决器**：不验证输入、来源、概率、证据或结论；`verified`/`reviewer=fresh/other`/Brier 都是自报或条件计算。
- **不是自动执行器**：`next` 只建议，不自动执行 web/shell/子代理或修改外部世界；实际执行仍走 DSH 工具、权限与用户授权。
- **不是自动研究评分**：没有“智力/真理/成熟度/综合可信度分”；Brier 只评估已结算二元预测的样本概率质量。
- **工作区连续性不是隐藏全局记忆**：只读取你显式写入的 ledger；不自动吸收会话、也不跨工作区共享。注意同一工作区内的其他会话能看到这些记录。
- **个人/危机边界**：个人宗教/牧养、法律、医疗、安全或危机事项先说明权限，给即时安全步骤并转介合格当地专业人士/机构/紧急支持；台账不能替代专业判断。
- **兼容层边界**：`weiyang_taihe` 与 `weiyang_check` 继承太和的全部领域语义与自报边界，但不提供独立验证；旧太和台账不自动迁移/合并。卸载后旧 `taihe` 会话可能无法恢复；旧数据只能通过 `legacySessionId` 只读或直接备份文件访问，兼容层的 `TAIHE_*` 错误码与 `.dsh/taihe` 路径是有意保留。
- **未测**：真实任务行为对照、技能按需加载的实际触发、跨模型泛化、长期多用户/多项目并发、泄漏与陈旧治理、真实预测校准的长期效果；16 进程单工作区回归只覆盖锁的竞争窗口，不覆盖所有断电/网络文件系统/崩溃交错。
- **本轮未做**：未实际卸载太和并在卸载后的 profile 重启验证；新会话 UI、预设、55 个工具、`plan_status` 与旧台账只读已实机验证。旧会话在热重载后可能丢失原预设原生工具，请新开未央会话。

## 9. 文件

- [docs/DETAIL.md](docs/DETAIL.md) — 插件详情页（面向使用）
- [docs/FEATURES.md](docs/FEATURES.md) — 完整功能说明：对象、18 个未央 ops、20 项核验、20 个太和兼容 ops、模式与闸门
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — 状态机、存储、安全、预设
- [docs/BASELINES.md](docs/BASELINES.md) — 相对太和 0.9.0 的逐项基线、证据与门槛
- [docs/TAIHE-PARITY.md](docs/TAIHE-PARITY.md) — 太和 0.9.0 职责映射、旧数据路径、卸载顺序与边界
- [docs/TESTING.md](docs/TESTING.md) — 测试/体检/未测
- [docs/RELEASE-0.2.0.md](docs/RELEASE-0.2.0.md) — 0.2.0 发布说明与实机核对摘要
- [CHANGELOG.md](CHANGELOG.md) — 版本变更摘要
- [skills/weiyang-playbook/SKILL.md](skills/weiyang-playbook/SKILL.md) — 按需操作手册
- `lib/` — 未央 `engine.js`/`store.js`/`schema.js`/`validate.js`/`check.js`/`index.js`；`lib/taihe/` 太和兼容 engine/schema/store/verify/gist；`lib/flow.js` 迁入的 lead 流程治理；`lib/guidance.js` 常驻纪律
- [NOTICE.md](NOTICE.md) — 从太和与 superop 迁入代码的 MIT 归属说明

许可证：MIT。
