# 未央 0.2.0 发布说明

日期：2026-12-31  
目标 DSH：`0.4.0-rc.2`  
包：`@dsm93721/dsh-weiyang@0.2.0`（MIT）

## 1. 本版目标

0.2.0 在 0.1.0 探究内核之上补齐**自包含的太和 0.9.0 职责承接**，使插件在不再安装太和 bundle 的情况下仍保留：

- 太和 20 个领域/流程 ops；
- 太和 17 项确定性核验、20 个领域 op 与 gist；
- 八纲、领域纪律与 lead 流程治理；
- 旧 `.dsh/taihe/sessions` 台账的显式只读入口；
- 未央作为 bundle 默认预设。

## 2. 交付内容

### 四个 Host 工具

- `weiyang`：工作区级探究内核（18 ops）。
- `weiyang_taihe`：太和兼容领域/流程台账（20 ops）。
- `weiyang_check`：20 项确定性核验（17 项继承 + 3 项未央；支持单调用与 1–50 项批量）。
- `weiyang_gist`：有据抽取压缩。

### 预设与治理

- 未央 agent 预设：六拍循环、常驻探究纪律、原生 DSH 工具、迁入的 `tool-weiyang-flow` 与按需 `weiyang-playbook` 技能。
- bundle 顶层将 `agent-preset-registry.config.default` 设为 `weiyang`；用户显式保存的 `selectedDefault` 仍优先。
- 迁入 `plan_*`、`get_goal`、`create_goal`、`update_goal`、`schedule_*` 等 lead 流程工具；用户保留停止、暂停、撤销、清除与审批权。

### 太和兼容

- `lib/taihe/` 内包含迁入的 engine/schema/store/verify/gist 实现与 MIT vendor 声明；运行时只使用 Node 内置模块和包内相对导入。
- `weiyang_taihe` 的 `status`/`path.status` 接受只读 `legacySessionId`，让新会话读取同一工作区内的旧太和台账；不写入、不迁移旧文件。
- 旧 `taihe` 会话在卸载太和后可能无法在 DSH 中重新打开；旧数据需要保留时，应在卸载前备份，或保留 `.dsh/taihe/sessions` 并用新会话显式只读。

## 3. 验证摘要

测试环境：DSH `0.4.0-rc.2`；Electron Node `v24.22.3`。

- **node:test：89 passed / 0 failed**（未央 29 + 太和迁入/适配 60）。
- **注册 smoke：PASS**：未央 3 个工具 + 全局纪律；兼容层 1 个工具、20 个 ops；两套均验证清理。
- **普通 Node 预设体检**：10 passed / 0 failed / 1 skipped（loader anchor 需要读取 app.asar）。
- **Electron 预设体检**：38 passed / 0 failed / 0 skipped；覆盖 30 个预设行、默认预设、3 个插入行、persona 长度、flow 行与技能目录。
- **自包含检查**：`lib/` 27 个运行时 JS/MJS 文件的 import 均为 `node:*` 或包内相对路径；无第三方运行时依赖。
- **实机核对摘要**：新建未央会话识别为 `agentPreset=weiyang`，工具目录包含四个未央工具（55 个工具总计）；`plan_status` 可调用；`weiyang_check`、`weiyang_gist`、`weiyang` 与 `weiyang_taihe` 的读写路径均有工作区级 smoke 记录。

脱敏后的核对摘要见：

- [examples/live-0.2.0-evidence.json](examples/live-0.2.0-evidence.json)
- [examples/live-0.2.0-write-smoke.json](examples/live-0.2.0-write-smoke.json)
- [examples/install-smoke-ledger.json](examples/install-smoke-ledger.json)

上述是本地构建与加载前/加载时证据，不是第三方认证，也不是真实任务行为效果对照。

## 4. 发布前审查与修复

发布前进行了一次内部只读审查。首轮指出的阻断项是：旧指南建议卸载后“恢复原太和会话”，但缺少太和预设时该 UI 路径并不可靠。随后完成：

- 为 `weiyang_taihe` 的 `status`/`path.status` 增加只读 `legacySessionId`，并加入回归测试；
- 改写卸载与旧数据访问指南，明确“先备份，后卸载；卸载后不依赖恢复旧会话”；
- 删除未使用的旧 flow 副本，补齐 `selectedDefault` 优先级、NOTICE 路径和 `path.*` 纪律说明。

本仓库不包含内部审查原文，也不声称经过了外部认证或独立复审通过；可复核的测试与边界以 [TESTING.md](TESTING.md) 为准。

## 5. 安装与升级

从 GitHub 安装：

```text
plugin_manager{action:"install_bundle", target:"https://github.com/DSM93721/dsh-weiyang"}
```

从本地源码安装：

```text
plugin_manager{action:"install_bundle", target:"<absolute path>/dsh-weiyang"}
```

升级或重载：

```text
plugin_manager{action:"set_bundle", target:"@dsm93721/dsh-weiyang", enabled:true}
```

已有会话保留创建时的预设修订；验证新预设、persona 与工具目录时请新建会话。

## 6. 边界与未做

- 未在“已彻底卸载太和的 profile 重启”场景下完成端到端 UI 验证；模块自包含测试不能替代该验证。
- 未做真实模型/任务对照、跨模型泛化、盲评、长期多用户并发或预测长期校准。
- 所有记录、预算、后验、校准、审计与 PASS 均为自报或条件计算，不验证来源、概率根据或结论真假。
- `weiyang_check` 的 `code:check run:true` 在无沙箱的当前 OS 用户下执行，仅应用于受信代码；`cite:check` 可读取本地文件。
- 工作区台账与兼容层台账独立加锁，没有跨层事务；删除 `.dsh/taihe/sessions` 会丢失旧数据。
- 个人宗教/牧养、法律、医疗、安全或危机事项不替代合格当地专业人士或紧急支持。
