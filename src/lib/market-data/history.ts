import type { OHLC } from "@/types";
import { toYahooTicker } from "@/lib/market-data/yahoo";

export type ChartTimeframe =
  | "1min"
  | "5min"
  | "15min"
  | "30min"
  | "1hr"
  | "Day";

const DAY_CACHE_MS = 30 * 60 * 1000;
const INTRADAY_CACHE_MS = 5 * 60 * 1000;
const historyCache = new Map<string, { bars: OHLC[]; ts: number }>();

function yahooInterval(tf: ChartTimeframe): { interval: string; range: string } {
  switch (tf) {
    case "1min":
      return { interval: "1m", range: "5d" };
    case "5min":
      return { interval: "5m", range: "1mo" };
    case "15min":
      return { interval: "15m", range: "1mo" };
    case "30min":
      return { interval: "30m", range: "3mo" };
    case "1hr":
      return { interval: "1h", range: "6mo" };
    case "Day":
    default:
      return { interval: "1d", range: "2y" };
  }
}

function cacheTtl(tf: ChartTimeframe): number {
  return tf === "Day" ? DAY_CACHE_MS : INTRADAY_CACHE_MS;
}

function historyKey(symbol: string, exchange: string, tf: ChartTimeframe): string {
  return `${exchange.trim().toUpperCase()}:${symbol.trim().toUpperCase()}:${tf}`;
}

export async function fetchYahooHistory(
  symbol: string,
  exchange: string,
  timeframe: ChartTimeframe
): Promise<OHLC[]> {
  const key = historyKey(symbol, exchange, timeframe);
  const hit = historyCache.get(key);
  if (hit && Date.now() - hit.ts < cacheTtl(timeframe)) return hit.bars;

  const ticker = toYahooTicker(symbol, exchange);
  const { interval, range } = yahooInterval(timeframe);
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?interval=${interval}&range=${range}`;

  const res = await fetch(url, {
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; AlgoTrader/1.0)",
      Accept: "application/json",
    },
    cache: "no-store",
  });

  if (!res.ok) return [];

  const json = await res.json();
  const result = json?.chart?.result?.[0];
  const timestamps: number[] = result?.timestamp ?? [];
  const quote = result?.indicators?.quote?.[0];
  if (!quote || timestamps.length === 0) return [];

  const bars: OHLC[] = [];
  for (let i = 0; i < timestamps.length; i++) {
    const open = quote.open?.[i];
    const high = quote.high?.[i];
    const low = quote.low?.[i];
    const close = quote.close?.[i];
    const volume = quote.volume?.[i] ?? 0;
    if (open == null || close == null) continue;
    bars.push({
      date: new Date(timestamps[i] * 1000),
      open: Number(open),
      high: Number(high ?? open),
      low: Number(low ?? open),
      close: Number(close),
      volume: Number(volume) || 0,
    });
  }
  if (bars.length > 0) historyCache.set(key, { bars, ts: Date.now() });
  return bars;
}

const HISTORY_PREFETCH_CONCURRENCY = 32;

function cachedHistory(
  symbol: string,
  exchange: string,
  timeframe: ChartTimeframe
): OHLC[] | null {
  const hit = historyCache.get(historyKey(symbol, exchange, timeframe));
  if (hit && Date.now() - hit.ts < cacheTtl(timeframe)) return hit.bars;
  return null;
}

/** Fetch many histories with a worker pool so the full NSE EQ list can finish. */
export async function prefetchYahooHistory(
  symbols: Array<{ symbol: string; exchange?: string }>,
  timeframe: ChartTimeframe,
  concurrency = HISTORY_PREFETCH_CONCURRENCY
): Promise<void> {
  const unique = new Map<string, { symbol: string; exchange: string }>();
  for (const item of symbols) {
    const symbol = item.symbol.trim().toUpperCase();
    if (!symbol) continue;
    const exchange = (item.exchange || "NSE").trim().toUpperCase();
    if (cachedHistory(symbol, exchange, timeframe)) continue;
    unique.set(`${exchange}:${symbol}`, { symbol, exchange });
  }
  const list = [...unique.values()];
  const workers = Math.max(1, Math.min(concurrency, list.length || 1));
  let next = 0;

  async function worker() {
    while (next < list.length) {
      const index = next++;
      const item = list[index];
      let bars = await fetchYahooHistory(item.symbol, item.exchange, timeframe).catch(
        () => []
      );
      if (bars.length === 0) {
        bars = await fetchYahooHistory(item.symbol, item.exchange, timeframe).catch(
          () => []
        );
      }
    }
  }

  if (list.length === 0) return;
  await Promise.all(Array.from({ length: workers }, () => worker()));
}
