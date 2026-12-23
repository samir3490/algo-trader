import { NextRequest, NextResponse } from "next/server";
import {
  getAdminAuth,
  getAdminFirestore,
  isFirebaseAdminConfigured,
} from "@/lib/firebase-admin";
import { loadServerDhanToken } from "@/lib/brokers/dhan/token-store";
import {
  dhanListOrders,
  dhanListTradeOrderIds,
} from "@/lib/brokers/dhan/client";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const orderIdCache = new Map<string, { ids: string[]; ts: number }>();
const ORDER_ID_CACHE_MS = 10 * 60 * 1000;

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

/** Dhan order ids used to keep older untagged Dhan fills off the Zerodha trade list. */
export async function GET(request: NextRequest) {
  try {
    if (!isFirebaseAdminConfigured()) {
      return NextResponse.json(
        { connected: false, orderIds: [] },
        { status: 500 }
      );
    }
    const userId = await requireUid(request);
    if (!userId) {
      return NextResponse.json(
        { connected: false, orderIds: [] },
        { status: 401 }
      );
    }

    const db = getAdminFirestore();
    const token = await loadServerDhanToken(db, userId);
    if (!token) {
      return NextResponse.json({ connected: false, orderIds: [] });
    }

    const cached = orderIdCache.get(userId);
    if (cached && Date.now() - cached.ts < ORDER_ID_CACHE_MS) {
      return NextResponse.json({ connected: true, orderIds: cached.ids });
    }

    const [dayOrders, historyIds] = await Promise.all([
      dhanListOrders(token),
      dhanListTradeOrderIds(token, 90),
    ]);
    const orderIds = new Set<string>();
    for (const order of dayOrders) {
      if (order.orderId) orderIds.add(order.orderId);
    }
    for (const id of historyIds) orderIds.add(id);
    const ids = [...orderIds];
    orderIdCache.set(userId, { ids, ts: Date.now() });

    return NextResponse.json({
      connected: true,
      orderIds: ids,
    });
  } catch (e) {
    return NextResponse.json(
      {
        connected: false,
        orderIds: [],
        error: e instanceof Error ? e.message : "Dhan order ids failed",
      },
      { status: 500 }
    );
  }
}
