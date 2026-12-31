# 未央功能说明

适用范围：`@dsm93721/dsh-weiyang@0.2.0`，DeepSeek Harness `0.4.0-rc.2`。  
本文是功能全景；运行时的字段、枚举与拒绝条件以 `weiyang{op:"map"}` 和 `weiyang_taihe{op:"map"}` 返回为准。

## 1. 交付面

| 组成 | 作用 |
|---|---|
| `weiyang` agent 预设 | 六拍探究循环、常驻探究纪律、按需 `weiyang-playbook` 技能，以及迁入的 lead 流程治理 |
| `weiyang` 工具 | 工作区级、跨会话共享的探究状态与确定性“下一步”控制器（18 ops） |
| `weiyang_check` 工具 | 无状态确定性核验（20 项：未央 3 项 + 继承太和 17 项；支持批量） |
| `weiyang_taihe` 工具 | 自包含的太和 0.9.0 兼容领域/流程台账（20 ops） |
| `weiyang_gist` 工具 | 本地、有据抽取压缩 |
| 工作区台账 | `<workspace>/.dsh/weiyang/ledger.json`，同工作区共享，跨工作区隔离 |
| 兼容台账 | `<workspace>/.dsh/taihe/sessions/<session-stem>.json`，供旧太和记录只读与兼容领域记录使用 |

运行时只使用 Node 内置模块和包内相对导入，没有第三方运行时依赖。

## 2. 六拍探究循环

**布势 → 探针 → 取证 → 对辩 → 取舍 → 交接**

1. **布势**：`campaign.open` 固定问题、赌注、非目标、最强现状基线、成功/证伪判据、预算，以及至少一个 `primary` 和一个 `rival`/`null` 假设。
2. **探针**：`probe.plan` 先写 `ifTrue`/`ifFalse`、判别力、成本、时延、风险与停止条件，再执行。
3. **取证**：`probe.result` 记录观察、来源、访问层级、质量与似然区间，更新目标假设的信念区间。
4. **对辩**：`contest` 把最强异议写成稳定对象；开放异议会阻止后续决定，直到逐条处置。
5. **取舍**：`decision` 要求现状/不作为基线、绊线、停止线与复核触发；不可逆选择必须有补偿。
6. **交接**：`next`、`brief`、`handoff` 带出开放假设、在跑探针、未决异议、预算、预测与校准，避免下一会话重新拼接上下文。

`next` 只给建议，不自动执行工具或外部动作；所有结论、概率、成本与“通过”均为调用者自报或条件计算。

## 3. `weiyang`：对象与操作参考

### 3.1 状态对象

| 对象 | 主要含义 |
|---|---|
| `campaign` | 一个可判别的探究问题：基线、判据、预算、状态、owner、标签 |
| `hypothesis` | 战役内的竞争解释：`primary` / `rival` / `null` / `subsidiary`，带先验区间、证伪条件、当前信念与更新历史 |
| `probe` | 预先承诺的判别行动：预测、成本、时延、风险、停止条件、可选仪器；结果更新关联假设的信念 |
| `contest` | 针对战役、假设、探针、仪器或决定的异议对象；带 reviewer 自报标签与回应状态 |
| `decision` | 取舍：备选、所选方案、现状基线、假设、绊线、停止线、复核触发、异议处置与不可逆补偿 |
| `instrument` | 自造工具或仪器的登记：目的、接口、用法、成本、验证状态、限制与 owner |
| `forecast` | 先登记、后结算的二元预测；结算后进入 Brier 校准 |
| `cycle` | 一轮学习：学到什么、是否有实质新信息、阻碍与下一步；用于轮次/停滞计数 |
| `handoff` | 交接动作与自包含开放项快照 |

### 3.2 写操作

