import { NextRequest, NextResponse } from "next/server";
import { KiteConnect } from "kiteconnect";
import {
  jsonWithOptionalHeal,
  withKiteCredsRetry,
} from "@/lib/zerodha/resolve-session";
import { loadDhanQuoteCredsFromRequest } from "@/lib/market-data/dhan-quote-creds";
import { prefetchDhanQuotes, peekDhanQuote } from "@/lib/market-data/dhan-quotes";

export const maxDuration = 30;

export async function GET(request: NextRequest) {
  const accountId = request.nextUrl.searchParams.get("accountId");
  const wantQuotes = request.nextUrl.searchParams.get("quotes") === "1";
  const dhanCreds = wantQuotes
    ? await loadDhanQuoteCredsFromRequest(request)
    : null;
  const result = await withKiteCredsRetry(request, accountId, async (creds) => {
    const kite = new KiteConnect({ api_key: creds.apiKey });
    kite.setAccessToken(creds.accessToken);
    const positions = await kite.getPositions();
    const net = Array.isArray(positions?.net) ? positions.net : [];

    // Same rule as holdings: show Kite marks first, overlay Dhan on quotes=1.
    if (wantQuotes && dhanCreds && net.length > 0) {
      await prefetchDhanQuotes(
        dhanCreds,
        net.map((p: { tradingsymbol?: string; exchange?: string }) => ({
          symbol: String(p.tradingsymbol || ""),
          exchange: String(p.exchange || "NSE"),
        }))
      );
    }

    const marked = net.map((p: Record<string, unknown>) => {
      if (!wantQuotes || !dhanCreds) return p;
      const quote = peekDhanQuote(
        String(p.tradingsymbol || ""),
        String(p.exchange || "NSE")
      );
      if (!quote?.ltp || quote.ltp <= 0) return p;
      return {
        ...p,
        last_price: quote.ltp,
        close_price: quote.close > 0 ? quote.close : p.close_price,
      };
    });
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
