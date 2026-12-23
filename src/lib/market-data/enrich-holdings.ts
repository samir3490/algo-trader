import type { DhanCredentials } from "@/lib/brokers/dhan/client";
import {
  resolveLiveQuote,
  type KiteCreds,
} from "@/lib/market-data/resolve-live-quote";

export interface HoldingPriceInput {
  symbol: string;
  exchange: string;
  quantity: number;
  average_price: number;
  last_price?: number;
  close_price?: number;
}

export type HoldingPriceSource = "zerodha" | "dhan" | "yahoo" | "average";

export interface EnrichedHoldingRow {
  tradingsymbol: string;
  exchange: string;
  quantity: number;
  average_price: number;
  last_price: number;
  invested: number;
  currentValue: number;
  pnl: number;
  pnlPercent: number;
  day_change_percentage: number;
  priceSource: HoldingPriceSource;
}

export interface EnrichHoldingOptions {
  /** Prefer this mark (e.g. Dhan marketfeed) before Kite/Yahoo. */
  seedLtp?: number;
  seedDayChangePercent?: number;
  seedSource?: Exclude<HoldingPriceSource, "average">;
}

const quoteCache = new Map<string, { ltp: number; dayChange: number; ts: number; source: string }>();
const CACHE_MS = 60_000;

async function getMarketLtp(
  symbol: string,
  exchange: string,
  kiteCreds?: KiteCreds | null,
  dhanCreds?: DhanCredentials | null
): Promise<{
  ltp: number;
  changePercent: number;
  source: "dhan" | "zerodha" | "yahoo";
} | null> {
  const key = `${exchange}:${symbol}`.toUpperCase();
  const cached = quoteCache.get(key);
  const cacheUsable =
    cached &&
    Date.now() - cached.ts < CACHE_MS &&
    (!dhanCreds?.accessToken || cached.source === "dhan");
  if (cached && cacheUsable) {
    return {
      ltp: cached.ltp,
      changePercent: cached.dayChange,
      source:
        cached.source === "dhan" || cached.source === "zerodha"
          ? cached.source
          : "yahoo",
    };
  }

  const quote = await resolveLiveQuote(symbol, exchange, kiteCreds, dhanCreds);
  if (!quote?.lastPrice || quote.lastPrice <= 0) return null;

  quoteCache.set(key, {
    ltp: quote.lastPrice,
    dayChange: quote.changePercent,
    ts: Date.now(),
    source: quote.source,
  });
  return {
    ltp: quote.lastPrice,
    changePercent: quote.changePercent,
    source: quote.source,
  };
}

/** Resolve LTP and P&L for a holding (seed / Zerodha first, Yahoo fallback). */
export async function enrichHoldingRow(
  h: HoldingPriceInput & { day_change_percentage?: number },
  kiteCreds?: KiteCreds | null,
  opts?: EnrichHoldingOptions,
  dhanCreds?: DhanCredentials | null
): Promise<EnrichedHoldingRow> {
  const symbol = String(h.symbol || "").toUpperCase();
  const exchange = String(h.exchange || "NSE").toUpperCase();
  const qty = Number(h.quantity) || 0;
  const avgPrice = Number(h.average_price) || 0;
  const seedLtp = Number(opts?.seedLtp) || 0;
  const brokerLtp = Number(h.last_price) || Number(h.close_price) || 0;

  let ltp = 0;
  let priceSource: HoldingPriceSource = "average";
  let dayChange = Number(h.day_change_percentage) || 0;

  if (seedLtp > 0) {
    ltp = seedLtp;
    priceSource = opts?.seedSource ?? "dhan";
    if (opts?.seedDayChangePercent != null) {
      dayChange = opts.seedDayChangePercent;
    }
  } else if (dhanCreds?.accessToken) {
    const dhanMarket = await getMarketLtp(symbol, exchange, kiteCreds, dhanCreds);
    if (dhanMarket?.source === "dhan" && dhanMarket.ltp > 0) {
      ltp = dhanMarket.ltp;
      dayChange = dhanMarket.changePercent;
      priceSource = "dhan";
    }
  }

  if (ltp <= 0 && brokerLtp > 0) {
    ltp = brokerLtp;
    priceSource = "zerodha";
  }

  if (ltp <= 0) {
    const market = await getMarketLtp(symbol, exchange, kiteCreds, dhanCreds);
    if (market) {
      ltp = market.ltp;
      dayChange = market.changePercent;
      priceSource = market.source;
    } else if (avgPrice > 0) {
      ltp = avgPrice;
      priceSource = "average";
    }
  }

  // Prefer avg when LTP still missing so invested/current are not both zero.
  const mark = ltp > 0 ? ltp : avgPrice;
  const invested = qty * avgPrice;
  const currentValue = qty * mark;
  const pnl = currentValue - invested;
  const pnlPercent = invested > 0 ? (pnl / invested) * 100 : 0;

  return {
    tradingsymbol: symbol,
    exchange,
    quantity: qty,
    average_price: avgPrice,
    last_price: mark,
    invested,
    currentValue,
    pnl,
    pnlPercent,
    day_change_percentage: dayChange,
    priceSource,
  };
}

export async function enrichHoldingsList(
  holdings: HoldingPriceInput[],
  kiteCreds?: KiteCreds | null
): Promise<EnrichedHoldingRow[]> {
  return Promise.all(
    holdings.map((h) =>
      enrichHoldingRow(
        {
          ...h,
          symbol: (h as { tradingsymbol?: string }).tradingsymbol || h.symbol,
        },
        kiteCreds
      )
    )
  );
}
