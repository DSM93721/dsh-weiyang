# 未央架构说明

## 1. 目标与非目标

未央把“研究记录”改成一个**可执行的探究控制回路**。它做四件事：

1. 让一组竞争假设和下一步探针成为持久、可查询的对象；
2. 让记录影响“现在该继续探针、先对辩、改轨还是交接”；
3. 让不确定性、预测与自造工具可以被后续结果检验，而不是只靠叙述；
4. 让未决异议、预算和未竟项跨记录、跨会话存活。
5. 完整承接太和 0.9.0 的领域/流程台账、确定性核验、gist、常驻纪律与 lead 流程治理，使卸载太和后不出现功能断档。

它**不**自动执行外部探针，不验证来源/概率/结论真假，不计算“真理分/智力分”，不把工作区记录自动变成全局记忆，也不替代 DSH 的权限、沙箱或用户控制。

## 2. 文件结构

| 文件 | 责任 |
|---|---|
| `lib/index.js` | Host 插件：注册 `weiyang`、合并 20 项核验的 `weiyang_check`、`weiyang_gist`；注册全局 `weiyang:default-system` guidance；捕获 `workingDirectory`；凭据形态扫描 |
| `lib/engine.js` | 纯函数：状态初始化/校验、各写 op、`buildNextView`、`buildBriefView`、`buildStatusView`、Brier/优先级、渲染 |
| `lib/store.js` | 工作区 ledger：路径安全、原子写、锁、幂等、容量上限、只读访问 |
| `lib/schema.js` | 18 个 `weiyang` op 与 3 个 `weiyang_check` op 的轻量 schema；`requestId` 仅写入 op 可带 |
| `lib/validate.js` | 依赖为零的 JSON-Schema 子集校验（对象/数组/枚举/数值范围/字符串长度/pattern） |
| `lib/check.js` | 无状态确定性计算：`bayes:update`、`calibration:score`、`probe:priority` |
| `lib/guidance.js` | 继承并改写自太和 0.9.0 的常驻纪律（2,771 字符） |
| `lib/taihe/index.js` | Host 兼容插件：注册 `weiyang_taihe`（20 ops）；保留太和台账路径以读取旧记录 |
| `lib/taihe/` | 迁入的 engine/schema/store/verify/gist；无外部 import；保留 vendor 许可与 NOTICE |
| `lib/flow.js` | 迁入的 lead 流程治理：`plan_status`/`plan_enter`/`get_goal`/`create_goal`/`update_goal`/`schedule_*`；错误码 `WEIYANG_FLOW_*` |
| `cordis.patch.yml` | 插入 3 个 Host 行（`tool-weiyang`、`tool-weiyang-taihe`、`preset-weiyang`），并将默认预设设为 `weiyang`；预设 30 行，包含 `tool-weiyang-flow` |
| `skills/weiyang-playbook/SKILL.md` | 只在未央预设中按需加载的操作手册 |
| `test/` | 89 个 node:test（未央 29 + 原太和适配 60，含多进程锁回归）、两套注册 smoke、普通/Electron 预设体检 |

运行时 `lib/` 只导入 `node:*` 与包内相对路径，零第三方依赖。

### 2.1 两层台账

- **探究控制层**：未央 `lib/engine.js` + `lib/store.js`，工作区级 `.dsh/weiyang/ledger.json`，承担 campaign/hypothesis/probe/contest/decision/instrument/forecast/cycle/handoff 与主动 `next`。
- **领域兼容层**：`lib/taihe/`，会话级 `.dsh/taihe/sessions/<session-stem>.json`，原逻辑等价承载太和 20 个领域/流程 ops（仅工具名/显示文本适配）；旧记录可用 `status`/`path.status` 的 `legacySessionId` 在新会话只读。两层不自动同步；卸载后旧会话不可恢复的约束见 [TAIHE-PARITY.md](TAIHE-PARITY.md)。

## 3. 数据模型

工作区一个 JSON ledger：

```text
{
  version: 1,
  order: 0,
  campaigns:  { id -> campaign },
  hypotheses: { id -> hypothesis },
  probes:     { id -> probe },
  contests:   { id -> objection },
  decisions:  { id -> decision },
  instruments:{ id -> instrument },
  forecasts:  { id -> forecast },
  cycles:     { id -> cycle },
  handoffs:   { id -> handoff },
  requests:   { "<op>:<requestId>" -> {op,payloadHash,at,response} }
}
```

