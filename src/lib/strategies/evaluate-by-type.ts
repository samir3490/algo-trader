import type { OHLC, StrategySignal } from "@/types";
import { calculateSMA } from "@/lib/utils";
import {
  smaCrossover,
  emaCrossover,
  rsiStrategy,
  macdStrategy,
  bollingerBandsStrategy,
} from "@/lib/strategies/index";
import type { StrategyType } from "@/lib/strategies/definitions";
import { computeSupertrendSeries } from "@/lib/market-data/supertrend";
import { computeStochasticSeries } from "@/lib/market-data/stochastic";
import { computeAdxDiSeries } from "@/lib/market-data/adx";
import { sessionVwap } from "@/lib/market-data/vwap";

function withSymbol(signal: StrategySignal | null, symbol: string): StrategySignal | null {
  if (!signal) return null;
  return { ...signal, symbol };
}

function engineEvaluate(
  engineId: string,
  data: OHLC[],
  params: Record<string, number>
): StrategySignal | null {
  const p = { quantity: params.quantity ?? 1, ...params };
  switch (engineId) {
    case "SMA_CROSSOVER":
      return smaCrossover.evaluate(data, p);
    case "EMA_CROSSOVER":
      return emaCrossover.evaluate(data, p);
    case "RSI":
      return rsiStrategy.evaluate(data, p);
    case "MACD":
      return macdStrategy.evaluate(data, p);
    case "BOLLINGER_BANDS":
      return bollingerBandsStrategy.evaluate(data, p);
    default:
      return null;
  }
}

function evaluateGoldenCross(data: OHLC[], params: Record<string, number>): StrategySignal | null {
  const fast = params.fastMa ?? 50;
  const slow = params.slowMa ?? 200;
  if (data.length < slow + 2) return null;
  const closes = data.map((d) => d.close);
  const fastMa = calculateSMA(closes, fast);
  const slowMa = calculateSMA(closes, slow);
  const i = closes.length - 1;
  const p = i - 1;
  if (fastMa[p] <= slowMa[p] && fastMa[i] > slowMa[i]) {
    return {
      symbol: "",
      action: "BUY",
      price: closes[i],
      quantity: params.quantity ?? 1,
      reason: `Golden cross: ${fast} MA crossed above ${slow} MA`,
      confidence: 0.75,
      timestamp: data[i].date,
    };
  }
  if (fastMa[p] >= slowMa[p] && fastMa[i] < slowMa[i]) {
    return {
      symbol: "",
      action: "SELL",
      price: closes[i],
      quantity: params.quantity ?? 1,
      reason: `Death cross: ${fast} MA crossed below ${slow} MA`,
      confidence: 0.75,
      timestamp: data[i].date,
    };
  }
  return null;
}

function evaluateBreakout(data: OHLC[], params: Record<string, number>): StrategySignal | null {
  const lookback = params.lookback ?? 20;
  if (data.length < lookback + 2) return null;
  const closes = data.map((d) => d.close);
  const volumes = data.map((d) => d.volume);
  const i = closes.length - 1;
  const window = closes.slice(i - lookback, i);
  const volAvg = volumes.slice(i - lookback, i).reduce((a, b) => a + b, 0) / lookback;
  const high = Math.max(...window);
  const mult = params.volumeMult ?? 1.5;
  if (closes[i] > high && volumes[i] >= volAvg * mult) {
    return {
      symbol: "",
      action: "BUY",
      price: closes[i],
      quantity: params.quantity ?? 1,
      reason: `Breakout above ${lookback}-bar high with volume confirmation`,
      confidence: 0.65,
      timestamp: data[i].date,
    };
  }
  if (closes[i] < Math.min(...window)) {
    return {
      symbol: "",
      action: "SELL",
      price: closes[i],
      quantity: params.quantity ?? 1,
      reason: `Breakdown below ${lookback}-bar low`,
      confidence: 0.6,
      timestamp: data[i].date,
    };
  }
  return null;
}

