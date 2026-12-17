import { NextRequest, NextResponse } from "next/server";
import {
  getAdminAuth,
  getAdminFirestore,
  isFirebaseAdminConfigured,
} from "@/lib/firebase-admin";
import { refreshPublicPrivateMarkets } from "@/lib/private-markets/refresh";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Manual refresh of NSE / UnlistedZone / INC42 snapshots (auth required). */
export async function POST(request: NextRequest) {
  if (!isFirebaseAdminConfigured()) {
    return NextResponse.json(
      { error: "Firebase admin not configured" },
      { status: 500 }
    );
  }
  const authHeader = request.headers.get("authorization") || "";
  const idToken = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7)
    : "";
  if (!idToken) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    await getAdminAuth().verifyIdToken(idToken);
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const snap = await refreshPublicPrivateMarkets(getAdminFirestore());
    return NextResponse.json({
      ok: true,
      fetchedAt: snap.fetchedAt,
      count: snap.items.length,
      sources: snap.sources,
      errors: snap.errors || [],
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Refresh failed" },
      { status: 500 }
    );
  }
}