- **不是事件流**，而是带 `order`/`createdAt`/`bySession` 的对象状态。每次写入在副本上执行，成功后原子替换；写失败不落盘。未来可在此基础上投影事件，但目前不声称追加日志语义。
- `order` 单调递增；一次动作内的多个对象（如 campaign.open 的初始假设）共享动作级/逐个递增序号，用于视图排序。跨对象比较，`order` 优先于墙钟。
- 记录仅追加/状态受控；`probe.result` 更新目标假设的 `belief` 并保留 `beliefHistory`；`cycle` 更新 campaign 的计数，保留每轮 cycle 记录；不覆盖既有探针结果或预测结算。
- 每个对象都有稳定 ID：`camp-`, `hyp-`, `probe-`, `obj-`, `dec-`, `inst-`, `fc-`, `cycle-`, `handoff-` + UUID。

### 3.1 campaign

必填：`title`, `question`, `stakes`, `nonGoals[](1–8)`, `baseline`, `successCriteria[](1–8)`, `falsifiers[](1–8)`, `budget{rounds,costUnits,staleRounds}`, `hypotheses[2–6]`, `owner`；可选 `tags`。

- `hypotheses` 至少一个 `primary`，至少一个 `rival` 或 `null`；claim 规范化后唯一；prior 必须是 `0 ≤ lo ≤ hi ≤ 1`；`staleRounds ≤ rounds`。
- `campaign.update` 只做显式状态迁移：`active→paused/closed`，`paused→active/closed`，`closed→active`（reopen），以及 `amendBudget`；每次写 note；状态变化写状态历史，预算变化写 `budgetHistory`。暂停状态优先于自动建议。`amendBudget` 只允许 active/paused、轮次/成本只能上调且新成本不得低于已承诺成本，必须带理由 note；它不会重置轮次或停滞计数。
- 重新打开/关闭不是“清零”：旧轮次、停滞、开放对象仍在；`next` 会按当前状态显示。

### 3.2 hypothesis 与信念

`hypothesis.add` 增加同 campaign 的假设（closed 拒绝）；`hypothesis.update` 只改 `status`（open/weakened/dormant/retired）并记录理由，不能改先验、claim 或观测。`retired`/`dormant` 不参与 `next` 的开放假设计数，但历史保留。

**区间贝叶斯更新**：prior `[pL,pH]`，似然 `[aL,aH]`（H 为真时观察概率）与 `[bL,bH]`（H 为假时观察概率）。在 8 个端点组合上计算 `p*a / (p*a + (1-p)*b)`，跳过分母为 0 的组合，取最小/最大得到后验区间。不得使用不可观测的样本外推断；区间不保留输入相关性（独立端点假设），极端边界可能退化，此时保留 prior 并带 warning。

方向定义（相对先验区间）：

- `supports`：后验下界 > 先验上界；
- `weakens`：后验上界 < 先验下界；
- `no-change`：区间完全不变；
- 否则 `inconclusive`。

这只是区间序关系，不是显著性检验或“接受/拒绝”。似然为 0/1 时允许，但 prior 与似然同时退化的组合会标记 `degenerate`；工具不把退化结果包装成确定结论。

### 3.3 probe

`probe.plan`：目标 hypothesis 必须属于 campaign 且状态 open；可选 rival 必须同 campaign 且不同；可选 instrument 必须已注册且为全局或同 campaign 专属（跨 campaign 专属工具被拒）。轮次门与预算门：若 `cycles >= budget.rounds`，或 `已完成成本 + 已计划成本 + 新成本 > budget.costUnits`，返回 `WEIYANG_BUDGET_EXCEEDED`；已计划探针仍可在耗尽后收尾，但新探针必须先用 `amendBudget` 明示追加。探针保存 `predictions.ifTrue/ifFalse`、判别力 1–5、成本 1–100、速度、风险、`stopIf` 与状态 `planned`。

`probe.drop`：仅 planned→dropped，释放承诺成本（历史保留）。`probe.result`：仅 planned→done；记录观察、来源、access（direct/surrogate/reported/model/other）、质量、似然区间与可选 notes；调用 `bayesRange`，更新 `belief`、`beliefHistory`、探针 `priorBefore/posteriorAfter/direction`，不自动修改假设状态，也不自动宣告结论。

**优先级**（`weiyang_check probe:priority` 同样使用）：

```text
priority = discrimination × latencyFactor / (costUnits + riskPenalty)
latencyFactor = fast 1.2 | medium 1.0 | slow 0.75
riskPenalty   = low 0 | medium 1 | high 2
```

这是公开的启发式排序，不是预期信息增益或期望效用；成本单位由调用者定义。`next` 只排序已计划的探针；不自动执行。

### 3.4 contest