function evaluateMeanReversion(data: OHLC[], params: Record<string, number>): StrategySignal | null {
  const lookback = params.lookback ?? 20;
  const zEntry = params.zEntry ?? 2;
  if (data.length < lookback + 1) return null;
  const closes = data.map((d) => d.close);
  const i = closes.length - 1;
  const slice = closes.slice(i - lookback + 1, i + 1);
  const mean = slice.reduce((a, b) => a + b, 0) / slice.length;
  const variance = slice.reduce((a, b) => a + (b - mean) ** 2, 0) / slice.length;
  const std = Math.sqrt(variance) || 1;
  const z = (closes[i] - mean) / std;
  if (z <= -zEntry) {
    return {
      symbol: "",
      action: "BUY",
      price: closes[i],
      quantity: params.quantity ?? 1,
      reason: `Mean reversion: Z-score ${z.toFixed(2)} (oversold)`,
      confidence: 0.6,
      timestamp: data[i].date,
    };
  }
  if (z >= zEntry) {
    return {
      symbol: "",
      action: "SELL",
      price: closes[i],
      quantity: params.quantity ?? 1,
      reason: `Mean reversion: Z-score ${z.toFixed(2)} (overbought)`,
      confidence: 0.6,
      timestamp: data[i].date,
    };
  }
  return null;
}

function evaluateSupertrend(data: OHLC[], params: Record<string, number>): StrategySignal | null {
  const period = params.atrPeriod ?? 10;
  const mult = params.multiplier ?? 3;
  if (data.length < period + 2) return null;
  const series = computeSupertrendSeries(data, period, mult);
  const i = data.length - 1;
  const current = series[i]!;
  const previous = series[i - 1]!;
  if (current.direction === 0 || previous.direction === 0) return null;
  if (previous.direction === -1 && current.direction === 1) {
    return {
      symbol: "",
      action: "BUY",
      price: data[i]!.close,
      quantity: params.quantity ?? 1,
      reason: `Supertrend flipped bullish (${current.value.toFixed(2)})`,
      confidence: 0.65,
      timestamp: data[i]!.date,
    };
  }
  if (previous.direction === 1 && current.direction === -1) {
    return {
      symbol: "",
      action: "SELL",
      price: data[i]!.close,
      quantity: params.quantity ?? 1,
      reason: `Supertrend flipped bearish (${current.value.toFixed(2)})`,
      confidence: 0.65,
      timestamp: data[i]!.date,
    };
  }
  return null;
}

function evaluateStochastic(data: OHLC[], params: Record<string, number>): StrategySignal | null {
  const kPeriod = params.kPeriod ?? 14;
  const dPeriod = params.dPeriod ?? 3;
  const oversold = params.oversold ?? 20;
  const overbought = params.overbought ?? 80;
  if (data.length < kPeriod + dPeriod) return null;
  const series = computeStochasticSeries(data, kPeriod, dPeriod);
  const i = data.length - 1;
  const current = series[i]!;
  const previous = series[i - 1]!;
  if (
    !Number.isFinite(current.k) ||
    !Number.isFinite(current.d) ||
    !Number.isFinite(previous.k) ||
    !Number.isFinite(previous.d)
  ) {
    return null;
  }
  const crossedUp = previous.k <= previous.d && current.k > current.d;
  const crossedDown = previous.k >= previous.d && current.k < current.d;
  const inOversold = previous.k <= oversold || current.k <= oversold;
  const inOverbought = previous.k >= overbought || current.k >= overbought;
  if (crossedUp && inOversold) {
    return {
      symbol: "",
      action: "BUY",
      price: data[i]!.close,
      quantity: params.quantity ?? 1,
      reason: `Stochastic %K crossed above %D in oversold (%K ${current.k.toFixed(0)}, %D ${current.d.toFixed(0)})`,
      confidence: 0.6,
      timestamp: data[i]!.date,
    };
  }
  if (crossedDown && inOverbought) {
    return {
      symbol: "",
      action: "SELL",
      price: data[i]!.close,
      quantity: params.quantity ?? 1,
      reason: `Stochastic %K crossed below %D in overbought (%K ${current.k.toFixed(0)}, %D ${current.d.toFixed(0)})`,
      confidence: 0.6,
      timestamp: data[i]!.date,
    };
  }
  return null;
}