| op | 用途 | 关键字段与闸门 |
|---|---|---|
| `campaign.open` | 建立战役 | `title`、`question`、`stakes`、`nonGoals[]`、`baseline`、`successCriteria[]`、`falsifiers[]`、`owner`；`budget{rounds,costUnits,staleRounds}`；2–6 个不重复假设，至少一个 `primary` 与一个 `rival`/`null` |
| `campaign.update` | 生命周期或预算 | `campaignId`、`action`（`pause`/`resume`/`close`/`reopen`/`amendBudget`）、`note`；`amendBudget` 只可上调轮次/成本并写 `budgetHistory`，不能静默续预算 |
| `hypothesis.add` | 增加竞争假设 | `campaignId` + `claim`、`role`、`prior{lo,hi}`、`falsifier`；不得与已有假设同文 |
| `hypothesis.update` | 只改假设状态 | `hypothesisId`、`status`（`open`/`weakened`/`dormant`/`retired`）、`reason`；不改先验或观测 |
| `probe.plan` | 计划探针 | `campaignId`、`hypothesisId`、`question`、`predictions{ifTrue,ifFalse}`、`discrimination`(1–5)、`costUnits`(1–100)、`latency`、`risk`、`stopIf`；可选 `rivalId`、`instrumentId`；轮次或承诺成本不足时拒绝 |
| `probe.drop` | 取消尚未执行的探针 | `probeId`、`reason`；只允许 `planned → dropped`，并释放承诺成本 |
| `probe.result` | 记录结果与更新信念 | `probeId`、`observation`、`source`、`access`（`direct`/`surrogate`/`reported`/`model`/`other`）、`quality`（`strong`/`moderate`/`weak`）、`likelihood{ifTrue{lo,hi},ifFalse{lo,hi}}`；每个探针只结算一次 |
| `contest` | 记录最强异议 | `campaignId`、`targetType`、`targetId`、`strongestObjection`、`basis`、`status`、`reviewer`；`status≠open` 须 `response`，`reviewer≠self` 须 `reviewNote` |
| `decision` | 固定取舍 | `question`、2–6 个 `options`（恰有一个 `statusQuo`）、`chosen`、`rationale`、`assumptions[]`、1–5 个 `tripwires`、`stopLine`、`reviewTrigger`、`owner`；必须逐条处置全部开放异议；不可逆选择须 `compensation` |
| `forge` | 登记自造仪器 | `name`、`purpose`、`interface`、`use`、`costUnits`、`latency`、`status`（`idea`/`prototype`/`verified`/`retired`）、`verification`、1–6 条 `limits`、`owner`；可选 `campaignId` 与 `artifact`；名称全局唯一 |
| `forecast` | 预注册二元预测 | `question`、`probability`(0–1)、`resolutionCriteria`、`resolveBy`、`owner`；可选 `campaignId`、`linkedHypothesisId` |
| `forecast.resolve` | 结算预测 | `forecastId`、`outcome`(bool)、`evidence`、`resolvedBy`；只结算一次，并更新 Brier/基线 Brier/skill/样本数 |
| `cycle` | 记录一轮学习 | `campaignId`、`learned`、`newSubstantive`(bool)、`nextStep`；可选 `blockers[]`；`false` 增加连续停滞计数 |
| `handoff` | 交接 | `campaignId`、`recipient`、`nextAction`；可选 `notes`、`artifacts[]`；自动保存自包含 `openItems` 快照 |

### 3.3 读操作

| op | 用途 | 说明 |
|---|---|---|
| `map` | 字段、枚举、闸门与边界 | 不创建文件 |
| `status` | 工作区台账总览，或按 `campaignId` 展开 | 不创建文件 |
| `next` | 选当前模式、预算状态、优先探针与下一步 | 可指定 `campaignId`；缺省选最近战役 |
| `brief` | 生成交接级简报 | 包括假设、探针、异议、决定、预测与校准摘要 |

### 3.4 更新与控制规则

- **信念区间**：`probe.result` 用目标假设的当前区间作为先验，根据 `likelihood.ifTrue`/`ifFalse` 更新为区间后验，并保留 `beliefHistory`。方向（支持/削弱/不明）只相对于给定输入，不自动宣告假设为真。
- **探针优先级**：`next` 对已计划探针使用透明启发式 `判别力 × 时延系数 / (成本 + 风险罚项)` 排序；这是排序建议，不是最优性证明。
- **预算**：轮次按已记录 `cycle` 数计；成本按已计划与已完成探针的 `costUnits` 计；超出预算或达到停滞线后只给模式与交接建议，不自动终止。追加预算只能通过 `campaign.update{action:"amendBudget"}` 留痕。
- **异议闸门**：开放异议优先于探针计划；`decision` 在一次原子写入中把已处置的开放异议关联并标记为 `addressed`，历史保留。处置不等于异议已被证明错误。
- **不可逆行动**：`options[].reversible=false` 的所选行动必须写 `compensation`；工具不验证补偿是否执行。
- **幂等**：写调用可在 `args` 中带 `requestId`，键为 `op:requestId`；同键同载荷不新增，同键异载荷拒绝。失败不耗键。

### 3.5 `next` 模式

