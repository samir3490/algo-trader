# Root Cause Analysis

## BUG-001
`closePositionInState` wrote `PARTIAL_EXIT` onto the position and then asked the state machine to transition from `PARTIAL_EXIT` to `PARTIAL_EXIT`. That transition is not allowed, so the sell returned failure and left quantity unchanged. The fix transitions from the current state, and a further partial sale updates quantity while remaining in `PARTIAL_EXIT`.

## BUG-002 and BUG-003
The sell queue collected signals from other strategies, then checked `canStrategyExitPosition` with the position owner id. The gate therefore saw the owner and approved the sale. Take-profit 0 removed the profit gate, so a foreign loss exit was also approved. The fix requires the owner to be among the signaling strategy ids, and the order engine rejects a sell whose requester is not the owner, `manual`, or `risk_guard`.

## BUG-004, BUG-005, and BUG-018
Quote fallback correctly labeled Yahoo as delayed, but execution and risk marks treated any positive price as usable. Paper buys also accepted a bar hint. Client holding refresh called `/api/market/quote` without a Firebase token, so the server could not load the saved Dhan token and fell through to Yahoo. The fix accepts only `dhan` or `zerodha` for execution and risk marks, rejects hint prices, and sends the signed-in token on client quote refresh.

## BUG-006 and BUG-011
Defaults left charge simulation off and daily loss at 0. Risk functions apply those caps only when the stored values are enabled. New defaults now simulate charges and cap daily loss at ₹50,000. Accounts that already stored the old values keep those stored values until an approved settings migration.

## BUG-007, BUG-008, BUG-009, and BUG-022
The backtest dispatcher used SMA unless the id looked like RSI. The loop filled at the signal bar close and never inspected stop or target. After the first rewrite, the stop was still checked on the next bar before a strategy sell at the open, and the entry bar itself was not checked. The current loop fills a pending order at the open, then applies stop and target on that bar, and assumes the stop fills first if both are touched.

## BUG-010 and BUG-021
`isMarketOpen` used weekday and clock only. The calendar now includes NSE capital-market weekday holidays for 2026, including the later 15 January 2026 circular, and the 2027 circular NSE/CMTR/78111.

## BUG-012 and BUG-019
Several compute and notification routes did not verify a Firebase user. They now reject missing or invalid tokens. Cron routes continue to use `CRON_SECRET`.

## BUG-013
The suite failed because fixtures relied on the previous 2% stop after the default became 4%. Tests now pin `stopLossPercent: 2`.

## BUG-014 and BUG-016
Public cron text and quote payload lagged the actual defaults and omitted delay metadata. Status text now says max 10 positions. Quote responses include delay, quote time, and mark depth and circuits unavailable instead of zero.

## BUG-017
The order engine merged an add-on buy into an open lot without checking that the buyer owned the lot. A different strategy id is now rejected. The same owner can still add.

## BUG-020
Cron could overlap because nothing recorded an in-progress scan. The strategy cron now takes a six-minute Firestore lease and releases it in `finally`. The lease predicate is unit-tested. The Firestore transaction was not executed in this environment.

## BUG-015
Supertrend used one bar's ATR band, ADX used a directional proxy, Stochastic ignored %D, and VWAP averaged a lookback window. Those formulas are now the standard trailing Supertrend, Wilder ADX with +DI/−DI, %K/%D stochastic, and session VWAP. Hardcoded definition win rates were removed. Signal frequency changes. Profitability is not claimed.
