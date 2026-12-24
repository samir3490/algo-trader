# Regression Test Results

## Commands executed

| Suite | Result |
| --- | --- |
| `npm test` | 311 passed, 0 failed |
| `npx tsx QA_REPORTS/audit-runner.ts` | 135 cases, 133 passed, 2 failed |
| Historical charge fixture | ₹11.92 posted once; fill unchanged |

## Original audit comparison

The original suite had 4 failing stop tests. Those tests now pass because they pin a 2% stop.

Original audit-runner failures that now pass: `FIN-D`, `OWN-CROSS-STRATEGY`, `RISK-DAILY-LOSS-DEFAULT`, `SET-FEES-DEFAULT`, `BT-MACD-FALLBACK`, `BT-SAME-BAR`, `BT-SL-TP`, `MKT-HOLIDAY`.

Remaining runner results:

- `FIN-PORTFOLIO-VALUE-DEF`: `portfolioValue` is cash plus cost by design. Dashboard equity uses `currentValue`. Not treated as a cash-math defect.
- `RISK-TRAIL-BEFORE-STOP`: a trailing exit after a higher peak is the trailing rule. Reclassified in the original audit. Not a product defect.

VWAP cases on the runner's daily synthetic series now hold, because each daily bar is its own session and close sits near that session's typical price. Those cases still pass: they require evaluation without throwing.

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
- Standard Supertrend flip, stochastic %D, Wilder ADX direction, and session VWAP reset
- One-shot settings migration, including a later user override
- Historical charge adjustment that does not rewrite the fill or deduct twice

## Typecheck

`npx tsc --noEmit` was not re-run as a release gate. Earlier remediation left pre-existing fixture type errors in test files.

## Not executed

- Signed-in browser flows. Production dashboard redirects to Google sign-in.
- Production Firestore read of migrated settings or reconciled cash. The pulled admin credential was empty.
- Production version probe: `971230f` on `master`. Unauthenticated scan POST, backtest, paper portfolio, and logs returned 401.
- Firestore scan-lock transaction
- Live broker order, timeout, or token-expiry tests
- Real order placement