目标可以是 campaign/hypothesis/probe/instrument/decision（同 campaign，instrument 可为全局）。`status=open/addressed/conceded`；非 open 要 `response`；`reviewer=fresh/other` 要 `reviewNote`。这些标签**不被验证**。`open` 的异议在 `next` 中优先触发 `contest` 模式，并在 decision 时必须逐个处置。

### 3.5 decision

- 2–6 个 options，label 唯一；必须恰有一个 `statusQuo=true`；
- `chosen` 必须匹配 option label；记录选中的完整 option；
- 至少 1–5 条 `tripwires{signal,response,owner}`，以及 `stopLine`、`reviewTrigger`、`owner`；
- 不可逆选择（`reversible=false`）必须写 `compensation`；
- `objectionDisposition` 必须覆盖当前所有 open contest（不能少、不能重复、不能引用非 open/跨 campaign）；无 open 时禁止写 disposition；成功的 decision 在同一原子写入中把这些 contest 标为 `addressed`，记录 `resolvedByDecisionId` 与 `dispositionHistory`，因此下一次 `next` 不会再报同一开放异议；
- 不删除旧决定；新证据用新的 decision/cycle 说明。

### 3.6 forecast 与校准

`forecast`：可选 campaign/关联假设，问题、二元概率 `[0,1]`、预注册判据、`resolveBy`、owner；状态 open。关联假设但未给 campaign 时自动归属到该假设的 campaign。

`forecast.resolve`：只能一次；记录 outcome、evidence、resolvedBy，计算 `brier = (p - outcome)^2`。`calibrationSummary` 只纳入 resolved：

- `n`、`brier`（均值）、`baseRate`（实际频率）、`baseRateBrier`（以实际频率为固定预测的 Brier）、`skillScore = 1 - brier/baseRateBrier`（若基线为 0 则 null）、均值概率；
- 不给全局综合分，不做“正确/能力”认证；`n` 小、自选任务、自报结果都限制解释。

### 3.7 cycle 与停止线

`cycle` 写入本轮 learned、`newSubstantive`、blockers、nextStep；campaign.cycles +1；若 `newSubstantive=false`，staleStreak +1，否则清零。

`next` 的模式优先级（从高到低）：

1. `closed` / `paused`；
2. `roundsExhausted`：cycles ≥ budget.rounds → `budget-exhausted`；
3. `costExhausted` 且无 planned 探针：committedCost ≥ budget.costUnits → `budget-exhausted`；
4. staleStreak ≥ staleRounds → `stale-limit`；
5. 有 open contests → `contest`；
6. 有 planned probes → `probe`（优先执行已承诺探针，即使成本刚好用尽）；
7. 有 open hypotheses → `plan-probe`；
8. 否则 → `handoff`。

这些是工作流建议与显示**不是自动终止**。预算耗尽/停滞线会持续显示，直到用户/代理 pause/close/reopen，或用 `campaign.update{action:"amendBudget", budget, note}` 明示追加（留 `budgetHistory`）。`note` 是自报理由，不是独立批准证明。这样避免假自动，也避免把建议伪装成硬约束。

### 3.8 forge

仪器名全局唯一（规范化后）；记录 purpose、interface、use、costUnits、latency、status（idea/prototype/verified/retired）、verification 文本、limits（1–6）、owner、可选 artifact/campaign。验证状态是自报；probe 可引用 `instrumentId`。没有自动执行、版本发现或代码验证。

### 3.9 handoff 与 brief

`brief` 是只读投影：campaign、竞争假设（含 belief/history）、最近探针、全部 contests、最近 decisions（含异议处置）、最近 cycles、最近 handoffs、仪器、forecasts、校准、next。`handoff` 写入 recipient/nextAction/notes/artifacts，并自动保存自包含的 `openItems` 快照：mode、campaign 摘要、全部 hypotheses/probes/contests、latestDecision（含 tripwires 与异议处置）、相关 instruments、open objections、planned probes、open hypotheses、budget、calibration，以及 **openForecasts 对象数组**（另带 openForecastCount）。因此只读 handoff 记录即可恢复未决预测、绊线与仪器，不用重新拼 `next`。接收者仍需实际读取并复述；工具不验证确认。

## 4. `next` 控制器的输入/输出

输入：campaign 状态、所有关联对象、预算计数。输出：

```text
campaignId, title, status, mode, reason, nextAction,
budget{rounds,cycles,costUnits,plannedCost,spentCost,committedCost,remainingCost,staleRounds,staleStreak,flags},
openObjections[], plannedProbes[]（含 priority）, topProbe?,
openHypotheses[]（含 belief/prior）, calibration, openForecasts,
tripwires（最近决定的）, latestDecisionId
```

