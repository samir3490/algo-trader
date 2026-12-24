# Trading Strategy Audit

Twelve strategies are defined in `src/lib/strategies/definitions.ts`. Each was executed through `evaluateStrategyByType` on synthetic daily bars. No profitability claim is made.

## Execution coverage

For each strategy the runner evaluated bull, bear, sideways, crash, gap-up, and short-history series, plus a prefix check that a later appended bar does not change the signal on the original prefix. All 12 strategies completed those cases without throwing. Short history returned no signal, which is the required warm-up behavior for these fixtures.

Additional executed checks:

- Independent SMA(9)/SMA(21) crossover agreed with the SMA strategy (`STR-SMA-ORACLE`).
- RSI on a zero-price series did not throw.
- Breakout did not buy when the last bar’s volume failed the volume multiplier.

These fixtures show that the functions run and that a few rules fire. They do not show that the strategies are profitable, stable, or free of excessive trading on real NSE data.

## Implementation notes from the executed code paths

| Strategy | Observation |
| --- | --- |
| SMA / EMA / RSI / MACD / Bollinger | Routed to the shared engines in `src/lib/strategies/index.ts`. Signals use the latest close. |
| Golden cross | Requires 202 bars for the default 200-period average. |
| Breakout | Buy requires close above the prior lookback high and volume confirmation. Sell is a breakdown without the same volume test. |
| Mean reversion | Population z-score on the lookback window, including the current close. |
| Supertrend | Single-bar ATR band, not a trailing Supertrend. |
| Stochastic | Uses `%K` only. The `%D` parameter is unused. |
| ADX strategy | Uses a short directional proxy, not the Wilder ADX used by the regime filter. |
| VWAP | Lookback typical-price VWAP, including on daily bars. |

Hardcoded `winRate` values on the definitions are educational constants, not results of this audit.

## Conflict and ownership

Executed results:

- `canStrategyExitPosition` denied Strategy B and allowed Strategy A. PASS.
- With default take-profit 5%, Strategy B’s sell at ₹90 did not enter the sell queue. PASS for that setting only.
- With LTP ₹110, Strategy B’s sell was queued, owner rewritten to Strategy A, exit reason `OWNER_STRATEGY_EXIT`. FAIL.
- With take-profit 0 and LTP ₹90, Strategy B’s sell was queued at ₹90 and attributed to Strategy A. FAIL.
- Execution gate blocked a sell when the caller passed Strategy B’s id. The live scan does not use that id; it passes the owner id after rewriting the decision.

Default settings also turn strategy sell signals off (`enableStrategySellSignals: false`). That default reduces how often the queue runs. It does not correct the queue when sells are enabled.

Risk exits and manual exits are separate paths. Manual square-off uses `OWNER_MANUAL` and full quantity. Those paths were read, not clicked in the signed-in UI.

## Look-ahead

Signal functions use only the bars passed in. The prefix test passed. The backtest engine is the look-ahead problem: it computes the signal from a window that includes the current close and fills at that close. Paper and cron scans use daily history and then try to replace the signal price with a quote. That quote can be delayed Yahoo data.

## Profitability

Not measured. No historical walk-forward of these 12 strategies on NSE prices was executed in this audit. Software defects above are independent of whether a strategy would have made money.

## Verdict

Trading strategy implementation: **FAIL**.  
Strategy conflict prevention: **FAIL**.
