# Bug Report

No application code was changed. Each item below was either executed or, where noted, confirmed by source inspection after an executed related check.

## BUG-001 — Partial paper exit fails and leaves the position unchanged

- Severity: HIGH
- Module: Paper order engine / position state machine
- Description: Selling fewer shares than the open quantity does not reduce the position.
- Steps: Buy 100 TEST at ₹100. Sell 40 at ₹110 through `executePortfolioDecision`.
- Input: qty 100, partial sell 40, price 110, charges off
- Expected: remaining 60, realized gross profit ₹400, unrealized ₹600 at ₹110
- Actual: sell rejected with `Failed to close position`. Remaining quantity 100. Cash stayed ₹90,000. Realized P&L undefined.
- Root cause: `closePositionInState` sets `state: "PARTIAL_EXIT"` and then calls `transitionPosition(..., "PARTIAL_EXIT")`. `canTransitionPosition("PARTIAL_EXIT", "PARTIAL_EXIT")` is false, so the transition returns null.
- Files: `src/lib/portfolio/position-manager.ts` lines 306–314; `src/lib/portfolio/types.ts` lines 138–151
- Financial impact: A partial exit request does not book the sale. Any caller that assumes the sell succeeded can desynchronize cash, holdings, and the ledger.
- Evidence: audit case `FIN-D`; follow-up execution printed `OPEN->PARTIAL true` and `PARTIAL->PARTIAL false`
- Recommended fix: transition from the current state, not from the already-mutated target state. Add a regression test for sell 40 of 100.
- Regression risk: full exits and add-on buys.

## BUG-002 — Another strategy can close a position it does not own

- Severity: CRITICAL
- Module: Strategy sell queue
- Description: Entry-connected exits collect sell signals from other strategies, then stamp the exit as the owner’s `OWNER_STRATEGY_EXIT`.
- Steps: Open 100 TEST owned by Strategy A at ₹100, LTP ₹110, held more than the minimum. Queue a SELL opinion from Strategy B with `strategySellMinSignals` 1 and entry-connected exits on.
- Expected: Strategy B cannot close Strategy A’s position unless a documented rule authorizes that specific exit and the ledger records Strategy B as the actor.
- Actual: queue length 1, `ownerStrategyId=strategy_a`, `exitReason=OWNER_STRATEGY_EXIT`, `signalStrategyNames=Strategy B`
- Root cause: `tryApproveSellDecision` checks `canStrategyExitPosition` with the position owner id, not the requesting strategy id. The execution gate therefore sees the owner and allows the sell.
- Files: `src/lib/portfolio/portfolio-manager.ts` lines 239–261; `src/lib/strategies/entry-exit-compat.ts` lines 119–156
- Financial impact: A strategy that did not open the trade can force the exit. Attribution then shows the owner, so the audit trail hides the strategy that caused the sale.
- Evidence: audit case `OWN-CROSS-STRATEGY`
- Recommended fix: require the requesting strategy to own the position, or record a distinct portfolio-exit reason and the signaling strategy ids. Do not rewrite the owner.
- Regression risk: consolidated multi-signal sells and minimum sell-signal counts.

## BUG-003 — Strategy B can close Strategy A at a loss when take-profit is 0

- Severity: CRITICAL
- Module: Strategy sell queue / profit gate
- Description: The historical loss-close is blocked only while `takeProfitPercent` is positive. The default is 5, so the ₹90 sell was blocked in `OWN-LOSS-QUEUE`. Setting take-profit to 0 removes that gate.
- Steps: Same setup as BUG-002, LTP ₹90, `takeProfitPercent: 0`.
- Expected: Strategy B still cannot close Strategy A’s ₹100 position at ₹90.
- Actual: queue length 1, owner rewritten to `strategy_a`, price 90, exit reason `OWNER_STRATEGY_EXIT`
- Root cause: `meetsStrategySellProfitTarget` returns true when the target is 0 or less. Combined with BUG-002, a foreign sell at a loss is approved.
- Files: `src/lib/risk/paper-risk-guard.ts` lines 243–249; `src/lib/portfolio/portfolio-manager.ts` lines 227–228
- Financial impact: Uncontrolled loss exits attributed to the wrong strategy.
- Evidence: executed follow-up printed `loss queue 1 strategy_a OWNER_STRATEGY_EXIT 90`
- Recommended fix: ownership check first; profit gate must not be the only protection.
- Regression risk: legitimate owner exits when take-profit is disabled.

