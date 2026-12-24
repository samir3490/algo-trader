# Fix Summary

Remediation date: 24 December 2026  
Branch: `fix/qa-remediation`  
Prior code commit: `1c65470`  
Baseline: `76c9da1`  
Live trading was not enabled by this work. No real orders were placed. Historical paper fills were not edited. Paper capital was not reset. Strategies were not deleted.

## Original audit bugs

| ID | Severity | Status |
| --- | --- | --- |
| BUG-001 | HIGH | FIXED AND VERIFIED |
| BUG-002 | CRITICAL | FIXED AND VERIFIED |
| BUG-003 | CRITICAL | FIXED AND VERIFIED |
| BUG-004 | CRITICAL | FIXED AND VERIFIED |
| BUG-005 | HIGH | FIXED AND VERIFIED |
| BUG-006 | HIGH | FIXED AND VERIFIED for defaults and one-shot stored-setting migration |
| BUG-007 | HIGH | FIXED AND VERIFIED |
| BUG-008 | HIGH | FIXED AND VERIFIED |
| BUG-009 | HIGH | FIXED AND VERIFIED |
| BUG-010 | MEDIUM | FIXED AND VERIFIED |
| BUG-011 | HIGH | FIXED AND VERIFIED for defaults and one-shot stored-setting migration |
| BUG-012 | HIGH | FIXED AND VERIFIED in source |
| BUG-013 | MEDIUM | FIXED AND VERIFIED |
| BUG-014 | LOW | FIXED AND VERIFIED |
| BUG-015 | MEDIUM | FIXED AND VERIFIED locally for indicator formulas |
| BUG-016 | LOW | FIXED AND VERIFIED |

## Newly discovered during remediation

| ID | Severity | Status |
| --- | --- | --- |
| BUG-017 | HIGH | FIXED AND VERIFIED |
| BUG-018 | CRITICAL | FIXED AND VERIFIED |
| BUG-019 | MEDIUM | FIXED AND VERIFIED in source |
| BUG-020 | HIGH | FIXED BUT NOT VERIFIED against Firestore |
| BUG-021 | MEDIUM | FIXED AND VERIFIED |
| BUG-022 | HIGH | FIXED AND VERIFIED |

## Approved follow-up

- Supertrend now trails Wilder ATR bands and signals only on a direction flip.
- Stochastic uses %K and %D. A signal requires a %K/%D cross inside the oversold or overbought zone.
- ADX uses Wilder ADX with +DI and −DI. A signal requires ADX at or above the minimum and a DI cross.
- VWAP is session VWAP for the last bar's IST date. The saved lookback parameter is unused.
- Hardcoded definition win rates were removed. Backtest and trade win rates remain computed from results.
- Stored `simulateBrokerage` that is not true, and stored `maxDailyLoss` of 0 or missing, migrate once. After `chargeAndDailyLossDefaultsV1`, a later user choice is kept.
- Historical paper charges are recomputed from stored quantity, price, and product. When cash still matches gross turnover, a separate adjusting entry reduces cash. Old fills are not edited. If cash matches neither reconstruction, cash is left unchanged.

## Verification

- `npm test`: 311 passed, 0 failed
- Independent audit runner: 135 cases, 133 passed, 2 non-defect results
- Charged buy of 100 at ₹100 posts a ₹11.92 adjusting entry when cash is still gross
- A second reconciliation does not deduct those charges again

## Production application

Production `https://algo-trader-umber.vercel.app/api/version` reports commit `971230f` on `master`. Unauthenticated scan, backtest, paper portfolio, and logs requests return 401. The dashboard redirects to Google sign-in.

Settings migration and charge reconciliation run when the deployed loaders read settings or the paper book. A local pull of the production Firebase admin credential returned an empty value, so production documents were not read or written from this machine. No real orders were placed by this deploy.
