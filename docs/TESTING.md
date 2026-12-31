# 测试说明（演化插件）

## 命令

```text
node --test test/model-gateway.test.mjs test/evolution.test.mjs test/flow.test.mjs
node test/registration-smoke.mjs
node test/preset-check.mjs
node test/split-check.mjs
node test/generated-preset-check.mjs
```

完整补丁加载/预设与跨插件检查需在 DSH Electron Node 环境运行（`ELECTRON_RUN_AS_NODE=1`）；普通 Node 会跳过 loader 层并显示 `SKIP`。

## 当前结果（DSH 0.4.0-rc.2 / Electron Node）

- `node:test`: **24 passed / 0 failed**（evolution 8、model-gateway 11、flow 5）。
- `registration-smoke.mjs`: PASS（`weiyang_evolve` + `weiyang_models`、route `weiyang`、清理）。
- `preset-check.mjs`: **31 passed / 0 failed / 0 skipped**。
- `split-check.mjs`: **7 passed / 0 failed / 0 skipped**（与并列的工程插件）。
- `generated-preset-check.mjs`: PASS（生成的 `cordis.patch.yml` 可被 DSH loader 解析，含插件行与预设行，不设置默认预设）。

## 覆盖

- blueprint 校验：默认值、未知字段、保留 id/预设 id/包名、工具前缀、响应大小/凭据拒绝；
- plan dry-run 不写文件；scaffold 生成 12 个文件；生成包可导入、注册工具、执行 starter handler；
- 覆盖拒绝：重复 scaffold、路径逃逸、凭据形态；
- evolve：patch 版本递增、显式版本、generation+1、父代保留、旧目录不变、错误 changes 拒绝；
- verify：文件/契约/谱系检查、修改 package 版本后检出、静态-only；
- 模型网关：配置、能力推导、别名元数据、筛选、图像优先、前置失败切换、输出后不切换、全失败、取消、注册/清理；
- 预设/分工：Host 行精确、默认预设仅本包设置、工程工具不进入本包、两包行/工具/预设不重合；
- 流程治理：计划模式、目标、日程、用户保留权（`flow.test.mjs`）。

## 未测

- 未在真实 DSH profile 中安装运行 `weiyang_evolve` 与新一轮生成包；
- 未验证生成包的领域行为、真实安装/reload 或对用户任务的改进；
- 未测量模型路由成本/延迟/成功率，也未验证 `tools` 声明是否与真实工具调用一致；
- 未做跨模型盲评、长期后台演化、并发 scaffold/evolve 的端到端验证。
