/** Client-side: refresh LTP on paper/local holdings via market quote API */
import { isMarketOpen } from "@/lib/utils";
import { fetchMarketQuote } from "@/lib/market-data/fetch-quote-client";
import { isExecutableQuoteSource } from "@/lib/market-data/resolve-execution-price";

export interface HoldingWithLtp {
  symbol: string;
  exchange: string;
  qty: number;
  avgPrice: number;
  ltp: number;
}

export async function refreshHoldingsLtpClient<T extends HoldingWithLtp>(
  holdings: T[],
  options?: { force?: boolean }
): Promise<T[]> {
  const refreshed = await refreshHoldingsLtpClientDetailed(holdings, options);
  return refreshed.holdings;
}

/** Same refresh, plus the symbols whose price came from Dhan or Zerodha. */
export async function refreshHoldingsLtpClientDetailed<T extends HoldingWithLtp>(
  holdings: T[],
  options?: { force?: boolean }
): Promise<{ holdings: T[]; executableKeys: Set<string> }> {
  const executableKeys = new Set<string>();
  if (holdings.length === 0) return { holdings, executableKeys };
  if (!options?.force && !isMarketOpen()) return { holdings, executableKeys };

  const updated = await Promise.all(
    holdings.map(async (h) => {
      try {
        const data = await fetchMarketQuote(h.symbol, h.exchange);
        if (
          data?.lastPrice &&
          data.lastPrice > 0 &&
          isExecutableQuoteSource(data.source)
        ) {
          executableKeys.add(h.symbol.trim().toUpperCase());
          return { ...h, ltp: data.lastPrice };
        }
      } catch {
        /* keep existing */
      }
      return h;
    })
  );

  return { holdings: updated, executableKeys };
}
