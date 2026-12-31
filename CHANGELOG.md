# Changelog

## 0.5.0 — 2026-12-31

- Add the developmental/epigenetic layer: frozen `genome.json` manifest (SHA-256 of `lib/**/*.js`, `cordis.patch.yml`, `package.json`), and a bounded, versioned, evidence-linked epigenome in the workspace at `.weiyang/epigenome/state.json`.
- New Host row `weiyang-epigenome` (`./lib/epigenome-host.js`) registers `weiyang_epigenome` and a compact non-required `weiyang:epigenome` context (order 245, preset `weiyang`). Ops: `map/status/observe/propose/promote/retire/rollback/prune/phenotype`; subagents can only read.
- Marks are `focus/procedure/policy` with `somatic` (default 24h TTL) or `germline` scope (activation requires `userApproved:true`, a workflow approval gate, not cryptographic identity). `promote` requires observation evidence; evidence is self-reported. Limits: 24 marks, 32 observations, 256 KiB state; state corrupt/path unsafe/genotype mismatch fail closed; writes use a short lock, temp file and atomic rename.
- All stored/echoed observation and mark text is redacted before persistence (private keys, JWTs, API keys, Bearer tokens, credential assignments, credential-bearing URLs, emails, and local Windows/UNC/POSIX home/`file://` paths); raw long conversations and credentials are not stored. Single-step `rollback` and `prune` support user-controlled cleanup.
- `weiyang_evolve` now enforces physical growth bounds on `evolved/`: at most 64 top-level directories, generation 32, and 32 MiB total; over-limit writes fail with `WEIYANG_EVOLVE_BUDGET` and never auto-delete old generations. `map` exposes the limits.
- Fix `weiyang_models` output to omit `undefined` optional target fields (DSH lossless-JSON rejection); add regression assertions.
- Persona, preset description, health checks, docs and locale updated. This is the last planned source change: the genotype is frozen and verified on load; no runtime code reload/self-editing, auto-install or permission change. Users can delete state and uninstall/delete plugin code.
- Repository release hygiene: `.weiyang/`, `.dsh/`, `evolved/`, `.env*` and private-key files are ignored; obsolete 0.2.0 smoke examples and old release note are removed from the public tree; privacy/data-retention inventory is documented in `docs/PRIVACY.md`.

## 0.4.4 — 2026-12-31

- 插件显示名改为“未央元神”（英文标题 `Weiyang Yuanshen`）；关联工程插件改为“未央识神” / `Weiyang Shishen`。
- 包名、Host 行 id、工具名、agent 预设名、默认预设与模型路由均未改；已重载并核对 HMR 生效。文档标题与 locale 已同步。
- Align with engineering plugin 0.12.0: the engineering bundle now also inserts the observe-only `weiyang-metabolism` row. It injects a `[META] observe-only` line for `preset=weiyang`, starts from a baseline after reload, updates on new cumulative usage, and has no persistence, compaction handling or enforcement; this package's rows, preset, model gateway and default values are unchanged.
- Update `test/split-check.mjs` to expect the engineering package's six rows, add an `engineering-metabolism` check, and keep the disjoint tool-name list unchanged (the new row registers no tool). This package adds no runtime behavior of its own.

## 0.4.3 — 2026-12-31

- Align with engineering plugin 0.10.0: the engineering bundle now also inserts `weiyang-immune` (session-local immune scar reflex) and exposes `weiyang_scar`; this package's rows, preset, model gateway and default values are unchanged.
- Update `test/split-check.mjs` to expect the engineering package's five rows (`tool-weiyang`, `tool-weiyang-taihe`, `tool-weiyang-pnp`, `weiyang-env-context`, `weiyang-immune`), add an `engineering-immune` non-overlap check, and include `weiyang_scar` in the disjoint tool-name list.
- Update README, ARCHITECTURE, FEATURES, DETAIL and testing counts for the linkage. No runtime behavior change.

## 0.4.2 — 2026-12-31

- Align with engineering plugin 0.6.0: `weiyang-env-context` now injects a bounded runtime snapshot by default when `preset=weiyang` is active; this package adds no tool, preset, model route or default change, and its `preset-weiyang` / `weiyang-model-gateway` rows are unchanged.
- Update the cross-package `test/split-check.mjs` to the engineering package's current four rows (three tool rows plus `weiyang-env-context`) and current tool names, and add an `engineering-env-context` check; fix the prior baseline failure that missed `tool-weiyang-pnp`.
- Update README, ARCHITECTURE and FEATURES for the linkage and version. No runtime behavior change.

## 0.4.1 — 2026-12-31

- Align with engineering plugin 0.2.0: `@dsm93721/dsh-weiyang-engineering` is now tool-only and registers no `engineering` agent preset.
- Update README, docs, locale and `test/split-check.mjs`: the engineering package inserts only the two Host tool rows; this package still registers the `weiyang` preset and sets it as the bundle default.
- No runtime behavior change.

## 0.4.0 — 2026-12-31

- Split the product into two non-overlapping DSH bundles:
  - `@dsm93721/dsh-weiyang` (this package): self-evolution foundry (`weiyang_evolve`), self-evolution preset (`weiyang`) and the declarative model gateway (`weiyang_models`, route `weiyang`).
  - `@dsm93721/dsh-weiyang-engineering` (separate package): engineering tools (`weiyang`, `weiyang_check`, `weiyang_gist`, `weiyang_taihe`), `weiyang-playbook` skill and selectable engineering preset.
- Added the evolution pattern: blueprint → plan/scaffold → verify → evolve. Generated bundles contain a Host plugin, an agent preset and a runtime contract; each generation lives in `evolved/<id>-v<version>/`, keeps its parent and is never overwritten.
- Added generation lineage (`evolution.json`), deterministic blueprint hashing, static verification, path/symlink guards and credential-like input rejection.
- Removed the inquiry/engineering tools, its ledgers/checks, Taihe compatibility and the playbook skill from this package (moved to the engineering plugin) instead of deleting those capabilities.
- The two bundles' Host row ids, tool names and preset ids are disjoint; only this package sets the bundle default preset.
- Kept the model gateway behavior (declarative aliases, capability filtering, pre-content failover, read-only `weiyang_models`) and lead flow governance.

## 0.3.0 — internal iteration

- Added the model-access control plane: route `weiyang`, alias `auto`, capability-gated targets, pre-content failover and `weiyang_models`.
- Removed cost/speed/risk probe ranking (`probe:priority`) while keeping the inquiry tool suite available in-tree; this iteration was superseded by the 0.4.0 split.

## 0.2.0 — 2026-12-31

- Adds the self-contained Taihe 0.9.0 compatibility layer: `weiyang_taihe` with 20 domain/path operations, `weiyang_check` with 20 deterministic checks (17 inherited + 3 Weiyang), and `weiyang_gist`.
- Adds read-only legacy lookup through `legacySessionId` for old Taihe ledgers without migrating or rewriting them.
- Restores always-on inquiry discipline and lead flow governance under the Weiyang preset, and makes `weiyang` the bundle-level default preset.
- Keeps the workspace-shared inquiry ledger and six-beat workflow: competing hypotheses, planned probes, interval belief updates, pre-registered forecasts and Brier scoring, instrument registry, dissent carry-over, decisions and self-contained handoff.
- Adds complete feature, installation, architecture, compatibility and test documentation for public release.

## 0.1.0 — 2026-12-31

- Initial Weiyang inquiry kernel: workspace-shared campaign ledger, `weiyang` tool with 18 operations, `weiyang_check` with Bayesian interval updates, Brier calibration and probe priority, `weiyang_gist`, and the Weiyang agent preset.
