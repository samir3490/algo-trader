# Regression Test Report

## Existing suite

Command: `npm test`  
Result: 273 tests, 269 passed, 4 failed, exit code 1

Failed tests:

1. `still stops on real −3% loss without CA gap` — expected `stop_loss`, got `undefined`
2. `triggers stop loss at -2%` — expected `stop_loss`, got `undefined`
3. `triggers stop loss before trailing stop when both could apply` — expected `stop_loss`, got `trailing_stop`
4. `sells holding on stop loss` — expected 1 exit, got 0

These fixtures use a −2% or −3% price and the current default stop of 4%. Independent checks `RISK-SL-4` and `RISK-SL-3` passed. The suite failure is real. It is not, by itself, proof that a −4% stop fails.

## Suites omitted from `npm test`

Command: `tsx --test` on the 12 omitted test files listed in the audit runner notes.  
Result: 46 tests, 46 passed.

Omitted files included trade-period, paper analytics, monthly live performance, broker lots, live fills, exit labels, and several IPO/private-market tests.

## Independent audit runner

Command: `npx tsx QA_REPORTS/audit-runner.ts`  
Result: 135 cases, 125 passed, 10 failed

Failed runner cases:

| ID | Classification after review |
| --- | --- |
| FIN-D | Product defect: partial exit fails |
| FIN-PORTFOLIO-VALUE-DEF | Definition warning: `portfolioValue` is cash + cost. Dashboard uses market `currentValue`. Not counted as a cash-math failure. |
| OWN-CROSS-STRATEGY | Product defect: foreign strategy sell queued |
| RISK-DAILY-LOSS-DEFAULT | Product defect: default daily loss cap is inactive |
| RISK-TRAIL-BEFORE-STOP | Reclassified. Trailing exit after a higher peak is consistent with the trail rule. |
| SET-FEES-DEFAULT | Product defect: paper charges off by default |
| BT-MACD-FALLBACK | Product defect: MACD backtest equals SMA |
| BT-SAME-BAR | Product defect: same-bar close fill |
| BT-SL-TP | Product defect: no stop/target in backtest loop |
| MKT-HOLIDAY | Product defect by source inspection of `isMarketOpen` |

## Additional executed checks

- Partial transition: `OPEN -> PARTIAL_EXIT` is allowed; `PARTIAL_EXIT -> PARTIAL_EXIT` is not. This matches the partial-sell failure.
- Loss exit with take-profit 0: Strategy B sell at ₹90 was queued and attributed to Strategy A.
- Production read-only probes recorded in the security report.
- Local strategy evaluation timing: 10 symbols 19.2 ms, 50 symbols 48.1 ms, 100 symbols 38.1 ms, 500 symbols 208.3 ms, for 12 strategies on 250 synthetic bars. This is CPU time only. It does not measure Yahoo or broker latency for a full NSE scan.

## Blocked

- Signed-in UI clicks, filters, exports, and dashboard reconciliation
- Real Zerodha or Dhan orders
- Production Firestore concurrency
- Cron overlap against the live account

## Invariants

| Invariant | Result |
| --- | --- |
| Full round trip cash reconciles when charges are off | PASS for scenarios A–C |
| Sold quantity cannot exceed available quantity on a full close | PASS, oversell capped |
| Partial exit leaves correct remaining quantity | FAIL |
| Fully closed position has zero remaining quantity | PASS for full sell |
| Non-owner strategy cannot close another strategy’s position | FAIL when the sell queue rewrites the owner |
| Paper mode does not place real orders | NOT VERIFIED on the live broker path; live auto trading default is off and live order POST was not called |
| Order cannot execute twice | NOT VERIFIED under concurrent requests |

## Verdict

Regression status: **FAIL**. The checked-in suite is red, and the independent scenarios found defects that the passing tests do not cover.
