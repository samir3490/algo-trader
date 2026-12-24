# Remaining Issues

## Requires user approval

### BUG-015 — simplified strategy indicators
Supertrend, ADX, Stochastic, and VWAP do not match the standard named calculations. Definition win rates are educational constants. Rewriting them changes live signal frequency. No rewrite was made.

### Stored settings migration
New defaults apply when a setting is missing. Accounts that already saved `simulateBrokerage: false` or `maxDailyLoss: 0` keep those stored values. Changing stored risk and charge settings is a financial-policy decision and was not applied.

### Historical charge reconciliation
Older paper fills recorded without cash charges were left unchanged. A safe process would compute charges from the stored fill and post separate adjusting entries after approval.

## Fixed but not verified

### BUG-020 — Firestore scan lease
The lease predicate is unit-tested. The Firestore transaction and overlapping production cron calls were not executed.

### BUG-012 and BUG-019 on production
Auth checks are in the branch source and clients send tokens. Production still serves the previous deploy, so unauthenticated production probes would still show the old behavior until an approved deploy.

## Unresolved or not verified

- Signed-in UI: dashboard, settings persistence, paper ticket, live page, exports
- Zerodha and Dhan live order placement, expiry, timeout reconciliation, and duplicate submit against a mock broker
- Production Firestore integrity and concurrent writes
- Dhan charge schedule versus paper charges, which use the Zerodha formula
- Paper limit orders, pending-order reserve, and spread
- Backtest versus paper replay on the same stored candles
- Special Sunday sessions, including any future Muhurat session, are still treated as closed because `isMarketOpen` rejects weekends
- Holiday calendar after 2027 is not loaded
- Dhan quote cache remains 180 seconds
- Kite personal apps cannot return Zerodha quotes; paper execution then requires Dhan
- Paper automation does not fill when neither Dhan nor a paid Zerodha quote is available. Yahoo stays display-only.
- `npx tsc --noEmit` fixture errors in existing tests

## Not a defect

`RISK-TRAIL-BEFORE-STOP` remains expected trailing behavior. A strategy loss is not by itself a software defect.
