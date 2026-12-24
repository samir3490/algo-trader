# Regression Test Results

## Commands executed

| Suite | Result |
| --- | --- |
| `npm test` | 299 passed, 0 failed |
| Test files omitted from `npm test` | 33 passed, 0 failed |
| `npx tsx QA_REPORTS/audit-runner.ts` | 135 cases, 133 passed, 2 failed |
| Charged round trip and partial exit scripts | cash matched the independent charge oracle |

Omitted files executed: `types`, `monthly-live-performance`, `broker-lots`, `live-order-record`, `load-live-fills`, `exit-label`, `fetch-governance-signals`, `issue-size`, `paper-buy`, `parse-financials`.

## Original audit comparison

The original suite had 4 failing stop tests. Those tests now pass because they pin a 2% stop.

Original audit-runner failures that now pass: `FIN-D`, `OWN-CROSS-STRATEGY`, `RISK-DAILY-LOSS-DEFAULT`, `SET-FEES-DEFAULT`, `BT-MACD-FALLBACK`, `BT-SAME-BAR`, `BT-SL-TP`, `MKT-HOLIDAY`.

Remaining runner results:

- `FIN-PORTFOLIO-VALUE-DEF`: `portfolioValue` is cash plus cost by design. Dashboard equity uses `currentValue`. Not treated as a cash-math defect.
- `RISK-TRAIL-BEFORE-STOP`: a trailing exit after a higher peak is the trailing rule. Reclassified in the original audit. Not a product defect.

## New regression coverage

- Partial exit and second partial exit
- Foreign strategy sell and foreign add-on buy
- Executable quote sources
- Default charges and daily loss
- Named backtest strategy and next-bar open fill
- Same-bar stop before target
- 2026 and 2027 holidays
- Risk exit skipped when no fresh executable price is available
- Scan lease predicate

## Typecheck

`npx tsc --noEmit` still reports pre-existing fixture type errors in test files. Application sources changed in this remediation did not add type errors after the trail-audit and paper-order await fixes.

## Not executed

- Signed-in browser flows
- Production HTTP probes of the new auth checks, because this branch is not deployed
- Firestore scan-lock transaction
- Live broker order, timeout, or token-expiry tests
- Real order placement