| mode | 触发条件（按优先级） | 建议方向 |
|---|---|---|
| `closed` | 战役已关闭 | 保留为交接/校准档案；重开需显式 `reopen` |
| `paused` | 战役已暂停 | 复核预算、开放假设与异议后再恢复 |
| `budget-exhausted` | 轮次用完，或成本用完且没有待收尾探针 | 记录 `cycle`/`brief` 并交接或暂停；显式追加预算 |
| `stale-limit` | 连续无实质进展达到 `staleRounds` | 回到方向评估：改轨、暂停或交接，不换名重开 |
| `contest` | 存在开放异议 | 先回应、让步或明确保留理由 |
| `probe` | 有已计划探针 | 执行优先级最高的探针，并用 `probe.result` 记录 |
| `plan-probe` | 还有开放假设但无在跑探针 | 设计更便宜、更快、可判别的探针 |
| `handoff` | 无开放假设与在跑探针 | 用 `decision` 固定选择，或 `handoff` 交接 |
| `idle` | 工作区尚无战役 | 先 `campaign.open` |

## 4. `weiyang_check`：20 项确定性核验

支持单调用 `{op,args}` 或批量 `{jobs:[{op,args}]}`（1–50 项；部分失败逐项返回）。核验只检查给定输入下的形式、算术或内部一致性，不验证输入真实性、证据独立性或结论真假。

| 类别 | op | 检查内容 |
|---|---|---|
| 未央 | `bayes:update` | 先验/似然区间 → 后验区间、方向与退化提示 |
| 未央 | `calibration:score` | Brier、基线 Brier、skill、均值概率与实际频率 |
| 未央 | `probe:priority` | 给定探针参数的透明排序分数 |
| 算术/统计/单位 | `math:eval`、`math:stats`、`math:unit`、`math:int`、`math:hash`、`math:date` | 精确算术、统计、单位换算、整数性质、哈希与日期计算 |
| 逻辑/论证 | `logic:check`、`logic:syllogism` | 命题有效性/反例；带存在预设变体的直言三段论与反模型 |
| 文本与引文 | `cipher:substitution`、`cite:check` | 候选单表替换的内部一致性；引文覆盖、数字与最高级核对 |
| 代码与主张 | `code:check`、`claim:gate` | 默认静态代码检查（`run:true` 才执行，且无沙箱）；主张门在缺项时只能返回 `INCONCLUSIVE` |
| 风险与团队 | `risk:audit`、`team:plan` | 均值/胜率/最差损失；团队规模启发式 |
| 推断与变更 | `inference:check`、`change:lens`、`change:diff` | 比量形式；二阶变更视角与差异核对 |

`code:check` 的 `run:true` 会在当前 OS 用户下执行代码或子进程，仅用于受信代码。`cite:check` 可读取本地文件。`cipher:substitution` 不证明明文正确或历史破译成立。

## 5. `weiyang_taihe`：20 个太和兼容 ops

先调用 `weiyang_taihe{op:"map"}` 查完整字段与闸门。记录仍是自报形式判定；兼容层保留 `TAIHE_*` 错误码与原 `.dsh/taihe/sessions` 路径。

### 5.1 读取与回顾

| op | 功能 |
|---|---|
| `map` | 八纲、规则图、op 字段与旧插件能力映射 |
| `status` | 台账总览，或按 `caseId`/`subject` 展开；支持只读 `legacySessionId` |
| `path.status` | 实践路径只读视图；支持只读 `legacySessionId` |

### 5.2 案卷、论证与领域记录

| op | 功能与主要闸门 |
|---|---|
| `frame` | 定域/修订案卷；修订须全字段、`caseId` 与 `revisionReason`；`requestKind` 只能升级 |
| `evidence` | 1–20 条主张；`established` 要求全部 `direct` + `corroborated` 且无矛盾；传统来源须 provenance；取代旧证据须理由 |
| `test` | 论证与检验；`inference` 走比量形式检查；回应须指向异议；`pass` 须证据且不能留反例 |
| `council` | 2–6 个视角与备选、受影响者与异议；`recommended` 不能留开放异议，保留异议须 `overrideReason` |
| `clarify` | 2–6 个义项、判别标准、正例与边界例；`adopt`/`distinguish`/`suspend` 三种处置 |
| `incident` | 事故、未遂、潜伏缺陷或偏离记录；事件、影响、探测、遏制、促成因素、纠正行动与验证证据分开 |
| `archive` | 档案/密文/实物线索：实物、保管、转录、翻译/破译、解释分层；须写访问方式、竞争解释、可区分检验与使用限制 |
| `design` | 工程选项/未采用方案：场景、尺度、阶段、约束、维护责任、失效模式、竞争方案与遗留价值；可选 `bio` 子对象记录仿生映射、差异与归因对照 |
| `reflect` | 自省、经权与修复；由 `kind` 决定所需字段，不适用字段会被拒绝 |

