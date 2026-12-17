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
      holdings: holdings.map((h) => {
        const invested = h.qty * h.avgPrice;
        const current = h.qty * (h.ltp || h.avgPrice);
        const pnl = current - invested;
        return {
          tradingsymbol: h.symbol,
          exchange: h.exchange,
          quantity: h.qty,
          average_price: h.avgPrice,
          last_price: h.ltp || h.avgPrice,
          pnl,
          day_change_percentage: 0,
        };
      }),
      positions: {
        net: positions.map((p) => {
          const pnl = (p.ltp - p.avgPrice) * p.qty;
          return {
            tradingsymbol: p.symbol,
            exchange: p.exchange,
            quantity: p.qty,
            average_price: p.avgPrice,
            last_price: p.ltp || p.avgPrice,
            close_price: p.avgPrice,
            pnl,
            product: p.product,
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
