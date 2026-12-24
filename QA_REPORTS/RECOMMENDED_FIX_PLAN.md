# Recommended Fix Plan

Do not implement these until the audit is reviewed and explicit approval is given.

## Before any real-money use

1. **Ownership.** In `buildRankedPaperSellQueue`, authorize a strategy sell only when the requesting strategy owns the position, or record a separate portfolio-exit reason that names every signaling strategy. Add the ₹100 / ₹90 Strategy A / Strategy B case with take-profit both 5 and 0.
2. **Executable prices.** Reject Yahoo and hint prices on buy and sell paths. Require a Dhan or Zerodha quote with a timestamp. Keep Yahoo for display, with the delay note.
3. **Partial exits.** Fix `closePositionInState` so `OPEN` can become `PARTIAL_EXIT`. Add scenario D as a regression test.
4. **Daily loss and holidays.** Set a non-zero default daily loss cap, and treat NSE holidays as closed.
5. **Auth.** Require a signed-in user for strategy scan, backtest, and paper portfolio routes. Stop returning memory logs to anonymous callers.
6. **Paper charges.** Default `simulateBrokerage` to true, or label every paper P&L figure as excluding charges.

## Before trusting research or paper results

7. Route backtests through `evaluateStrategyByType`.
8. Fill backtests on the next bar, and apply stop/target rules including same-bar ambiguity.
9. Align backtest and paper charge assumptions.
10. Repair the four stop-loss unit tests so the suite fails only on real regressions.
11. Correct `/api/cron/status` text to the actual defaults.

## After the blockers

12. Replace simplified Supertrend, ADX, Stochastic, and VWAP implementations, or rename them.
13. Add a scan lock so overlapping cron calls cannot place duplicate orders.
14. Reconcile paper cash, holdings, and trades after each fill.
15. Run signed-in UI regression on dashboard, paper, live, settings, orders, and exports.
16. Verify Zerodha and Dhan with mock servers: expired token, timeout, and duplicate submit. Do this without real orders.

## Out of scope until the above pass

Strategy profitability studies, faster cron, and new features should wait. A faster scan increases the cost of the ownership and stale-price defects.