function evaluateAdx(data: OHLC[], params: Record<string, number>): StrategySignal | null {
  const period = params.period ?? 14;
  const minAdx = params.minAdx ?? 25;
  if (data.length < period * 2 + 1) return null;
  const series = computeAdxDiSeries(data, period);
  const i = data.length - 1;
  const current = series[i]!;
  const previous = series[i - 1]!;
  if (
    !Number.isFinite(current.adx) ||
    !Number.isFinite(current.plusDi) ||
    !Number.isFinite(current.minusDi) ||
    !Number.isFinite(previous.plusDi) ||
    !Number.isFinite(previous.minusDi)
  ) {
    return null;
  }
  if (current.adx < minAdx) return null;
  if (previous.plusDi <= previous.minusDi && current.plusDi > current.minusDi) {
    return {
      symbol: "",
      action: "BUY",
      price: data[i]!.close,
      quantity: params.quantity ?? 1,
      reason: `ADX ${current.adx.toFixed(0)} with +DI crossing above −DI`,
      confidence: 0.65,
      timestamp: data[i]!.date,
    };
  }
  if (previous.minusDi <= previous.plusDi && current.minusDi > current.plusDi) {
    return {
      symbol: "",
      action: "SELL",
      price: data[i]!.close,
      quantity: params.quantity ?? 1,
      reason: `ADX ${current.adx.toFixed(0)} with −DI crossing above +DI`,
      confidence: 0.65,
      timestamp: data[i]!.date,
    };
  }
  return null;
}

function evaluateVwap(data: OHLC[], params: Record<string, number>): StrategySignal | null {
  if (data.length < 1) return null;
  const vwap = sessionVwap(data);
  if (vwap == null) return null;
  const last = data[data.length - 1]!;
  const dev = params.deviation ?? 0.5;
  const band = (dev / 100) * vwap;
  if (last.close < vwap - band) {
    return {
      symbol: "",
      action: "BUY",
      price: last.close,
      quantity: params.quantity ?? 1,
      reason: `Price below session VWAP (${vwap.toFixed(2)})`,
      confidence: 0.6,
      timestamp: last.date,
    };
  }
  if (last.close > vwap + band) {
    return {
      symbol: "",
      action: "SELL",
      price: last.close,
      quantity: params.quantity ?? 1,
      reason: `Price above session VWAP (${vwap.toFixed(2)})`,
      confidence: 0.6,
      timestamp: last.date,
    };
  }
  return null;
}

export function evaluateStrategyByType(
  type: StrategyType,
  data: OHLC[],
  params: Record<string, number>,
  symbol: string
): StrategySignal | null {
  const p = { quantity: 1, ...params };
  let signal: StrategySignal | null = null;

  switch (type) {
    case "sma":
      signal = engineEvaluate("SMA_CROSSOVER", data, p);
      break;
    case "ema":
      signal = engineEvaluate("EMA_CROSSOVER", data, p);
      break;
    case "rsi":
      signal = engineEvaluate("RSI", data, p);
      break;
    case "macd":
      signal = engineEvaluate("MACD", data, p);
      break;
    case "bollinger":
      signal = engineEvaluate("BOLLINGER_BANDS", data, p);
      break;
    case "golden_cross":
      signal = evaluateGoldenCross(data, p);
      break;
    case "breakout":
      signal = evaluateBreakout(data, p);
      break;
    case "mean_reversion":
      signal = evaluateMeanReversion(data, p);
      break;
    case "supertrend":
      signal = evaluateSupertrend(data, p);
      break;
    case "stochastic":
      signal = evaluateStochastic(data, p);
      break;
    case "adx":
      signal = evaluateAdx(data, p);
      break;
    case "vwap":
      signal = evaluateVwap(data, p);
      break;
    default:
      return null;
  }

  return withSymbol(signal, symbol);
}
