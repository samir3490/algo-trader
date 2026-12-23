import { NextRequest, NextResponse } from "next/server";
import {
  getAdminAuth,
  getAdminFirestore,
  isFirebaseAdminConfigured,
} from "@/lib/firebase-admin";
import { loadServerDhanToken } from "@/lib/brokers/dhan/token-store";
import {
  dhanGetFundLimits,
  dhanGetHoldings,
  dhanGetPositions,
  dhanGetQuotesForSecurityIds,
  dhanListOrders,
  type DhanLiveQuote,
} from "@/lib/brokers/dhan/client";

export const dynamic = "force-dynamic";

async function requireUid(request: NextRequest): Promise<string | null> {
  const authHeader = request.headers.get("authorization") || "";
  const idToken = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : "";
  if (!idToken) return null;
  try {
    const decoded = await getAdminAuth().verifyIdToken(idToken);
    return decoded.uid;
  } catch {
    return null;
  }
}

function quoteKey(symbol: string, exchange?: string): string {
  return `${symbol.trim().toUpperCase()}:${(exchange || "NSE").trim().toUpperCase()}`;
}

function markLot(
  qty: number,
  avgPrice: number,
  brokerLtp: number,
  quote?: DhanLiveQuote
) {
  const ltp = quote?.ltp && quote.ltp > 0 ? quote.ltp : brokerLtp;
  const mark = ltp > 0 ? ltp : avgPrice;
  const invested = qty * avgPrice;
  const currentValue = qty * mark;
  const pnl = currentValue - invested;
  const dayChange =
    quote?.changePercent ??
    (quote?.close && quote.close > 0 ? ((mark - quote.close) / quote.close) * 100 : 0);
  return {
    last_price: mark,
    close_price: quote?.close && quote.close > 0 ? quote.close : avgPrice,
    pnl,
    day_change_percentage: dayChange,
    invested,
    price_source: ltp > 0 ? "dhan" : "average",
  };
}

/**
 * Live Trading account book for Dhan — funds + holdings + positions + day orders.
 * Prices come from the portfolio rows and one market-feed call keyed by security id.
 * The scrip master is not downloaded on this path.
 */
export async function GET(request: NextRequest) {
  try {
    if (!isFirebaseAdminConfigured()) {
      return NextResponse.json(
        { connected: false, error: "Firebase admin not configured" },
        { status: 500 }
      );
    }
    const userId = await requireUid(request);
    if (!userId) {
      return NextResponse.json(
        { connected: false, error: "Unauthorized" },
        { status: 401 }
      );
    }

    const db = getAdminFirestore();
    const token = await loadServerDhanToken(db, userId);
    if (!token) {
      return NextResponse.json({
        connected: false,
        broker: "dhan",
        message: "No Dhan token saved",
      });
    }

    const [fundsRes, holdings, positions, orders] = await Promise.all([
      dhanGetFundLimits(token),
      dhanGetHoldings(token),
      dhanGetPositions(token),
      dhanListOrders(token),
    ]);

    if (!fundsRes.ok && holdings.length === 0 && positions.length === 0) {
      return NextResponse.json({
        connected: false,
        broker: "dhan",
        clientId: token.clientId,
        message: fundsRes.message || "Dhan token rejected",
      });
    }

    let dhanQuotes = new Map<string, DhanLiveQuote>();
    try {
      dhanQuotes = await dhanGetQuotesForSecurityIds(token, [
        ...holdings,
        ...positions,
      ]);
    } catch {
      dhanQuotes = new Map();
    }

    return NextResponse.json({
      connected: true,
      broker: "dhan",
      clientId: token.clientId,
      funds: fundsRes.funds || {
        available: 0,
        used: 0,
        net: 0,
        openingBalance: 0,
        withdrawable: 0,
      },
      holdings: holdings
        .filter((h) => h.qty > 0)
        .map((h) => {
          const marked = markLot(
            h.qty,
            h.avgPrice,
            h.ltp,
            dhanQuotes.get(quoteKey(h.symbol, h.exchange))
          );
          return {
            tradingsymbol: h.symbol,
            exchange: h.exchange,
            quantity: h.qty,
            average_price: h.avgPrice,
            last_price: marked.last_price,
            pnl: marked.pnl,
            day_change_percentage: marked.day_change_percentage,
            invested: marked.invested,
            price_source: marked.price_source,
          };
        }),
      positions: {
        net: positions.map((p) => {
          const marked = markLot(
            p.qty,
            p.avgPrice,
            p.ltp,
            dhanQuotes.get(quoteKey(p.symbol, p.exchange))
          );
          return {
            tradingsymbol: p.symbol,
            exchange: p.exchange,
            quantity: p.qty,
            average_price: p.avgPrice,
            last_price: marked.last_price,
            close_price: marked.close_price,
            pnl: marked.pnl,
            product: p.product || "CNC",
            price_source: marked.price_source,
          };
        }),
      },
      orders: orders.map((o) => ({
        order_id: o.orderId,
        order_timestamp: o.time,
        tradingsymbol: o.symbol,
        exchange: o.exchange,
        order_type: o.orderType,
        transaction_type: o.side,
        filled_quantity: o.filledQty,
        quantity: o.qty,
        average_price: o.price,
        price: o.price,
        status: o.status,
        product: o.product,
        tag: o.tag || "Dhan",
      })),
    });
  } catch (e) {
    return NextResponse.json(
      {
        connected: false,
        broker: "dhan",
        error: e instanceof Error ? e.message : "Dhan book failed",
      },
      { status: 500 }
    );
  }
}
