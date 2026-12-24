import { NextRequest, NextResponse } from "next/server";
import {
  getAdminAuth,
  getAdminFirestore,
  isFirebaseAdminConfigured,
} from "@/lib/firebase-admin";
import {
  clearZerodhaLoginCredentials,
  loadZerodhaLoginCredentials,
  saveZerodhaLoginCredentials,
} from "@/lib/zerodha/login-credentials-store";
import { loginSavedZerodhaUser } from "@/lib/zerodha/run-auto-login";
import { decodeBase32 } from "@/lib/zerodha/totp";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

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

export async function GET(request: NextRequest) {
  if (!isFirebaseAdminConfigured()) {
    return NextResponse.json({ error: "Firebase admin not configured" }, { status: 503 });
  }
  const uid = await requireUid(request);
  if (!uid) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const stored = await loadZerodhaLoginCredentials(getAdminFirestore(), uid);
  return NextResponse.json({
    configured: Boolean(stored),
    userId: stored?.userId || "",
    updatedAt: stored?.updatedAt || null,
  });
}

export async function POST(request: NextRequest) {
  if (!isFirebaseAdminConfigured()) {
    return NextResponse.json({ error: "Firebase admin not configured" }, { status: 503 });
  }
  const uid = await requireUid(request);
  if (!uid) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const db = getAdminFirestore();

  if (body.clear === true) {
    await clearZerodhaLoginCredentials(db, uid);
    return NextResponse.json({ ok: true, configured: false });
  }

  if (body.save === true) {
    const userId = String(body.userId || "").trim().toUpperCase();
    const password = String(body.password || "");
    const totpSecret = String(body.totpSecret || "").replace(/\s+/g, "");
    if (!userId || !password || !totpSecret) {
      return NextResponse.json(
        { error: "User ID, password, and TOTP secret are required" },
        { status: 400 }
      );
    }
    try {
      decodeBase32(totpSecret);
    } catch {
      return NextResponse.json({ error: "TOTP secret is not valid" }, { status: 400 });
    }
    await saveZerodhaLoginCredentials(db, uid, { userId, password, totpSecret });
  }

  const result = await loginSavedZerodhaUser(db, uid);
  if (!result.ok) {
    return NextResponse.json(
      { ok: false, error: result.message, configured: !result.skipped },
      { status: result.skipped ? 400 : 502 }
    );
  }
  return NextResponse.json({
    ok: true,
    configured: true,
    kiteUserId: result.kiteUserId,
    message: result.message,
  });
}