每次写 op 成功后也返回一个 `next` 快照；幂等重放返回**当时保存的**响应（含当时的 next），而不是重新计算。响应中另有 `replayed:true`。

## 5. 存储、锁与幂等

- 路径 `<workspace>/.dsh/weiyang/ledger.json`；锁目录 `<workspace>/.dsh/weiyang/ledger.lock/`（其中 `owner.json` 记录 pid/at/token），恢复互斥目录 `ledger.lock.recover/`。
- 路径校验逐段 `lstat`，拒绝符号链接/联接及非普通文件；根内约束。只读操作不创建目录。
- 锁：`mkdir` 原子创建目录，目录存在即锁；owner 文件在目录创建后写入，因此不存在“锁路径出现但内容尚未写入”的窃取窗口。已有锁读取 `pid/at/token`；无 owner 的文件/目录至少等待 30 秒才视为陈旧；PID 已死可立即回收；仍存活的 PID 只有在锁超过 5 分钟时才视为陈旧。等待最多 5 秒，`Atomics.wait` 轮询 25ms（同步写路径，不占用异步执行）。
- 陈旧锁回收由 `ledger.lock.recover/` 目录互斥：只有取得恢复 guard 的进程才在重新校验后移除旧锁并创建新锁；等待者不会直接 `unlink` 另一进程的锁。旧的普通文件锁（或外部创建的空锁文件）可被识别；**新鲜的**空文件/目录不会被当成陈旧锁，验证了“空锁不窃取”。
- 释放前核对 owner token；仅当 token 匹配才删除锁目录。
- 写：在锁内重读 ledger → 校验幂等 → 在副本上 `applyOp` → 大小检查（JSON UTF-8 ≤ 8 MiB）→ 临时文件 `wx`/0600 → `fsync` → `rename`。失败不替换原文件。
- 损坏/不可读/超限 ledger：读返回错误，不覆盖、不“修复”。没有临时目录回退；工作区不可写则明确失败。
- 读取时还会校验嵌套语义字段（campaign 预算/状态、hypothesis `beliefHistory`、probe 结果、decision 绊线/异议处置、resolved forecast 等）；语法有效但结构畸形的 ledger 在读视图与写入前都 fail-closed，不会投影成“空/健康”状态，也不会被下次写入覆盖。
- 所有用户提供的对象 ID 都通过自有属性查询（`Object.hasOwn`）；`__proto__`、`constructor` 等原型键不能解析成记录、不能成为幽灵引用，也不能借由更新路径污染 `Object.prototype`。
- 幂等：key=`op:requestId`，payload hash 为规范化 JSON。同键同载荷返回保存的响应（`replayed:true`），同键异载荷 `WEIYANG_IDEMPOTENCY_CONFLICT`。失败的写入不登记 key。
- 凭据扫描在写前对参数递归检查原文、NFKC、去不可见字符变体；命中 `WEIYANG_SENSITIVE_INPUT` 且不回显。这是输入模式守卫，不是完整 DLP；字段集合是固定 schema，没有任意 `meta` 对象可绕开 secret-named 字段。
- 没有 `session id` 的写调用拒绝；归属会话写入每条记录。
- `weiyang_taihe` 使用太和迁入的 `lib/taihe/store.js`：会话级 `.dsh/taihe/sessions/<session-stem>.json`，保留原子写、锁、幂等、main/fallback 分叉拒收与只读不建目录；不可写时按原逻辑回退系统临时目录。错误码仍为 `TAIHE_*`。`status`/`path.status` 可选 `legacySessionId`，在当前工作区范围内只读另一个旧太和会话的台账；该选项不写旧会话、也不跨工作区。兼容层锁与未央工作区 ledger 锁是分开的；两工具同时写同一会话台账时由同一目录锁串行化。

## 6. 预设与技能

`cordis.patch.yml` 的 0.2.0 装配：

