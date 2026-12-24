import type { OHLC } from "@/types";
import { applyBacktestFriction } from "@/lib/backtest/charges";
import { resolveBacktestQty } from "@/lib/backtest/position-size";
import { evaluateStrategyByType } from "@/lib/strategies/evaluate-by-type";
import {
  inferStrategyType,
  STRATEGY_DEFINITIONS,
  type StrategyType,
} from "@/lib/strategies/definitions";

export interface BacktestParams {
  strategyId: string;
  symbol: string;
  exchange?: string;
  timeframe?: string;
  startDate: Date;
  endDate: Date;
  initialCapital: number;
  strategyParams?: Record<string, number>;
  slippagePct?: number;
  product?: "CNC" | "MIS";
  stopLossPercent?: number;
  takeProfitPercent?: number;
}

export interface BacktestTrade {
  side: "BUY" | "SELL";
  price: number;
  qty: number;
  timestamp: string;
  charges: number;
  reason: string;
}

export interface BacktestResult {
  strategyId: string;
  symbol: string;
  startDate: string;
  endDate: string;
  initialCapital: number;
  finalCapital: number;
  /** finalCapital − initialCapital (charges included). */
  netPnL: number;
  totalReturnPct: number;
  winRate: number;
  profitFactor: number;
  maxDrawdownPct: number;
  sharpeRatio: number;
  totalTrades: number;
  closedRoundTrips: number;
  grossProfit: number;
  grossLoss: number;
  /** Shares per entry when not overridden in strategy params. */
  typicalQty: number;
  trades: BacktestTrade[];
  equityCurve: { timestamp: string; equity: number }[];
}

function stdDev(values: number[]): number {
  if (values.length < 2) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const v = values.reduce((s, x) => s + (x - mean) ** 2, 0) / (values.length - 1);
  return Math.sqrt(v);
}

/**
 * Signal is computed on bar close. The fill is the next bar open.
 * A strategy sell at the open happens before that bar's stop or target.
 * If a bar touches both stop and target, the stop is assumed to fill first.
 * A gap through the stop or target fills at the open.
 */
