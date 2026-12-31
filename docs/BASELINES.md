# 相对太和 0.9.0 的基线审计

日期：2026-12-31（Asia/Shanghai）  
比较对象：公开仓库 [`DSM93721/dsh-taihe`](https://github.com/DSM93721/dsh-taihe) 的 0.9.0 与未央 0.2.0；不是对太和的重新运行验证。  
结论性质：**架构/机制基线的设计判断**。未做真实任务、用户或模型对照；不能据此声称“实证上更先进”。

## 1. 太和 0.9.0 已做好的、未央不重新发明的

依据太和 0.9.0 的公开源码、文档与发布记录：

- 单一入口 + `map` 渐进披露：20 个 `taihe` op、17 个 `taihe_check` op + `taihe_gist`；不把全部 schema 塞进工具定义。
- 会话级 JSON 台账：`order`、原子写、跨进程锁、幂等、8 MiB 上限、凭据扫描、路径保护与 main/backup 分叉拒收。
- 领域记录：`clarify`、`incident`、`archive`、`design`（含维护/试验/竞争方案/`bio`）、`act.plan`/`act.review` 等。
- 形式闸门：证据 established 条件、test(pass) 反例限制、council 不投票与推荐条件、最新审计阻断、行动前判据与复核不得改判据。
- 流程治理：待办、计划模式、目标、日程与 `paused` 用户保留权；最新审计/审计阻断机制。
- 自报边界、危机/专业转介、不造综合可信度分数、拒绝比截断安全。

0.1.0 曾采用“薄内核、不复制太和领域记录类型、不覆盖默认预设”的定位。0.2.0 按“安装未央后删除太和”的要求改为**完整承接**：`weiyang_taihe` 以逻辑等价方式迁入太和 20 个领域/流程 ops（仅适配工具名、显示文本与错误提示），`weiyang_check` 合并 17 项继承核验与 3 项未央核验，`weiyang_gist`、常驻 guidance 与 `tool-weiyang-flow` 一并迁入，并把默认预设改为未央。0.1.0 的“更短常驻、只带极简工具面”优势因此被部分让渡；精确映射与边界见 [TAIHE-PARITY.md](TAIHE-PARITY.md)。

## 2. 核心差异（证据以本包代码为准）

| # | 维度 | 太和 0.9.0 | 未央 0.2.0 | 本包证据 | 判断 |
|---|---|---|---|---|---|
| 1 | 状态作用域 | 每会话 `.dsh/taihe/sessions/<session>.json`；跨会话靠检索/人工交接 | 探究控制层：每工作区 `.dsh/weiyang/ledger.json`；兼容领域层：保留原 `.dsh/taihe/sessions` 路径 | `store.js`；`lib/taihe/store.js`；`test/tools.test.mjs` 的 shared/isolated 测试 | **分层前移**：新控制状态跨会话共享；旧领域状态保留会话边界以维持迁移可达性 |
| 2 | 主动控制 | 显式台账与局部闸门，无自动控制平面（太和 CAP 自述） | `next` 模式优先级 + 计划探针优先级；每次写入附带 next hint | `engine.js#buildNextView`, `probePriority` | **前移（启发式）**：把记录变成下一步建议；不是最优策略，也不自动执行 |
| 3 | 假设组合 | evidence/test/council 记录；没有 campaign 级主/竞争/null 组合 | campaign 必须含 primary + rival/null；先验区间、证伪条件、owner、falsifier | `schema.js`, `engine.js` campaign.open/hypothesis | **前移**：结构性竞争组合与可回收假设 |
| 4 | 不确定性 | 定性 stance/check；无区间更新 | 区间先验/似然→后验区间与 supports/weakens/inconclusive；历史保留；退化标记 | `bayesRange`, `probe.result`, `check.js` | **前移（条件）**：输入是自报区间，不验证其根据 |
| 5 | 预测反馈 | 无预注册/结算/评分 | forecast 先登记后结算；Brier、频率基线 Brier、skill、n；只纳入已结算 | `applyForecast*`, `calibrationSummary` | **前移**：可被后续结果打分；小样本/自选任务/自报结算限制解释 |
| 6 | 预算与停止 | stopLine 自由文本；流程层目标轮次/阻塞≠探究预算 | 轮次/成本计数、承诺成本、连续不实质轮次；next 显示 exhausted/stale | `budget`, `applyCycle`, `buildNextView` | **部分前移**：计数是显式自报的；不自动 token/金钱/时间计量，不自动停止 |
| 7 | 未决异议承接 | council 内记录，交接无强制链接 | contest 为稳定对象；open 异议阻断 decision 并需逐条 disposition；handoff 自动带 openItems | `applyDecision`, `buildHandoffView` | **前移**：从一次性字段变成决定/交接义务；不验证处置是否真诚 |
| 8 | 现状/不行动基线 | council 有多个备选，但不强制现状 | decision 必含且恰有一个 statusQuo，与其它选项一样记录成本/风险 | `applyDecision` | **前移**：直接约束行动/政策决定；无法验证 baseline 是否被认真写 |
| 9 | 自造仪器登记 | 工具有效域散在文档/检查中；没有统一台账 | forge 全局登记 purpose/interface/cost/status/verification/limits/owner；探针可引用 | `applyForge`, `probe.plan` | **前移**：工具边界可随对象查询；验证状态仍是自报，没有收据/自动域检查 |
| 10 | 默认上下文 | 5,438 字符常驻（3,232 persona + 2,206 GUIDANCE，按源码字符串计） | 2,266 persona + 2,771 guidance = 5,037 字符；另有按需 `weiyang-playbook`；flow guidance 两边都另计 | `cordis.patch.yml`, `lib/guidance.js`, `skills/weiyang-playbook`；太和 `lib/index.js` 的 GUIDANCE | **已缩小但不再极简**：比太和短约 7.4%；完整承接领域纪律的取舍；没有行为对照 |
| 11 | 交接连续性 | `path.handoff` 有接收者/未竟项，但异议/预算需手工带入 | handoff 自动保存自包含快照：campaign 摘要、假设/探针/异议、最新决定与绊线、仪器、未决预测对象数组、预算/校准与开放项；next 可重建 | `buildBriefView`, `applyHandoff` | **前移**：减少重新拼装；接收者确认/独立核验未实现 |
| 12 | 可逆性/绊线 | `act.plan` 有判据，缺失败预演/回滚 | decision 强制 tripwires/stopLine/reviewTrigger；不可逆必须有 compensation | `applyDecision` | **前移**：不可逆决定必须有补偿；不验证回滚会成功 |

## 3. 对照历史报告 16 条设计需求

来源：构建期设计研究（未随公开仓库发布）。状态是“本包 0.2.0 实现程度”，不是已完成度分数；0.2.0 新增的领域/流程 ops 与核验是承接面，不自动改变这些设计需求的状态。

| 历史需求 | 状态 | 未央中的落地/缺口 |
|---|---|---|
| 1 活跃研究组合 | **部分** | 工作区可保存多个 campaign，`status` 列出全部；每个 campaign 有竞争假设组合。`next` 只针对单个 campaign，没有跨 campaign 的全局优先级。 |
| 2 下一探针选择 | **实现（启发式）** | `next`/`probe:priority`；成本、速度、风险、判别力；说明“会改变哪个判断”靠 hypothesis/probe 关系，不验证实际信息增益。已计划探针优先；卡住时 next 会转 `handoff` 或 `contest`，但没有自动换臂算法。 |
| 3 预算与陈旧检测 | **部分** | 轮次/成本/连续无实质进展与 next 模式；不足：不自动测 token/耗时/费用；`newSubstantive` 是自报；不会自动暂停/停止，只提示。 |
| 4 主张等级与“新”闸门 | **未实现** | 无 premise 链、等价类、重述检测、自动“新”标签。campaign 基线与 falsifier 是输入，不是强制的“新”证明。 |
| 5 仪器注册 | **实现（登记层）** | `forge` + 探针引用 + 限制/验证状态/负责人；不足：无版本自动发现、每次运行收据、域检查、代码验证。 |
| 6 概率信念区间与弃权 | **实现（区间）** | 假设 prior/belief 区间；非法区间被拒；无“不适用/无法估计”专用字段，纯演绎命题不应硬填概率（persona/skill 提示）。 |
| 7 校准 | **实现（基础）** | 预注册 forecast、一次结算、Brier/基线/skill/n；不足：无 log score/区间覆盖/分组/到期提醒；样本小不能得出能力结论。 |
| 8 一手基线与假设锁 | **部分** | baseline、falsifier、budget、owner、prior 在一等对象；不足：无来源版本/访问层级、无下游自动过期传播、无“昂贵探针前强制查基线”的代码门。 |
| 9 停止线防改名重开 | **部分** | budget/stale、campaign reopen 显式、handoff 记录 blocker；不足：无语义相似度/等价类检测，不能阻断“换名重开”；重开需显式状态迁移但仍可执行。 |
| 10 异议自动承接 | **实现** | 稳定 contest id、open 异议阻断 decision、逐条 disposition、handoff openItems；处置内容仍自报。 |
| 11 预定新鲜对抗审查 | **部分** | `contest` review 字段、`reviewer=fresh/other` 标签、persona 要求重大结论独立复算；不足：不会自动启动 fresh 子代理；标签不可验证；无审查收据/阻断门（除开放异议处置外）。 |
| 12 负结果/遗留价值账本 | **部分** | 失败/丢弃探针、weakened/retired 假设保留；drop 释放承诺成本；不足：没有专门 salvage 价值字段/查询/被排除重述收据。 |
| 13 跨会话连续性包 | **部分** | 工作区 ledger + handoff openItems + brief；不足：无带版本导入/导出、无冲突合并、无接收者复述确认、无依赖哈希/证据指针。 |
| 14 有界 prompt + 按需技能 | **部分（结构）** | 0.2.0 为完整承接恢复常驻 guidance：persona 2266 + guidance 2771 = 5037 字符，对比太和 5438（按源码字符串计）；手册仍在 `weiyang-playbook`，硬门在代码；不足：0.1.0 的极简优势已让渡，且没有对照测量首轮 token、触发召回、误用率。 |
| 15 以行为效果决定演进 | **未实现** | 没有 C11 评估夹具/同一任务对照/盲评/预注册指标。发布文档明确列为未测；下一步应优先做。 |
| 16 权限感知与可逆性 | **部分** | persona 重述用户最高权、不覆盖原生流程；decision 强制 tripwires/compensation/stopLine/reviewTrigger；不足：未央自身不提供独立授权/审批或回滚执行，仍依赖 DSH 工具与用户。 |

**对照结论**：未央在“工作区连续性、主动下一步、预算/停滞、区间信念、预测校准、未决异议承接、现状基线、仪器登记、交接自动承接”这些控制/学习基线上前移；在“主张等级与新颖性、评估夹具、依赖过期、完整审查收据、换取名封印”上**尚未覆盖**。因此“大部分基线更先进”只能作为**有范围的设计估计**，不是每个历史要求都实现，更不是实证结论。

## 4. 太和 0.9.0 基线引用位置

- 能力与边界：太和仓库 `docs/CAPABILITIES.zh.md`（自述“不是自运行自动控制器”）。
- 设计与流程治理：太和仓库 `docs/DESIGN.md`；发布记录 `docs/RELEASE-0.5.0.md`–`RELEASE-0.9.0.md`。
- 太和源码与发布说明：<https://github.com/DSM93721/dsh-taihe>。
- 本次未重新运行太和测试或实测其 59/59；该数字取自历史记录，作为“太和自报基线”，不当作本包的实测值。

## 5. 不声称的东西

- 不声称真实任务上“更少过度声称、更早停止、更高质量、更好校准、更快交接”。
- 不声称区间/Brier/优先级是真理、独立验证、因果效果或能力认证。
- 不声称 Brier 低/区间窄就是判断正确；小样本、选择偏差、自报结算、分布漂移都会破坏解释。
- 不声称未央在实证效果上优于太和；0.2.0 的兼容层承接的是功能与形式闸门，真实任务效果仍需另行对照。太和与未央可并存，但不应把并存状态当作卸载后验证。
- 不声称成功适配所有 DSH 版本；只声明目标 `0.4.0-rc.2`，不保证向前/向后兼容。预设 `engines.dsh` 限定 `^0.4.0-rc.2`。

## 6. 下一步评估建议

要用证据判定是否真的前移，最少应做：

1. 固定 6–12 个有争议、需要多次决策的任务；预先写成功/失败判据与停止线；
2. 同一模型、预算、工具权限下对比“太和式按需台账”与“未央主动控制”；
3. 指标：过度声称率、未决异议存活率、无新信息轮次、超预算继续率、停止是否及时、交接恢复时间、自报预测 Brier（带 n 与拒答率）、人工复核负担；
4. 影子模式先只记录建议、不改变动作；保留失败案例与负结果；
5. 结果出来前，不把本包写成“实证更先进”。本包尚未实现该夹具（C11），这应作为 0.2.0 的首项工作，而不是通过增加字段来替代。
