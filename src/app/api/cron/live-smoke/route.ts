import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminFirestore, isFirebaseAdminConfigured } from "@/lib/firebase-admin";
import { isLiveTradingEnabled } from "@/lib/core/config";
import { placeLiveAlgoOrder } from "@/lib/live-trading/place-live-algo-order";
import { loadDhanQuoteCreds } from "@/lib/market-data/dhan-quote-creds";
import { resolveLiveQuote } from "@/lib/market-data/resolve-live-quote";
import { isMarketOpen } from "@/lib/utils";
import { parseLiveBrokerMode } from "@/lib/brokers/types";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorizeCron(request: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    return { ok: false as const, status: 503, error: "CRON_SECRET missing" };
  }
  const auth = request.headers.get("authorization")?.trim() ?? "";
  const token = auth.startsWith("Bearer ")
    ? auth.slice("Bearer ".length).trim()
    : auth;
  if (!token || token !== secret) {
    return { ok: false as const, status: 401, error: "Unauthorized" };
  }
  return { ok: true as const };
}

/**
 * One-shot live smoke order to verify algo path + email.
 * GET /api/cron/live-smoke?symbol=SBIN&side=BUY&broker=dhan
 * GET /api/cron/live-smoke?symbol=SBIN&side=SELL&broker=dhan
 *
 * broker= zerodha | dhan | both — temporarily sets Active live broker for this test.
 * Default symbol SBIN, qty 1, CNC.
 */
export async function GET(request: NextRequest) {
  const auth = authorizeCron(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  if (!isLiveTradingEnabled()) {
    return NextResponse.json(
      { ok: false, error: "ENABLE_LIVE_TRADING is off" },
      { status: 503 }
    );
  }

  if (!isMarketOpen()) {
    return NextResponse.json({
      ok: false,
      skipped: true,
      reason: "Market closed (IST)",
    });
  }

  if (!isFirebaseAdminConfigured()) {
    return NextResponse.json(
      { ok: false, error: "FIREBASE_SERVICE_ACCOUNT_JSON missing" },
      { status: 503 }
    );
  }

  const symbol = (
    request.nextUrl.searchParams.get("symbol") || "SBIN"
  ).toUpperCase();
  const exchange = request.nextUrl.searchParams.get("exchange") || "NSE";
  const sideRaw = (request.nextUrl.searchParams.get("side") || "BUY").toUpperCase();
  const side = sideRaw === "SELL" ? "SELL" : "BUY";
  const qty = Math.max(
    1,
    Math.floor(Number(request.nextUrl.searchParams.get("qty") || 1)) || 1
  );
  const brokerParam = request.nextUrl.searchParams.get("broker");
  const brokerMode = brokerParam
    ? parseLiveBrokerMode(brokerParam)
    : undefined;

  const db = getAdminFirestore();

  // Prefer the known strategy user; fall back to first users/* doc.
  let userId = "GEusDnVAwAaWJDGuPnbnLRmUZ5B3";
  const userSnap = await db.doc(`users/${userId}/data/settings`).get();
  if (!userSnap.exists) {
    const users = await db.collection("users").limit(1).get();
    if (users.empty) {
      return NextResponse.json({ ok: false, error: "No users found" }, { status: 404 });
    }
    userId = users.docs[0].id;
  }

  // Force kill switch on (+ optional broker) so the smoke order is allowed.
  const settingsPatch: Record<string, unknown> = {
    liveAutoTradingEnabled: true,
    updatedAt: FieldValue.serverTimestamp(),
  };
  if (brokerMode) {
    settingsPatch.activeLiveBroker = brokerMode;
  }
  await db.doc(`users/${userId}/data/settings`).set(settingsPatch, { merge: true });

  let price = 0;
  try {
    const q = await resolveLiveQuote(
      symbol,
      exchange,
      null,
      await loadDhanQuoteCreds(userId)
    );
    price = Number(q?.lastPrice ?? 0) || 0;
  } catch {
    /* placeLiveAlgoOrder still needs a positive price for BUY sizing gates */
  }
  if (price <= 0) price = 100;

  const result = await placeLiveAlgoOrder(db, userId, {
    side,
    symbol,
    exchange,
    price,
    qty,
    product: "CNC",
    settings: {
      liveOrderNotional: 5_000,
      liveCapitalLimit: 50_000,
      liveAutoTradingEnabled: true,
      liveRuleEnforceCapitalLimits: true,
    },
    strategyName: `Live smoke · ${brokerMode || "active"}`,
    reason: `Manual smoke ${side} qty ${qty} to verify live algo (${brokerMode || "active broker"})`,
  });

  return NextResponse.json({
    ok: result.ok,
    skipped: result.skipped,
    message: result.message,
    orderId: result.orderId,
    qty: result.qty ?? qty,
    side,
    symbol,
    exchange,
    price,
    broker: brokerMode || "active",
    brokerResults: result.brokerResults,
    userId,
    ranAt: new Date().toISOString(),
  });
}
