# Fix Summary

Remediation date: 24 December 2026  
Branch: `fix/qa-remediation`  
Code commit: `1c65470`  
Baseline: `76c9da1`  
Production deploy: not performed. Live trading was not enabled. No real orders were placed. Historical paper trades, paper capital, and strategies were not rewritten.

## Original audit bugs

| ID | Severity | Status |
| --- | --- | --- |
| BUG-001 | HIGH | FIXED AND VERIFIED |
| BUG-002 | CRITICAL | FIXED AND VERIFIED |
| BUG-003 | CRITICAL | FIXED AND VERIFIED |
| BUG-004 | CRITICAL | FIXED AND VERIFIED |
| BUG-005 | HIGH | FIXED AND VERIFIED |
| BUG-006 | HIGH | FIXED AND VERIFIED for new defaults; stored user settings need approval |
| BUG-007 | HIGH | FIXED AND VERIFIED |
| BUG-008 | HIGH | FIXED AND VERIFIED |
| BUG-009 | HIGH | FIXED AND VERIFIED |
| BUG-010 | MEDIUM | FIXED AND VERIFIED |
| BUG-011 | HIGH | FIXED AND VERIFIED for new defaults; stored user settings need approval |
| BUG-012 | HIGH | FIXED AND VERIFIED in source; production HTTP not re-probed because this branch is not deployed |
| BUG-013 | MEDIUM | FIXED AND VERIFIED |
| BUG-014 | LOW | FIXED AND VERIFIED |
| BUG-015 | MEDIUM | REQUIRES USER APPROVAL |
| BUG-016 | LOW | FIXED AND VERIFIED |

## Newly discovered during remediation

| ID | Severity | Status |
| --- | --- | --- |
| BUG-017 | HIGH | FIXED AND VERIFIED — foreign strategy add-on buy merged into another strategy's lot |
| BUG-018 | CRITICAL | FIXED AND VERIFIED — paper risk marks and client LTP refresh accepted delayed Yahoo prices, and the refresh called the quote API without a token |
| BUG-019 | MEDIUM | FIXED AND VERIFIED in source — unauthenticated benchmark and order-email routes |
| BUG-020 | HIGH | FIXED BUT NOT VERIFIED — overlapping cron scans had no lease; lease math is unit-tested, Firestore transaction was not executed |
| BUG-021 | MEDIUM | FIXED AND VERIFIED — 2027 NSE equity holidays added from circular NSE/CMTR/78111 |
| BUG-022 | HIGH | FIXED AND VERIFIED — backtest checked the stop on the next bar before an open sell, and skipped the entry bar |

## What changed

- Partial exits now reduce quantity and stay in `PARTIAL_EXIT` on a further partial sale.
- A strategy can exit or add only to a position it owns. Manual and risk-guard exits remain allowed.
- Executable paper prices require a Dhan or Zerodha quote. Yahoo remains display-only and is marked delayed.
- Paper buys require a live executable quote.
- New default settings simulate brokerage and set `maxDailyLoss` to ₹50,000.
- Backtests use the named strategy, fill on the next open, apply stop and target, and assume the stop fills first when both are touched in one bar.
- NSE equity holidays for 2026 and 2027 close the cash session.
- Scan, backtest, in-memory paper portfolio, anonymous logs, benchmark, and order-email routes require authentication.
- Cron strategy scans take a Firestore lease.

## Verification

- `npm test`: 299 passed, 0 failed
- Previously omitted unit files: 33 passed, 0 failed
- Independent audit runner: 135 cases, 133 passed, 2 remaining non-defect results
- Charged round trip: cash ₹1,00,976.62, net P&L ₹988.54
- Charged partial exit of 40 of 100: cash ₹94,383.50, remaining 60, net P&L ₹395.42

## Not changed

- Supertrend, ADX, Stochastic, and VWAP implementations, and hardcoded definition win rates
- Existing Firestore settings that already store `simulateBrokerage: false` or `maxDailyLoss: 0`
- Historical paper fills that were recorded without charges
- Production deployment
