import { NextRequest, NextResponse } from "next/server";
import {
  getAdminFirestore,
  isFirebaseAdminConfigured,
} from "@/lib/firebase-admin";
import { refreshPublicPrivateMarkets } from "@/lib/private-markets/refresh";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorizeCron(request: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    return { ok: false as const, status: 503, error: "CRON_SECRET missing" };
  }
  const auth = request.headers.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  const q = request.nextUrl.searchParams.get("secret")?.trim() || "";
  if (token !== secret && q !== secret) {
    return { ok: false as const, status: 401, error: "Unauthorized" };
  }
  return { ok: true as const };
}

/** Daily public IPO / unlisted / INC42 snapshot refresh. */
export async function GET(request: NextRequest) {
  const auth = authorizeCron(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }
  if (!isFirebaseAdminConfigured()) {
    return NextResponse.json(
      { error: "Firebase admin not configured" },
      { status: 500 }
    );
  }
  try {
    const db = getAdminFirestore();
    const snap = await refreshPublicPrivateMarkets(db);
    return NextResponse.json({
      ok: true,
      fetchedAt: snap.fetchedAt,
      count: snap.items.length,
      sources: snap.sources,
      errors: snap.errors || [],
      byKind: {
        ipo: snap.items.filter((i) => i.kind === "ipo").length,
        unlisted: snap.items.filter((i) => i.kind === "unlisted").length,
        lvx: snap.items.filter((i) => i.kind === "lvx").length,
        news: snap.items.filter((i) => i.kind === "news").length,
      },
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Refresh failed" },
      { status: 500 }
    );
  }
}
