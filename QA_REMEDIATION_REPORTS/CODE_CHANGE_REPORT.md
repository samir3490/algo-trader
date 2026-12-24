# Code Change Report

Commit `1c65470` on `fix/qa-remediation`. No production deploy.

## Financial and position management

- `src/lib/portfolio/position-manager.ts`: partial close transitions from the current state.
- `src/lib/portfolio/order-engine.ts`: reject foreign sells, missing requesters, and foreign add-on buys.
- `src/lib/portfolio/portfolio-manager.ts` and `src/lib/strategies/entry-exit-compat.ts`: only the owner can originate a strategy exit; other strategies may confirm.
- `src/lib/firebase.ts`: `simulateBrokerage` default true; `maxDailyLoss` default 50000.
- `src/lib/email.ts`: daily email label now says account value at cost, matching the cash-plus-cost field.

## Market data and risk marks

- `src/lib/market-data/resolve-execution-price.ts`: executable only for Dhan or Zerodha.
- `src/lib/strategies/run-server.ts`: paper buys and sells require a live executable quote; LTP refresh ignores delayed quotes; Zerodha server token is passed when present.
- `src/lib/market-data/server-quote-creds.ts`: loads saved Dhan and Zerodha quote credentials.
- `src/lib/market-data/refresh-holdings-ltp.ts`: client refresh sends auth and updates LTP only from an executable source.
- `src/lib/risk/paper-risk-guard.ts`: optional fresh-price set skips risk exits without a current executable mark.
- `src/lib/live-trading/live-risk-exits.ts` and `src/app/api/cron/trail-audit/route.ts`: delayed quotes do not replace broker or stored marks.
- `src/app/paper-trading/page.tsx`: market orders and square-off refuse delayed quotes.
- `src/app/api/market/quote/route.ts`: delay flag, quote time, depth unavailable.

## Backtest, hours, auth, reliability

- `src/lib/backtest/engine.ts`: named strategy, next-open fill, stop/target, conservative same-bar rule.
- `src/lib/market-data/nse-holidays.ts`, `src/lib/utils.ts`, `src/lib/health/paper-trading-health.ts`: 2026 and 2027 equity holidays.
- Auth added on scan, backtest, paper portfolio, logs, benchmark, and order notify. Matching clients send the Firebase token.
- `src/lib/strategies/scan-lock.ts` and cron strategy route: scan lease.
- Stale stop tests pin 2%. Cron status text says max 10 positions.

## Tests added or corrected

- `src/lib/qa-remediation.regression.test.ts`
- `src/lib/strategies/scan-lock.test.ts`
- `src/lib/portfolio/order-engine.test.ts`
- `src/lib/risk/paper-risk-guard.test.ts`
- `QA_REPORTS/audit-runner.ts` now executes holiday, stop, and next-bar checks instead of hardcoded failures.

## Approved indicator, settings, and charge follow-up

- `src/lib/market-data/supertrend.ts`, `stochastic.ts`, `vwap.ts`, and `adx.ts`: standard indicator series.
- `src/lib/strategies/evaluate-by-type.ts`: Supertrend flips, stochastic %K/%D crosses, ADX with DI crosses, session VWAP.
- `src/lib/strategies/definitions.ts`: hardcoded win rates removed.
- `src/lib/settings/charge-daily-loss-migration.ts`: one-shot stored settings migration.
- `src/lib/portfolio/historical-charge-reconciliation.ts`: adjusting entries for unpaid historical paper charges.
- Paper loaders and sanitizers persist the reconciliation flag and adjustment without rewriting fills.

## Intentionally unchanged

Historical fill rows. Paper starting capital. Strategy records. Live order placement.

