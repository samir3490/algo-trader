import { NextRequest, NextResponse } from "next/server";
import {
  getAdminFirestore,
  isFirebaseAdminConfigured,
} from "@/lib/firebase-admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Renew Dhan access tokens for all users (incl. weekends).
 * Contabo should hit this at least twice daily every day so 24h tokens stay alive.
 */
export async function GET(request: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    return NextResponse.json(
      { error: "CRON_SECRET not configured" },
      { status: 503 }
    );
  }
  const auth = request.headers.get("authorization")?.trim() ?? "";
  const token = auth.startsWith("Bearer ")
    ? auth.slice("Bearer ".length).trim()
    : auth;
  if (!token || token !== secret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!isFirebaseAdminConfigured()) {
    return NextResponse.json(
      { error: "Firebase admin not configured" },
      { status: 503 }
    );
  }

  try {
    const { renewAllDhanAccessTokens } = await import(
      "@/lib/brokers/dhan/renew-tokens"
    );
    const result = await renewAllDhanAccessTokens(getAdminFirestore());
    return NextResponse.json({
      ok: true,
      ranAt: new Date().toISOString(),
      ...result,
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "Dhan renew failed";
    console.error("Dhan renew cron error:", e);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
