import { NextRequest, NextResponse } from "next/server";
import { KiteConnect } from "kiteconnect";
import {
  jsonWithOptionalHeal,
  withKiteCredsRetry,
} from "@/lib/zerodha/resolve-session";
import { loadDhanQuoteCredsFromRequest } from "@/lib/market-data/dhan-quote-creds";
import { prefetchDhanQuotes, fetchDhanQuote } from "@/lib/market-data/dhan-quotes";

export async function GET(request: NextRequest) {
  const accountId = request.nextUrl.searchParams.get("accountId");
  const dhanCreds = await loadDhanQuoteCredsFromRequest(request);
  const result = await withKiteCredsRetry(request, accountId, async (creds) => {
    const kite = new KiteConnect({ api_key: creds.apiKey });
    kite.setAccessToken(creds.accessToken);
    const positions = await kite.getPositions();
    const net = Array.isArray(positions?.net) ? positions.net : [];
    await prefetchDhanQuotes(
      dhanCreds,
      net.map((p: { tradingsymbol?: string; exchange?: string }) => ({
        symbol: String(p.tradingsymbol || ""),
        exchange: String(p.exchange || "NSE"),
      }))
    );
    const marked = await Promise.all(
      net.map(async (p: Record<string, unknown>) => {
        const quote = await fetchDhanQuote(
          dhanCreds,
          String(p.tradingsymbol || ""),
          String(p.exchange || "NSE")
        );
        if (!quote?.ltp || quote.ltp <= 0) return p;
        return {
          ...p,
          last_price: quote.ltp,
          close_price: quote.close > 0 ? quote.close : p.close_price,
        };
      })
    );
    return { positions: { ...positions, net: marked } };
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status }
    );
  }
  return jsonWithOptionalHeal(result.data, result.responseInit?.heal);
}
