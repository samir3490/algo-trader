import { NextRequest, NextResponse } from "next/server";
import {
  getAdminFirestore,
  isFirebaseAdminConfigured,
} from "@/lib/firebase-admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function cronAuthorized(request: NextRequest): NextResponse | null {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) {
    return NextResponse.json({ error: "CRON_SECRET not configured" }, { status: 503 });
  }
  const auth = request.headers.get("authorization")?.trim() ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice("Bearer ".length).trim() : auth;
  if (!token || token !== secret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isFirebaseAdminConfigured()) {
    return NextResponse.json({ error: "Firebase admin not configured" }, { status: 503 });
  }
  return null;
}

async function refreshSavedLogins() {
  const { loginAllZerodhaUsers } = await import("@/lib/zerodha/run-auto-login");
  const result = await loginAllZerodhaUsers(getAdminFirestore());
  return NextResponse.json(
    {
      ok: result.failed === 0,
      ranAt: new Date().toISOString(),
      ...result,
    },
    { status: result.failed === 0 ? 200 : 502 }
  );
}

/** Refresh Zerodha access tokens with the saved TOTP login, before the cash session. */
export async function GET(request: NextRequest) {
  const denied = cronAuthorized(request);
  if (denied) return denied;

  try {
    return await refreshSavedLogins();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Zerodha login cron failed";
    console.error("Zerodha login cron error:", message);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

/** Daily refresh, or a one-time encrypted credential save followed by login. */
export async function POST(request: NextRequest) {
  const denied = cronAuthorized(request);
  if (denied) return denied;

  try {
    const body = await request.json().catch(() => ({}));
    if (body?.save === true) {
      const { bootstrapZerodhaLogin } = await import("@/lib/zerodha/run-auto-login");
      const result = await bootstrapZerodhaLogin(getAdminFirestore(), {
        userId: String(body.userId || ""),
        password: String(body.password || ""),
        totpSecret: String(body.totpSecret || ""),
        appUserId: String(body.appUserId || ""),
      });
      return NextResponse.json(
        {
          ok: result.ok,
          ranAt: new Date().toISOString(),
          refreshed: result.ok ? 1 : 0,
          failed: result.ok ? 0 : 1,
          results: [result],
        },
        { status: result.ok ? 200 : 502 }
      );
    }
    return await refreshSavedLogins();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Zerodha login cron failed";
    console.error("Zerodha login cron error:", message);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
