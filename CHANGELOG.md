# Changelog

## 0.2.0 — 2026-12-31

- Adds the self-contained Taihe 0.9.0 compatibility layer: `weiyang_taihe` with 20 domain/path operations, `weiyang_check` with 20 deterministic checks (17 inherited + 3 Weiyang), and `weiyang_gist`.
- Adds read-only legacy lookup through `legacySessionId` for old Taihe ledgers without migrating or rewriting them.
- Restores always-on inquiry discipline and lead flow governance under the Weiyang preset, and makes `weiyang` the bundle-level default preset.
- Keeps the workspace-shared inquiry ledger and six-beat workflow: competing hypotheses, planned probes, interval belief updates, pre-registered forecasts and Brier scoring, instrument registry, dissent carry-over, decisions and self-contained handoff.
- Adds complete feature, installation, architecture, compatibility and test documentation for public release.

## 0.1.0 — 2026-12-31

- Initial Weiyang inquiry kernel: workspace-shared campaign ledger, `weiyang` tool with 18 operations, `weiyang_check` with Bayesian interval updates, Brier calibration and probe priority, `weiyang_gist`, and the Weiyang agent preset.
