import {
  dhanGetQuotesForSymbols,
  type DhanCredentials,
  type DhanLiveQuote,
} from "@/lib/brokers/dhan/client";

const CACHE_MS = 180_000;
const CHUNK = 400;
const CHUNK_GAP_MS = 1100;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const cache = new Map<string, { quote: DhanLiveQuote; ts: number }>();

function quoteKey(symbol: string, exchange?: string): string {
  return `${symbol.trim().toUpperCase()}:${(exchange || "NSE").trim().toUpperCase()}`;
}

function isEquitySymbol(symbol: string): boolean {
  const s = symbol.trim();
  return s.length > 0 && !s.startsWith("^");
}

/** Fetch and cache Dhan OHLC/LTP for many symbols in a few market-feed calls. */
export async function prefetchDhanQuotes(
  creds: DhanCredentials | null | undefined,
  instruments: Array<{ symbol: string; exchange?: string }>
): Promise<void> {
  if (!creds?.accessToken || !creds.clientId) return;
  const missing: Array<{ symbol: string; exchange: string }> = [];
  const seen = new Set<string>();
  const now = Date.now();
  for (const item of instruments) {
    if (!isEquitySymbol(item.symbol)) continue;
    const exchange = (item.exchange || "NSE").trim().toUpperCase();
    const key = quoteKey(item.symbol, exchange);
    if (seen.has(key)) continue;
    seen.add(key);
    const hit = cache.get(key);
    if (hit && now - hit.ts < CACHE_MS) continue;
    missing.push({ symbol: item.symbol.trim().toUpperCase(), exchange });
  }

  for (let i = 0; i < missing.length; i += CHUNK) {
    if (i > 0) await sleep(CHUNK_GAP_MS);
    const chunk = missing.slice(i, i + CHUNK);
    try {
      const quotes = await dhanGetQuotesForSymbols(creds, chunk);
      const ts = Date.now();
      for (const [key, quote] of quotes) {
        if (quote.ltp > 0) cache.set(key, { quote, ts });
      }
    } catch {
      /* caller falls back to the next price source */
    }
  }
}

/** Return a quote already loaded by prefetch, without another market-feed call. */
export function peekDhanQuote(
  symbol: string,
  exchange: string
): DhanLiveQuote | null {
  const key = quoteKey(symbol, exchange);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.ts < CACHE_MS && hit.quote.ltp > 0) return hit.quote;
  return null;
}

export async function fetchDhanQuote(
  creds: DhanCredentials | null | undefined,
  symbol: string,
  exchange: string
): Promise<DhanLiveQuote | null> {
  if (!creds?.accessToken || !isEquitySymbol(symbol)) return null;
  const key = quoteKey(symbol, exchange);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.ts < CACHE_MS) return hit.quote;
  await prefetchDhanQuotes(creds, [{ symbol, exchange }]);
  return cache.get(key)?.quote ?? null;
}
