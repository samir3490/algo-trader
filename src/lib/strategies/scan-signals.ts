import type { OHLC } from "@/types";
import {
  fetchYahooHistory,
  prefetchYahooHistory,
  type ChartTimeframe,
} from "@/lib/market-data/history";
import { ensureNseEquityUniverse } from "@/lib/universe/nse-equity-list";
import { computeATR } from "@/lib/market-data/atr";
import type { DhanCredentials } from "@/lib/brokers/dhan/client";
import { peekDhanQuote, prefetchDhanQuotes } from "@/lib/market-data/dhan-quotes";
import { evaluateStrategyByType } from "@/lib/strategies/evaluate-by-type";
import { inferStrategyType, type StrategyType } from "@/lib/strategies/definitions";
import { resolveStrategyScanSymbols } from "@/lib/universe/scan-expand";

export interface StrategyScanInput {
  id: string;
  name: string;
  symbol: string;
  exchange: string;
  timeframe: string;
  mode: "paper" | "live";
  status: string;
  params: Record<string, number>;
  type?: StrategyType;
  symbols?: string[];
  universe?: "nifty50" | "banknifty" | "top100" | "nse" | "custom";
  universeTopN?: number;
}

export interface ScanSignal {
  strategyId: string;
  strategyType?: StrategyType;
  symbol: string;
  action: string;
  price: number;
  reason: string;
  confidence: number;
  /** ATR at signal time — used for volatility-based sizing. */
  atr?: number;
}

export async function scanStrategiesForSignals(
  strategies: StrategyScanInput[],
  options?: { atrPeriod?: number; dhan?: DhanCredentials | null }
): Promise<{ scanned: number; signals: ScanSignal[] }> {
  const running = strategies.filter((s) => s.status === "running");
  const results: ScanSignal[] = [];
  const historyCache = new Map<string, OHLC[]>();
  const atrPeriod = options?.atrPeriod ?? 14;
  if (running.some((strat) => strat.universe === "nse")) {
    await ensureNseEquityUniverse();
  }
  const quoteSymbols: Array<{ symbol: string; exchange: string }> = [];
  const historyByTimeframe = new Map<ChartTimeframe, Array<{ symbol: string; exchange: string }>>();
  for (const strat of running) {
    const tf = (strat.timeframe || "Day") as ChartTimeframe;
    const bucket = historyByTimeframe.get(tf) ?? [];
    for (const sym of resolveStrategyScanSymbols(strat)) {
      quoteSymbols.push({ symbol: sym, exchange: strat.exchange || "NSE" });
      bucket.push({ symbol: sym, exchange: strat.exchange || "NSE" });
    }
    historyByTimeframe.set(tf, bucket);
  }
  await prefetchDhanQuotes(options?.dhan, quoteSymbols);
  for (const [tf, symbols] of historyByTimeframe) {
    await prefetchYahooHistory(symbols, tf);
  }

  for (const strat of running) {
    const type = strat.type ?? inferStrategyType(strat.name);
    const tf = (strat.timeframe || "Day") as ChartTimeframe;
    const symbols = resolveStrategyScanSymbols(strat);
    const batch: ScanSignal[] = [];

    for (const sym of symbols) {
      const cacheKey = `${strat.exchange}:${sym}:${tf}`;
      let bars = historyCache.get(cacheKey);
      if (!bars) {
        bars = await fetchYahooHistory(sym, strat.exchange || "NSE", tf);
        historyCache.set(cacheKey, bars);
      }
      if (bars.length < 30) continue;

      const signal = evaluateStrategyByType(type, bars, strat.params ?? {}, sym);
      if (!signal || signal.action === "HOLD") continue;

      // Use the prefetched Dhan quote when it is already cached.
      // Execution re-resolves the live price before the fill.
      const cachedQuote = peekDhanQuote(sym, strat.exchange || "NSE");
      const price =
        cachedQuote?.ltp && cachedQuote.ltp > 0 ? cachedQuote.ltp : signal.price;
      if (!Number.isFinite(price) || price <= 0) continue;

      const atr = computeATR(bars, atrPeriod) ?? undefined;

      batch.push({
        strategyId: strat.id,
        strategyType: type as StrategyType,
        symbol: sym,
        action: signal.action,
        price,
        reason: signal.reason,
        confidence: signal.confidence,
        atr,
      });
    }

    results.push(...batch);
  }

  return { scanned: running.length, signals: results };
}

/** ATR for sizing — prefer owner strategy signal, else any BUY on symbol. */
export function resolveSignalAtrForSymbol(
  signals: ScanSignal[],
  symbol: string,
  ownerStrategyId?: string
): number | undefined {
  const sym = symbol.toUpperCase();
  const hasAtr = (s: ScanSignal) =>
    s.action === "BUY" &&
    s.symbol.toUpperCase() === sym &&
    s.atr != null &&
    s.atr > 0;

  if (ownerStrategyId) {
    const owned = signals.find(
      (s) => hasAtr(s) && s.strategyId === ownerStrategyId
    )?.atr;
    if (owned != null) return owned;
  }

  return signals.find(hasAtr)?.atr;
}

export async function fetchSymbolAtr(
  symbol: string,
  exchange: string,
  period = 14
): Promise<number | undefined> {
  const bars = await fetchYahooHistory(symbol, exchange, "Day");
  return computeATR(bars, period) ?? undefined;
}
