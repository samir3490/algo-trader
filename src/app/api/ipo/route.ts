import { NextRequest, NextResponse } from "next/server";
import {
  getAdminAuth,
  getAdminFirestore,
  isFirebaseAdminConfigured,
} from "@/lib/firebase-admin";
import { loadPrivateMarketsSnapshot } from "@/lib/private-markets/store";
import { refreshPublicPrivateMarkets } from "@/lib/private-markets/refresh";
import { scorePrivateMarketItem } from "@/lib/private-markets/scorecard";
import type { PrivateMarketKind } from "@/lib/private-markets/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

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

/** Scored IPO / unlisted / LVX / news research rows from daily cache. */
export async function GET(request: NextRequest) {
  if (!isFirebaseAdminConfigured()) {
    return NextResponse.json(
      { error: "Firebase admin not configured" },
      { status: 500 }
    );
  }
  const uid = await requireUid(request);
  if (!uid) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = getAdminFirestore();
  let snap = await loadPrivateMarketsSnapshot(db);
  if (!snap || snap.items.length === 0) {
    try {
      snap = await refreshPublicPrivateMarkets(db);
    } catch (e) {
      return NextResponse.json(
        {
          error: e instanceof Error ? e.message : "No snapshot yet",
          items: [],
        },
        { status: 503 }
      );
    }
  }

  const kind = request.nextUrl.searchParams.get("kind") as
    | PrivateMarketKind
    | "all"
    | null;
  const q = (request.nextUrl.searchParams.get("q") || "").trim().toLowerCase();

  let items = snap.items
    .filter((item) => item.kind === "ipo" || item.kind === "unlisted" || item.kind === "lvx")
    .map((item) => ({
      ...item,
      strength: scorePrivateMarketItem(item),
    }));

  if (kind && kind !== "all") {
    items = items.filter((i) => i.kind === kind);
  }
  if (q) {
    items = items.filter(
      (i) =>
        i.name.toLowerCase().includes(q) ||
        (i.symbol || "").toLowerCase().includes(q) ||
        (i.sector || "").toLowerCase().includes(q)
    );
  }

  items.sort((a, b) => b.strength.score - a.strength.score);

  return NextResponse.json({
    fetchedAt: snap.fetchedAt,
    sources: snap.sources,
    errors: snap.errors || [],
    count: items.length,
    items,
  });
}