## BUG-004 — Delayed Yahoo prices are treated as executable live prices

- Severity: CRITICAL
- Module: Market data / paper and live execution price
- Description: When Dhan and Zerodha quotes are unavailable, `resolveLiveQuote` returns Yahoo and the quote API includes `priceNote` saying the price is delayed about 15 minutes. `resolvePaperExecutionPrice` still marks any positive quote as `source: "live"`.
- Steps: GET production `/api/market/quote?symbol=RELIANCE&exchange=NSE` with no broker session.
- Expected: delayed prices are labeled delayed, and executable signals stop when a live price is unavailable.
- Actual: HTTP 200, `lastPrice` 1227.4, `source` `yahoo`, `priceNote` `Prices via Yahoo Finance (delayed ~15 min) — Dhan quote unavailable`. No timestamp field.
- Root cause: execution resolver ignores quote source and delay.
- Files: `src/lib/market-data/resolve-live-quote.ts` lines 145–155; `src/lib/market-data/resolve-execution-price.ts` lines 42–70; `src/app/api/market/quote/route.ts` lines 26–35
- Financial impact: Buys and sells can be priced off a stale print. Paper sells require a resolved price, but that price may still be the delayed Yahoo print.
- Evidence: production quote probe on 24 December 2026
- Recommended fix: executable paths should accept only Dhan or Zerodha live quotes. Yahoo may be display-only.
- Regression risk: paper trading when no broker is connected.

## BUG-005 — Paper buys can fill on a hint price when no quote is available

- Severity: HIGH
- Module: Strategy runner
- Description: Paper buys call `resolvePaperExecutionPrice` with `requireLive: false`. If no quote returns, a positive hint/bar price is accepted.
- Expected: no executable buy without a current market price.
- Actual: source path allows `source: "hint"`. Sells use `requireLive: true`.
- Files: `src/lib/strategies/run-server.ts` lines 1368–1374; `src/lib/market-data/resolve-execution-price.ts` lines 72–76
- Financial impact: paper fills at a stale signal price.
- Evidence: source inspection of the buy path after the quote probe. A forced quote outage was not induced against production.
- Recommended fix: use `requireLive: true` for buys as well, and reject delayed sources.
- Regression risk: scans during quote-provider outages will skip buys.

## BUG-006 — Paper brokerage simulation is off by default

- Severity: HIGH
- Module: Settings / paper P&L
- Description: `DEFAULT_SETTINGS.simulateBrokerage` is false. Order engine then moves cash by turnover only, while still storing charge fields on the trade.
- Steps: Scenario A with charges enabled ended at ₹1,00,976.62. With the default flag, cash ends at ₹1,01,000.
- Expected: paper cash and net P&L include the same charges the charge module calculates, or the UI states that charges are excluded.
- Actual: default excludes charges from cash.
- Files: `src/lib/firebase.ts` line 548; `src/lib/portfolio/order-engine.ts` lines 119–122 and 205–207
- Financial impact: paper results overstate ending cash by the round-trip charges. Scenario A difference is ₹23.38 on this ₹20,000 turnover example; larger turnover scales the gap.
- Evidence: `FIN-A`, `FIN-A-FEES`, `SET-FEES-DEFAULT`
- Recommended fix: default simulation on, and show net-of-charge P&L.
- Regression risk: existing paper balances were accumulated without charges.

## BUG-007 — Backtest ignores the selected strategy except RSI

- Severity: HIGH
- Module: Backtest engine
- Description: `pickStrategy` returns the RSI engine only when the id contains `rsi` or equals `mean_reversion`. Every other id, including MACD, uses moving-average crossover.
- Steps: Run `runBacktest` on the same 80-bar series with `strategyId` `sma` and `macd`.
- Expected: MACD trades follow MACD rules, or the API rejects unsupported strategies.
- Actual: both produced 6 trades with the same sides and timestamps.
- Files: `src/lib/backtest/engine.ts` lines 55–62
- Financial impact: backtest reports for most strategies are SMA results under another name.
- Evidence: `BT-MACD-FALLBACK`
- Recommended fix: dispatch through `evaluateStrategyByType`.
- Regression risk: saved backtest history.

## BUG-008 — Backtest fills on the signal bar close

