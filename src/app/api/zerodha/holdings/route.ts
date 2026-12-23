import { NextRequest, NextResponse } from "next/server";
import { KiteConnect } from "kiteconnect";
import { loadDhanQuoteCredsFromRequest } from "@/lib/market-data/dhan-quote-creds";
import { prefetchDhanQuotes, peekDhanQuote } from "@/lib/market-data/dhan-quotes";
import {
  jsonWithOptionalHeal,
  withKiteCredsRetry,
} from "@/lib/zerodha/resolve-session";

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
    const rawHoldings = await kite.getHoldings();
    const rows = (rawHoldings || [])
      .map((h: Record<string, unknown>) => {
        const settled = Number(h.quantity) || 0;
        const t1 = Number(h.t1_quantity) || 0;
        const qty = settled + t1;
        const avgPrice = Number(h.average_price) || 0;
        const brokerLtp = Number(h.last_price) || Number(h.close_price) || 0;
        const mark = brokerLtp > 0 ? brokerLtp : avgPrice;
        const invested = qty * avgPrice;
        const currentValue = qty * mark;
        const pnl = currentValue - invested;
        return {
          tradingsymbol: String(h.tradingsymbol || "").toUpperCase(),
          exchange: String(h.exchange || "NSE").toUpperCase(),
          quantity: qty,
          average_price: avgPrice,
          last_price: mark,
          invested,
          currentValue,
          pnl,
          pnlPercent: invested > 0 ? (pnl / invested) * 100 : 0,
          day_change_percentage: Number(h.day_change_percentage) || 0,
          priceSource: brokerLtp > 0 ? "zerodha" : "average",
        };
      })
      .filter((h) => h.quantity > 0);

    // Live Dhan marks are a second request. The first holdings response
    // returns Kite prices so the table can render immediately.
    if (wantQuotes && dhanCreds && rows.length > 0) {
      await prefetchDhanQuotes(
        dhanCreds,
        rows.map((h) => ({ symbol: h.tradingsymbol, exchange: h.exchange }))
      );
      for (const row of rows) {
        const quote = peekDhanQuote(row.tradingsymbol, row.exchange);
        if (!quote?.ltp || quote.ltp <= 0) continue;
        row.last_price = quote.ltp;
        row.day_change_percentage = quote.changePercent;
        row.currentValue = row.quantity * quote.ltp;
        row.pnl = row.currentValue - row.invested;
        row.pnlPercent =
          row.invested > 0 ? (row.pnl / row.invested) * 100 : 0;
        row.priceSource = "dhan";
      }
    }

    return { holdings: rows };
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status }
    );
  }
  return jsonWithOptionalHeal(result.data, result.responseInit?.heal);
}
