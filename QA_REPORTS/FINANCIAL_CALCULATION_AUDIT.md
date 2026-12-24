# Financial Calculation Audit

Oracle values were computed in `QA_REPORTS/audit-runner.ts` without using the application charge or P&L functions, then compared with the application.

## Charge oracle

CNC delivery:

- Brokerage ₹0
- STT 0.1% of turnover on buy and sell
- Stamp duty 0.015% on buy only
- Exchange charge 0.00345% of turnover
- SEBI ₹10 per crore
- GST 18% on brokerage + exchange + SEBI

MIS:

- Brokerage min(₹20, 0.03% of turnover)
- STT 0.025% on sell only
- No stamp duty in this model

All seven independent charge cases matched the application to ₹0.02, including zero turnover and a large CNC buy. Example: CNC buy 100 at ₹100 produced brokerage 0, STT 10, exchange 0.35, SEBI 0.01, stamp 1.50, GST 0.06, total 11.92.

This checks internal consistency with the coded Zerodha schedule. It does not prove the schedule matches the broker’s current circular, Dhan’s invoice, or a later effective date. Dhan-specific charges were not independently priced.

## Mandatory scenarios

| Scenario | Expected | Executed result | Status |
| --- | --- | --- | --- |
| A, charges off | Gross profit ₹1,000, trade return 10%, portfolio return 1%, cash ₹1,01,000 | Cash ₹1,01,000, net P&L ₹1,000, holdings 0 | PASS |
| A, charges on | Independent CNC cash ₹1,00,976.62 | Cash ₹1,00,976.62; buy charges ₹11.92; sell charges ₹11.46; net P&L ₹988.54 | PASS |
| B | Gross loss ₹1,000, trade return −10% | Cash ₹99,000, net P&L −₹1,000 | PASS |
| C | Average ₹90, gross profit ₹1,000 | Add-on buy executed, average 90, net P&L ₹1,000, cash ₹1,01,000 | PASS |
| D | Remaining 60, realized ₹400, unrealized ₹600 | Partial sell failed. Remaining 100. Cash ₹90,000 | FAIL |
| E | Drawdown 25%, return from initial capital −10% | Oracle drawdown 25, app drawdown 25, return −10 | PASS |

Scenario C passed only because the order engine allows an add-on buy. The strategy gate separately blocks add-on buys when a position is already open. That gate was not the path used for scenario C.

Scenario A portfolio return of 1% is gross profit divided by ₹1,00,000. The application’s default paper path would report the same gross cash result because charge simulation is off.

## Other executed financial checks

| Check | Result |
| --- | --- |
| Insufficient cash buy | PASS, rejected, cash unchanged |
| Zero quantity | PASS, rejected |
| Negative price | PASS, rejected |
| Sell 50 of 10 | PASS, closed quantity capped at 10, remaining 0 |
| FIFO scenario C without charges | PASS, ₹1,000 |
| Mark-to-market current value and unrealized P&L | PASS, current value ₹11,000, unrealized ₹1,000 on 100 shares bought at 100 and marked at 110 |
| Sharpe, profit factor, win rate | PASS against independent calculations |
| `portfolioValue` field | Equals cash + cost (₹1,00,000), not mark-to-market equity (₹1,01,000). Dashboard displays `currentValue` as market value. The field definition is inconsistent with equity, but the dashboard path reviewed does not label `portfolioValue` as market value. |

## Rounding and signs

Charge components are rounded to paise before the total is summed. The large-turnover case matched the independent rounded total. Negative prices and zero quantities are rejected by the order engine. Oversell is capped at available quantity for a full close. Partial close is the failing path.

## What was not verified

- Broker contract notes versus estimated charges
- Dhan charge schedule
- STT/stamp changes by effective date
- Compounded annualized return as a separate published metric
- Risk-to-reward ratio as a displayed figure
- Reserved capital for pending paper orders, because paper trading has no pending-order book
- Signed-in dashboard reconciliation against Firestore

## Assessment

Gross cash math for full buys and full sells is consistent. Charge math matches the coded schedule when simulation is on. Financial calculation accuracy is **FAIL** because partial exits do not work and default paper accounting omits charges from cash.