export function runBacktest(candles: OHLC[], params: BacktestParams): BacktestResult {
  const strategyType: StrategyType =
    STRATEGY_DEFINITIONS.find((d) => d.id === params.strategyId)?.id ??
    inferStrategyType(params.strategyId);
  const symbol = params.symbol.toUpperCase();
  const filtered = candles
    .filter((c) => c.date >= params.startDate && c.date <= params.endDate)
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  let cash = params.initialCapital;
  let position = 0;
  let entryCashDelta = 0;
  let entryPrice = 0;
  const trades: BacktestTrade[] = [];
  const equityCurve: { timestamp: string; equity: number }[] = [];
  let wins = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let peak = params.initialCapital;
  let maxDrawdown = 0;
  const dailyReturns: number[] = [];
  let lastEquity = params.initialCapital;
  let lastEntryQty = 1;
  const stopPct = params.stopLossPercent ?? params.strategyParams?.stopLossPercent ?? 4;
  const targetPct = params.takeProfitPercent ?? params.strategyParams?.takeProfitPercent ?? 5;
  let pending: { action: "BUY" | "SELL"; reason: string } | null = null;

  const closePosition = (bar: OHLC, rawPrice: number, reason: string) => {
    const fr = applyBacktestFriction({
      side: "SELL",
      qty: position,
      price: rawPrice,
      slippagePct: params.slippagePct,
      product: params.product,
    });
    cash += fr.cashDelta;
    const pnl = fr.cashDelta + entryCashDelta;
    if (pnl > 0) {
      wins += 1;
      grossProfit += pnl;
    } else if (pnl < 0) {
      grossLoss += Math.abs(pnl);
    }
    trades.push({
      side: "SELL",
      price: fr.fillPrice,
      qty: position,
      timestamp: bar.date.toISOString(),
      charges: fr.charges,
      reason,
    });
    position = 0;
    entryCashDelta = 0;
    entryPrice = 0;
  };

  const applyRiskExit = (bar: OHLC) => {
    if (position <= 0 || entryPrice <= 0) return;
    const stop = entryPrice * (1 - stopPct / 100);
    const target = entryPrice * (1 + targetPct / 100);
    const stopHit = stopPct > 0 && bar.low <= stop;
    const targetHit = targetPct > 0 && bar.high >= target;
    if (stopHit) {
      const gapPrice = bar.open < stop ? bar.open : stop;
      closePosition(bar, gapPrice, "Stop loss");
    } else if (targetHit) {
      const gapPrice = bar.open > target ? bar.open : target;
      closePosition(bar, gapPrice, "Target");
    }
  };

  const minBars = 30;
  for (let i = 0; i < filtered.length; i++) {
    const bar = filtered[i];

    if (pending?.action === "SELL" && position > 0) {
      closePosition(bar, bar.open, pending.reason);
    } else if (pending?.action === "BUY" && position === 0) {
      const qty = resolveBacktestQty(cash, bar.open, params.strategyParams);
      if (qty > 0 && cash > bar.open * qty) {
        const fr = applyBacktestFriction({
          side: "BUY",
          qty,
          price: bar.open,
          slippagePct: params.slippagePct,
          product: params.product,
        });
        if (cash + fr.cashDelta >= 0) {
          cash += fr.cashDelta;
          position = qty;
          entryPrice = fr.fillPrice;
          entryCashDelta = fr.cashDelta;
          lastEntryQty = qty;
          trades.push({
            side: "BUY",
            price: fr.fillPrice,
            qty,
            timestamp: bar.date.toISOString(),
            charges: fr.charges,
            reason: pending.reason,
          });
        }
      }
    }
    pending = null;

    applyRiskExit(bar);

    if (i + 1 < filtered.length && i + 1 >= minBars) {
      const window = filtered.slice(0, i + 1);
      const signal = evaluateStrategyByType(
        strategyType,
        window,
        params.strategyParams ?? {},
        symbol
      );
      if (signal?.action === "BUY" && position === 0) {
        pending = { action: "BUY", reason: signal.reason };
      } else if (signal?.action === "SELL" && position > 0) {
        pending = { action: "SELL", reason: signal.reason };
      }
    }

    const equity = cash + position * bar.close;
    equityCurve.push({ timestamp: bar.date.toISOString(), equity });
    if (equity > peak) peak = equity;
    const dd = peak > 0 ? ((peak - equity) / peak) * 100 : 0;
    if (dd > maxDrawdown) maxDrawdown = dd;
    const ret = lastEquity > 0 ? (equity - lastEquity) / lastEquity : 0;
    if (Number.isFinite(ret)) dailyReturns.push(ret);
    lastEquity = equity;
  }

  const lastBar = filtered[filtered.length - 1];
  if (position > 0 && lastBar) {
    closePosition(lastBar, lastBar.close, "End-of-period exit");
  }

  const finalCapital = cash;
  const sellCount = trades.filter((t) => t.side === "SELL").length;
  const winRate = sellCount > 0 ? (wins / sellCount) * 100 : 0;
  const profitFactor =
    grossLoss > 0
      ? grossProfit / grossLoss
      : grossProfit > 0
        ? Number.POSITIVE_INFINITY
        : 0;
  const meanRet = dailyReturns.length
    ? dailyReturns.reduce((a, b) => a + b, 0) / dailyReturns.length
    : 0;
  const sd = stdDev(dailyReturns);
  const sharpeRatio = sd > 0 ? (meanRet / sd) * Math.sqrt(252) : 0;
  const netPnL = finalCapital - params.initialCapital;

  return {
    strategyId: params.strategyId,
    symbol,
    startDate: params.startDate.toISOString(),
    endDate: params.endDate.toISOString(),
    initialCapital: params.initialCapital,
    finalCapital: roundMoney(finalCapital),
    netPnL: roundMoney(netPnL),
    totalReturnPct: roundPct((netPnL / params.initialCapital) * 100),
    winRate: round2(winRate),
    profitFactor: Number.isFinite(profitFactor) ? round2(profitFactor) : 999,
    maxDrawdownPct: roundPct(maxDrawdown),
    sharpeRatio: round2(sharpeRatio),
    totalTrades: trades.length,
    closedRoundTrips: sellCount,
    grossProfit: roundMoney(grossProfit),
    grossLoss: roundMoney(grossLoss),
    typicalQty: lastEntryQty,
    trades,
    equityCurve,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

function roundPct(n: number): number {
  if (Math.abs(n) > 0 && Math.abs(n) < 0.01) {
    return Math.round(n * 10000) / 10000;
  }
  return Math.round(n * 100) / 100;
}