- Severity: HIGH
- Module: Backtest engine
- Description: The signal window includes bar `i`, and the fill uses `bar.close` of that same bar, adjusted only by slippage.
- Expected: a close-based signal fills on the next bar, or the report documents same-close fills as optimistic.
- Actual: first buy timestamp `2024-02-11T00:00:00.000Z`, price 112.713, which is the slippage-adjusted close of the signal bar.
- Files: `src/lib/backtest/engine.ts` lines 99–116
- Financial impact: look-ahead / same-bar execution inflates backtest quality versus a next-open fill.
- Evidence: `BT-SAME-BAR`
- Recommended fix: evaluate on bars through `i-1` or fill at next open.
- Regression risk: all backtest metrics.

## BUG-009 — Backtest does not apply stop-loss or target inside the bar loop

- Severity: HIGH
- Module: Backtest engine
- Description: The loop exits only on a strategy SELL or end-of-period liquidation. There is no rule for a bar that touches both stop and target.
- Expected: stops and targets are checked, with a conservative assumption when sequence is unknown.
- Actual: `runBacktest` source contains no stop or target check. This was confirmed by reading the engine after the executed SMA backtest.
- Files: `src/lib/backtest/engine.ts` lines 99–205
- Financial impact: backtest drawdowns and win rates omit the risk exits paper trading uses.
- Evidence: `BT-SL-TP`
- Recommended fix: apply the same risk exits as paper trading, using high/low and a documented same-bar rule.
- Regression risk: comparison of backtest and paper results.

## BUG-010 — Market-open check ignores NSE holidays

- Severity: MEDIUM
- Module: Market hours
- Description: `isMarketOpen` rejects only Saturday and Sunday and uses 09:15–15:30 IST.
- Expected: exchange holidays are closed.
- Actual: no holiday calendar is consulted. 26 January 2026 is a Monday and would be treated as open.
- Files: `src/lib/utils.ts` lines 202–216
- Financial impact: cron can scan and trade on a holiday using stale prices.
- Evidence: source inspection. `isMarketOpen` cannot be called with a frozen holiday date because it reads the current clock. Production `/api/cron/status` returned `marketOpen: true` during this Thursday session, which only confirms the weekday path.
- Recommended fix: add the NSE holiday list and skip order generation on those dates.
- Regression risk: cron schedule and health stale checks.

## BUG-011 — Default daily loss limit does not block buys

- Severity: HIGH
- Module: Risk
- Description: `maxDailyLoss` default is 0. `canPlacePaperBuy` applies the cap only when the setting is greater than 0.
- Steps: `canPlacePaperBuy` with today’s realized loss ₹50,000 and default settings.
- Expected: a real-money default blocks new buys after a defined daily loss.
- Actual: buy allowed.
- Files: `src/lib/firebase.ts` line 527; `src/lib/risk/paper-risk-guard.ts` lines 489–496
- Financial impact: the daily loss control is inactive until a user sets it.
- Evidence: `RISK-DAILY-LOSS-DEFAULT`
- Recommended fix: choose a non-zero default and show that 0 means unlimited.
- Regression risk: paper users who rely on unlimited daily loss.

## BUG-012 — Unauthenticated endpoints can scan, backtest, and mutate an in-memory paper book

- Severity: HIGH
- Module: API authorization
- Description: Several routes do not verify a Firebase user or cron secret.
- Executed:
  - GET `/api/paper/portfolio` returned 200 and a ₹10,00,000 in-memory book.
  - GET `/api/system/logs` without a token returned 200, `source: memory`, empty log list.
  - GET `/api/cron/strategies` without a secret returned 401.
- Not executed, to avoid writes and external load: POST `/api/strategies/scan`, POST `/api/backtest/run`, POST `/api/paper/portfolio`.
- Expected: user data and compute-heavy scan/backtest routes require authentication. The in-memory book must not accept unauthenticated trades.
- Actual from source: scan POST has no auth; backtest POST has no auth and may write Prisma; paper portfolio POST can buy, sell, or reset the process-memory book.
- Files: `src/app/api/strategies/scan/route.ts`; `src/app/api/backtest/run/route.ts`; `src/app/api/paper/portfolio/route.ts`; `src/app/api/system/logs/route.ts` lines 29–33
- Financial impact: the in-memory API is not the Firestore paper ledger, but it is an unauthenticated order simulator. Unauthenticated scan/backtest can consume market-data quota.
- Evidence: production GET probes; source of the POST handlers
- Recommended fix: require a verified user on these routes. Remove or lock the in-memory portfolio API if unused.
- Regression risk: any client still calling these routes without a token.

