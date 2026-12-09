# DP-SEC-001 dependency triage

Evidence: run 48289266971 (commit 838e169), all three mandatory jobs passed. Full audit reported nine moderate and zero critical/high advisories. This register tracks all nine individually; severity alone is not proof of exploitability or acceptance.

| Advisory | Locked package at assessment | Exposure and decision |
|---|---|---|
| GHSA-rxp7-6hxx-x8q5 | ip-address 10.7.2 | Runtime express-rate-limit dependency; expensive IPv6 parsing can affect request availability. Upgrade to 10.7.4; rate-limit tests required. |
| GHSA-6pq8-jhm2-2vcw | qs 6.16.0 | Runtime Express/body-parser and test client dependency; affected comma serialization path not established as reachable, but upgrade to 6.16.1. |
| GHSA-8g5g-mxqh-grgj | vite 6.4.4 | Development/preview server file deny bypass; production serves built assets, but preview exposure matters. Upgrade to 6.4.5. |
| GHSA-3g3m-2fjr-6pw4 | glob 13.0.6 | Development clean-tool traversal cancellation. Remove rimraf dependency; replace clean with fixed-path native fs. |
| GHSA-qxr8-q827-836c | glob 13.0.6 | Development clean-tool ignore expansion. Same removal. |
| GHSA-c6wh-w8c3-cv3g | glob 13.0.6 | Development clean-tool ignore bypass. Same removal. |
| GHSA-g3hv-75wg-m249 | minimatch 10.2.6 | Transitive rimraf/glob pattern DoS. Same removal. |
| GHSA-c859-jr93-m5j4 | minimatch 10.2.6 | Transitive rimraf/glob escaping. Same removal. |
| GHSA-67mh-4wv8-2f99 | @esbuild-kit/core-utils/esbuild 0.18.20 | Old development-time Drizzle Kit toolchain dependency. Affected development-server mode, not normal production build serving. Direct esbuild 0.25.12 and tsx esbuild 0.28.2 are outside affected <=0.24.2 range. Residual: do not expose migration/tooling dev servers; never use them on public production hosts. Upgrade or remove vulnerable nested toolchain only after migration generation compatibility testing. Requires release risk-owner review; no waiver or audit suppression. |

Patched versions sourced from GitHub Advisory Database (links: https://github.com/advisories/GHSA-rxp7-6hxx-x8q5, https://github.com/advisories/GHSA-6pq8-jhm2-2vcw, https://github.com/advisories/GHSA-8g5g-mxqh-grgj). Lockfile regeneration, frozen installs, full inventory and all mandatory jobs must be rerun before remediation can be marked verified. No intentional new package added. No real infrastructure or source-history credential rotation is verified by this assessment.

## Remediation evidence

Resolver run 48289840687 reported 409 packages, zero critical/high and one remaining moderate advisory (GHSA-67mh-4wv8-2f99). Eight moderate findings removed. Generated lock diff applied with exact context verification; temporary resolution step removed and frozen installs restored. Final combined CI on committed lock pending. Remaining advisory has no suppression; review it before release and monitor upstream. A risk-owner decision is not made on the founder's behalf.

Residual remediation targets @esbuild-kit/core-utils -> esbuild 0.25.12 using the Bun 1.4 nested override. Verify migration generation and full audit before acceptance; no other esbuild versions intentionally changed.

Resolver run 48291733163: all nine moderate advisories now removed; full and high/critical audits reported zero findings across 409 packages. Exact generated lock applied; no suppressed advisories. Verify locked migration generation and regression on final commit.

Frozen lock verified at e1168b2 / CI 48291949135: zero advisories across 409 packages, all mandatory jobs passed, Drizzle migration generation succeeded. Residual advisory remediated, not waived. Any later test-only dependency change requires a fresh full audit.

Playwright 1.65.2 development-only dependency resolver 48292492706 reported zero advisories across 411 packages; generated lock committed without inventing integrity values. Final frozen audit required.