- 顶层 `agent-preset-registry.config.default: weiyang`：将未央设为 profile 默认；与太和同时安装时，由于本包通常位于 bundle 列表末尾，后应用的 override 生效。
- `tool-weiyang`：Host 级插件（`./lib/index.js`），注册 `weiyang`、`weiyang_check`、`weiyang_gist`，并注册全局 guidance section `weiyang:default-system`（order 73）。
- `tool-weiyang-taihe`：Host 级兼容插件（`./lib/taihe/index.js`），注册 `weiyang_taihe`；不注册自己的 guidance（由主插件统一注册）。
- `preset-weiyang`：`weiyang` 预设（order 7），30 行：persona（2,266 字符）+ 原生 DSH 工具（shell/fs/搜索/jobs/session-query/plan-mode/todo/subagent/web/skill/present/plugin-manager/plugin-market 等）+ `tool-weiyang-flow` + compaction + 按需 `weiyang-playbook` 技能目录。
- 为复用太和的用户保留权结构，移除了预设中的原生 `tool-goal`/`tool-schedule` 行，改由 `tool-weiyang-flow` 注册同名流程工具（plan/goal/schedule）；`command-goal` 与 `plan-mode` 保留。flow 行位于 `planning` group 内，`isolate.planMode: true`，并使用 `maxActiveSchedulesPerSession: 5`、`goalBlockedAfterRounds: 3`。
- 与太和预设对齐，补齐 `tool-plugin-market` 与 `tool-skill.config.excludedSkills: [official-plugins, personalized-pages]`。
- guidance 由 Host 插件全局注册（与太和 0.9.0 的常驻方式一致），preset persona 追加“太和职责完整承接”与流程治理说明。flow guidance 由 flow 插件只在未央预设作用域内注册。
- 硬门（证据区间、现状基线、异议处置、不可逆补偿、太和领域闸门）全部在代码里，不依赖模型是否加载技能。

技能目录通过 `skill-filesystem.customSkillDirs` 的表达式加入：DSH 安装的 agent-preset skills + 本包 `skills/`；它只在未央预设作用域内挂载。

## 7. 并发、性能与限制

- 每次写入重读并序列化；JSON 最大 8 MiB，适合单工作区长期研究，但不适合超大量事件流。没有事件压缩/归档 op；用户可导出/手动分割 ledger（工具不提供自动迁移）。
- `buildBriefView` 只取最近 6 个探针/3 个决定/6 个轮次/2 个交接用于展示；完整对象仍在 ledger。`status` 汇总全量计数。
- 贝叶斯区间按端点组合（最多 8 个）计算，不处理相关似然或非独立观测；重复同一证据可能被重复计入，需要调用者注意，或后续扩展“证据独立性/权重”字段（当前不提供）。
- 优先级是静态启发式；不自动纳入机会成本、外部期限、团队技能或伦理约束。
- 工作区共享需要明确的使用者约定：同一工作区的其他会话/子代理可以看到记录；没有 per-campaign 权限控制；不应用于存放凭据或第三人隐私。
- 多进程回归覆盖 16 个写入者同时回收陈旧文件锁、24 个写入者同时回收陈旧目录锁+陈旧恢复 guard、空锁不被窃取；这不是对所有崩溃/断电/网络文件系统交错的形式化证明。若恢复 guard 本身在极端崩溃后重构，仍依赖相同 age/PID 启发式，没有内核级文件锁。Windows 删除挂起导致的 `EPERM`/`ENOENT` 被当作短暂竞争重试（有界等待后返回 `WEIYANG_BUSY`，不丢已确认写入）。
- 无自动外部执行、无网络、无模型调用；`weiyang_check` 无状态。

## 8. 与太和的关系（0.2.0）

0.1.0 采用“薄内核、不复制太和领域记录”的路线；0.2.0 改为**双内核并存于同一插件**：未央保留自己的最少必要对象（campaign/hypothesis/probe/contest/decision/instrument/forecast/cycle/handoff）与主动 `next`，同时通过 `lib/taihe/` 完整保留太和的领域记录、形式闸门、确定性核验、gist 与流程治理。这样做的理由是用户要在安装未央后卸载太和，功能连续性优先于“最小工具面”。代价是常驻上下文回升到 5,037 字符，且两个台账需要在记录中显式互相引用。两套引擎不共享状态机；未央不把太和的记录强行翻译成 campaign，也不把 campaign 自动写入旧案卷。

## 9. 设计约束与已知未做

- 不实现 C01 完整“主张—问题—决策图”或证据依赖传播；当前只有 campaign/hypothesis/probe/contest/decision 的引用，没有“证据变更自动标旧下游”的传导。
- 不实现 C11 评估夹具、真实行为对照或盲评；发布记录明确列为未测。
- 不实现事件日志/投影、删除/保留策略、跨工作区导入导出、角色权限、运行时外部仪器收据。
- 不实现旧太和台账到工作区 ledger 的自动迁移、合并或 re-key；旧记录按原 session id 读取，需保留时先备份 `.dsh/taihe/sessions`。
- 不验证 `verified`/`fresh`/`independent` 标签；最多保留为有界自报字段。
- 不处理个人/危机事项的专业判断；只用 persona 提示边界与转介。
