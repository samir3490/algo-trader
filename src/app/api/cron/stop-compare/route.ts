import { NextRequest, NextResponse } from "next/server";
import { getAdminFirestore, isFirebaseAdminConfigured } from "@/lib/firebase-admin";
import {
  listStrategyUserIds,
  loadPaperStateAdmin,
} from "@/lib/compliance/admin-data";
import { compareStopsOnRecentBuys } from "@/lib/risk/stop-compare";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorizeCron(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;
  const auth = request.headers.get("authorization")?.trim() ?? "";
  const token = auth.startsWith("Bearer ")
    ? auth.slice("Bearer ".length).trim()
    : auth;
  return token === secret;
}

/** Replay last-N-days paper BUYs under 2% / 3% / 5% / 2×ATR stops. */
export async function GET(request: NextRequest) {
  if (!authorizeCron(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isFirebaseAdminConfigured()) {
    return NextResponse.json(
      { ok: false, error: "Firebase not configured" },
      { status: 503 }
    );
  }

  const daysParam = Number(request.nextUrl.searchParams.get("days") || "30");
  const days =
    Number.isFinite(daysParam) && daysParam > 0 && daysParam <= 90
      ? Math.floor(daysParam)
      : 30;

  const db = getAdminFirestore();
  const userIds = await listStrategyUserIds(db);
  const results = [];
  for (const userId of userIds) {
    const paper = await loadPaperStateAdmin(db, userId);
    const report = await compareStopsOnRecentBuys(paper.trades ?? [], days);
    results.push({ userId, ...report });
  }

  return NextResponse.json({ ok: true, days, results });
}