### 5.3 行动与实践路径

| op | 功能与主要闸门 |
|---|---|
| `act.plan` | 行动前固定完成判据、负责人、期限、核验方式与停止线 |
| `act.review` | 逐条覆盖原计划全部完成判据；复核结论与 `met` 一致；不改原计划 |
| `path.open` | 每个 `subject` 建一个开放场域；已有开放场域时拒绝；个人/危机边界场域不得交付 |
| `path.observe` | 在开放场域记录自报观察/存思；可带受限 `meta` |
| `path.propose` | 记录提案，不自动应用；后续标记“已立”须最新审计 PASS、作品/次序与执行证据 |
| `path.audit` | 按 `five_hindrances`/`three_poisons`/`delivery`/`custom` 协议审计；发现缺陷即 FAIL，不完整或自审为 INCONCLUSIVE，完整且非自审无缺陷才为自报 PASS |
| `path.handoff` | 交接记录；完成须接收、确认、复述、交接后最新独立完整 PASS 且作品匹配 |
| `path.close` | 收束；交付须覆盖全部成功判据且全部满足、无未清欠项、最新审计为 PASS、非个人边界场域 |

旧会话卸载后可能无法在 DSH 中重新打开，但若 `.dsh/taihe/sessions` 仍在，可在新未央会话中用 `legacySessionId` 只读旧台账；不会自动迁移或改写旧数据。

## 6. `weiyang_gist` 与预设

- **`weiyang_gist`**：按 `question` 从原文选择原句，在字符预算内优先保留规则、例外、条件、数量与否定；不是生成式摘要，不持久化。预算不足时返回 `complete:false` 与未保留的关键单元。
- **未央预设**：包含人格提示、常驻探究纪律、原生 DSH 工具、`tool-weiyang-flow`、上下文压缩与按需 `weiyang-playbook` 技能。bundle 默认预设设为 `weiyang`；用户显式保存的 `selectedDefault` 优先于部署默认值。
- **lead 流程治理**：提供 `plan_status`、`plan_enter`（退出仍走计划审批）、`get_goal`、`create_goal`、`update_goal` 与 `schedule_*`；顶层 lead 可在用户授权范围内管理待办、计划、长期目标与本会话日程，用户保留停止、暂停、撤销、清除与审批权。子代理不取得 lead 流程权限。

## 7. 存储、安全与并发

- 未央台账是单个工作区 JSON 文件，同工作区跨会话共享；不自动吸收会话、不跨工作区共享。记录带归属会话与时间。
- 写入采用工作区目录内锁、临时文件独占创建、`fsync` 与原子替换；有 8 MiB 上限、损坏/路径/链接拒绝、请求幂等与跨进程锁竞争测试。测试不构成对所有崩溃交错的证明。
- 常见凭据形态只被拒绝、不回显、不落盘；这不是完整 DLP。
- 只读 `map`/`status`/`next`/`brief` 不创建目录；没有工作区或会话身份的写调用被拒绝。
- 工作区台账与兼容层台账各有独立锁与文件；两者之间没有跨层事务。

## 8. 边界与非目标

- 不是真理裁决器、自动执行器或自动研究评分系统；没有综合“智力/可信度/成熟度”分。
- 不验证来源、概率根据、证据独立性、审查者身份、仪器验证状态或补偿是否执行。
- Brier、区间与优先级只在给定输入或已结算的自报样本内有效；小样本不是能力认证。
- 不替代个人宗教/牧养、法律、医疗、安全或危机事项的合格专业支持。
- 真实任务行为对照、跨模型泛化、长期多用户/多项目并发与技能自动加载效果未证实；不要把形式 PASS 或单次实测当作一般效果证明。

## 9. 相关文档

- [README](../README.md) — 快速开始、安装、验证与边界
- [ARCHITECTURE](ARCHITECTURE.md) — 状态机、持久化、锁与预设装配
- [BASELINES](BASELINES.md) — 相对太和 0.9.0 的机制对比
- [TAIHE-PARITY](TAIHE-PARITY.md) — 太和 0.9.0 职责映射与旧数据访问
- [TESTING](TESTING.md) — 自动化测试、实机核对与未测边界
- [RELEASE-0.2.0](RELEASE-0.2.0.md) — 0.2.0 发布说明
