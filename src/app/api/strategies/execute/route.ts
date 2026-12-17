import { NextRequest, NextResponse } from "next/server";
import { getAdminAuth, isFirebaseAdminConfigured } from "@/lib/firebase-admin";
import { runStrategiesForUser } from "@/lib/strategies/run-server";

export const dynamic = "force-dynamic";
/** Full Nifty universe scans often exceed 60s — allow Hobby/Pro max. */
export const maxDuration = 300;

/** Run strategies for the logged-in user (manual trigger from the app). */
export async function POST(request: NextRequest) {
  if (!isFirebaseAdminConfigured()) {
    return NextResponse.json(
      {
        error:
          "Server strategy runner is not configured. Set FIREBASE_SERVICE_ACCOUNT_JSON on Vercel.",
      },
      { status: 503 }
    );
  }

  const authHeader = request.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return NextResponse.json({ error: "Missing authorization" }, { status: 401 });
  }

  const token = authHeader.slice(7);
  let uid: string;
  try {
    const decoded = await getAdminAuth().verifyIdToken(token);
    uid = decoded.uid;
  } catch {
    return NextResponse.json(
      { error: "Invalid or expired session — refresh and try again" },
      { status: 401 }
    );
  }

  try {
    const result = await runStrategiesForUser(uid);
    return NextResponse.json({
      ok: true,
      ranAt: new Date().toISOString(),
      ...result,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : "Execute failed";
    console.error("strategies/execute failed:", error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
