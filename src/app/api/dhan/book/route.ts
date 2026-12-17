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
  dhanListOrders,
} from "@/lib/brokers/dhan/client";
import { enrichHoldingRow } from "@/lib/market-data/enrich-holdings";

export const dynamic = "force-dynamic";

async function requireUid(request: NextRequest): Promise<string | null> {
  const authHeader = request.headers.get("authorization") || "";
  const idToken = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7)
    : "";
  if (!idToken) return null;
  try {
    const decoded = await getAdminAuth().verifyIdToken(idToken);
    return decoded.uid;
  } catch {
    return null;
  }
}

/**
 * Live Trading account book for Dhan — funds + holdings + positions + day orders.
 * Shape mirrors Zerodha routes enough for the Live Trading UI mapper.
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

    // Dhan /holdings and /positions omit LTP — enrich via Yahoo (same helper as Zerodha).
    // Pass last_price only when Dhan actually returned a mark distinct from avg.
    const enrichedHoldings = await Promise.all(
      holdings.map((h) => {
        const rawLtp = h.ltp > 0 && Math.abs(h.ltp - h.avgPrice) > 0.01 ? h.ltp : 0;
        return enrichHoldingRow(
          {
            symbol: h.symbol,
            exchange: h.exchange,
            quantity: h.qty,
            average_price: h.avgPrice,
            last_price: rawLtp,
          },
          null
        );
      })
    );

    const enrichedPositions = await Promise.all(
      positions.map((p) => {
        const rawLtp = p.ltp > 0 && Math.abs(p.ltp - p.avgPrice) > 0.01 ? p.ltp : 0;
        return enrichHoldingRow(
          {
            symbol: p.symbol,
            exchange: p.exchange,
            quantity: p.qty,
            average_price: p.avgPrice,
            last_price: rawLtp,
          },
          null
        );
      })
    );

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
      holdings: enrichedHoldings.map((h) => ({
        tradingsymbol: h.tradingsymbol,
        exchange: h.exchange,
        quantity: h.quantity,
        average_price: h.average_price,
        last_price: h.last_price,
        pnl: h.pnl,
        day_change_percentage: h.day_change_percentage,
        invested: h.invested,
      })),
      positions: {
        net: enrichedPositions.map((p, i) => ({
          tradingsymbol: p.tradingsymbol,
          exchange: p.exchange,
          quantity: p.quantity,
          average_price: p.average_price,
          last_price: p.last_price,
          close_price: p.average_price,
          pnl: p.pnl,
          product: positions[i]?.product || "CNC",
        })),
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
