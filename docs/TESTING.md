# 测试与验证记录

日期：2026-12-31  
DSH 运行版本：`0.4.0-rc.2`；测试 Node：Electron Node `v24.22.3`。  
说明：本文只保留可复核的测试命令、脱敏后的结果摘要与未测边界；不包含本机账户、绝对路径或真实会话标识。

## 1. 自动化测试

在包目录运行：

```sh
node --test test/engine.test.mjs test/check.test.mjs test/tools.test.mjs test/concurrency.test.mjs \
  test/taihe/engine.test.mjs test/taihe/verify.test.mjs test/taihe/tools.test.mjs \
  test/taihe/gist.test.mjs test/taihe/flow.test.mjs
node test/registration-smoke.mjs
node test/taihe/registration-smoke.mjs
node test/preset-check.mjs
```

也可在具备 `npm` 时运行 `npm test`，它会连同两项检查执行以上测试。

结果（Electron Node v24.22.3）：

- **node:test：89 passed / 0 failed**。
  - 未央内核：`engine.test.mjs` 15、`check.test.mjs` 4、`tools.test.mjs` 7、`concurrency.test.mjs` 3。
  - 太和迁入/适配：`taihe/engine.test.mjs` 23、`taihe/verify.test.mjs` 13、`taihe/tools.test.mjs` 13（含 `legacySessionId` 只读测试）、`taihe/gist.test.mjs` 6、`taihe/flow.test.mjs` 5。
  - 进程竞争覆盖：未央 16 进程陈旧锁、24 进程陈旧锁 + 陈旧 guard；兼容层 16/24 进程写入；空锁不被窃取。
- **registration-smoke：PASS**：主插件 3 个工具（`weiyang`、`weiyang_check`、`weiyang_gist`）+ 全局 discipline；兼容层 1 个工具（`weiyang_taihe`）、20 ops；Host 绑定、schema、map/check/status、dispose 清理通过。
- **preset-check（普通 Node）：10 passed / 0 failed / 1 skipped**；跳过项是读取 app.asar 的 loader anchor。
- **preset-check（Electron Node）：38 passed / 0 failed / 0 skipped**；覆盖默认预设、3 个插入行、30 个预设行、flow 行、persona 长度、DSH 包解析与技能目录。

### 各测试覆盖

| 测试文件 | 覆盖 |
|---|---|
| `engine.test.mjs` | 竞争假设组合与唯一性；区间贝叶斯与退化；探针门、预算承诺、drop；优先级排序；结果更新与重复结算拒绝；cycle/停滞/预算模式；decision 的现状基线、异议逐条处置与不可逆补偿；forecast 一次结算与校准；forge 唯一名与跨 campaign 仪器限制；brief/handoff 开放项与快照；campaign 生命周期与 `amendBudget`；原型键与畸形 history 拒绝 |
| `check.test.mjs` | bayes 后验区间与方向；Brier/频率基线/skill 与边界；priority 排序；未知字段与非法区间拒绝 |
| `tools.test.mjs` | 工具注册、3 个工具与全局 discipline；工作区共享与会话隔离；只读不创建文件；写入响应含 next hint；probe.result 更新信念；requestId 幂等/冲突；凭据形态拒绝与良性输入不误杀；缺失工作区与损坏 ledger fail-closed |
| `concurrency.test.mjs` | 新鲜锁不被窃取；16 进程陈旧文件锁竞争；24 进程陈旧目录锁 + 陈旧 guard 竞争；无丢写；空锁等待后 busy |
| `taihe/engine.test.mjs` | 迁入的 23 项领域/流程测试：frame/evidence/test/council/clarify/incident/archive/design/bio/reflect/act/path/幂等/归一化/视图 |
| `taihe/verify.test.mjs` | 17 项继承核验与未央 3 项在 `weiyang_check` 中合并；batch、部分失败与错误形状 |
| `taihe/tools.test.mjs` | 兼容层注册；`legacySessionId` 只读旧会话；20 ops 生命周期、幂等、损坏/符号链接/回退、跨进程写入、输出 schema、gist/check 调用 |
| `taihe/gist.test.mjs` | 迁入的 6 项 gist 测试与错误码适配 |
| `taihe/flow.test.mjs` | 迁入的 5 项流程治理测试；`tool-weiyang-flow`、`weiyang:flow-authority`、`WEIYANG_FLOW_*`；用户保留权 |
| `registration-smoke.mjs` / `taihe/registration-smoke.mjs` | 工具数量、枚举长度、discipline section、Host 绑定与清理 |
| `preset-check.mjs` | 包清单、零第三方运行时依赖、locale、图标、skill、运行时 import 自包含；YAML/preset、默认预设、flow 行、技能目录、平台条件、运行时文件扫描 |

## 2. 发布前审查与修订

发布前进行了一次内部只读审查。首轮发现的阻断项是**旧会话卸载后的可达性承诺不一致**：旧指南建议卸载太和后恢复旧会话，但缺少 `taihe` 预设定义时该 UI 路径不可依赖。

随后完成：

- 为 `weiyang_taihe` 的 `status`/`path.status` 增加只读 `legacySessionId`，并加入回归测试；
- 将卸载指南改为“先备份、后卸载；卸载后使用新未央会话显式只读，不依赖恢复旧会话”；
- 删除未使用的旧 flow 副本，修正 NOTICE 路径与默认预设优先级说明；
- 在常驻 discipline 回填 `path.*` 自报边界。

