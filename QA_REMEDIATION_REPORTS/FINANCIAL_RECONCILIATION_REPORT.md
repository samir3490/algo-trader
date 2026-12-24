# Financial Reconciliation Report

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

## Charged partial exit

Buy 100 at ₹100, sell 40 at ₹110, charges on.

| Item | Amount |
| --- | ---: |
| Buy charges | ₹11.92 |
| Sell charges on 40 shares | ₹4.58 |
| Ending cash | ₹94,383.50 |
| Remaining quantity | 60 |
| Sell net P&L | ₹395.42 |

## Historical charge adjustment

Approved method: recompute charges from stored quantity, price, and product, then post a separate adjusting entry. Old fills are not edited.

Local fixture:

| Item | Result |
| --- | --- |
| Starting cash | ₹10,00,000 |
| Buy 100 TEST at ₹100, cash still gross | ₹9,90,000 |
| Recomputed CNC buy charges | ₹11.92 |
| Cash after adjusting entry | ₹9,89,988.08 |
| Fill price after reconciliation | ₹100, unchanged |
| Second pass | cash unchanged |

If stored cash already equals charge-adjusted cash, no entry is posted. If cash matches neither reconstruction, or trade history is at the 2,000-row retention limit and cash cannot be proven, cash is left unchanged.

A posted adjustment is excluded from the upward cash repair, so a gross FIFO total cannot put the deducted charges back into cash.

## Production books

Production Firestore was not readable from this machine because the admin credential is not in the local environment. After deploy, the next paper-book load applies the same reconciliation and records `chargeAdjustments` on the paper document.

## Not reconciled

- Signed-in dashboard versus Firestore
- Broker contract notes
- Dhan charge schedule versus the Zerodha formula used for paper