## BUG-013 — Existing stop-loss tests fail against the current 4% default

- Severity: MEDIUM
- Module: Test suite / risk defaults
- Description: `npm test` failed 4 assertions. Three expected `stop_loss` for prices that are only −2% or −3%. Current default `stopLossPercent` is 4. Independent checks confirmed −4% stops and −3% does not.
- Expected: tests pin the stop percent they intend to assert.
- Actual: suite exit code 1, 269 passed, 4 failed.
- Files: `src/lib/risk/paper-risk-guard.test.ts` lines 27–29, 51–67, 254–265; `src/lib/corporate-actions/corporate-actions.test.ts` lines 191–197; `src/lib/firebase.ts` line 549
- Financial impact: none directly. The failing suite can hide a real stop regression.
- Evidence: `npm test` output; `RISK-SL-4` and `RISK-SL-3` passed
- Recommended fix: set `stopLossPercent: 2` inside those tests, or change assertions to the current default.
- Regression risk: low.

## BUG-014 — Public cron status text disagrees with defaults

- Severity: LOW
- Module: Cron status / settings
- Description: `/api/cron/status` says paper buys are about ₹1L with max 5 positions. `DEFAULT_SETTINGS.maxPositions` is 10. `resolveAutomationSettings` falls back to 5 only when `maxPositions` is missing.
- Evidence: production GET `/api/cron/status` on commit `f96cc9c`
- Files: `src/app/api/cron/status/route.ts` lines 14–16; `src/lib/firebase.ts` line 553; `src/lib/settings/automation-settings.ts` line 56
- Recommended fix: report the live defaults.
- Regression risk: none.

## BUG-015 — Strategy implementations are simplified relative to their names

- Severity: MEDIUM
- Module: Strategies
- Description: Supertrend uses a single-bar ATR band, not a trailing Supertrend. The ADX strategy uses a directional-movement proxy, not the regime ADX calculator. Stochastic ignores the `%D` period. VWAP is a lookback typical-price average, including on daily bars. Definition win rates are hardcoded educational numbers.
- Expected: indicator values match the named method, and displayed win rates are labeled as illustrations or computed from tests.
- Actual: signal functions ran without throwing on synthetic bull, bear, sideways, crash, gap, and short histories. Independent SMA crossover agreed with the SMA engine. The named-indicator gaps are from source review of `evaluate-by-type.ts` and `definitions.ts`.
- Files: `src/lib/strategies/evaluate-by-type.ts` lines 144–187 and 229–248; `src/lib/strategies/definitions.ts` lines 47–48
- Financial impact: signals can differ from a standard implementation of the same strategy name.
- Evidence: strategy cases in `audit-results.json`; `STR-SMA-ORACLE` passed
- Recommended fix: either implement the standard indicators or rename the strategies and remove unverified win rates.
- Regression risk: live signal frequency.

## BUG-016 — Quote API returns empty depth and no timestamp

- Severity: LOW
- Module: Market quote API
- Description: Production quote response sets depth arrays empty, `hasDepth` false, circuits 0, and has no timestamp. Callers cannot tell quote age except via `priceNote`.
- Evidence: RELIANCE quote keys listed during the probe
- Files: `src/app/api/market/quote/route.ts` lines 26–35
- Recommended fix: include source time and mark depth unavailable rather than zero.
- Regression risk: UI depth panels.

## Suspicious behavior requiring follow-up

- Order-engine add-on buys from a different strategy id merged into an existing lot in `order-engine.test.ts`. The strategy gate blocks add-on buys, but a direct engine call does not re-check ownership.
- `computePortfolio.portfolioValue` is cash plus cost. Dashboard code displays `currentValue` as market value, so the field is easy to misuse. No UI reference to `portfolio.portfolioValue` was found.
- Paper buy path and sell path use different `requireLive` flags.
- Live charge display uses the Zerodha schedule, including for Dhan fills, unless broker charges were stored. Dhan charge parity was not executed.
- `/api/paper/portfolio` is unused by the Next pages searched, but it is deployed and public.
- Concurrent cron runs have no scan lock. Overlap was not executed against production.
- Corporate-action adjustment exists and its unit tests passed, except the stale −3% stop test. A live split reconciliation was not executed.
