import { NextRequest, NextResponse } from "next/server";
import { loadDhanQuoteCredsFromRequest } from "@/lib/market-data/dhan-quote-creds";
import { resolveLiveQuote } from "@/lib/market-data/resolve-live-quote";
import { getRequestKiteCreds } from "@/lib/zerodha/request-creds";

export async function GET(request: NextRequest) {
  const symbol = request.nextUrl.searchParams.get("symbol");
  const exchange = request.nextUrl.searchParams.get("exchange") || "NSE";
  const accountId = request.nextUrl.searchParams.get("accountId");

  if (!symbol?.trim()) {
    return NextResponse.json({ error: "Symbol is required" }, { status: 400 });
  }

  try {
    const creds = getRequestKiteCreds(request, accountId);
    const dhan = await loadDhanQuoteCredsFromRequest(request);
    const quote = await resolveLiveQuote(symbol.trim(), exchange, creds, dhan);
    if (!quote) {
      return NextResponse.json(
        { error: `Price not found for ${symbol} on ${exchange}` },
        { status: 404 }
      );
    }

    return NextResponse.json({
      ...quote,
      buyDepth: [],
      sellDepth: [],
      lowerCircuit: null,
      upperCircuit: null,
      totalBuyQty: null,
      totalSellQty: null,
      averagePrice: quote.lastPrice,
      hasDepth: false,
      depthAvailable: false,
      delayed: quote.source === "yahoo" || quote.delayed === true,
      quoteTime: quote.quoteTime ?? null,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Failed to fetch market quote";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
