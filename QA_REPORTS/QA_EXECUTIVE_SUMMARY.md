# QA Executive Summary

Audit date: 24 December 2026  
Application: algo-trader, production commit `f96cc9c` at https://algo-trader-umber.vercel.app  
Scope: read-only audit. No application fixes, no production data changes, no real orders.

## Counts

| Item | Count |
| --- | ---: |
| Features identified | 86 |
| Test cases executed | 468 |
| Passed | 440 |
| Failed | 16 |
| Blocked | 12 |
| Untested feature areas | 14 |

Executed cases are the sum of:

- `npm test`: 273 cases, 269 passed, 4 failed
- Test files omitted from `npm test`: 46 cases, 46 passed
- Independent audit runner `QA_REPORTS/audit-runner.ts`: 135 cases, 125 passed, 10 failed
- Additional executed checks: partial-exit transition, loss-exit queue with take-profit 0, production read-only probes, and one RELIANCE quote

The 16 failed cases are the 4 stale/failing unit tests, the 10 audit-runner failures, and 2 additional executed checks (partial-exit transition, and Strategy B loss exit when take-profit is 0). One audit-runner failure, `RISK-TRAIL-BEFORE-STOP`, was reclassified after review: a trailing-stop exit at ₹98 after a ₹110 peak is consistent with the trailing rule. It is not counted as a product defect. The 4 unit-test failures are counted as failed tests because they did fail when executed; they are fixture drift against the current 4% default stop, not evidence that a −4% stop is ignored.

Blocked cases are signed-in UI flows. Production pages returned HTML, and authenticated actions require Google sign-in, which this audit did not perform. Real broker order placement, token expiry against a live account, and production Firestore race tests were blocked by the no-real-orders and no-production-writes rules.

## Severity

| Severity | Count |
| --- | ---: |
| Critical | 2 |
| High | 7 |
| Medium | 8 |
| Low | 4 |

## Coverage

Feature coverage is partial. Calculation engines, strategy signal functions, paper order math, charge formulas, ownership gates, and public HTTP endpoints were executed. Signed-in dashboard numbers, settings persistence, live broker reconciliation, and production cron side effects were not executed.

Approximate executed coverage of identified features: 58%. The remaining features are listed as blocked or untested in `TEST_COVERAGE_MATRIX.csv`. Untested functionality is not scored as passing.

## Assessments

**Financial calculation accuracy.** Gross paper round-trips, average cost, FIFO realized P&L, drawdown, Sharpe, profit factor, and the Zerodha charge formula matched independent calculations when charges were enabled. Partial exits failed. Default paper trading leaves `simulateBrokerage` off, so displayed paper P&L can omit charges. Scenario A after charges ended at ₹1,00,976.62, not ₹1,01,000.

**Paper trading reliability.** Market-style full buys and full sells reconcile cash and quantity. Partial sells return “Failed to close position” and leave quantity unchanged. There is no paper limit book, pending-order reserve, spread, or gap fill model. Paper buys may execute from a hint price when a live quote is missing.

**Backtesting reliability.** The backtest fills on the same bar close used to compute the signal, ignores stops and targets inside the loop, and runs MACD and other non-RSI strategies through the SMA engine. Results are not a faithful replay of paper trading.

**Live trading readiness.** Not ready. Two critical issues remain: another strategy can close a position it does not own, and executable prices can be delayed Yahoo prices or signal hints. Live order placement was not exercised.

## Verdicts

| Area | Verdict |
| --- | --- |
| Historical data accuracy | PASS WITH WARNINGS |
| Financial calculation accuracy | FAIL |
| Trading strategy implementation | FAIL |
| Strategy conflict prevention | FAIL |
| Settings reliability | PASS WITH WARNINGS |
| Risk management | FAIL |
| Paper trading reliability | FAIL |
| Backtesting reliability | FAIL |
| Zerodha integration | NOT VERIFIED |
| Security | FAIL |
| Production readiness | FAIL |

Passing unit tests does not show that any strategy is profitable. This audit did not measure live or historical strategy profitability.

## Must fix before real-money use

1. Stop a non-owner strategy from closing another strategy’s position, including the loss case when the take-profit gate is off.
2. Refuse executable orders when the only price is delayed Yahoo data or a bar/hint price.
3. Repair partial exits, or block partial quantity so cash and holdings cannot diverge from the request.
4. Turn on charge simulation by default, or label paper P&L as excluding charges everywhere it is shown.
5. Require authentication on scan, backtest, and the in-memory paper portfolio API.
6. Replace the backtest engine so it uses the selected strategy, next-bar fills, and stop/target handling.
7. Add an NSE holiday calendar before cron is treated as market-hours only.
8. Set and enforce a non-zero daily loss limit before live automation.
