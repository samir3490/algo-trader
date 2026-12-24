# Financial Reconciliation Report

Historical Firestore ledgers were not read or rewritten. Reconciliation below is from the local order engine and the independent charge oracle.

## Charged full round trip

Buy 100 TEST at ₹100, sell 100 at ₹110, CNC, charges on.

| Item | Amount |
| --- | ---: |
| Buy charges | ₹11.92 |
| Sell charges | ₹11.46 |
| Ending cash | ₹1,00,976.62 |
| Independent expected cash | ₹1,00,976.62 |
| Net P&L | ₹988.54 |
| Remaining holdings | 0 |

This matches the original audit oracle for scenario A with charges enabled.

## Charged partial exit

Buy 100 at ₹100, sell 40 at ₹110, charges on.

| Item | Amount |
| --- | ---: |
| Buy charges | ₹11.92 |
| Sell charges on 40 shares | ₹4.58 |
| Ending cash | ₹94,383.50 |
| Independent expected cash | ₹94,383.50 |
| Remaining quantity | 60 |
| Position state | PARTIAL_EXIT |
| Holdings quantity | 60 |
| Sell net P&L | ₹395.42 |

Net P&L is sell proceeds after charges, ₹4,395.42, minus cost of 40 shares, ₹4,000. Gross partial profit remains ₹400 when charges are excluded, which the regression test asserts.

## Unchanged definitions

`computePortfolio.portfolioValue` remains cash plus cost. Mark-to-market equity is `balance + currentValue`. The daily email all-time P&L already uses mark-to-market equity. The email line that previously said "Portfolio value" now says "Account value at cost".

## Historical records

Paper trades recorded while charge simulation was off still show gross cash. They were not rewritten. A later reconciliation, if requested, should recompute charges from stored quantity and price and post adjusting entries rather than editing old fills.

## Not reconciled

- Signed-in dashboard versus Firestore
- Broker contract notes
- Dhan charge schedule versus the Zerodha formula used for paper
- Production paper books
