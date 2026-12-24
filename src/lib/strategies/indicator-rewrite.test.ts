import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { OHLC } from "@/types";
import { STRATEGY_DEFINITIONS } from "@/lib/strategies/definitions";
import { evaluateStrategyByType } from "@/lib/strategies/evaluate-by-type";
import { computeSupertrendSeries } from "@/lib/market-data/supertrend";
import { computeStochasticSeries } from "@/lib/market-data/stochastic";
import { computeAdxDiSeries } from "@/lib/market-data/adx";
import { sessionDateKey, sessionVwap } from "@/lib/market-data/vwap";

function bar(
  day: number,
  close: number,
  extras?: Partial<OHLC>
): OHLC {
  return {
    date: new Date(Date.UTC(2024, 0, day, 4, 0, 0)),
    open: extras?.open ?? close,
    high: extras?.high ?? close + 1,
    low: extras?.low ?? close - 1,
    close,
    volume: extras?.volume ?? 1_000,
  };
}

describe("standard strategy indicators", () => {
  it("removes hardcoded definition win rates", () => {
    for (const def of STRATEGY_DEFINITIONS) {
      assert.equal("winRate" in def, false);
    }
  });

  it("Supertrend signals only on a trailing-band flip", () => {
    const bars: OHLC[] = [];
    for (let i = 1; i <= 30; i++) bars.push(bar(i, 120 - i));
    for (let i = 31; i <= 50; i++) bars.push(bar(i, 90 + (i - 30) * 3));
    const series = computeSupertrendSeries(bars, 10, 3);
    const flipIndex = series.findIndex(
      (point, index) =>
        index > 0 &&
        series[index - 1]!.direction === -1 &&
        point.direction === 1
    );
    assert.ok(flipIndex > 0, "expected a bullish Supertrend flip");
    const signal = evaluateStrategyByType(
      "supertrend",
      bars.slice(0, flipIndex + 1),
      { atrPeriod: 10, multiplier: 3 },
      "TEST"
    );
    assert.equal(signal?.action, "BUY");
    const later = evaluateStrategyByType(
      "supertrend",
      bars.slice(0, flipIndex + 2),
      { atrPeriod: 10, multiplier: 3 },
      "TEST"
    );
    assert.equal(later, null);
  });

  it("Stochastic uses the %D period", () => {
    const bars: OHLC[] = [];
    let price = 100;
    for (let i = 1; i <= 40; i++) {
      price += Math.sin(i / 2) * 3;
      bars.push(bar(i, price, { high: price + 0.8, low: price - 0.8 }));
    }
    const shortD = computeStochasticSeries(bars, 5, 2);
    const longD = computeStochasticSeries(bars, 5, 6);
    const last = bars.length - 1;
    assert.ok(Number.isFinite(shortD[last]!.d));
    assert.ok(Number.isFinite(longD[last]!.d));
    assert.notEqual(shortD[last]!.d, longD[last]!.d);

    let sawD = false;
    for (let n = 12; n <= bars.length; n++) {
      const signal = evaluateStrategyByType(
        "stochastic",
        bars.slice(0, n),
        { kPeriod: 5, dPeriod: 3, oversold: 40, overbought: 60 },
        "TEST"
      );
      if (signal) {
        sawD = true;
        assert.match(signal.reason, /%D/);
      }
    }
    assert.equal(sawD, true);
  });

  it("ADX uses Wilder ADX and directional indicators", () => {
    const bars: OHLC[] = [];
    for (let i = 1; i <= 60; i++) {
      const close = 100 + i;
      bars.push(bar(i, close, { high: close + 1, low: close - 0.2 }));
    }
    const series = computeAdxDiSeries(bars, 14);
    const last = series[series.length - 1]!;
    assert.ok(Number.isFinite(last.adx));
    assert.ok(last.plusDi > last.minusDi);
    const signal = evaluateStrategyByType(
      "adx",
      bars,
      { period: 14, minAdx: 20 },
      "TEST"
    );
    if (signal) {
      assert.match(signal.reason, /\+DI|−DI|-DI/);
    }
  });

  it("IST session dates match the Asia/Kolkata calendar", () => {
    const samples = [
      "2024-01-01T00:00:00.000Z",
      "2024-01-01T18:29:59.000Z",
      "2024-01-01T18:30:00.000Z",
      "2024-06-15T04:00:00.000Z",
    ];
    for (const iso of samples) {
      const date = new Date(iso);
      assert.equal(
        sessionDateKey(date),
        date.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })
      );
    }
  });

  it("VWAP resets at the next IST session", () => {
    const day1 = [
      bar(1, 100, { high: 101, low: 99, volume: 100 }),
      bar(1, 110, { high: 111, low: 109, volume: 100 }),
    ];
    day1[1]!.date = new Date(Date.UTC(2024, 0, 1, 6, 0, 0));
    const day2 = bar(2, 48, { high: 51, low: 47, volume: 100 });
    const firstSession = sessionVwap(day1);
    const nextSession = sessionVwap([...day1, day2]);
    assert.ok(firstSession != null && firstSession > 100);
    assert.ok(nextSession != null && nextSession < 60);
    const signal = evaluateStrategyByType(
      "vwap",
      [...day1, day2],
      { deviation: 0.5, lookback: 20 },
      "TEST"
    );
    assert.equal(signal?.action, "BUY");
    assert.match(signal?.reason ?? "", /session VWAP/);
  });
});
