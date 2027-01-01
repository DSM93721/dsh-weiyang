# 测试说明（演化插件）

## 命令

```text
node --test test/model-gateway.test.mjs test/evolution.test.mjs test/flow.test.mjs test/epigenome.test.mjs test/genome.test.mjs test/evolution-budget.test.mjs
node test/registration-smoke.mjs
node test/preset-check.mjs
node test/split-check.mjs
node test/generated-preset-check.mjs
```

完整补丁加载/预设与跨插件检查需在 DSH Electron Node 环境运行（`ELECTRON_RUN_AS_NODE=1`）；普通 Node 会跳过 loader 层并显示 `SKIP`。

## 当前结果（DSH 0.4.0-rc.2 / Electron Node）

- `node:test`: **34 passed / 0 failed**（evolution 8、model-gateway 11、flow 5、epigenome 6、genome 2、evolution-budget 2）。
- `registration-smoke.mjs`: PASS（`weiyang_evolve` + `weiyang_epigenome` + `weiyang_models`、route `weiyang`、清理）。
- `preset-check.mjs`: **33 passed / 0 failed / 0 skipped**。
- `split-check.mjs`: **10 passed / 0 failed / 0 skipped**（与并列的工程插件；含 `engineering-metabolism` 与 `engineering-immune`）。
- `generated-preset-check.mjs`: PASS（生成的 `cordis.patch.yml` 可被 DSH loader 解析，含插件行与预设行，不设置默认预设）。

## 覆盖

- blueprint 校验：默认值、未知字段、保留 id/预设 id/包名、工具前缀、响应大小/凭据拒绝；
- plan dry-run 不写文件；scaffold 生成 12 个文件；生成包可导入、注册工具、执行 starter handler；
- 覆盖拒绝：重复 scaffold、路径逃逸、凭据形态；
- evolve：patch 版本递增、显式版本、generation+1、父代保留、旧目录不变、错误 changes 拒绝；
- verify：文件/契约/谱系检查、修改 package 版本后检出、静态-only；
- 模型网关：配置、能力推导、别名元数据、筛选、图像优先、前置失败切换、输出后不切换、全失败、取消、注册/清理；
- 预设/分工：Host 行精确、默认预设仅本包设置、工程工具不进入本包、两包四行/3 个工程工具不重合、工程包不注册预设、工程代谢与免疫反射行不与本包行重合；
- 表观层：配置严格性；observe/propose/promote/retire/prune/rollback 生命周期；证据门槛；germline 需 `userApproved:true`；somatic TTL；状态与上下文脱敏；观测/标记上限与状态损坏、路径不安全、基因型不符 fail-closed；表型确定性与上下文注入；
- 基因型：`genome.json` 清单、文件哈希、未登记/缺失文件、额外 lib 文件、损坏 manifest 检出；
- 生成预算：目录上限、代数上限、总字节上限拒绝且不产生 staging/目标目录；
- `weiyang_models` 输出不含 `undefined`（DSH 无损 JSON 校验回归）。
- 流程治理：计划模式、目标、日程、用户保留权（`flow.test.mjs`）。

## 未测

- 未在真实 DSH profile 中安装运行 `weiyang_evolve` 与新一轮生成包；
- 未验证生成包的领域行为、真实安装/reload 或对用户任务的改进；
- 未测量模型路由成本/延迟/成功率，也未验证 `tools` 声明是否与真实工具调用一致；
- 未做跨模型盲评、长期后台演化、并发 scaffold/evolve 的端到端验证。
- 表观层尚未做跨进程/多 profile 的长期压力试验；`userApproved:true` 是工作流治理标志而非密码学身份认证；证据只是自报观测；标记效果、长期继承与用户任务收益未验证。
