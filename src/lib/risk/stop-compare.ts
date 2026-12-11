import type { PaperTrade } from "@/lib/firebase";
import { tradeExecutedAtMs } from "@/lib/paper-trades/normalize";
import { toYahooTicker } from "@/lib/market-data/yahoo";

export interface StopCompareSummary {
  label: string;
  /** Stopped lots P&L + open lots mark-to-market. */
  totalPnl: number;
  /** Realized from stop fills only. */
  realizedPnl: number;
  /** Unrealized on lots that never hit this stop. */
  unrealizedPnl: number;
  stopped: number;
  open: number;
  /** Open lots still underwater (LTP < entry). */
  openUnderwater: number;
  /** Open lots with 0% ≤ profit < 2%. */
  openUp0to2: number;
  /** Open lots with 2% ≤ profit < 5%. */
  openUp2to5: number;
  /** Open lots with profit ≥ 5%. */
  openUp5plus: number;
}

export interface StopCompareReport {
  days: number;
  buyLots: number;
  symbols: number;
  missingPrices: string[];
  note: string;
  variants: StopCompareSummary[];
}

interface Bar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
}

const IST = "Asia/Kolkata";

function dateKey(ms: number): string {
  return new Date(ms).toLocaleDateString("en-CA", { timeZone: IST });
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

async function fetchDailyBars(symbol: string, exchange: string): Promise<Bar[]> {
  const ticker = toYahooTicker(symbol, exchange || "NSE");
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?interval=1d&range=6mo`;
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
  const ts: number[] = result?.timestamp ?? [];
  const q = result?.indicators?.quote?.[0];
  if (!q) return [];
  const bars: Bar[] = [];
  for (let i = 0; i < ts.length; i++) {
    const open = Number(q.open?.[i]);
    const high = Number(q.high?.[i]);
    const low = Number(q.low?.[i]);
    const close = Number(q.close?.[i]);
    if (![open, high, low, close].every((n) => Number.isFinite(n) && n > 0)) continue;
    bars.push({
      date: dateKey(ts[i] * 1000),
      open,
      high,
      low,
      close,
    });
  }
  return bars;
}

function atr14(bars: Bar[], endIdx: number): number | null {
  if (endIdx < 14) return null;
  let sum = 0;
  for (let i = endIdx - 13; i <= endIdx; i++) {
    const prev = bars[i - 1]?.close ?? bars[i].close;
    const tr = Math.max(
      bars[i].high - bars[i].low,
      Math.abs(bars[i].high - prev),
      Math.abs(bars[i].low - prev)
    );
    sum += tr;
  }
  return sum / 14;
}

interface Lot {
  symbol: string;
  exchange: string;
  qty: number;
  entry: number;
  entryDate: string;
}

function lotsFromBuys(trades: PaperTrade[], fromKey: string, toKey: string): Lot[] {
  const lots: Lot[] = [];
  for (const t of trades) {
    if (t.side !== "BUY") continue;
    const ms = tradeExecutedAtMs(t);
    if (!(ms > 0)) continue;
    const key = dateKey(ms);
    if (key < fromKey || key > toKey) continue;
    const qty = Number(t.qty);
    const entry = Number(t.price);
    if (!(qty > 0) || !(entry > 0)) continue;
    lots.push({
      symbol: t.symbol.toUpperCase(),
      exchange: (t.exchange || "NSE").toUpperCase(),
      qty,
      entry,
      entryDate: key,
    });
  }
  return lots;
}

function simulate(
  lot: Lot,
  bars: Bar[],
  stopPrice: (entryIdx: number) => number | null
): { pnl: number; stopped: boolean; pnlPct: number } | null {
  const entryIdx = bars.findIndex((b) => b.date >= lot.entryDate);
  if (entryIdx < 0) return null;
  const stop = stopPrice(entryIdx);
  if (stop == null || !(stop > 0)) return null;
  for (let i = entryIdx; i < bars.length; i++) {
    const bar = bars[i];
    if (bar.low <= stop) {
      const fill = bar.open <= stop ? bar.open : stop;
      const pnl = (fill - lot.entry) * lot.qty;
      const pnlPct = ((fill - lot.entry) / lot.entry) * 100;
      return { pnl, stopped: true, pnlPct };
    }
  }
  const last = bars[bars.length - 1];
  const pnl = (last.close - lot.entry) * lot.qty;
  const pnlPct = ((last.close - lot.entry) / lot.entry) * 100;
  return { pnl, stopped: false, pnlPct };
}

export async function compareStopsOnRecentBuys(
  trades: PaperTrade[],
  days = 30,
  now = new Date()
): Promise<StopCompareReport> {
  const toKey = dateKey(now.getTime());
  const fromKey = dateKey(now.getTime() - days * 86_400_000);
  const lots = lotsFromBuys(trades, fromKey, toKey);

  const keys = [...new Set(lots.map((l) => `${l.exchange}:${l.symbol}`))];
  const barsByKey = new Map<string, Bar[]>();
  const missing: string[] = [];

  for (let i = 0; i < keys.length; i += 4) {
    const slice = keys.slice(i, i + 4);
    await Promise.all(
      slice.map(async (key) => {
        const [exchange, symbol] = key.split(":");
        const bars = await fetchDailyBars(symbol, exchange);
        if (bars.length < 5) missing.push(symbol);
        else barsByKey.set(key, bars);
      })
    );
  }

  const specs: { label: string; stop: (lot: Lot, bars: Bar[], idx: number) => number | null }[] =
    [
      {
        label: "2% stop (current)",
        stop: (lot) => lot.entry * 0.98,
      },
      {
        label: "3% stop",
        stop: (lot) => lot.entry * 0.97,
      },
      {
        label: "5% stop",
        stop: (lot) => lot.entry * 0.95,
      },
      {
        label: "2× ATR stop",
        stop: (lot, bars, idx) => {
          const atr = atr14(bars, Math.max(0, idx - 1));
          if (atr == null) return lot.entry * 0.98;
          return lot.entry - 2 * atr;
        },
      },
    ];

  const variants: StopCompareSummary[] = specs.map((spec) => {
    let realizedPnl = 0;
    let unrealizedPnl = 0;
    let stopped = 0;
    let open = 0;
    let openUnderwater = 0;
    let openUp0to2 = 0;
    let openUp2to5 = 0;
    let openUp5plus = 0;

    for (const lot of lots) {
      const bars = barsByKey.get(`${lot.exchange}:${lot.symbol}`);
      if (!bars) continue;
      const result = simulate(lot, bars, (idx) => spec.stop(lot, bars, idx));
      if (!result) continue;
      if (result.stopped) {
        realizedPnl += result.pnl;
        stopped += 1;
      } else {
        unrealizedPnl += result.pnl;
        open += 1;
        if (result.pnlPct < 0) openUnderwater += 1;
        else if (result.pnlPct < 2) openUp0to2 += 1;
        else if (result.pnlPct < 5) openUp2to5 += 1;
        else openUp5plus += 1;
      }
    }

    return {
      label: spec.label,
      totalPnl: round2(realizedPnl + unrealizedPnl),
      realizedPnl: round2(realizedPnl),
      unrealizedPnl: round2(unrealizedPnl),
      stopped,
      open,
      openUnderwater,
      openUp0to2,
      openUp2to5,
      openUp5plus,
    };
  });

  return {
    days,
    buyLots: lots.length,
    symbols: keys.length,
    missingPrices: missing,
    note: "Same buys from the last 30 days. Stopped lots = realized at stop fill. Open lots = mark at latest daily close (buckets by unrealized %). No trailing stop, strategy sell, or brokerage.",
    variants,
  };
}
