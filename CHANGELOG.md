# Changelog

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
