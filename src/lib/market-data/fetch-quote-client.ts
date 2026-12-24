export interface ClientQuote {
  symbol: string;
  exchange: string;
  lastPrice: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  change: number;
  changePercent: number;
  buyDepth?: { price: number; quantity: number; orders: number }[];
  sellDepth?: { price: number; quantity: number; orders: number }[];
  lowerCircuit?: number;
  upperCircuit?: number;
  totalBuyQty?: number;
  totalSellQty?: number;
  source?: string;
  priceNote?: string;
  hasDepth?: boolean;
  delayed?: boolean;
  quoteTime?: string | null;
}

/**
 * Fetch quote preferring the saved Dhan token, then Zerodha, then Yahoo.
 */
export async function fetchMarketQuote(
  symbol: string,
  exchange: string,
  accountId?: string
): Promise<ClientQuote | null> {
  try {
    const params = new URLSearchParams({
      symbol: symbol.trim(),
      exchange,
    });
    if (accountId) params.set("accountId", accountId);
    const headers = await marketAuthHeaders();
    const res = await fetch(`/api/market/quote?${params}`, { headers });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.lastPrice || data.lastPrice <= 0) return null;
    return data as ClientQuote;
  } catch {
    return null;
  }
}

/** Attach the signed-in Firebase token so the server can read the saved Dhan quote token. */
export async function marketAuthHeaders(): Promise<Headers> {
  const headers = new Headers();
  try {
    const { getAuth } = await import("firebase/auth");
    const { app } = await import("@/lib/firebase");
    const token = await getAuth(app).currentUser?.getIdToken();
    if (token) headers.set("Authorization", `Bearer ${token}`);
  } catch {
    /* signed-out requests fall back on the server */
  }
  return headers;
}

/** Optional: enrich with Zerodha market depth when connected */
export async function fetchZerodhaQuoteDepth(
  symbol: string,
  exchange: string,
  accountId: string
): Promise<ClientQuote | null> {
  try {
    const res = await fetch(
      `/api/zerodha/quote?symbol=${encodeURIComponent(symbol.trim())}&exchange=${exchange}&accountId=${accountId}`
    );
    if (!res.ok) return null;
    const data = await res.json();
    if (!data?.lastPrice || data.lastPrice <= 0) return null;
    return { ...data, source: "zerodha", hasDepth: true };
  } catch {
    return null;
  }
}
