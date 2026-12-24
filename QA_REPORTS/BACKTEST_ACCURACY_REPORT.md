# Backtest Accuracy Report

## What was executed

- Existing `runBacktest` unit tests passed, including the suite’s own “runs without look-ahead” case.
- Independent run on an 80-bar synthetic series for `sma` and `macd`.
- Source review of the fill loop after that run.

## Findings

1. **Strategy dispatch is wrong.** MACD and SMA produced the same 6 trades. `pickStrategy` uses SMA unless the id is RSI or mean reversion. The live scanner uses `evaluateStrategyByType` and does not have this fallback. Backtest and paper trading therefore do not share strategy logic.

2. **Same-bar close fill.** The signal window includes the current bar, and the fill price is that bar’s close times slippage. The independent run’s first buy was timestamped on the signal bar at 112.713. A close-based signal could not have been filled at that close in a live scan that waits for the bar to finish and then asks for a quote.

3. **No stop or target in the loop.** Paper risk exits are absent from `runBacktest`. If a bar’s high and low both cross stop and target, the engine has no conservative rule because it never inspects those levels.

4. **Charges and slippage exist.** Backtest friction applies Zerodha charges and default 0.05% slippage. That part is stricter than default paper trading, where charge simulation is off. Comparing the two engines on “identical” assumptions will differ for that reason alone.

5. **End-of-period liquidation.** An open position is force-sold on the last bar. That sale is included in win rate and profit factor.

6. **Existing look-ahead test is narrow.** It passed, but the independent same-bar fill check still failed the stricter requirement used in this audit.

## Not verified

- Survivorship bias and historical index constituents
- Corporate-action adjustment of backtest candles
- Delisted symbols
- Walk-forward profitability on live NSE history
- Grid-search overfitting
- Side-by-side paper versus backtest on the same stored candles

Walk-forward unit tests passed. Those tests check that windows are produced. They do not validate economic accuracy.

## Verdict

Backtesting reliability: **FAIL**.
