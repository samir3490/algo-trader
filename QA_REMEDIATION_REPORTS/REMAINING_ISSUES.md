# Remaining Issues

## Applied in code, production books not read here

### Stored settings migration
The one-shot migration is implemented on client settings load, strategy-server settings load, and admin settings load. Production commit `971230f` contains those loaders. The pulled production admin credential was empty, so the production before-and-after values were not exported here. The next settings load applies the migration.

### Historical charge reconciliation
The adjusting-entry process is implemented and deployed. It runs on paper-book load. Accounts whose cash matches neither gross turnover nor charge-adjusted cash are left unchanged and marked unresolved. Production ledgers were not read from this machine.

## Fixed but not verified

### BUG-020 — Firestore scan lease
The lease predicate is unit-tested. The Firestore transaction and overlapping production cron calls were not executed.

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
- Session VWAP on daily bars equals that day's typical price, so daily VWAP signals are rarer than the previous lookback average
- Indicator evaluation of 500 symbols is slower than the previous simplified formulas and stayed under the audit runner's 15 second limit

## Not a defect

`RISK-TRAIL-BEFORE-STOP` remains expected trailing behavior. A strategy loss is not by itself a software defect. `portfolioValue` remains cash plus cost.