本仓库不发布内部审查原文，也不把程序性审查表述为外部认证或真实行为效果证明；未保留独立的第二轮书面复核结论。

## 3. 预设体检细节

Electron 运行（PowerShell）：

```powershell
$env:ELECTRON_RUN_AS_NODE='1'
& "<DSH executable>" "test\preset-check.mjs"
```

输出摘要（省略本机路径）：

```text
PASS loader-anchor
PASS js-yaml — 4.3.3
PASS registry-default-weiyang — weiyang
PASS rows-inserted — tool-weiyang, tool-weiyang-taihe, preset-weiyang
PASS preset-meta — weiyang/未央/order=7
PASS preset-core-rows — 30 rows
PASS persona-text — 2266 chars
PASS inherited-flow-row — Weiyang flow replaces native goal/schedule rows
PASS preset-packages-shipped — all resolve in DSH install
PASS skill-custom-dirs-eval
PASS skill-frontmatter — weiyang-playbook
...
preset-check: 38 passed, 0 failed, 0 skipped
```

体检检查的是加载前配置，不等于真实会话里插件一定运行。

## 4. 实机安装与重载验证

- **安装形态**：开发 profile 以 `link:` 指向本地包目录；插件清单读到 `@dsm93721/dsh-weiyang@0.2.0`，含 3 个插入行（`tool-weiyang`、`tool-weiyang-taihe`、`preset-weiyang`）并 override `agent-preset-registry`。
- **重载调用**：`plugin_manager{action:"set_bundle", target:"@dsm93721/dsh-weiyang", enabled:true}` 返回 `application:"applied"`、`changed:false`、`warnings:[]`；之后新建会话加载 0.2.0 行为。
- **新会话/默认预设**：新建测试会话 A 后，界面与投影均为预设 `weiyang`；首轮请求头含 **55 个工具**，对照基准太和会话的 51 个工具名 **无缺失**，新增四个未央工具（`weiyang`、`weiyang_check`、`weiyang_gist`、`weiyang_taihe`）。该计数包含当时已安装的其他工作区工具，不代表任意环境都恰好 55 个。
- **系统章节**：新会话投影包含 persona 2,266 字符、discipline 与 flow authority；快照记录时的 discipline 为 2,654 字符，随后补回 `path.*` 边界至最终 2,771 字符。双装期间还出现太和 discipline；卸载太和后应只剩未央 discipline。
- **流程治理**：新会话调用 `plan_status` 返回 `{"active":false}`。
- **Host 工具**：`weiyang_taihe` 的 `map`/`status` 可读；`weiyang_check` 单调用 `math:eval 2^10` 返回 `1024`，3 项 batch 中 2 成功、1 项故意失败并逐项返回；`weiyang_gist` 在预算 50 下保留规则、数量与例外；`weiyang` 与 `weiyang_taihe` 的合成写入与读回成功，合成记录随后从未央与兼容台账清理。
- **旧台账只读**：测试会话 B 是先前太和 0.9.0 会话。以 `legacySessionId` 在新会话中只读读取其旧台账成功（`order=20`；案卷 5、test 1、clarification 2、incident 2、archive 5、design 5），旧文件 mtime 未变。测试只证明显式只读路径，不证明旧 UI 会话可恢复。
- **热重载旁注**：开发过程中一个旧会话在 `set_bundle` 后只保留 Host 工具，而 `agentPreset` 仍为旧值；新会话完整加载。这是热重载观察，不应当作 0.2.0 预设生效或所有重载路径的行为证明。验收以新会话为准。
- **实机摘要**：[examples/live-0.2.0-evidence.json](examples/live-0.2.0-evidence.json) 与 [examples/live-0.2.0-write-smoke.json](examples/live-0.2.0-write-smoke.json) 已去除真实会话 ID、本机路径和界面截图，只保留核对结论。

## 5. 负向与未测边界

- **未在彻底卸载太和的 profile 上重启验证**；保留太和时的自包含测试不能替代该验证。
- **未做真实任务/模型对照**：更早停止、更少过度声称、更好的校准或交接质量均未证实；跨模型泛化、长期多用户并发、ledger 增长/归档与预测长期维护未测。
- **未验证技能自动触发**：新会话证实工具目录与人设可加载，不等于真实任务会按手册使用；首轮 token 与触发率需要另行评估。
- **不验证**：来源真实性、概率根据、证据独立性、审查者身份、Brier 外部效度、仪器验证状态或补偿执行。工具只做结构/算术/状态/内部一致性检查。
- **数据边界**：旧太和台账不自动迁移到 `.dsh/weiyang/ledger.json`；删除 `.dsh/taihe/sessions` 会丢失旧数据；新会话不会自动读取旧会话台账，必须显式传 `legacySessionId`。
- **平台边界**：只在 DSH `0.4.0-rc.2`、Windows 环境验证；Linux/macOS 与其他 DSH 版本未测。包声明 `engines.dsh: ^0.4.0-rc.2`。
- **普通 Node 与 Electron 的差别**：普通 Node 的 loader-anchor 检查会跳过；Electron 的 38/38 覆盖该层，但仍是加载前检查。
