import { NextRequest, NextResponse } from "next/server";
import {
  getAdminAuth,
  getAdminFirestore,
  isFirebaseAdminConfigured,
} from "@/lib/firebase-admin";
import { upsertLvxItems } from "@/lib/private-markets/store";
import type { PrivateMarketItem } from "@/lib/private-markets/types";

export const dynamic = "force-dynamic";

/**
 * Upsert LVX deals into the research cache.
 * Body: { deals: PrivateMarketItem[] } (kind forced to lvx).
 * Auth: Firebase user Bearer OR CRON_SECRET (for agent/automation).
 *
 * LVX MCP (Cursor OAuth) is the data source — paste deals here after
 * asking the agent to list LVX opportunities, or wire a sync script.
 */
export async function POST(request: NextRequest) {
  if (!isFirebaseAdminConfigured()) {
    return NextResponse.json(
      { error: "Firebase admin not configured" },
      { status: 500 }
    );
  }

  const authHeader = request.headers.get("authorization") || "";
  const bearer = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const cronSecret = process.env.CRON_SECRET?.trim();
  let ok = false;
  if (cronSecret && bearer === cronSecret) ok = true;
  if (!ok && bearer) {
    try {
      await getAdminAuth().verifyIdToken(bearer);
      ok = true;
    } catch {
      ok = false;
    }
  }
  if (!ok) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: { deals?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const raw = Array.isArray(body.deals) ? body.deals : [];
  const now = new Date().toISOString();
  const deals: PrivateMarketItem[] = [];
  for (const row of raw) {
    const r = row as Record<string, unknown>;
    const name = String(r.name || r.company || r.title || "").trim();
    if (!name) continue;
    const id =
      String(r.id || "").trim() ||
      `lvx:${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
    deals.push({
      id,
      name,
      kind: "lvx",
      sector: r.sector ? String(r.sector) : undefined,
      stage: r.stage ? String(r.stage) : undefined,
      priceText: r.priceText ? String(r.priceText) : undefined,
      minInvestment: Number(r.minInvestment) || undefined,
      notes: r.notes ? String(r.notes) : undefined,
      sourceUrl: String(r.sourceUrl || "https://app.lvxventures.com/"),
      sourceName: "LVX",
      fetchedAt: now,
      raw: r,
    });
  }

  const db = getAdminFirestore();
  const snap = await upsertLvxItems(db, deals);
  return NextResponse.json({
    ok: true,
    lvxCount: deals.length,
    totalItems: snap.items.length,
  });
}
